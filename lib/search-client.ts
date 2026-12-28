import { create, getByID, load, type AnyOrama } from '@orama/orama'
import type { SearchClient } from 'fumadocs-core/search/client'
import { SEARCH_LANGUAGE_BY_LOCALE } from '@/lib/search-languages'
import { excerpt, type DocsResult } from '@/lib/search-excerpt'
import { searchRanked } from '@/lib/search-ranking'
import { getDocsSearchApiConfig, withDocsSearchApi } from '@/lib/docs-search-api'
import { unpackSearchIndex, type PackedSearchIndex } from '@/lib/search-index'

/**
 * Build the same locale-specific tokenizer used by the static search route.
 * Search queries and the generated index must use matching tokenizers.
 */
export async function initOrama(locale?: string): Promise<AnyOrama> {
  if (locale === 'zh') {
    const { createTokenizer } = await import('@orama/tokenizers/mandarin')
    return create({ schema: { _: 'string' }, components: { tokenizer: createTokenizer() } })
  }
  if (locale === 'ja') {
    const { createTokenizer } = await import('@orama/tokenizers/japanese')
    return create({ schema: { _: 'string' }, components: { tokenizer: createTokenizer() } })
  }
  if (locale === 'ko') {
    const { createKoreanTokenizer } = await import('@/lib/unicode-tokenizer')
    return create({ schema: { _: 'string' }, components: { tokenizer: createKoreanTokenizer() } })
  }
  if (locale === 'pl') {
    const { createPolishTokenizer } = await import('@/lib/unicode-tokenizer')
    return create({ schema: { _: 'string' }, components: { tokenizer: createPolishTokenizer() } })
  }
  if (locale === 'vi') {
    const { createVietnameseTokenizer } = await import('@/lib/unicode-tokenizer')
    return create({
      schema: { _: 'string' },
      components: { tokenizer: createVietnameseTokenizer() },
    })
  }

  return create({
    schema: { _: 'string' },
    language: SEARCH_LANGUAGE_BY_LOCALE[locale ?? 'en'] ?? 'english',
  })
}

// One download per locale per page load, shared by every client. A failed
// download is evicted so the next query can retry.
const dbCache = new Map<string, Promise<AnyOrama | undefined>>()

function getLocaleDB(locale: string): Promise<AnyOrama | undefined> {
  let cached = dbCache.get(locale)
  if (!cached) {
    cached = (async () => {
      const res = await fetch(`/api/search/${encodeURIComponent(locale)}`)
      if (!res.ok) throw new Error(`failed to fetch search index for "${locale}": ${res.status}`)
      const exported = (await res.json()) as { data: Record<string, PackedSearchIndex> }
      const data = exported.data[locale]
      if (!data) return undefined
      const db = await initOrama(locale)
      load(db, unpackSearchIndex(data) as Parameters<typeof load>[1])
      return db
    })()
    cached.catch(() => dbCache.delete(locale))
    dbCache.set(locale, cached)
  }
  return cached
}

/**
 * Static search over the per-locale index, ranked by page (see
 * lib/search-ranking.ts) instead of fumadocs' per-fragment ordering. English
 * queries use the hosted hybrid index first when NEXT_PUBLIC_DOCS_SEARCH_API is
 * set (lib/docs-search-api.ts) and fall back to this static search.
 */
export function createDocsSearchClient(locale: string): SearchClient {
  const staticClient: SearchClient = {
    deps: [locale],
    async search(query) {
      const db = await getLocaleDB(locale)
      return db ? staticResults(db, query, locale) : []
    },
  }
  return withDocsSearchApi({ locale, config: getDocsSearchApiConfig(), fallback: staticClient })
}

// Fumadocs numbers fragments under each page (see search-index.ts). The best
// text match can belong to a heading that did not itself match the query.
export async function staticResults(
  db: AnyOrama,
  query: string,
  locale = 'en',
): Promise<DocsResult[]> {
  const ranked = await searchRanked(db, query, { maxFragmentsPerPage: 1 })
  const pages: DocsResult[] = []
  for (const [i, page] of ranked.entries()) {
    if (page.type !== 'page') continue
    const exactTitle = page.content.toLowerCase() === query.trim().toLowerCase()
    const best = exactTitle ? undefined : ranked[i + 1]
    const url = best && best.type !== 'page' ? best.url : page.url
    let heading = best?.type === 'heading' ? best.content : undefined
    let text = best?.type === 'text' ? best.content : undefined
    let description: string | undefined
    for (let j = 0; !text || text.length < 20 || (!heading && url !== page.url); j++) {
      const doc = getByID(db, `${page.id}-${j}`)
      if (doc?.page_id !== page.id) break
      if (j === 0 && doc.type === 'text' && doc.url === page.url) description = doc.content
      if (doc.url !== url) continue
      if (doc.type === 'heading') heading = doc.content
      if (
        doc.type === 'text' &&
        (!text ||
          (doc.content.length > text.length &&
            doc.content.toLowerCase().includes(query.toLowerCase())))
      ) {
        text = doc.content
      }
    }
    pages.push({
      ...page,
      url,
      section: heading,
      excerpt: excerpt(text, query, locale) ?? excerpt(description, query, locale),
    })
  }
  return pages
}
