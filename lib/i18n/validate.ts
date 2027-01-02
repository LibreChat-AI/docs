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

const PRODUCT_NAME_ALT = [...VERSIONED_PRODUCT_FAMILIES]
  .sort((a, b) => b.length - a.length)
  .map(escapeRegExp)
  .join('|')

const NAMED_VERSION_RE = new RegExp(
  `(?<![A-Za-z0-9_])(?:${PRODUCT_NAME_ALT})[ -]?v?(\\d+(?:\\.\\d+)*)(?!\\d|\\.\\d|[ -]?[KMGT]i?B(?![\\p{Script=Latin}\\d])| ?%)`,
  'giu',
)
const RELEASE_TAG_RE = /(?<![A-Za-z0-9_])v(\d+\.\d+(?:\.\d+)*)(?![\d])/g
const ANY_NUMBER_RE = /\d+(?:\.\d+)*/g

function cleanProseForVersions(text: string): string {
  return stripFencedBlocks(text.replaceAll('\r\n', '\n'))
    .replaceAll(/`[^`\n]+`/g, ' ')
    .replaceAll(/\[#[^\]]+\]/g, ' ')
    .replaceAll(/\]\([^)\n]*\)/g, ']')
    .replaceAll(/^\s*\[[^\]]+\]:\s*\S+/gm, ' ')
    .replaceAll(/\bhttps?:\/\/[^\s<>()[\]"'`]+/gi, ' ')
    .replaceAll(/\b(?:src|href)\s*=\s*(["'])[\s\S]*?\1/gi, ' ')
    .replaceAll(/[*[\]]/g, '')
    .replaceAll(/[\u00a0\u202f\u2007\u2009\u3000\n]/g, ' ')
    .replaceAll(/[\u2010\u2011\u2012\u2013\u2212\uff0d]/g, '-')
    .replaceAll(/[\uff10-\uff19]/g, (ch) => String(ch.charCodeAt(0) - 0xff10))
    .replaceAll(/(?<=\d)\uff0e(?=\d)/g, '.')
}

function namedVersions(cleaned: string): Set<string> {
  const out = new Set<string>()
  for (const re of [NAMED_VERSION_RE, RELEASE_TAG_RE]) {
    for (const m of cleaned.matchAll(re)) out.add(m[1])
  }
  return out
}

/**
 * Verify that product, model, and `vX.Y(.Z)` version numbers survive
 * translation: every version named in the source must appear as a number in
 * the translation, and every version named in the translation must appear as a
 * number in the source. Looking for the number anywhere handles word order,
 * particles, expanded lists, and repeated names without per-language rules.
 * Known limit: two versions swapped within the same block are not noticed.
 */
export function checkProductVersions(
  source: string,
  output: string,
): { ok: boolean; error?: string } {
  const cleanedSrc = cleanProseForVersions(source)
  const cleanedOut = cleanProseForVersions(output)
  const srcNamed = namedVersions(cleanedSrc)
  const outNamed = namedVersions(cleanedOut)
  if (srcNamed.size === 0 && outNamed.size === 0) return { ok: true }

  const srcNums = new Set(cleanedSrc.match(ANY_NUMBER_RE) ?? [])
  const outNums = new Set(cleanedOut.match(ANY_NUMBER_RE) ?? [])
  const missing = [...srcNamed].filter((v) => !outNums.has(v)).sort()
  const added = [...outNamed].filter((v) => !srcNums.has(v)).sort()
  if (missing.length === 0 && added.length === 0) return { ok: true }

  const parts: string[] = []
  if (missing.length > 0) parts.push(`missing [${missing.join(', ')}]`)
  if (added.length > 0) parts.push(`added [${added.join(', ')}]`)
  return { ok: false, error: `product version changed: ${parts.join(', ')}` }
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
  // counterparts so a legitimate translation instruction in one paragraph cannot
  // exempt a model reply in an unrelated paragraph of the same page.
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

  const srcTrans = segmentMarkdown(src.content).filter((s) => s.kind === 'translatable')
  const outTrans = segmentMarkdown(out.content).filter((s) => s.kind === 'translatable')
  if (srcTrans.length === outTrans.length) {
    for (let i = 0; i < srcTrans.length; i++) {
      const segCheck = checkReplyGuards(srcTrans[i].text, outTrans[i].text, false)
      if (!segCheck.ok) return segCheck
      const verCheck = checkProductVersions(srcTrans[i].text, outTrans[i].text)
      if (!verCheck.ok) return verCheck
    }
    return checkProductVersions(srcCorpus, outCorpus)
  }

  const reply = checkReplyGuards(srcCorpus, outCorpus, false)
  if (!reply.ok) return reply
  return checkProductVersions(srcCorpus, outCorpus)
}
