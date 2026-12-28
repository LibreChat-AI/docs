import {
  createContentHighlighter,
  type HighlightedText,
  type SortedResult,
} from 'fumadocs-core/search'

import indexConfig from './docs-search-index.json'

const stopWords = new Set(indexConfig.settings.stopWords)
export function searchHighlighter(query: string, locale = 'en') {
  const words = query.match(/[\p{L}\p{M}\p{N}_]+/gu) ?? []
  const terms = locale === 'en' ? words.filter((word) => !stopWords.has(word.toLowerCase())) : words
  const pattern = (terms.length ? terms : words).join('|')
  if (
    !pattern ||
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(query)
  ) {
    return createContentHighlighter(query)
  }
  // Restrict matches to complete words, including underscores in option names.
  return createContentHighlighter(
    new RegExp(String.raw`(?<![\p{L}\p{M}\p{N}_])(?:${pattern})(?![\p{L}\p{M}\p{N}_])`, 'giu'),
  )
}

export type DocsResult = SortedResult & {
  section?: string
  excerpt?: HighlightedText[]
}

// Both indexes already contain structured prose. A fragment may still be a
// table row, a code example or an OptionTable description with inline Markdown.
export function cleanSearchText(text: string) {
  return text
    .replaceAll(/&#x([\da-f]{2});/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replaceAll(/^[ \t]*(?:import\s|export\s|\x60{3}|~~~|\|?[-: ]{3,}\|).*$/gm, '')
    .replaceAll(/<\/?[a-zA-Z][^<>]*>/g, '')
    .replaceAll(/!?\[([^\]\n]+)\]\([^ )\n]+\)/g, '$1')
    .replaceAll(/^[ \t]*(?:#{1,6}|[-*+]|\d+\.)\s+/gm, '')
    .replaceAll(/[\x60*]|__|~~/g, '')
    .replaceAll('|', ' ')
    .replaceAll(/([.,…])…+/g, '$1')
    .replaceAll(/\s+/g, ' ')
    .trim()
}

export function excerpt(
  raw: string | undefined,
  query: string,
  locale = 'en',
): HighlightedText[] | undefined {
  if (typeof raw !== 'string') return
  const { highlightPreTag, highlightPostTag } = indexConfig.search
  const text = cleanSearchText(raw.replaceAll(highlightPreTag, '').replaceAll(highlightPostTag, ''))
  if (!text) return
  let blocks = searchHighlighter(query, locale).highlight(text)
  // Meilisearch also marks prefixes and pieces of keys. Only use its spelling
  // correction for a single word when the exact term is absent.
  if (/^[a-z]+$/i.test(query) && !blocks.some((part) => part.styles?.highlight)) {
    const corrected = raw.split(highlightPreTag)[1]?.split(highlightPostTag)[0]
    if (corrected && /^[a-z]+$/i.test(corrected))
      blocks = searchHighlighter(corrected).highlight(text)
  }
  const first = blocks.findIndex((part) => part.styles?.highlight)
  if (first < 0) {
    const sentence = text.split(/(?<=[.!?])\s|(?<=[。！？])/u, 1)[0]
    return [{ type: 'text', content: sentence.split(' ').slice(0, 20).join(' ') }]
  }
  const result = blocks.slice(Math.max(first - 1, 0))
  if (first > 0) {
    const words = result[0].content.split(' ')
    if (words.length > 5) result[0].content = '…' + words.slice(-5).join(' ')
  }
  let remaining = 15
  for (const [i, block] of result.entries()) {
    const words = block.content.split(' ')
    if (words.length > remaining) {
      block.content = words.slice(0, remaining).join(' ').trimEnd()
      if (!/[.,…]$/.test(block.content)) block.content += '…'
      return result.slice(0, i + 1)
    }
    remaining -= words.length - 1
  }
  return result
}
