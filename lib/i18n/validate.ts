import matter from 'gray-matter'
import { TRANSLATED_FRONTMATTER_KEYS } from './config'
import { PROMPT_MARKERS } from './engine'
import {
  countCodeFences,
  collectInlineCode,
  collectUrls,
  collectRawUrls,
  collectPlaceholders,
  collectBlockStructure,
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
 * Second-net patterns for model replies that survive structural and length
 * checks (for example a single-paragraph refusal on a long block, or inline
 * commentary in any of the 13 target languages). Every rule is gated on not
 * matching the English source, so legitimate documentation prose (such as
 * `docs/translation.mdx`) is never rejected.
 */
const MODEL_REPLY_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  // Prompt and instruction echoes (English and target-language variants)
  {
    label: 'prompt echo',
    re: /(?:Translate the following into|Translate the text inside|Markdown\/MDX|Markdown or MDX|Markdown- oder MDX|Markdown- of MDX|Markdown atau MDX|Markdown 또는 MDX|JSX\/MDX|frontmatter keys|protected terms|terminology rules|formatting rules|preservation rules|proibidos de tradução|following the rules (?:you(?:'ve| have)? (?:set|specified|outlined)|above))/i,
  },
  // English conversational refusals, requests for text, and AI self-reference
  {
    label: 'English refusal or chat reply',
    re: /\b(?:I(?:'m| am) (?:sorry|an AI translator|ready to translate|happy to translate|not able to)|I (?:apologize|need the (?:actual |original |English |full )?(?:text|content|document|string|passage)|can't translate|cannot translate|don't see (?:any |the )?(?:text|content|documentation)|can't see (?:any |the )?(?:text|content|documentation)|can't tell what text|notice (?:that )?your message|made an error)|(?:your|the user's) message (?:only |contains only|ends (?:with|at)|doesn't|does not|didn't|did not|refers to|appears to)|(?:the )?text (?:you(?:'ve| have)? (?:provided|sent|wanted|included)(?:,| (?:is|was|didn't|hasn't|appears|ends|only|doesn't|\())|to translate (?:is|was|didn't|hasn't|appears|ends|only|\())|(?:please|could you(?: please)?) (?:paste|provide|share|send|resend) (?:the |me the )?(?:full |actual |original |English )?(?:LibreChat )?(?:text|content|document|documentation|string|passage|block|title|label|Markdown)|no (?:actual |body |documentation |source |more )?(?:text|content) (?:to translate|following|after|included|was included)|there(?:'s| is) no (?:actual |documentation |body |more )?(?:text|content) (?:to translate|here|included|after|following)|not (?:a )?LibreChat documentation|Input is empty\. Please)/i,
  },
  // English self-corrections and meta-commentary labels
  {
    label: 'self-correction or meta label',
    re: /(?:^|\n|\s)(?:Wait[,\u2014\u2013\- ]+(?:I (?:need|should|must|made)|that is not|correcting myself|correction\b)|(?:Corrected|Proper|Actual) (?:translation|output|version)\s*:|Correction\s*:|Here is the (?:corrected |proper |actual |requested |full )?(?:\w+ )?translation\s*[:.]|IMPORTANT:\s*the text to translate)|(?:^|\n)\s*(?:Translation|Corrected translation|Übersetzung|Traduction|Traducción|Tradução|Traduzione|Vertaling|Tłumaczenie|Bản dịch|Çeviri|Terjemahan|翻译|译文|翻訳|訳文|번역)\s*[:：]\s*\n|(?:^|\n)\s*Note\s*:\s*(?:The (?:original|source|rules|system|translation|English|bold|image)|I(?:'ve| have)? |Per the |the (?:sentence|translation|input|text)|"|\*\*)/i,
  },
  // German (de) refusals and meta-commentary
  {
    label: 'German model reply',
    re: /(?:bitte\s+(?:fügen|senden|teilen|geben|kopieren|stellen)\s+Sie[^.\n]{0,60}(?:Markdown|MDX|übersetz|ins\s+Deutsche)|kein(?:en)?\s+(?:Text|Inhalt|Dokumentationsinhalt)[^.\n]{0,40}übersetz|Ich\s+(?:kann\s+das\s+leider\s+nicht\s+übersetzen|kann\s+diesen\s+Satz\s+gerne|muss\s+hier\s+ein\s+Problem\s+ansprechen|korrigiere\s+mich|sehe,\s+dass\s+der\s+Inhalt,\s+den\s+Sie\s+übersetzen)|Hier\s+ist\s+die\s+(?:korrigierte\s+)?Übersetzung\s*:|Korrigierte\s+Übersetzung\s*:|Hinweis:\s*Eine\s+wörtlichere)/i,
  },
  // Spanish (es) refusals and meta-commentary
  {
    label: 'Spanish model reply',
    re: /(?:(?:por\s+favor,?\s+)?(?:pega|pegue|envía|envíe|proporciona|proporcione|comparte|comparta)\s+(?:el\s+)?(?:texto|contenido|bloque|documento)[^.\n]{0,60}(?:traduc|español|Markdown|MDX)|el\s+texto\s+que\s+(?:querías|deseas|quieres)\s+traducir|no\s+(?:hay|veo|incluye|contiene)\s+(?:ningún\s+)?texto\s+(?:para|a)\s+traducir|se\s+han\s+eliminado\s+las\s+instrucciones|Aquí\s+está\s+la\s+traducción\s*:|Traducción\s+corregida\s*:)/i,
  },
  // French (fr) refusals and meta-commentary
  {
    label: 'French model reply',
    re: /(?:(?:pourriez-vous|veuillez|merci\s+de)\s+(?:coller|fournir|envoyer|partager)[^.\n]{0,60}(?:traduire|français|Markdown|MDX)|je\s+n'ai\s+(?:reçu\s+que|pas\s+reçu)\s+(?:le\s+contenu|le\s+texte|l'intitulé)|je\s+ne\s+dispose\s+pas\s+du\s+texte|vous\s+n'avez\s+pas\s+(?:encore\s+)?fourni\s+le\s+texte|votre\s+message\s+ne\s+contient\s+que|aucun\s+contenu[^.\n]{0,25}à\s+traduire|Voici\s+la\s+traduction\s*:|Traduction\s+corrigée\s*:)/i,
  },
  // Italian (it) refusals and meta-commentary
  {
    label: 'Italian model reply',
    re: /(?:(?:incolla|invia|inviami|fornisci|condividi)\s+(?:il\s+testo|la\s+stringa|il\s+contenuto|il\s+blocco)[^.\n]{0,60}(?:tradurr|italiano|Markdown|MDX)|il\s+testo\s+da\s+tradurre\s+non\s+è\s+stato|non\s+(?:c'è|vedo)\s+(?:alcun\s+)?testo\s+da\s+tradurre|il\s+tuo\s+messaggio\s+contiene\s+solo|Per\s+tradurre\s+questo\s+testo\s+in\s+italiano|Ecco\s+la\s+traduzione\s*:|Traduzione\s+corretta\s*:|Nota:\s*le\s+etichette\s+dell'interfaccia)/i,
  },
  // Portuguese (pt-BR) refusals and meta-commentary
  {
    label: 'Portuguese model reply',
    re: /(?:(?:por\s+favor,?\s+)?(?:cole|envie|forneça|compartilhe)\s+(?:o\s+)?(?:texto|conteúdo|bloco|documento)[^.\n]{0,60}(?:traduz|português|Markdown|MDX)|você\s+(?:forneceu|enviou)\s+apenas\s+(?:a\s+palavra|o\s+título|o\s+texto|a\s+instrução|o\s+cabeçalho)|você\s+não\s+enviou\s+o\s+conteúdo|não\s+foi\s+fornecido\s+o\s+texto|não\s+(?:há|vejo)\s+texto\s+(?:para|a)\s+traduzir|No\s+Português\s*\(Brasil\),|Aqui\s+está\s+a\s+tradução\s*:|Tradução\s+corrigida\s*:)/i,
  },
  // Dutch (nl) refusals and meta-commentary
  {
    label: 'Dutch model reply',
    re: /(?:(?:plak|stuur|deel|geef)[^.\n]{0,40}(?:tekst|inhoud|titel|label|blok|document)[^.\n]{0,60}(?:vertalen|Nederlands|Dutch|Markdown|MDX)|het\s+is\s+niet\s+duidelijk\s+welk|het\s+bericht\s+bevat\s+geen\s+tekst|je\s+hebt\s+de\s+tekst\s+nog\s+niet|het\s+originele\s+Engelse\s+bericht\s+is\s+ontbrekend|ik\s+zie\s+geen\s+Markdown|geen\s+tekst\s+om\s+te\s+vertalen|Hier\s+is\s+de\s+vertaling\s*:|Gecorrigeerde\s+vertaling\s*:)/i,
  },
  // Polish (pl) refusals and meta-commentary
  {
    label: 'Polish model reply',
    re: /(?:(?:proszę\s+(?:wkleić|podać|przesłać|wysłać|udostępnić|o\s+podanie)|wklej\s+(?:tekst|go))[^.\n]{0,60}(?:przetłumacz|polski|Markdown|MDX)|podane\s+zdanie\s+nie\s+zawiera|brak\s+tekstu\s+do\s+przetłumaczenia|w\s+Twojej\s+wiadomości\s+znajduje\s+się\s+jedynie|Przetłumaczony\s+tekst\s*:|Poprawione\s+tłumaczenie\s*:|Oto\s+tłumaczenie\s*:)/i,
  },
  // Vietnamese (vi) refusals and meta-commentary
  {
    label: 'Vietnamese model reply',
    re: /(?:(?:vui\s+lòng|hãy)\s+(?:dán|gửi|cung\s+cấp|chia\s+sẻ)[^.\n]{0,60}(?:cần\s+dịch|để\s+dịch|muốn\s+dịch|dịch\s+sang|Tiếng\s+Việt|Markdown|MDX)|bạn\s+chưa\s+cung\s+cấp\s+nội\s+dung|không\s+(?:có|thấy)\s+(?:nội\s+dung|văn\s+bản)\s+(?:nào\s+)?(?:để|cần)\s+dịch|tin\s+nhắn\s+của\s+bạn\s+chỉ\s+có|tôi\s+rất\s+sẵn\s+lòng\s+dịch|Lưu\s+ý:\s*Đoạn\s+văn\s+bản\s+bạn\s+cung\s+cấp|Bản\s+dịch\s+đã\s+sửa\s*:|Dưới\s+đây\s+là\s+bản\s+dịch\s*:)/i,
  },
  // Turkish (tr) refusals and meta-commentary
  {
    label: 'Turkish model reply',
    re: /(?:lütfen[^.\n]{0,40}(?:yapıştır|gönder|paylaş|sağla|ver)[^.\n]{0,40}(?:çevir|Türkçe|Markdown|MDX)|lütfen\s+çevir[^.\n]{0,40}(?:paylaş|gönder|yapıştır)|metni\s+verilmedi|bu\s+mesajda\s+çevrilecek|çevrilecek\s+(?:metin|içerik)\s+(?:yok|bulunmuyor|verilmedi)|mesajınız\s+(?:yalnızca|sadece)|ile\s+ilgili\s+doğrudan\s+çeviri\s*:|yalnızca\s+çeviri\s+veriyorum|Türkçe\s+çeviri\s*:|Düzeltilmiş\s+çeviri\s*:|Çevirisi\s*:)/i,
  },
  // Indonesian (id) refusals and meta-commentary
  {
    label: 'Indonesian model reply',
    re: /(?:(?:silakan|mohon)\s+(?:tempel|tempelkan|kirim|kirimkan|bagikan|berikan)[^.\n]{0,60}(?:terjemah|Bahasa\s+Indonesia|Markdown|MDX)|anda\s+belum\s+menyertakan\s+teks|saya\s+tidak\s+(?:dapat|bisa)\s+(?:melihat|menemukan)\s+teks|saya\s+tidak\s+memiliki\s+teks\s+yang\s+(?:perlu|ingin)\s+diterjemahkan|saya\s+perlu\s+(?:contoh\s+)?teks[^.\n]{0,30}diterjemahkan|pesan\s+anda\s+hanya\s+berisi|Terjemahan\s+yang\s+diperbaiki\s*:|Berikut\s+terjemahannya\s*:)/i,
  },
  // Chinese (zh) refusals and meta-commentary
  {
    label: 'Chinese model reply',
    re: /(?:请(?:粘贴|提供|发送|输入|附上)[^。\n]{0,25}(?:需要翻译|要翻译|待翻译|翻译成|简体中文|Markdown|MDX)|(?:没有|未)(?:提供|包含|附带|看到|收到)[^。\n]{0,20}(?:要|需|待)?翻译的?(?:文本|内容)|您的消息(?:只|仅)包含|需要翻译的(?:文本|内容)(?:缺失|为空|未包含)|(?:修正后的翻译|更正后的翻译|翻译如下|以下是翻译)[：:])/,
  },
  // Japanese (ja) refusals and meta-commentary
  {
    label: 'Japanese model reply',
    re: /(?:(?:翻訳(?:したい|する|すべき)|訳したい)(?:テキスト|文章|内容|ドキュメント)を?(?:貼り付け|ペースト|入力|送信|提供|共有)|(?:Markdown|MDX)[^。\n]{0,20}(?:貼り付け|ペースト|入力|送信|提供)してください|翻訳(?:する|すべき)(?:テキスト|内容)が(?:ありません|含まれていません|見当たりません|不足)|の日本語訳\s*[:：]|次の(?:文章|内容)を日本語に翻訳|LibreChatのドキュメントを翻訳するにあたり|修正(?:された|後の)翻訳)/,
  },
  // Korean (ko) refusals and meta-commentary
  {
    label: 'Korean model reply',
    re: /(?:(?:번역할|번역하실|번역하고자\s*하는)\s*(?:텍스트|내용|문서|문장)[^.\n]{0,20}(?:붙여넣|입력|보내|제공|공유|없|포함되지)|본문이\s*실제로\s*포함되지\s*않았습니다|번역할\s*문서\s*내용이\s*포함되어\s*있지\s*않습니다|다음\s*문장을\s*한국어로\s*번역하면|수정된\s*번역\s*:)/,
  },
]

function detectModelReply(source: string, output: string): string | undefined {
  for (const { label, re } of MODEL_REPLY_PATTERNS) {
    if (re.test(output) && !re.test(source)) {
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
    return checkReplyGuards(source, output, true)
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

  return checkReplyGuards(source, output, true)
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
  return checkReplyGuards(source, output, true)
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
  return checkReplyGuards(srcCorpus, outCorpus, false)
}
