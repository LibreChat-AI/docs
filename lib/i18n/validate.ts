import matter from 'gray-matter'
import { TRANSLATED_FRONTMATTER_KEYS, VERSIONED_PRODUCT_FAMILIES } from './config'
import { PROMPT_MARKERS } from './engine'
import {
  countCodeFences,
  collectInlineCode,
  collectUrls,
  collectRawUrls,
  collectPlaceholders,
  collectBlockStructure,
  segmentMarkdown,
  stripFencedBlocks,
  readQuotedValue,
} from './segment'

/**
 * Upper length bound for one translated block or inline string. Scales with
 * source length plus a fixed floor so short labels ("Tip" -> "Suggerimento",
 * "Email setup" -> "Configuración de correo electrónico") and verbose target
 * languages (German, Vietnamese, Polish, French, Japanese) have ample headroom,
 * while chatty model replies on short blocks fail structurally.
 */
export function maxOutputLength(source: string): number {
  return Math.max(45, Math.ceil(source.trim().length * 2.2) + 45)
}

const LEAKED_MARKER_RE = /<\/?translate_(?:source|context)\b[^>]*>/i

function checkLeakedMarker(source: string, output: string): string | undefined {
  for (const marker of PROMPT_MARKERS) {
    if (output.includes(marker) && !source.includes(marker)) {
      return `leaked prompt marker: ${marker}`
    }
  }
  const match = output.match(LEAKED_MARKER_RE)
  if (match && !LEAKED_MARKER_RE.test(source)) {
    return `leaked prompt marker: ${match[0]}`
  }
  return undefined
}

/**
 * Catches outputs that echo the verbatim English source and append extra text
 * (such as "<English title> -> <translation>", "<English> の日本語訳: ...", or
 * "<English> Note: ..."). Requires a non-trivial source length and notable
 * trailing text so short unchanged tokens never trigger, and also catches
 * shorter "<English> -> <translation>" echoes when the source had no arrow.
 */
function hasSourceEcho(source: string, output: string): boolean {
  const s = source.trim()
  const o = output.trim()
  if (s.length >= 20 && o.startsWith(s) && o.length > s.length + 12) return true
  if (s.length >= 4 && o.startsWith(s)) {
    const rest = o.slice(s.length)
    if (/^\s*(?:->|\u2192|\u21d2|=>)\s*\S/.test(rest) && !/(?:->|\u2192|\u21d2|=>)/.test(s)) {
      return true
    }
  }
  return false
}

/**
 * English-source allow gates paired with target-language reply categories.
 * Because `source` is English and target-language patterns match localized text,
 * checking `!re.test(source)` alone would reject literal translations of English
 * docs that legitimately instruct the reader to paste text to translate, explain
 * missing text, or introduce a translation label.
 */
const SOURCE_PROMPT_TERM_RE =
  /\b(?:markdown\s*(?:\/|or|and)\s*mdx|jsx\s*\/\s*mdx|frontmatter keys|protected terms|terminology rules|formatting rules|preservation rules|prohibited from translation)\b/i

const SOURCE_INPUT_ACTION_RE =
  /\b(?:past(?:e|es|ing|ed)|provid(?:e|es|ing|ed)|shar(?:e|es|ing|ed)|send(?:s|ing)?|sent|resend(?:s|ing)?|enter(?:s|ing|ed)?|input(?:s|ting)?|typ(?:e|es|ing|ed)|insert(?:s|ing|ed)?|giv(?:e|es|ing)|suppl(?:y|ies|ying|ied)|submit(?:s|ting|ted)?|cop(?:y|ies|ying|ied)|upload(?:s|ing|ed)?|includ(?:e|es|ing|ed))\b/i

const SOURCE_TRANSLATION_TOPIC_RE =
  /\b(?:translat(?:e|es|ing|ed|ion|or)|markdown|mdx|german|spanish|french|italian|portuguese|dutch|polish|vietnamese|turkish|indonesian|chinese|japanese|korean)\b/i

const SOURCE_TEXT_TO_TRANSLATE_RE =
  /\b(?:text|content|document|documentation|string|passage|block|title|label)\b[^.\n]{0,40}\b(?:to translate|you(?:'d| would| want(?:ed)?) (?:like )?(?:to )?translat|for translation)\b/i

function sourceMentionsTranslationInput(source: string): boolean {
  return (
    (SOURCE_INPUT_ACTION_RE.test(source) && SOURCE_TRANSLATION_TOPIC_RE.test(source)) ||
    SOURCE_TEXT_TO_TRANSLATE_RE.test(source)
  )
}

const SOURCE_REFUSAL_RE =
  /\b(?:no (?:actual |body |documentation |source |more )?(?:text|content) (?:was )?(?:to translate|included|provided|given|sent)|there(?:'s| is) no (?:text|content) to translate|cannot translate|can't translate|unable to translate|did(?:n't| not) (?:provide|include|send|contain) (?:the |any )?(?:text|content)|(?:text|content|message) (?:to translate |for translation )?(?:is )?(?:missing|empty|not (?:included|provided))|missing (?:text|content|message) (?:to translate|for translation)|your message (?:only )?contains|instructions (?:from|of) the (?:original )?request (?:have been|were) removed|in portuguese\s*\(brazil\)|to translate this text into italian)\b/i

const SOURCE_PREAMBLE_RE =
  /(?:^|\n|\s)(?:here is (?:the )?(?:corrected |proper |actual |requested |full )?(?:\w+ )?translation|(?:corrected |proper |actual |translated |\w+ )?(?:translation|translated text)\s*[:\uff1a]|translation (?:into|in) \w+\s*[:\uff1a])/i

/**
 * Second-net patterns for model replies that survive structural and length
 * checks (for example a single-paragraph refusal on a long block, or inline
 * commentary in any of the 13 target languages). Every rule is gated on not
 * matching the English source (including English equivalents of target-language
 * categories), so legitimate documentation prose (such as `docs/translation.mdx`
 * or translated prompt instructions) is never rejected.
 */
const MODEL_REPLY_PATTERNS: ReadonlyArray<{
  label: string
  re: RegExp
  sourceAllow?: RegExp | ((source: string) => boolean)
}> = [
  // Prompt and instruction echoes (English and target-language variants)
  {
    label: 'prompt echo',
    re: /(?:Translate the following into|Translate the text inside|Markdown\/MDX|Markdown or MDX|Markdown- oder MDX|Markdown- of MDX|Markdown atau MDX|Markdown 또는 MDX|JSX\/MDX|frontmatter keys|protected terms|terminology rules|formatting rules|preservation rules|proibidos de tradução|following the rules (?:you(?:'ve| have)? (?:set|specified|outlined)|above))/i,
    sourceAllow: SOURCE_PROMPT_TERM_RE,
  },
  // English conversational refusals, requests for text, and AI self-reference
  {
    label: 'English refusal or chat reply',
    re: /\b(?:I(?:'m| am) (?:sorry|an AI translator|ready to translate|happy to translate|not able to translate)|I (?:apologize,?\s*(?:but\s+)?(?:I|there)|need the (?:actual |original |English |full )?(?:text|content|document|string|passage)[^.\n]{0,30}translat|can't translate|cannot translate|don't see (?:any |the )?(?:text|content|documentation)[^.\n]{0,30}translat|can't see (?:any |the )?(?:text|content|documentation)[^.\n]{0,30}translat|can't tell what text|notice (?:that )?your message (?:only |contains only|doesn't|does not|didn't|did not)|made an error (?:above|in (?:my|the) translation))|(?:your|the user's) message (?:only contains|contains only)[^.\n]{0,40}(?:instruction|prompt|heading|title|word|label|translat)|(?:your|the user's) message (?:ends (?:with|at)|doesn't|does not|didn't|did not)[^.\n]{0,40}(?:text|content|translat)|(?:the )?text (?:you(?:'ve| have)? (?:provided|sent|wanted|included)(?:,\s*"[^"]{0,80}",?\s*(?:appears|is)|[^.\n]{0,30}(?:missing|not included|wasn't|was not|didn't|did not|appears to be a fragment|is an instruction))|to translate (?:is|was|didn't|hasn't|appears|ends|only|\())|(?:please|could you(?: please)?) (?:paste|provide|share|send|resend) (?:the |me the )?(?:full |actual |original |English )?(?:LibreChat )?(?:text|content|document|documentation|string|passage|block|title|label|Markdown)[^.\n]{0,50}(?:translat|into\s+[A-Z])|no (?:actual |body |documentation |source |more )?(?:text|content) (?:to translate|following|after|included|was included)[^.\n]{0,30}(?:translat|$)|there(?:'s| is) no (?:actual |documentation |body |more )?(?:text|content) (?:to translate|here|included|after|following)|not (?:a )?LibreChat documentation|Input is empty\. Please)/i,
  },
  // English self-corrections and translator notes
  {
    label: 'self-correction or meta label',
    re: /(?:^|\n|\s)(?:Wait[,\u2014\u2013\- ]+(?:I (?:need|should|must|made)|that is not|correcting myself|correction\b)|(?:Corrected|Proper|Actual) (?:translation|output|version)\s*:|Correction\s*:|IMPORTANT:\s*the text to translate)|(?:^|\n)\s*Note\s*:\s*(?:The (?:original|source|rules|system|translation|English|bold|image)|I(?:'ve| have)? |Per the |the (?:sentence|translation|input|text)|"|\*\*)/i,
  },
  // Translation preambles and labels (English and target languages)
  {
    label: 'self-correction or meta label',
    re: /(?:^|\n|\s)Here is the (?:corrected |proper |actual |requested |full )?(?:\w+ )?translation\s*[:.]|(?:^|\n)\s*(?:Translation|Corrected translation|Übersetzung|Traduction|Traducción|Tradução|Traduzione|Vertaling|Tłumaczenie|Bản dịch|Çeviri|Terjemahan|翻译|译文|翻訳|訳文|번역)\s*[:：]\s*\n|(?:Hier\s+ist\s+die\s+(?:korrigierte\s+)?Übersetzung|Korrigierte\s+Übersetzung|Aquí\s+está\s+la\s+traducción|Traducción\s+corregida|Voici\s+la\s+traduction|Traduction\s+corrigée|Ecco\s+la\s+traduzione|Traduzione\s+corretta|Aqui\s+está\s+a\s+tradução|Tradução\s+corrigida|Hier\s+is\s+de\s+vertaling|Gecorrigeerde\s+vertaling|Przetłumaczony\s+tekst|Poprawione\s+tłumaczenie|Oto\s+tłumaczenie|Bản\s+dịch\s+đã\s+sửa|Dưới\s+đây\s+là\s+bản\s+dịch|Türkçe\s+çeviri|Düzeltilmiş\s+çeviri|Çevirisi|Terjemahan\s+yang\s+diperbaiki|Berikut\s+terjemahannya|수정된\s*번역)\s*:|(?:修正后的翻译|更正后的翻译|翻译如下|以下是翻译)[：:]|の日本語訳\s*[:：]|次の(?:文章|内容)を日本語に翻訳|修正(?:された|後の)翻訳|다음\s*문장을\s*한국어로\s*번역하면/i,
    sourceAllow: SOURCE_PREAMBLE_RE,
  },
  // German (de) requests for text and refusals
  {
    label: 'German model reply',
    re: /bitte\s+(?:fügen|senden|teilen|geben|kopieren|stellen)\s+Sie[^.\n]{0,60}(?:Markdown|MDX|übersetz|ins\s+Deutsche)/i,
    sourceAllow: sourceMentionsTranslationInput,
  },
  {
    label: 'German model reply',
    re: /(?:kein(?:en)?\s+(?:Text|Inhalt|Dokumentationsinhalt)[^.\n]{0,40}übersetz|Ich\s+(?:kann\s+das\s+leider\s+nicht\s+übersetzen|kann\s+diesen\s+Satz\s+gerne[^.\n]{0,30}übersetz|muss\s+hier\s+ein\s+Problem\s+ansprechen|korrigiere\s+mich|sehe,\s+dass\s+der\s+Inhalt,\s+den\s+Sie\s+übersetzen)|Hinweis:\s*Eine\s+wörtlichere)/i,
    sourceAllow: SOURCE_REFUSAL_RE,
  },
  // Spanish (es) requests for text and refusals
  {
    label: 'Spanish model reply',
    re: /(?:(?:por\s+favor,?\s+)?(?:pega|pegue|envía|envíe|proporciona|proporcione|comparte|comparta)\s+(?:el\s+)?(?:texto|contenido|bloque|documento)[^.\n]{0,60}(?:traduc|español|Markdown|MDX)|el\s+texto\s+que\s+(?:querías|deseas|quieres)\s+traducir)/i,
    sourceAllow: sourceMentionsTranslationInput,
  },
  {
    label: 'Spanish model reply',
    re: /(?:no\s+(?:hay|veo|incluye|contiene)\s+(?:ningún\s+)?texto\s+(?:para|a)\s+traducir|se\s+han\s+eliminado\s+las\s+instrucciones\s+de\s+la\s+solicitud)/i,
    sourceAllow: SOURCE_REFUSAL_RE,
  },
  // French (fr) requests for text and refusals
  {
    label: 'French model reply',
    re: /(?:pourriez-vous|veuillez|merci\s+de)\s+(?:coller|fournir|envoyer|partager)[^.\n]{0,60}(?:traduire|français|Markdown|MDX)/i,
    sourceAllow: sourceMentionsTranslationInput,
  },
  {
    label: 'French model reply',
    re: /(?:je\s+n'ai\s+(?:reçu\s+que|pas\s+reçu)\s+(?:le\s+contenu|le\s+texte|l'intitulé)[^.\n]{0,40}(?:traduire|Markdown|MDX)|je\s+ne\s+dispose\s+pas\s+du\s+texte[^.\n]{0,30}traduire|vous\s+n'avez\s+pas\s+(?:encore\s+)?fourni\s+le\s+texte[^.\n]{0,30}traduire|votre\s+message\s+ne\s+contient\s+que[^.\n]{0,40}(?:l'instruction|le\s+titre|le\s+mot|l'en-tête|traduire)|aucun\s+contenu[^.\n]{0,25}à\s+traduire)/i,
    sourceAllow: SOURCE_REFUSAL_RE,
  },
  // Italian (it) requests for text and refusals
  {
    label: 'Italian model reply',
    re: /(?:incolla|invia|inviami|fornisci|condividi)\s+(?:il\s+testo|la\s+stringa|il\s+contenuto|il\s+blocco)[^.\n]{0,60}(?:tradurr|italiano|Markdown|MDX)/i,
    sourceAllow: sourceMentionsTranslationInput,
  },
  {
    label: 'Italian model reply',
    re: /(?:il\s+testo\s+da\s+tradurre\s+non\s+è\s+stato|non\s+(?:c'è|vedo)\s+(?:alcun\s+)?testo\s+da\s+tradurre|il\s+tuo\s+messaggio\s+contiene\s+solo[^.\n]{0,40}(?:l'istruzione|il\s+titolo|la\s+parola|l'intestazione|tradurre)|Per\s+tradurre\s+questo\s+testo\s+in\s+italiano|Nota:\s*le\s+etichette\s+dell'interfaccia[^.\n]{0,50}(?:non\s+tradott|in\s+inglese|regol))/i,
    sourceAllow: SOURCE_REFUSAL_RE,
  },
  // Portuguese (pt-BR) requests for text and refusals
  {
    label: 'Portuguese model reply',
    re: /(?:por\s+favor,?\s+)?(?:cole|envie|forneça|compartilhe)\s+(?:o\s+)?(?:texto|conteúdo|bloco|documento)[^.\n]{0,60}(?:traduz|português|Markdown|MDX)/i,
    sourceAllow: sourceMentionsTranslationInput,
  },
  {
    label: 'Portuguese model reply',
    re: /(?:você\s+(?:forneceu|enviou)\s+apenas\s+(?:a\s+palavra|o\s+título|a\s+instrução|o\s+cabeçalho)[^.\n]{0,50}(?:traduz|português|Markdown|MDX)|você\s+não\s+enviou\s+o\s+conteúdo[^.\n]{0,30}(?:traduz|traduç|Markdown|MDX)|não\s+foi\s+fornecido\s+o\s+texto[^.\n]{0,30}(?:traduz|traduç)|não\s+(?:há|vejo)\s+texto\s+(?:para|a)\s+traduzir|No\s+Português\s*\(Brasil\),)/i,
    sourceAllow: SOURCE_REFUSAL_RE,
  },
  // Dutch (nl) requests for text and refusals
  {
    label: 'Dutch model reply',
    re: /(?:plak|stuur|deel|geef)[^.\n]{0,40}(?:tekst|inhoud|titel|label|blok|document)[^.\n]{0,60}(?:vertalen|Nederlands|Dutch|Markdown|MDX)/i,
    sourceAllow: sourceMentionsTranslationInput,
  },
  {
    label: 'Dutch model reply',
    re: /(?:het\s+is\s+niet\s+duidelijk\s+welk[^.\n]{0,40}(?:tekst|inhoud|blok|fragment|document)[^.\n]{0,30}vertalen|het\s+bericht\s+bevat\s+geen\s+tekst[^.\n]{0,30}(?:om\s+te\s+vertalen|voor\s+vertaling)|je\s+hebt\s+(?:de\s+tekst[^.\n]{0,30}vertalen[^.\n]{0,20}nog\s+niet|nog\s+geen\s+tekst[^.\n]{0,20}vertalen)|het\s+originele\s+Engelse\s+bericht\s+is\s+ontbrekend|ik\s+zie\s+geen\s+Markdown|geen\s+tekst\s+om\s+te\s+vertalen)/i,
    sourceAllow: SOURCE_REFUSAL_RE,
  },
  // Polish (pl) requests for text and refusals
  {
    label: 'Polish model reply',
    re: /(?:proszę\s+(?:wkleić|podać|przesłać|wysłać|udostępnić|o\s+podanie)|wklej\s+(?:tekst|go))[^.\n]{0,60}(?:przetłumacz|polski|Markdown|MDX)/i,
    sourceAllow: sourceMentionsTranslationInput,
  },
  {
    label: 'Polish model reply',
    re: /(?:podane\s+zdanie\s+nie\s+zawiera[^.\n]{0,40}(?:tekstu|treści)[^.\n]{0,30}przetłumaczen|brak\s+tekstu\s+do\s+przetłumaczenia|w\s+Twojej\s+wiadomości\s+znajduje\s+się\s+jedynie[^.\n]{0,40}(?:instrukcj|nagłów|tytuł|słow|przetłumaczen))/i,
    sourceAllow: SOURCE_REFUSAL_RE,
  },
  // Vietnamese (vi) requests for text and refusals
  {
    label: 'Vietnamese model reply',
    re: /(?:vui\s+lòng|hãy)\s+(?:dán|gửi|cung\s+cấp|chia\s+sẻ)[^.\n]{0,60}(?:cần\s+dịch|để\s+dịch|muốn\s+dịch|dịch\s+sang|Tiếng\s+Việt|Markdown|MDX)/i,
    sourceAllow: sourceMentionsTranslationInput,
  },
  {
    label: 'Vietnamese model reply',
    re: /(?:bạn\s+chưa\s+cung\s+cấp\s+nội\s+dung[^.\n]{0,20}(?:cần|để)\s+dịch|không\s+(?:có|thấy)\s+(?:nội\s+dung|văn\s+bản)\s+(?:nào\s+)?(?:để|cần)\s+dịch|tin\s+nhắn\s+của\s+bạn\s+chỉ\s+(?:có|chứa)[^.\n]{0,40}(?:hướng\s+dẫn|tiêu\s+đề|từ|(?:cần|để)\s+dịch)|tôi\s+rất\s+sẵn\s+lòng\s+dịch|Lưu\s+ý:\s*Đoạn\s+văn\s+bản\s+bạn\s+cung\s+cấp[^.\n]{0,40}(?:dịch|chỉ|ngắn|không))/i,
    sourceAllow: SOURCE_REFUSAL_RE,
  },
  // Turkish (tr) requests for text and refusals
  {
    label: 'Turkish model reply',
    re: /(?:lütfen[^.\n]{0,40}(?:yapıştır|gönder|paylaş|sağla|ver)[^.\n]{0,40}(?:çevir|Türkçe|Markdown|MDX)|lütfen\s+çevir[^.\n]{0,40}(?:paylaş|gönder|yapıştır))/i,
    sourceAllow: sourceMentionsTranslationInput,
  },
  {
    label: 'Turkish model reply',
    re: /(?:bu\s+mesajda\s+çevrilecek|çevrilecek\s+(?:metin|içerik)\s+(?:yok|bulunmuyor|verilmedi)|mesajınız\s+(?:yalnızca|sadece)[^.\n]{0,40}(?:talimat|başlık|kelime|çevir)|ile\s+ilgili\s+doğrudan\s+çeviri\s*:|yalnızca\s+çeviri\s+veriyorum)/i,
    sourceAllow: SOURCE_REFUSAL_RE,
  },
  // Indonesian (id) requests for text and refusals
  {
    label: 'Indonesian model reply',
    re: /(?:silakan|mohon)\s+(?:tempel|tempelkan|kirim|kirimkan|bagikan|berikan)[^.\n]{0,60}(?:terjemah|Bahasa\s+Indonesia|Markdown|MDX)/i,
    sourceAllow: sourceMentionsTranslationInput,
  },
  {
    label: 'Indonesian model reply',
    re: /(?:anda\s+belum\s+menyertakan\s+teks[^.\n]{0,30}diterjemahkan|saya\s+tidak\s+(?:dapat|bisa)\s+(?:melihat|menemukan)\s+teks[^.\n]{0,30}diterjemahkan|saya\s+tidak\s+memiliki\s+teks\s+yang\s+(?:perlu|ingin)\s+diterjemahkan|saya\s+perlu\s+(?:contoh\s+)?teks[^.\n]{0,30}diterjemahkan|pesan\s+anda\s+hanya\s+berisi[^.\n]{0,40}(?:instruksi|judul|kata|diterjemahkan))/i,
    sourceAllow: SOURCE_REFUSAL_RE,
  },
  // Chinese (zh) requests for text and refusals
  {
    label: 'Chinese model reply',
    re: /请(?:粘贴|提供|发送|输入|附上)[^。\n]{0,25}(?:需要翻译|要翻译|待翻译|翻译成|简体中文|Markdown|MDX)/,
    sourceAllow: sourceMentionsTranslationInput,
  },
  {
    label: 'Chinese model reply',
    re: /(?:(?:没有|未)(?:提供|包含|附带|看到|收到)[^。\n]{0,20}(?:要|需|待)?翻译的?(?:文本|内容)|您的消息(?:只|仅)包含[^。\n]{0,25}(?:指令|提示|标题|翻译)|需要翻译的(?:文本|内容)(?:缺失|为空|未包含))/,
    sourceAllow: SOURCE_REFUSAL_RE,
  },
  // Japanese (ja) requests for text and refusals
  {
    label: 'Japanese model reply',
    re: /(?:(?:翻訳(?:したい|する|すべき)|訳したい)(?:テキスト|文章|内容|ドキュメント)を?(?:貼り付け|ペースト|入力|送信|提供|共有)|(?:Markdown|MDX)[^。\n]{0,20}(?:貼り付け|ペースト|入力|送信|提供)してください)/,
    sourceAllow: sourceMentionsTranslationInput,
  },
  {
    label: 'Japanese model reply',
    re: /(?:翻訳(?:する|すべき)(?:テキスト|内容)が(?:ありません|含まれていません|見当たりません|不足)|LibreChatのドキュメントを翻訳するにあたり)/,
    sourceAllow: SOURCE_REFUSAL_RE,
  },
  // Korean (ko) requests for text and refusals
  {
    label: 'Korean model reply',
    re: /(?:번역할|번역하실|번역하고자\s*하는)\s*(?:텍스트|내용|문서|문장)[^.\n]{0,20}(?:붙여넣|입력|보내|제공|공유)/,
    sourceAllow: sourceMentionsTranslationInput,
  },
  {
    label: 'Korean model reply',
    re: /(?:(?:번역할|번역하실|번역하고자\s*하는)\s*(?:텍스트|내용|문서|문장)[^.\n]{0,20}(?:없|포함되지)|번역할\s*문서\s*내용이\s*포함되어\s*있지\s*않습니다)/,
    sourceAllow: SOURCE_REFUSAL_RE,
  },
]

function sourceAllowsPattern(
  source: string,
  allow?: RegExp | ((source: string) => boolean),
): boolean {
  if (!allow) return false
  return typeof allow === 'function' ? allow(source) : allow.test(source)
}

function detectModelReply(source: string, output: string): string | undefined {
  for (const { label, re, sourceAllow } of MODEL_REPLY_PATTERNS) {
    if (re.test(output) && !re.test(source) && !sourceAllowsPattern(source, sourceAllow)) {
      return `looks like a model reply (${label})`
    }
  }
  return undefined
}

function checkReplyGuards(
  source: string,
  output: string,
  checkLengthAndEcho: boolean,
): { ok: boolean; error?: string } {
  const marker = checkLeakedMarker(source, output)
  if (marker) return { ok: false, error: marker }

  if (checkLengthAndEcho) {
    const outLen = output.trim().length
    const limit = maxOutputLength(source)
    if (outLen > limit) {
      return {
        ok: false,
        error: `output too long for source (${source.trim().length} -> ${outLen} chars, limit ${limit})`,
      }
    }
    if (hasSourceEcho(source, output)) {
      return { ok: false, error: 'output echoes the source text with extra commentary' }
    }
  }

  const reply = detectModelReply(source, output)
  if (reply) return { ok: false, error: reply }

  return { ok: true }
}

function escapeRegExp(s: string): string {
  return s.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const NAME_TO_FAMILY = new Map<string, string>()
const FAMILY_PARENT = new Map<string, string>()
const subfamiliesByParent = new Map<string, string[]>()
for (const { family, names, parentFamily } of VERSIONED_PRODUCT_FAMILIES) {
  for (const name of names) {
    NAME_TO_FAMILY.set(name.toLowerCase(), family)
  }
  if (parentFamily) {
    FAMILY_PARENT.set(family, parentFamily)
    let list = subfamiliesByParent.get(parentFamily)
    if (!list) {
      list = []
      subfamiliesByParent.set(parentFamily, list)
    }
    for (const name of names) list.push(name.toLowerCase())
  }
}

const FAMILY_ALT = [...NAME_TO_FAMILY.keys()]
  .sort((a, b) => b.length - a.length)
  .map(escapeRegExp)
  .join('|')

const PARENT_FAMILY_ALT = [...NAME_TO_FAMILY.entries()]
  .filter(([, fam]) => subfamiliesByParent.has(fam))
  .map(([name]) => name)
  .sort((a, b) => b.length - a.length)
  .map(escapeRegExp)
  .join('|')

// Matches a trailing subfamily name after a parent-brand version (e.g.
// `Claude 3.5 Haiku`, `claude-3-5-sonnet`, `Claude 3.5 and 3.7 Sonnet`) so it
// normalizes to the same specific family as `Claude Haiku 3.5`.
const SUBFAMILY_AFTER_RE = new Map<string, RegExp>()
for (const [parent, names] of subfamiliesByParent) {
  const alt = names
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join('|')
  SUBFAMILY_AFTER_RE.set(
    parent,
    new RegExp(
      `^[ \\t-]+(${alt})(?:[ \\t]*[\\/／・][ \\t]*(${alt}))?(?![A-Za-z0-9_]|[ \\t-]*[vrk]?\\d)`,
      'i',
    ),
  )
}

const PRERELEASE_LABEL = '(?:rc|alpha|beta|preview)'
const PRERELEASE_SUFFIX = `-(?:${PRERELEASE_LABEL})(?:[.-]?\\d+[a-z0-9]*)?(?![A-Za-z0-9])`
const PRERELEASE = `(?:${PRERELEASE_SUFFIX})?`
const VERSION_END = `(?![\\dA-Za-z]|\\.\\d|,\\d|-${PRERELEASE_LABEL}(?![A-Za-z]))`

// Bare 3-part semver (e.g. `8.0.2`, `3.2.4`, `0.4.0`, `2.24.4`, `24.24.0`).
// Restricting minor/patch to 1-2 digits without leading zeros avoids matching
// European thousands-grouped millions (`1.048.576`, `16.777.216`), dates
// (`01.01.1979`), and IPv4 addresses (`127.0.0.1`, blocked by lookaround).
const BARE_SEMVER = `(?:0|[1-9]\\d?)\\.(?:0|[1-9]\\d?)\\.(?:0|[1-9]\\d?)${PRERELEASE}`

// Explicit localized "version" connector phrases that bind a product family to
// its version (e.g. "Node.js version 24", "MongoDB ab Version 5.0", "Docker
// Compose w wersji v2.15.0", "Node.js のバージョン 24") or introduce a standalone
// dotted release ("version 4.6", "versions 4.6 and 4.7", "version 3.6.9").
const VERSION_CONNECTOR =
  '(?:(?:ab[ \\t]+)?version(?:en|es|i|s)?|w[ \\t]+wersj(?:i|ach)|versi[oó]n(?:es)?|vers(?:[aã]o|[oõ]es)|versies?|phi[eê]n[ \\t]+b[aả]n|versi|s[uü]r[uü]m(?:ler(?:i|ü)?|[uü])?|版本|バージョン|버전)'

const PRODUCT_SEP = `(?:[ \\t]+(?:の[ \\t]*)?${VERSION_CONNECTOR}[ \\t]+|[ \\t]*(?:の)?(?:版本|バージョン|버전)[ \\t]*|[ \\t]*-[ \\t]*|[ \\t]+|)`

const PRODUCT_VERSION = `[vrk]?\\d+(?:\\.\\d+)*(?:${PRERELEASE_SUFFIX}|o)?`

// Coordinated version list conjunctions shared by post-product and pre-product
// version lists (e.g. "Opus 4.6 and 4.7", "使用 20 和 22 版本的 Node.js").
const LIST_CONJUNCTION =
  '(?:and|or|und|oder|sowie|et|ou|y|e|o|u|en|of|i|lub|oraz|albo|và|hoặc|hay|dan|atau|ve|veya|ya[ \\t]+da)'
const CJK_LIST_CONJUNCTION =
  '(?:以及|或者|或是|还是|還是|抑或|和|与|與|及|或|および|または|もしくは|あるいは|ならびに|や|と|그리고|또는|혹은|이나|및|와|과)'

// Optional comparator words and particles when a language places the version
// (or a coordinated version list) before the product name (e.g. "24 版本的
// Node.js", "20 和 22 版本的 Node.js", "5.0 及以上版本的 MongoDB", "24 버전의
// Node.js", "Versionen 20 und 22 von Node.js", "versions 20 et 22 de Node.js").
const POST_VERSION_MOD =
  '(?:[ \\t]*(?:及以上|以上|以下|之前|以前|之后|以後|以降|이상|이하|이전|이후|ve[ \\t]+üzeri|öncesi|sonrası))?'
const POST_VERSION_WORD =
  '(?:版本(?:的)?|バージョン(?:の)?|버전(?:의)?|sürüm(?:ler(?:i(?:nin|ndeki)?|lü)?|ü(?:nün|ndeki)?|lü)?)'
const PRE_PRODUCT_PREP =
  '(?:[ \\t]+(?:of|de|du|des|di|da|do|von|van|của|dari)[ \\t]+|[ \\t]*の[ \\t]*)'
const PRE_PRODUCT_VERSION_ITEM = `(?:[vrk]?\\d+\\.\\d+(?:\\.\\d+)*(?:${PRERELEASE_SUFFIX}|o)?|v\\d+${PRERELEASE}|[rk]?\\d{1,2}(?:${PRERELEASE_SUFFIX}|o)?)`
const PRE_VERSION_SEP =
  `(?:[ \\t]*[\\/／・][ \\t]*` +
  `|(?:[ \\t]*(?:,[ \\t]+|[、，][ \\t]*)|[ \\t]+)${LIST_CONJUNCTION}[ \\t]+` +
  `|[ \\t]*(?:,[ \\t]+|[、，][ \\t]*)?${CJK_LIST_CONJUNCTION}[ \\t]*` +
  `|[ \\t]*(?:,[ \\t]+|[、，][ \\t]*))`
const PRE_PRODUCT_VERSION_LIST = `${PRE_PRODUCT_VERSION_ITEM}(?:${PRE_VERSION_SEP}${PRE_PRODUCT_VERSION_ITEM}){0,6}`

// Conjunction-joined product families immediately preceding an explicit
// version-connector match (e.g. `Sonnet and Opus version 4.6`, `Sonnet, Opus,
// and Haiku version 4.6`) so shared-version wording reconciles with expanded
// lists (`Sonnet 4.6 and Opus 4.6`) without over-binding unrelated products
// (`Use Node.js and Python version 3.12.`).
const FAMILY_LIST_SEP =
  `(?:[ \\t]*[\\/／・][ \\t]*` +
  `|(?:[ \\t]*(?:,[ \\t]+|[、，][ \\t]*)|[ \\t]+)${LIST_CONJUNCTION}[ \\t]+` +
  `|[ \\t]*(?:,[ \\t]+|[、，][ \\t]*)?${CJK_LIST_CONJUNCTION}[ \\t]*` +
  `|[ \\t]*(?:,[ \\t]+|[、，][ \\t]*))`
const PARENT_PREFIX = PARENT_FAMILY_ALT ? `(?:(?:${PARENT_FAMILY_ALT})[ \\t]+)?` : ''
const INLINE_CODE_FAMILY_RE = new RegExp(`^${PARENT_PREFIX}(?:${FAMILY_ALT})$`, 'i')
const LEADING_COORDINATED_FAMILIES_RE = new RegExp(
  `(?<![A-Za-z0-9_])((?:${PARENT_PREFIX}(?:${FAMILY_ALT})${FAMILY_LIST_SEP}){1,4}${PARENT_PREFIX})$`,
  'i',
)
const VERSION_CONNECTOR_RE = new RegExp(VERSION_CONNECTOR, 'i')
const ALL_FAMILIES_RE = new RegExp(`(?<![A-Za-z0-9_])(${FAMILY_ALT})(?![A-Za-z0-9_])`, 'gi')
const RIGHT_VERSION_LINK_RE =
  /(?<![A-Za-z0-9_])(?:for|of|de|du|des|di|da|do|von|van|của|dari|version(?:en|es|i|s)?|wersj(?:i|ach)|versi[oó]n(?:es)?|vers(?:[aã]o|[oõ]es)|versione|versies?|versi|s[uü]r[uü]m)|(?:の|的|의|版本|バージョン|버전|以降|以前|以上|以下|之前|之后|이상|이하|이후|이전)/iu

// Single-pass matcher so product-qualified versions (e.g. "Docker Compose v2.15.0",
// "Node.js version 24", "MongoDB ab Version 5.0", "20 和 22 版本的 Node.js",
// "versions 20 and 22 of Node.js") are consumed once under their product family
// instead of also emitting a duplicate standalone release tag.
const PRODUCT_OR_RELEASE_RE = new RegExp(
  // Branch 1: `<family>(/<family>)? <sep> <version>`
  `(?<![A-Za-z0-9_])(${FAMILY_ALT})(?:[ \\t]*[\\/／・][ \\t]*(${FAMILY_ALT}))?(${PRODUCT_SEP})(${PRODUCT_VERSION})${VERSION_END}` +
    // Branch 2: pre-product `<version-list> <post-version-word> <family>` (CJK/Turkish)
    `|(?<![\\d.A-Za-z_])(${PRE_PRODUCT_VERSION_LIST})${POST_VERSION_MOD}[ \\t]*${POST_VERSION_WORD}[ \\t]*(${FAMILY_ALT})(?![A-Za-z0-9_]|[ \\t-]*[vrk]?\\d)` +
    // Branch 3: pre-product `<version-connector> <version-list> <prep> <family>`
    `|(?<![A-Za-z0-9_])(?:${VERSION_CONNECTOR})[ \\t]*(${PRE_PRODUCT_VERSION_LIST})${PRE_PRODUCT_PREP}(${FAMILY_ALT})(?![A-Za-z0-9_]|[ \\t-]*[vrk]?\\d)` +
    // Branch 4: standalone `vX.Y(.Z)(-rcN)` release tag (e.g. LibreChat v0.9.0)
    `|(?<![A-Za-z0-9_])v(\\d+\\.\\d+(?:\\.\\d+)?${PRERELEASE})${VERSION_END}` +
    // Branch 5: bare 3-part semver (e.g. "DocumentDB versions before 8.0.2", "SDK 4.2.4")
    `|(?<![\\d.A-Za-z_])(${BARE_SEMVER})${VERSION_END}` +
    // Branch 6: explicit localized version phrase with a dotted release ("version 4.6")
    `|(?<![A-Za-z0-9_])(?:${VERSION_CONNECTOR})[ \\t]*v?(\\d+\\.\\d+(?:\\.\\d+)?${PRERELEASE})${VERSION_END}`,
  'gi',
)

const PRE_VERSION_ITEM_RE = new RegExp(
  `(?<![A-Za-z0-9_.])${PRE_PRODUCT_VERSION_ITEM}${VERSION_END}`,
  'gi',
)

// Hyphenated minor version on bare model IDs (e.g. `claude-sonnet-4-6`,
// `claude-haiku-4-5-20251001`) while ignoring 3+-digit dates (`-1106`, `-20251001`)
// and parameter-count suffixes (`-8B`).
const HYPHEN_MINOR_RE = new RegExp(`^-(\\d{1,2}(?:${PRERELEASE_SUFFIX})?)${VERSION_END}`, 'i')

// Measurement, size, or time units right after a plain integer mark a quantity
// rather than a version (e.g. "MongoDB 16 MB limit", "MongoDB 16 MB制限",
// "TTL MongoDB 90 ngày"). ASCII units use `(?![\p{Script=Latin}\d])` so CJK
// characters immediately following an ASCII unit (like `16 MB制限`) still match
// while accented Latin words (like Polish `Gemini 4 można`) do not. Single-char
// CJK/Korean units require a unit-compatible context so grammatical suffixes
// (such as Korean copula `GPT-5일 경우` / `GPT-5일 때`) and compound nouns
// (such as Japanese `GPT-5日本語` / `GPT-5分野`) never discard model versions.
const QUANTITY_UNIT_RE =
  /^(?:[ \t-]+)(?:(?:k|ki|m|mi|g|gi|t|ti)b|bytes?|octets?|bits?|ms|secs?|seconds?|mins?|minutes?|hrs?|hours?|days?|weeks?|months?|years?|px|pixels?)(?![\p{Script=Latin}\d])|^(?:[ \t-]+)(?:ngày|hari(?:nya)?|tagen?|stunden?|minuten?|sekunden?|jours?|heures?|días?|dias?|horas?|giorni?|ore|dagen?|uur|dni|godzin|gün|saat)(?![\p{L}\d])|^[ \t]*(?:%|小时|時間|시간|分钟|分間|日間|天(?:(?![\p{Script=Han}])|[后後前以内的之間间期数數过過保到])|日(?:(?![\p{Script=Han}])|[間後前以内目分超未])|分(?:(?![\p{Script=Han}])|[钟鐘間间後后前以内])|秒(?:(?![\p{Script=Han}])|[間间後后前以内的])|일(?:(?:간|마다|부터|까지|씩|짜리|째|의|을|에|로|은|도|만|이|인)|과(?![\p{Script=Hangul}])|(?=$|[\r\n.,;:!?)\]}"'»」』）)】》、。，；：！？/])|[ \t]+(?:TTL(?![\p{Script=Latin}\d])|동안|이내|이하|미만|초과|이후|이전|만에|정도|가량|보관|유지|만료|(?:후|뒤|전|내|간|이상)(?:(?![\p{Script=Hangul}])|에|의|부터|까지|으로|은|는|이|가|을|를|도|만))))/iu

// Case-sensitive quantity units whose lowercase spellings collide with ordinary
// words (French `Mo`/`Go`/`Ko`/`To`, byte `B`, German singular `Tag`).
const QUANTITY_UNIT_CASE_RE = /^(?:[ \t-]+)(?:[KMGT]o|B|Tag)(?![\p{Script=Latin}\d])/u

// Coordinated version list continuation after a product+version match, so compact
// lists ("Opus 4.6 and 4.7", "Gemini 3.6/3.7/3.8", "Fable/Mythos 5 or 5.1") match
// translations that write the family out ("Opus 4.6 und Opus 4.7") and vice versa.
const LIST_CONTINUATION_RE = new RegExp(
  `^(?:` +
    `[ \\t]*[\\/／・][ \\t]*(${PRODUCT_VERSION})` +
    `|(?:[ \\t]*(?:,[ \\t]+|[、，][ \\t]*)|[ \\t]+)${LIST_CONJUNCTION}[ \\t]+(${PRODUCT_VERSION})` +
    `|[ \\t]*(?:,[ \\t]+|[、，][ \\t]*)?${CJK_LIST_CONJUNCTION}[ \\t]*(${PRODUCT_VERSION})` +
    `|[ \\t]*(?:,[ \\t]+|[、，][ \\t]*)([vrk]?\\d+\\.\\d+(?:\\.\\d+)*(?:${PRERELEASE_SUFFIX}|o)?|v\\d+${PRERELEASE})` +
    `|[ \\t]*(?:,[ \\t]+|[、，][ \\t]*)(\\d{1,2}(?:${PRERELEASE_SUFFIX}|o)?)` +
    `)${VERSION_END}`,
  'i',
)

// Dotted-only continuation for standalone version phrases ("versions 4.6 and 4.7").
const DOTTED_RELEASE = `v?\\d+\\.\\d+(?:\\.\\d+)?${PRERELEASE}`
const STANDALONE_DOTTED_CONTINUATION_RE = new RegExp(
  `^(?:` +
    `[ \\t]*[\\/／・][ \\t]*(${DOTTED_RELEASE})` +
    `|(?:[ \\t]*(?:,[ \\t]+|[、，][ \\t]*)|[ \\t]+)${LIST_CONJUNCTION}[ \\t]+(${DOTTED_RELEASE})` +
    `|[ \\t]*(?:,[ \\t]+|[、，][ \\t]*)?${CJK_LIST_CONJUNCTION}[ \\t]*(${DOTTED_RELEASE})` +
    `|[ \\t]*(?:,[ \\t]+|[、，][ \\t]*)(${DOTTED_RELEASE})` +
    `)${VERSION_END}`,
  'i',
)

// Trailing context that confirms a bare integer after a conjunction (`and 5`,
// `und 22`, `和 5`) is another version in a list rather than a coordinated
// count modifying a following noun (e.g. `Use GPT-5 and 2 other models.`,
// `Verwende GPT-5 und 2 weitere Modelle.`, `使用 GPT-5 和 2 个其他模型`).
const BARE_INT_LIST_AFTER_RE =
  /^[+＋]?(?:$|[\r\n.,;:!?)\]}"'\u2019»」』）)】》、。，；：！？/(（]|[ \t]+(?:[.,;:!?)\]}"'\u2019»」』）)】》、。，；：！？/(（]|(?:and|or|for|in|on|with|without|to|from|at|by|via|through|as|than|if|when|while|before|after|since|until|above|below|under|over|only|also|still|not|are|is|was|were|be|will|would|can|could|may|might|must|should|do|does|did|have|has|had|supports?|requires?|uses?|works?|runs?|offers?|includes?|provides?|remains?|refuses?|rejects?|handles?|versions?|releases?|builds?|runtimes?|editions?|series|branches?|generations?|variants?|tiers?|lineups?|und|oder|sowie|für|auf|mit|ab|vor|nach|als|bei|über|unter|nur|nicht|sind|ist|werden|können|unterstützen|versionen?|ausgaben?|generationen?|varianten?|laufzeiten?|serien?|et|ou|pour|dans|sur|avec|de|à|par|avant|après|ne|sont|est|peuvent|éditions?|générations?|séries?|y|o|u|para|en|con|por|antes|después|no|son|es|están|pueden|versi[oó]n(?:es)?|lanzamientos?|ediciones?|generaciones?|e|per|su|da|di|prima|dopo|non|sono|è|version[ei]|rilasci?|edizioni?|generazioni?|varianti?|serie|em|com|depois|não|são|é|vers(?:ão|ões)|lançamentos?|edições?|gerações?|of|voor|op|met|van|bij|niet|zijn|kunnen|versies?|uitgaven?|generaties?|i|lub|oraz|albo|dla|w|na|z|do|od|przed|po|nie|są|jest|wersj[aeięy]|wydani[ae]|generacj[aei]|wariant(?:y|ów)?|seri[aei]|và|hoặc|hay|cho|trong|với|trước|sau|không|được|là|có|phiên|bản|dan|atau|untuk|pada|dengan|sebelum|setelah|tidak|adalah|dapat|tersedia|versi|rilis|edisi|generasi|varian|seri|ve|veya|için|ile|öncesi|sonrası|üzerinde|tarafından|kullanılabilir|desteklenir|sürümleri?|sürüm|versiyonları?|versiyon|nesil|serisi?|lts|flash|pro|mini|nano|turbo|ultra|lite|max|thinking|instant|fast|preview)(?![\p{Script=Latin}\d]))|[ \t]*(?:は|が|を|に|で|の|と|も|へ|から|まで|より|以降|以前|バージョン|リリース|世代|(?:은|는|이|가|을|를|의|에|로|도|만|와|과|일|에서|에게|으로|까지|부터|에는|에도|로는|이상|이하|이후|이전)(?![\p{Script=Hangul}])|버전|릴리스|세대|的|在|可|是|均|都|支持|需要|适用|兼容|以上|以下|之前|之后|版本|发行版|系列|版))/iu

const BLOCKQUOTE_PREFIX_RE = /^([ \t]*(?:>[ \t]*)+)(.*)$/
const ATX_HEADING_RE = /^#{1,6}(?:[ \t]|$)/
const THEMATIC_BREAK_RE = /^(?:(?:[-*_][ \t]*){3,}|=+|-+)$/
const PURE_TAG_LINE_RE = /^<\/?[A-Za-z][^>]*>$/
const UNORDERED_LIST_RE = /^[-*+][ \t]+/
const ORDERED_LIST_RE = /^(\d+)[.)][ \t]+\S/

/**
 * Collapse Markdown soft line breaks within the same prose run into single
 * spaces so wrapped pairs (`Use Node.js\n24.`, `> Use Node.js\n> 24.`) match
 * unwrapped prose without merging separate headings, list items, table rows,
 * thematic breaks, or JSX block tags.
 */
function normalizeSoftLineBreaks(text: string): string {
  const lines = text.split('\n')
  const out: string[] = []
  let canContinue = false
  let prevQuoteDepth = 0
  let prevHasPipe = false
  let inListItem = false
  let listIndent = 0

  for (const raw of lines) {
    const qm = BLOCKQUOTE_PREFIX_RE.exec(raw)
    const quoteDepth = qm ? (qm[1].match(/>/g)?.length ?? 0) : 0
    const body = qm ? qm[2] : raw
    const indent = body.length - body.trimStart().length
    const trimmed = body.trim()

    const isBlank = trimmed.length === 0
    const isHeading = ATX_HEADING_RE.test(trimmed)
    const isBreak = THEMATIC_BREAK_RE.test(trimmed)
    const isPureTag = PURE_TAG_LINE_RE.test(trimmed)
    const isLeadingPipe = trimmed.startsWith('|')
    const hasPipe = trimmed.includes('|')
    const isUnorderedList = UNORDERED_LIST_RE.test(trimmed)
    const orderedMatch = ORDERED_LIST_RE.exec(trimmed)
    const isOrderedInterrupt =
      orderedMatch !== null && (orderedMatch[1] === '1' || (inListItem && indent <= listIndent))

    const startsNewBlock =
      isBlank ||
      isHeading ||
      isBreak ||
      isPureTag ||
      isLeadingPipe ||
      (prevHasPipe && hasPipe) ||
      isUnorderedList ||
      isOrderedInterrupt

    if (canContinue && !startsNewBlock && quoteDepth === prevQuoteDepth) {
      out[out.length - 1] = `${out[out.length - 1].trimEnd()} ${trimmed}`
      prevHasPipe ||= hasPipe
      continue
    }

    out.push(raw)
    prevQuoteDepth = quoteDepth
    prevHasPipe = hasPipe
    canContinue = !isBlank && !isHeading && !isBreak && !isPureTag && !isLeadingPipe
    if (isUnorderedList || orderedMatch !== null) {
      inListItem = true
      listIndent = indent
    } else {
      inListItem = false
      listIndent = 0
    }
  }

  return out.join('\n')
}

function stripNonProseForVersions(text: string): string {
  const withoutNonProse = stripFencedBlocks(text.replaceAll('\r\n', '\n'))
    // Inline code is already validated byte-for-byte by `collectInlineCode`,
    // except a bare code-formatted product name (`Use \`Node.js\` 24.`) whose
    // prose version sits outside the backticks and still needs family context.
    .replaceAll(/`([^`\n]+)`/g, (_, inner: string) =>
      INLINE_CODE_FAMILY_RE.test(inner.trim()) ? inner.trim() : ' ',
    )
    // Pinned Fumadocs heading anchors (`[#gpt-56-...]`, `[#gemini-4-output-limits]`)
    // are slugs added to translated headings, not prose product names.
    .replaceAll(/\[#[^\]]+\]/g, ' ')
    .replaceAll(/\b(?:src|href)\s*=\s*(["'])[\s\S]*?\1/gi, ' ')
    .replaceAll(/^\s*\[[^\]]+\]:\s*\S+/gm, '')
  return (
    normalizeSoftLineBreaks(withoutNonProse)
      // Flatten Markdown links/images (`[Node.js](https://nodejs.org) 22.21+` ->
      // `Node.js 22.21+`) so destinations are dropped (already checked by
      // `collectUrls`) without leaving delimiters between a product name and version.
      .replaceAll(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
      .replaceAll(/\bhttps?:\/\/[^\s<>()[\]"'`]+/gi, ' ')
      // Flatten emphasis delimiters (`**Node.js** 24` -> `Node.js 24`) while
      // leaving interior underscores inside identifiers untouched.
      .replaceAll(/\*+/g, '')
      .replaceAll(
        /(?<=^|[\s([{"'«「『（【])_+|_+(?=$|[\s.,;:!?)\]}"'»」』）】、。，；：！？])/g,
        '',
      )
      // Normalize non-breaking/thin/ideographic spaces, Unicode hyphens, and fullwidth digits.
      .replaceAll(/[\u00a0\u202f\u2007\u2009\u3000]/g, ' ')
      .replaceAll(/[\u2010\u2011\u2012\u2013\u2212\uff0d]/g, '-')
      .replaceAll(/[\uff10-\uff19]/g, (ch) => String(ch.charCodeAt(0) - 0xff10))
      .replaceAll(/(?<=\d)\uff0e(?=\d)/g, '.')
  )
}

function normalizeVersionToken(raw: string): string {
  const lower = raw.toLowerCase()
  return lower.startsWith('v') ? lower.slice(1) : lower
}

// Additional nouns that mark a quantity in coordinated continuations
// (`Use GPT-5 and 2.5 tokens.`) without discarding attributive model phrases
// (`GPT-5 tokens are cheaper.`, `Sonnet 5 tokens`).
const LIST_ONLY_QUANTITY_UNIT_RE =
  /^(?:[ \t-]+)(?:tokens?|chars?|characters?)(?![\p{Script=Latin}\d])/iu

// European thousands-grouped integers (`2.000`, `128.000`, `1.048.576`).
const THOUSANDS_GROUPED_RE = /^\d{1,3}(?:\.\d{3})+$/

function isQuantityNumber(rawVer: string, after: string, inContinuation = false): boolean {
  if (!/^\d+(?:\.\d+)?$/.test(rawVer)) return false
  return (
    QUANTITY_UNIT_RE.test(after) ||
    QUANTITY_UNIT_CASE_RE.test(after) ||
    (inContinuation && LIST_ONLY_QUANTITY_UNIT_RE.test(after))
  )
}

function extractPreProductVersions(rawList: string): string[] {
  const out: string[] = []
  const re = new RegExp(PRE_VERSION_ITEM_RE.source, PRE_VERSION_ITEM_RE.flags)
  let vm: RegExpExecArray | null
  while ((vm = re.exec(rawList)) !== null) {
    out.push(normalizeVersionToken(vm[0]))
  }
  return out
}

function extractFamilyKeys(text: string): string[] {
  const out: string[] = []
  const re = new RegExp(ALL_FAMILIES_RE.source, ALL_FAMILIES_RE.flags)
  let fm: RegExpExecArray | null
  while ((fm = re.exec(text)) !== null) {
    const fam = NAME_TO_FAMILY.get(fm[1].toLowerCase())
    if (fam) out.push(fam)
  }
  return out
}

function isClauseBreakChar(text: string, idx: number): boolean {
  const ch = text[idx]
  if (
    ch === ';' ||
    ch === '!' ||
    ch === '?' ||
    ch === '\n' ||
    ch === '。' ||
    ch === '；' ||
    ch === '！' ||
    ch === '？'
  ) {
    return true
  }
  // A period ends a sentence only when followed by whitespace or end-of-string
  // (leaving `Node.js` and decimal numbers intact).
  return ch === '.' && (idx + 1 >= text.length || /\s/.test(text[idx + 1]))
}

function collectStandaloneFamilyMentions(
  remainder: string,
  consumed: Array<[number, number]>,
  vSpans: Array<{ ver: string; start: number; end: number }>,
): Map<string, Map<string, number>> {
  const mentions = new Map<string, Map<string, number>>()
  for (const { ver, start, end } of vSpans) {
    let leftBound = 0
    for (let i = start - 1; i >= 0; i--) {
      if (isClauseBreakChar(remainder, i)) {
        leftBound = i + 1
        break
      }
    }
    for (const [, ce] of consumed) {
      if (ce <= start && ce > leftBound) leftBound = ce
    }

    let rightBound = remainder.length
    for (let i = end; i < remainder.length; i++) {
      if (isClauseBreakChar(remainder, i)) {
        rightBound = i
        break
      }
    }
    for (const [cs] of consumed) {
      if (cs >= end && cs < rightBound) rightBound = cs
    }

    const associated = new Set<string>(extractFamilyKeys(remainder.slice(leftBound, start)))
    const rightSlice = remainder.slice(end, rightBound)
    const re = new RegExp(ALL_FAMILIES_RE.source, ALL_FAMILIES_RE.flags)
    let fm: RegExpExecArray | null
    while ((fm = re.exec(rightSlice)) !== null) {
      if (RIGHT_VERSION_LINK_RE.test(rightSlice.slice(0, fm.index))) {
        const fam = NAME_TO_FAMILY.get(fm[1].toLowerCase())
        if (fam) associated.add(fam)
      }
    }

    if (associated.size > 0) {
      let byFam = mentions.get(ver)
      if (!byFam) {
        byFam = new Map()
        mentions.set(ver, byFam)
      }
      for (const fam of associated) byFam.set(fam, (byFam.get(fam) ?? 0) + 1)
    }
  }
  return mentions
}

function matchSubfamiliesAfter(
  families: string[],
  rest: string,
): { families: string[]; length: number } | null {
  if (families.length !== 1) return null
  const subRe = SUBFAMILY_AFTER_RE.get(families[0])
  if (!subRe) return null
  const sub = subRe.exec(rest)
  if (!sub) return null
  const sub1 = NAME_TO_FAMILY.get(sub[1].toLowerCase())
  if (!sub1) return null
  const sub2 = sub[2] ? NAME_TO_FAMILY.get(sub[2].toLowerCase()) : undefined
  return { families: sub2 && sub2 !== sub1 ? [sub1, sub2] : [sub1], length: sub[0].length }
}

function extractProductVersionsFromCleaned(cleaned: string): {
  tokens: string[]
  remainder: string
  vMentions: Map<string, Map<string, number>>
  coordinatedPeers: Map<string, Map<string, number>>
} {
  const tokens: string[] = []
  const consumed: Array<[number, number]> = []
  const vSpans: Array<{ ver: string; start: number; end: number }> = []
  const coordinatedPeers = new Map<string, Map<string, number>>()
  const re = new RegExp(PRODUCT_OR_RELEASE_RE.source, PRODUCT_OR_RELEASE_RE.flags)
  let m: RegExpExecArray | null
  while ((m = re.exec(cleaned)) !== null) {
    const start = m.index
    if (m[1]) {
      const fam1 = NAME_TO_FAMILY.get(m[1].toLowerCase())
      if (!fam1) continue
      const fam2 = m[2] ? NAME_TO_FAMILY.get(m[2].toLowerCase()) : undefined
      let families = fam2 && fam2 !== fam1 ? [fam1, fam2] : [fam1]
      const sep = m[3]
      let rawVer = m[4]
      let cursor = re.lastIndex

      // Absorb a hyphenated minor version on bare hyphenated IDs like `sonnet-4-6`.
      if (sep === '-' && /^\d+$/.test(rawVer)) {
        const minor = HYPHEN_MINOR_RE.exec(cleaned.slice(cursor))
        if (minor) {
          rawVer = `${rawVer}.${minor[1]}`
          cursor += minor[0].length
          re.lastIndex = cursor
        }
      }

      const ver = normalizeVersionToken(rawVer)
      // Tightly hyphenated or concatenated model names (`GPT-5`, `GPT5`) are
      // explicit versions, not product-adjacent measurements (`MongoDB 16 MB`).
      const tightModelSep = sep.trim() === '-' || sep === ''
      if (
        !tightModelSep &&
        (THOUSANDS_GROUPED_RE.test(rawVer) || isQuantityNumber(rawVer, cleaned.slice(cursor)))
      ) {
        continue
      }

      // Rebind legacy parent+version+subfamily spellings (`Claude 3.5 Haiku`,
      // `claude-3-5-sonnet`) to the named subfamily so they normalize identically
      // to `Claude Haiku 3.5` and catch cross-subfamily swaps.
      const subBefore = matchSubfamiliesAfter(families, cleaned.slice(cursor))
      if (subBefore) {
        families = subBefore.families
        cursor += subBefore.length
        re.lastIndex = cursor
      }

      const versions = [ver]

      // Expand coordinated version lists (`Opus 4.6 and 4.7`, `Gemini 3.6/3.7/3.8`,
      // `Fable/Mythos 5 or 5.1`, `Node.js 20, 22, and 24`) under the same family.
      let inList = false
      while (cursor < cleaned.length) {
        const cont = LIST_CONTINUATION_RE.exec(cleaned.slice(cursor))
        if (!cont) break
        const nextEnd = cursor + cont[0].length
        // A bare comma-only integer (`MongoDB 8.0, 2 replicas`) is only part of a
        // version list when we are already in a list or another list item follows
        // (e.g. `Node.js 20, 22, and 24` or `Node.js 20, 22, 24`).
        if (cont[5] && !inList && !LIST_CONTINUATION_RE.test(cleaned.slice(nextEnd))) break
        const nextRaw = cont[1] ?? cont[2] ?? cont[3] ?? cont[4] ?? cont[5]
        const nextVer = normalizeVersionToken(nextRaw)
        const after = cleaned.slice(nextEnd)
        // Ignore bare 3+-digit integers (such as years), European thousands-grouped
        // numbers (`2.000`, `128.000`), or quantity-unit numbers (`2.5 hours`).
        if (
          /^\d{3,}$/.test(nextVer) ||
          THOUSANDS_GROUPED_RE.test(nextRaw) ||
          isQuantityNumber(nextRaw, after, true)
        ) {
          break
        }
        // A bare integer after a conjunction (`Use GPT-5 and 2 other models.`) is
        // often a coordinated count rather than a second version unless we are
        // already in a numeric list or the trailing context confirms a version.
        const isBareIntConjunction =
          !inList && (cont[2] !== undefined || cont[3] !== undefined) && /^\d+$/.test(nextVer)
        if (
          isBareIntConjunction &&
          !BARE_INT_LIST_AFTER_RE.test(after) &&
          !LIST_CONTINUATION_RE.test(after)
        ) {
          break
        }
        versions.push(nextVer)
        inList = true
        cursor = nextEnd
        re.lastIndex = cursor
      }

      // Also handle coordinated legacy lists (`Claude 3.5 and 3.7 Sonnet`).
      if (!subBefore) {
        const subAfter = matchSubfamiliesAfter(families, cleaned.slice(cursor))
        if (subAfter) {
          families = subAfter.families
          cursor += subAfter.length
          re.lastIndex = cursor
        }
      }

      // Record conjunction-joined preceding families when an explicit version
      // connector binds them (`Use Sonnet and Opus version 4.6.`) so shared-version
      // phrasing reconciles with `Use Sonnet 4.6 and Opus 4.6.` without inventing
      // a version on unrelated products (`Use Node.js and Python version 3.12.`).
      if (VERSION_CONNECTOR_RE.test(sep)) {
        const lead = LEADING_COORDINATED_FAMILIES_RE.exec(cleaned.slice(0, start))
        if (lead) {
          const famSet = new Set(families)
          const rawPeers = extractFamilyKeys(lead[1])
          const childParents = new Set<string>()
          for (const f of [...families, ...rawPeers]) {
            const p = FAMILY_PARENT.get(f)
            if (p) childParents.add(p)
          }
          for (const peer of new Set(rawPeers)) {
            if (famSet.has(peer) || childParents.has(peer)) continue
            for (const v of versions) addFamilyCount(coordinatedPeers, peer, v, 1)
          }
        }
      }

      for (const v of versions) {
        for (const fam of families) tokens.push(`${fam}:${v}`)
      }
      consumed.push([start, cursor])
      continue
    }

    const preVerList = m[5] ?? m[7]
    const preFamName = m[6] ?? m[8]
    if (preVerList && preFamName) {
      const fam = NAME_TO_FAMILY.get(preFamName.toLowerCase())
      if (fam) {
        let families = [fam]
        let cursor = re.lastIndex
        const subAfter = matchSubfamiliesAfter(families, cleaned.slice(cursor))
        if (subAfter) {
          families = subAfter.families
          cursor += subAfter.length
          re.lastIndex = cursor
        }
        for (const ver of extractPreProductVersions(preVerList)) {
          for (const f of families) tokens.push(`${f}:${ver}`)
        }
        consumed.push([start, cursor])
      }
      continue
    }

    const releaseVer = m[9] ?? m[10] ?? m[11]
    if (releaseVer) {
      let cursor = re.lastIndex
      const firstVer = normalizeVersionToken(releaseVer)
      tokens.push(`v:${firstVer}`)
      const spanVersions = [firstVer]
      // Expand coordinated dotted releases after explicit standalone version
      // phrases (`versions 4.6 and 4.7`) without swallowing decimal quantities.
      if (m[11]) {
        while (cursor < cleaned.length) {
          const cont = STANDALONE_DOTTED_CONTINUATION_RE.exec(cleaned.slice(cursor))
          if (!cont) break
          const nextRaw = cont[1] ?? cont[2] ?? cont[3] ?? cont[4]
          const nextEnd = cursor + cont[0].length
          if (isQuantityNumber(nextRaw, cleaned.slice(nextEnd))) break
          const nextVer = normalizeVersionToken(nextRaw)
          tokens.push(`v:${nextVer}`)
          spanVersions.push(nextVer)
          cursor = nextEnd
          re.lastIndex = cursor
        }
      }
      for (const v of spanVersions) vSpans.push({ ver: v, start, end: cursor })
      consumed.push([start, cursor])
    }
  }

  let remainder = cleaned
  if (consumed.length > 0) {
    let out = ''
    let pos = 0
    for (const [s, e] of consumed) {
      if (s > pos) out += cleaned.slice(pos, s)
      const gapStart = Math.max(pos, s)
      if (e > gapStart) out += ' '.repeat(e - gapStart)
      pos = Math.max(pos, e)
    }
    if (pos < cleaned.length) out += cleaned.slice(pos)
    remainder = out
  }
  const vMentions = collectStandaloneFamilyMentions(remainder, consumed, vSpans)
  return { tokens: tokens.sort(), remainder, vMentions, coordinatedPeers }
}

/**
 * Collect versioned product, model, and release tokens from prose as a sorted
 * list of normalized `family:version` keys (e.g. `sonnet:5`, `gpt:5.6`,
 * `v:0.9.0`). Code blocks, inline code, URLs, and heading anchors are stripped
 * first.
 */
export function collectProductVersions(text: string): string[] {
  return extractProductVersionsFromCleaned(stripNonProseForVersions(text)).tokens
}

function groupByFamily(tokens: string[]): Map<string, Map<string, number>> {
  const byFamily = new Map<string, Map<string, number>>()
  for (const token of tokens) {
    const idx = token.indexOf(':')
    const family = token.slice(0, idx)
    const version = token.slice(idx + 1)
    let versions = byFamily.get(family)
    if (!versions) {
      versions = new Map()
      byFamily.set(family, versions)
    }
    versions.set(version, (versions.get(version) ?? 0) + 1)
  }
  return byFamily
}

function formatFamilyVersions(versions: Map<string, number> | undefined): string {
  if (!versions || versions.size === 0) return ''
  const out: string[] = []
  for (const [ver, count] of [...versions.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    for (let i = 0; i < count; i++) out.push(ver)
  }
  return out.join(', ')
}

function addFamilyCount(
  byFamily: Map<string, Map<string, number>>,
  family: string,
  version: string,
  delta: number,
): void {
  let versions = byFamily.get(family)
  if (!versions) {
    if (delta <= 0) return
    versions = new Map()
    byFamily.set(family, versions)
  }
  const next = (versions.get(version) ?? 0) + delta
  if (next <= 0) {
    versions.delete(version)
    if (versions.size === 0) byFamily.delete(family)
  } else {
    versions.set(version, next)
  }
}

function countUnconsumedDottedNumber(remainder: string, version: string): number {
  if (!/^\d+\.\d+$/.test(version)) return 0
  const ver = escapeRegExp(version)
  const re = new RegExp(`(?<![\\d.A-Za-z_])${ver}${VERSION_END}`, 'gi')
  let count = 0
  while (re.exec(remainder) !== null) count++
  return count
}

/**
 * Reconcile identical versions that moved between the standalone `v` family and
 * one or more named product families due to phrasing/word-order changes (e.g.
 * "DocumentDB versions before 8.0.2" emitting `v:8.0.2` vs "DocumentDB 8.0.2
 * 之前的版本" emitting `documentdb:8.0.2`, or "Compatible Sonnet and Opus IDs
 * at version 4.6" vs "Kompatibel mit Sonnet 4.6 und Opus 4.6"), as well as
 * standalone 2-part dotted version phrases whose "version" word sits after the
 * number or is omitted on one side (e.g. "version 5.0 and above" vs "5.0 及以上
 * 版本", or "(4.4 or later)" vs "(versión 4.4 o posterior)"). Only families
 * mentioned unversioned in the side's remainder (or already carrying that same
 * version) and unconsumed bare numbers outside product matches qualify, so an
 * already-versioned product cannot absorb another product's standalone version.
 * Runs before per-family replacement checks so independent phrasing moves in one
 * block do not look like one `v` version being replaced by another.
 */
function reconcileStandaloneVersionMoves(
  srcByFam: Map<string, Map<string, number>>,
  outByFam: Map<string, Map<string, number>>,
  srcRemainder: string,
  outRemainder: string,
  srcVMentions: Map<string, Map<string, number>>,
  outVMentions: Map<string, Map<string, number>>,
  srcPeers: Map<string, Map<string, number>>,
  outPeers: Map<string, Map<string, number>>,
): void {
  const productFamilies = [...new Set([...srcByFam.keys(), ...outByFam.keys()])]
    .filter((f) => f !== 'v')
    .sort()

  // Reconcile conjunction-joined families sharing an explicit version connector
  // (e.g. `Use Sonnet 4.6 and Opus 4.6.` <-> `Use Sonnet and Opus version 4.6.`).
  for (const [fam, peerVers] of outPeers) {
    for (const [ver, peerCount] of peerVers) {
      const sFam = srcByFam.get(fam)?.get(ver) ?? 0
      const oFam = outByFam.get(fam)?.get(ver) ?? 0
      if (sFam > oFam) {
        addFamilyCount(outByFam, fam, ver, Math.min(sFam - oFam, peerCount))
      }
    }
  }
  for (const [fam, peerVers] of srcPeers) {
    for (const [ver, peerCount] of peerVers) {
      const sFam = srcByFam.get(fam)?.get(ver) ?? 0
      const oFam = outByFam.get(fam)?.get(ver) ?? 0
      if (oFam > sFam) {
        addFamilyCount(srcByFam, fam, ver, Math.min(oFam - sFam, peerCount))
      }
    }
  }

  const vVersions = new Set([
    ...(srcByFam.get('v')?.keys() ?? []),
    ...(outByFam.get('v')?.keys() ?? []),
  ])

  for (const ver of vVersions) {
    const sV = srcByFam.get('v')?.get(ver) ?? 0
    const oV = outByFam.get('v')?.get(ver) ?? 0

    // Standalone `v:ver` in source moved onto one or more product families in
    // output (bound to families associated in the same clause around that `v:ver`
    // occurrence, or already carrying `ver`, so an unrelated mention in another
    // clause cannot mask a swap).
    if (sV > oV) {
      const surplus = sV - oV
      let totalMoved = 0
      for (const fam of productFamilies) {
        const sFam = srcByFam.get(fam)?.get(ver) ?? 0
        const oFam = outByFam.get(fam)?.get(ver) ?? 0
        const associated = srcVMentions.get(ver)?.get(fam) ?? 0
        const capacity = sFam > 0 ? surplus : associated
        if (oFam > sFam && capacity > 0) {
          const moved = Math.min(surplus, capacity, oFam - sFam)
          addFamilyCount(srcByFam, fam, ver, moved)
          totalMoved += moved
        }
      }
      if (totalMoved > 0) addFamilyCount(srcByFam, 'v', ver, -Math.min(surplus, totalMoved))
    }
    // Product `fam:ver` in source moved onto standalone `v:ver` in output.
    else if (oV > sV) {
      const surplus = oV - sV
      let totalMoved = 0
      for (const fam of productFamilies) {
        const sFam = srcByFam.get(fam)?.get(ver) ?? 0
        const oFam = outByFam.get(fam)?.get(ver) ?? 0
        const associated = outVMentions.get(ver)?.get(fam) ?? 0
        const capacity = oFam > 0 ? surplus : associated
        if (sFam > oFam && capacity > 0) {
          const moved = Math.min(surplus, capacity, sFam - oFam)
          addFamilyCount(outByFam, fam, ver, moved)
          totalMoved += moved
        }
      }
      if (totalMoved > 0) addFamilyCount(outByFam, 'v', ver, -Math.min(surplus, totalMoved))
    }
  }

  // Reconcile standalone 2-part dotted version phrases ("version 5.0",
  // "versión 4.4") against unconsumed bare dotted numbers on the other side
  // ("5.0 及以上版本", "(4.4 or later)").
  const remainingV = new Set([
    ...(srcByFam.get('v')?.keys() ?? []),
    ...(outByFam.get('v')?.keys() ?? []),
  ])
  for (const ver of remainingV) {
    const sV = srcByFam.get('v')?.get(ver) ?? 0
    const oV = outByFam.get('v')?.get(ver) ?? 0
    if (sV > oV) {
      const bare = countUnconsumedDottedNumber(outRemainder, ver)
      if (bare > 0) addFamilyCount(outByFam, 'v', ver, Math.min(sV - oV, bare))
    } else if (oV > sV) {
      const bare = countUnconsumedDottedNumber(srcRemainder, ver)
      if (bare > 0) addFamilyCount(srcByFam, 'v', ver, Math.min(oV - sV, bare))
    }
  }
}

/**
 * Verify that versioned product, model, and release names survive translation.
 * Compares normalized `(family, version)` multisets per family after reconciling
 * same-version moves between standalone `v` tags and named product families:
 * - Rejects any version change (one version's count drops while another version
 *   of the same family rises, including duplicating an existing version).
 * - Rejects any brand-new version added that did not appear in the source.
 * - Rejects any version that disappeared completely from the output.
 * - Allows a language to legitimately repeat an already-present version (instead
 *   of a pronoun) or drop a repeated copy into a pronoun when at least one copy
 *   remains and no other version of that family changes.
 */
export function checkProductVersions(
  source: string,
  output: string,
): { ok: boolean; error?: string } {
  const cleanedSrc = stripNonProseForVersions(source)
  const cleanedOut = stripNonProseForVersions(output)
  const {
    tokens: srcTokens,
    remainder: srcRemainder,
    vMentions: srcVMentions,
    coordinatedPeers: srcPeers,
  } = extractProductVersionsFromCleaned(cleanedSrc)
  const {
    tokens: outTokens,
    remainder: outRemainder,
    vMentions: outVMentions,
    coordinatedPeers: outPeers,
  } = extractProductVersionsFromCleaned(cleanedOut)
  if (sameMultiset(srcTokens, outTokens)) return { ok: true }

  const srcByFam = groupByFamily(srcTokens)
  const outByFam = groupByFamily(outTokens)
  reconcileStandaloneVersionMoves(
    srcByFam,
    outByFam,
    srcRemainder,
    outRemainder,
    srcVMentions,
    outVMentions,
    srcPeers,
    outPeers,
  )

  const families = [...new Set([...srcByFam.keys(), ...outByFam.keys()])].sort()

  for (const family of families) {
    const srcFam = srcByFam.get(family) ?? new Map<string, number>()
    const outFam = outByFam.get(family) ?? new Map<string, number>()
    const versions = new Set([...srcFam.keys(), ...outFam.keys()])

    let hasDecreased = false
    let hasIncreased = false
    let hasAddedNew = false
    let hasMissingAll = false

    for (const ver of versions) {
      const s = srcFam.get(ver) ?? 0
      const o = outFam.get(ver) ?? 0
      if (o < s) {
        hasDecreased = true
        if (o === 0) hasMissingAll = true
      } else if (o > s) {
        hasIncreased = true
        if (s === 0) hasAddedNew = true
      }
    }

    if (hasDecreased && hasIncreased) {
      return {
        ok: false,
        error: `product version changed (${family}): [${formatFamilyVersions(srcFam)}] -> [${formatFamilyVersions(outFam)}]`,
      }
    }
    if (hasAddedNew) {
      return {
        ok: false,
        error: `product version added (${family}): [${formatFamilyVersions(srcFam)}] -> [${formatFamilyVersions(outFam)}]`,
      }
    }
    if (hasMissingAll) {
      return {
        ok: false,
        error: `product version missing (${family}): [${formatFamilyVersions(srcFam)}] -> [${formatFamilyVersions(outFam)}]`,
      }
    }
  }

  return { ok: true }
}

/**
 * Body content plus translatable frontmatter values, so
 * tokens inside frontmatter are checked too — those values are sent to the model
 * as inline text just like prose.
 */
function corpus(file: matter.GrayMatterFile<string>): string {
  const parts = [file.content]
  for (const key of TRANSLATED_FRONTMATTER_KEYS) {
    const value = file.data[key]
    if (typeof value === 'string') parts.push(value)
  }
  return parts.join('\n\n')
}

/**
 * The complete set of token classes that must survive translation byte-for-byte,
 * each as a sorted multiset over the corpus. Translation may reword and reorder
 * prose, but must not add, drop, or alter any of these. This is the single place
 * that defines "what the model is not allowed to touch":
 *
 * - `inline code`: every `backtick span`, scanned from raw text (after stripping
 *   fenced blocks) so identifiers inside JSX expression/attribute strings and
 *   frontmatter are covered, not just Markdown AST nodes.
 * - `link target`: every Markdown link/image/definition destination plus every
 *   src/href attribute URL on an HTML/JSX tag.
 * - `template placeholder`: every bare `{name}`, `{{name}}`, or `${name}` token,
 *   so a placeholder name (e.g. a prompt template `{input}`/`{output}` or an env
 *   var `${API_KEY}`) is not localized into an invalid template.
 * - `table structure` / `blockquote marker` / `heading level`: per-table column
 *   and per-row cell shape (from the AST), `>` markers, and ATX heading levels, so
 *   a translation can't silently break a table (drop/merge a pipe in any row),
 *   eject lines from a blockquote, or drop/alter a heading marker (losing the
 *   heading, its TOC entry, and its pinned anchor).
 *
 * Fenced code blocks are preserved structurally (verbatim segments) and only
 * count-checked here; JSX tags/structural props and heading ids are likewise
 * handled in segmentation, not by this guard.
 *
 * `heading level` and `template placeholder` are intentionally NOT sorted: they are
 * compared in document order so a translation that swaps two heading depths or two
 * placeholder positions (e.g. `User: {input}\nAI: {output}` → `User: {output}\nAI:
 * {input}`) — same multiset, broken meaning — is rejected. The other classes are
 * sorted, tolerating benign reordering since position is not load-bearing for them.
 *
 * `link target` is sorted too, deliberately. Ordered comparison also rejects a
 * translation that merely reorders links while keeping every destination intact —
 * which target languages legitimately do when clause order changes, and which was
 * this guard's most common failure in production (`[a, b] -> [b, a]` on tables and
 * multi-link paragraphs). Every such rejection costs three model calls and leaves
 * the block in English forever. Sorting still catches the failure that actually
 * breaks a page — a destination added, dropped, or localized — and gives up only
 * the ability to detect two links trading labels with no other change.
 */
function preservedTokens(
  text: string,
  structure = collectBlockStructure(text),
): Record<string, string[]> {
  return {
    'inline code': collectInlineCode(text).sort(),
    'link target': collectUrls(text).sort(),
    'template placeholder': collectPlaceholders(text),
    'table structure': structure.tables.sort(),
    'blockquote marker': structure.quotes.sort(),
    'heading level': structure.headings,
  }
}

function preservedInlineTokens(text: string): Record<string, string[]> {
  return {
    'inline code': collectInlineCode(text).sort(),
    'link target': collectRawUrls(text).sort(),
    'template placeholder': collectPlaceholders(text),
    'table structure': [],
    'blockquote marker': [],
    'heading level': [],
  }
}

function sameMultiset(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((value, i) => value === b[i])
}

function parsesAsMdx(text: string): boolean {
  try {
    collectBlockStructure(text)
    return true
  } catch {
    return false
  }
}

function validatePreservedParts(
  sourceFenceText: string,
  outputFenceText: string,
  sourceTokenText = sourceFenceText,
  outputTokenText = outputFenceText,
  checkBlockShape = true,
): { ok: boolean; error?: string } {
  const marker = checkLeakedMarker(sourceTokenText, outputTokenText)
  if (marker) return { ok: false, error: marker }

  let srcFences: number
  let outFences: number
  let srcShape: ReturnType<typeof collectBlockStructure>
  let outShape: ReturnType<typeof collectBlockStructure>
  let srcTokens: Record<string, string[]>
  let outTokens: Record<string, string[]>
  try {
    srcFences = countCodeFences(sourceFenceText)
    outFences = countCodeFences(outputFenceText)
    srcShape = collectBlockStructure(sourceFenceText)
    outShape = collectBlockStructure(outputFenceText)
    srcTokens = preservedTokens(
      sourceTokenText,
      sourceTokenText === sourceFenceText ? srcShape : undefined,
    )
    outTokens = preservedTokens(
      outputTokenText,
      outputTokenText === outputFenceText ? outShape : undefined,
    )
  } catch (e) {
    return { ok: false, error: `output is not parseable MDX: ${(e as Error).message}` }
  }

  if (srcFences !== outFences) {
    return { ok: false, error: `code block count changed: ${srcFences} -> ${outFences}` }
  }

  for (const label of Object.keys(srcTokens)) {
    if (!sameMultiset(srcTokens[label], outTokens[label])) {
      return {
        ok: false,
        error: `${label} changed: [${srcTokens[label].join(', ')}] -> [${outTokens[label].join(', ')}]`,
      }
    }
  }

  if (checkBlockShape) {
    if (srcShape.paragraphs !== outShape.paragraphs) {
      return {
        ok: false,
        error: `paragraph count changed: ${srcShape.paragraphs} -> ${outShape.paragraphs}`,
      }
    }
    if (srcShape.listItems !== outShape.listItems) {
      return {
        ok: false,
        error: `list item count changed: ${srcShape.listItems} -> ${outShape.listItems}`,
      }
    }
    if (srcShape.breaks !== outShape.breaks) {
      return {
        ok: false,
        error: `thematic break count changed: ${srcShape.breaks} -> ${outShape.breaks}`,
      }
    }
  }

  return { ok: true }
}

function validatePreservedInlineParts(
  source: string,
  output: string,
): { ok: boolean; error?: string } {
  const marker = checkLeakedMarker(source, output)
  if (marker) return { ok: false, error: marker }

  // A title or label is one line. A second line is the model talking about its
  // translation ("Note: ..."), and a raw newline ends a quoted JS string.
  if (!source.includes('\n') && output.trim().includes('\n')) {
    return { ok: false, error: 'output has more than one line' }
  }

  // An inline value is spliced back into MDX: a frontmatter title, or a meta.json
  // label whose source string is reused as a page title elsewhere. The regex
  // collectors below see none of the structure the whole-file check compares, so a
  // label translated to `# Hallo` or `[a]: /b` validated here, got cached, and then
  // broke whole-file validation for every page reusing that source string, with no
  // way to evict it.
  //
  // When the source parses on its own, hold the output to the tokens and headings
  // a block must preserve (without Markdown list-item counts, since inline labels
  // like "+ 메뉴 사용하기" or "1. Select Link account" are not Markdown lists).
  // Source prose is sometimes legitimately unparseable standalone (`<Optional>: ...`)
  // and must round-trip, so that case keeps the regex-only comparison below.
  if (parsesAsMdx(source)) {
    if (!parsesAsMdx(output)) {
      return { ok: false, error: 'output is not parseable MDX but the source was' }
    }
    const structural = validatePreservedParts(source, output, source, output, false)
    if (!structural.ok) return structural
    const reply = checkReplyGuards(source, output, true)
    if (!reply.ok) return reply
    return checkProductVersions(source, output)
  }

  const srcTokens = preservedInlineTokens(source)
  const outTokens = preservedInlineTokens(output)

  for (const label of Object.keys(srcTokens)) {
    if (!sameMultiset(srcTokens[label], outTokens[label])) {
      return {
        ok: false,
        error: `${label} changed: [${srcTokens[label].join(', ')}] -> [${outTokens[label].join(', ')}]`,
      }
    }
  }

  const reply = checkReplyGuards(source, output, true)
  if (!reply.ok) return reply
  return checkProductVersions(source, output)
}

/**
 * Validate a single translated markdown/MDX fragment before it is cached. Long
 * docs pages are assembled from many independently translated blocks; catching a
 * bad block here lets the runner retry or fall back to the source block instead
 * of rejecting the entire file after all other blocks have succeeded.
 */
export function validatePreservedText(
  source: string,
  output: string,
  kind: 'block' | 'inline' = 'block',
): { ok: boolean; error?: string } {
  if (kind === 'inline') return validatePreservedInlineParts(source, output)
  const structural = validatePreservedParts(source, output, source, output, true)
  if (!structural.ok) return structural
  const reply = checkReplyGuards(source, output, true)
  if (!reply.ok) return reply
  return checkProductVersions(source, output)
}

export function validateTranslation(
  source: string,
  output: string,
): { ok: boolean; error?: string } {
  let src: matter.GrayMatterFile<string>
  let out: matter.GrayMatterFile<string>
  try {
    src = matter(source)
  } catch (e) {
    return { ok: false, error: `source frontmatter parse error: ${(e as Error).message}` }
  }
  try {
    out = matter(output)
  } catch (e) {
    return { ok: false, error: `output frontmatter parse error: ${(e as Error).message}` }
  }

  const srcKeys = Object.keys(src.data).sort().join(',')
  const outKeys = Object.keys(out.data).sort().join(',')
  if (srcKeys !== outKeys) {
    return { ok: false, error: `frontmatter keys changed: [${srcKeys}] -> [${outKeys}]` }
  }

  const srcCorpus = corpus(src)
  const outCorpus = corpus(out)
  const structural = validatePreservedParts(src.content, out.content, srcCorpus, outCorpus, true)
  if (!structural.ok) return structural

  // Check frontmatter values and body segments against their own English source
  // counterparts so a legitimate translation instruction or repeated version in
  // one paragraph cannot exempt a reply or mask a version change in another.
  for (const key of TRANSLATED_FRONTMATTER_KEYS) {
    const srcVal = src.data[key]
    const outVal = out.data[key]
    if (typeof srcVal === 'string' && typeof outVal === 'string') {
      const fmCheck = checkReplyGuards(srcVal, outVal, false)
      if (!fmCheck.ok) return fmCheck
      const verCheck = checkProductVersions(srcVal, outVal)
      if (!verCheck.ok) return verCheck
    }
  }

  const srcSegs = segmentMarkdown(src.content)
  const outSegs = segmentMarkdown(out.content)
  if (srcSegs.length === outSegs.length && srcSegs.every((s, i) => s.kind === outSegs[i].kind)) {
    for (let i = 0; i < srcSegs.length; i++) {
      const srcSeg = srcSegs[i]
      const outSeg = outSegs[i]
      const srcText =
        srcSeg.kind === 'translatable' && srcSeg.quoted
          ? readQuotedValue(srcSeg.text, srcSeg.quoted)
          : srcSeg.text
      const outText =
        outSeg.kind === 'translatable' && outSeg.quoted
          ? readQuotedValue(outSeg.text, outSeg.quoted)
          : outSeg.text
      if (srcSeg.kind === 'translatable') {
        const segCheck = checkReplyGuards(srcSeg.text, outSeg.text, false)
        if (!segCheck.ok) return segCheck
      }
      const verCheck = checkProductVersions(srcText, outText)
      if (!verCheck.ok) return verCheck
    }
    return { ok: true }
  }

  const srcTrans = srcSegs.filter((s) => s.kind === 'translatable')
  const outTrans = outSegs.filter((s) => s.kind === 'translatable')
  if (srcTrans.length === outTrans.length) {
    for (let i = 0; i < srcTrans.length; i++) {
      const segCheck = checkReplyGuards(srcTrans[i].text, outTrans[i].text, false)
      if (!segCheck.ok) return segCheck
      const srcText = srcTrans[i].quoted
        ? readQuotedValue(srcTrans[i].text, srcTrans[i].quoted!)
        : srcTrans[i].text
      const outText = outTrans[i].quoted
        ? readQuotedValue(outTrans[i].text, outTrans[i].quoted!)
        : outTrans[i].text
      const verCheck = checkProductVersions(srcText, outText)
      if (!verCheck.ok) return verCheck
    }
    return { ok: true }
  }

  const reply = checkReplyGuards(srcCorpus, outCorpus, false)
  if (!reply.ok) return reply
  return checkProductVersions(srcCorpus, outCorpus)
}
