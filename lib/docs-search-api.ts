import type { SortedResult } from 'fumadocs-core/search'
import type { SearchClient } from 'fumadocs-core/search/client'
import { excerpt, type DocsResult } from '@/lib/search-excerpt'
import indexConfig from '@/lib/docs-search-index.json'

/**
 * Hosted hybrid search (Meilisearch) for English docs, behind a flag.
 *
 * Enabled only when both NEXT_PUBLIC_DOCS_SEARCH_API (base URL that forwards
 * `POST /indexes/docs/search`) and NEXT_PUBLIC_DOCS_SEARCH_KEY (a search-only
 * key) are set at build time, and only for the `en` locale. Every other case,
 * and every failed or slow request, uses the static Orama search instead.
 */

export type DocsSearchApiConfig = { url: string; key: string }

export const DOCS_SEARCH_API_TIMEOUT_MS = 800
/** After a failure, skip the API for this long so every keystroke does not wait out the timeout. */
export const DOCS_SEARCH_API_COOLDOWN_MS = 60_000

/** Reads the public flag. Next only inlines `process.env.NEXT_PUBLIC_*` accessed literally. */
export function getDocsSearchApiConfig(
  url = process.env.NEXT_PUBLIC_DOCS_SEARCH_API,
  key = process.env.NEXT_PUBLIC_DOCS_SEARCH_KEY,
): DocsSearchApiConfig | undefined {
  const base = url?.trim().replace(/\/+$/, '')
  const token = key?.trim()
  if (!base || !token) return undefined
  return { url: base, key: token }
}

export type SearchHit = {
  id: string
  page_id: string
  url: string
  title: string
  _formatted?: { content?: string; description?: string }
  heading?: string
  breadcrumbs?: string[]
}

/** Older snapshots have no formatted text. Keep their page and section links intact. */
export function mapHitsToResults(hits: SearchHit[], query: string): DocsResult[] {
  const seen = new Set<string>()
  const list: DocsResult[] = []
  for (const hit of hits) {
    if (!hit?.page_id || !hit.url || seen.has(hit.page_id)) continue
    seen.add(hit.page_id)
    const pageUrl = hit.url.split('#')[0]
    const section = hit.url === pageUrl ? undefined : hit.heading
    const page: DocsResult = {
      id: hit.page_id,
      type: 'page',
      content: hit.title || pageUrl,
      breadcrumbs: hit.breadcrumbs,
      url: pageUrl,
    }
    list.push(page)
    const snippet =
      excerpt(hit._formatted?.content, query) ?? excerpt(hit._formatted?.description, query)
    if (snippet) {
      page.excerpt = snippet
      page.section = section
      if (section) page.url = hit.url
    } else if (section) {
      list.push({
        id: hit.id,
        type: 'heading',
        content: section,
        url: hit.url,
        breadcrumbs: hit.breadcrumbs,
      })
    }
  }
  return list
}

const STOP_WORDS = new Set(indexConfig.settings.stopWords)

function wordsOf(text: string) {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 1 && !STOP_WORDS.has(word))
}

// A question may have a useful semantic answer even without a shared word
// in the top title. Keep those candidates instead of treating it as a typo.
function rankQuestion(hits: SearchHit[], query: string): SearchHit[] | undefined {
  const q = query.trim()
  if (
    q.split(/\s+/).length < 3 ||
    !(/^(how|what|where|why|when|which|can|could|does|do|is|are)\b/i.test(q) || q.endsWith('?'))
  )
    return
  const terms = new Set(wordsOf(q))
  if (!terms.size) return
  const overlap = (text: string) => wordsOf(text).filter((word) => terms.has(word)).length
  return hits
    .filter((hit) => hit?.page_id && hit.url)
    .map((hit, rank) => {
      // Measured in positions gained against the original hybrid order.
      const guide = /^(features|user_guides)\//.test(hit.page_id)
      const score =
        5 * overlap(hit.title ?? '') + 2 * overlap(hit.heading ?? '') + (guide ? 3 : 0) - rank
      return { hit, score }
    })
    .sort((a, b) => b.score - a.score)
    .map(({ hit }) => hit)
}

/** True when any meaningful query word appears in the hit's title, heading, breadcrumbs or URL. */
export function hasLexicalMatch(hit: SearchHit | undefined, query: string): boolean {
  const words = wordsOf(query)
  if (!hit || words.length === 0) return true
  const haystack = [hit.title, hit.heading, ...(hit.breadcrumbs ?? []), hit.url]
    .join(' ')
    .toLowerCase()
  return words.some((word) => haystack.includes(word))
}

// Environment names also occur in setup examples. Prefer a reference page
// only if the engine already placed it in the first three results.
function preferConfiguration(hits: SearchHit[], query: string) {
  if (!/^[A-Z][A-Z0-9]*_[A-Z0-9_]+$/.test(query.trim())) return hits
  const index = hits.slice(0, 3).findIndex((hit) => hit?.page_id?.startsWith('configuration/'))
  if (index <= 0) return hits
  return [hits[index], ...hits.slice(0, index), ...hits.slice(index + 1)]
}

async function fetchHits(
  query: string,
  config: DocsSearchApiConfig,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
  semanticRatio?: number,
): Promise<SearchHit[]> {
  const params = { ...indexConfig.search, q: query }
  if (semanticRatio !== undefined) params.hybrid = { ...params.hybrid, semanticRatio }
  const res = await fetchImpl(`${config.url}/indexes/${indexConfig.uid}/search`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    signal,
  })
  if (!res.ok) throw new Error(`docs search API returned ${res.status}`)
  const body = (await res.json()) as { hits?: unknown }
  if (!Array.isArray(body?.hits)) throw new Error('docs search API returned no hits array')
  return body.hits as SearchHit[]
}

/**
 * Queries the hosted index; rejects on timeout, HTTP errors and malformed bodies.
 *
 * Questions keep their hybrid candidates and use title, section and guide matches.
 * For other queries, semantic matching ranks typos badly ("deepssek" finds unrelated pages). When
 * the top hybrid hit shares no word with the query, a second keyword-only
 * request (semanticRatio 0) re-ranks it, which tolerates typos. Both requests
 * share one timeout; if the second one fails, the hybrid hits are returned.
 */
export async function searchDocsApi(
  query: string,
  config: DocsSearchApiConfig,
  { timeoutMs = DOCS_SEARCH_API_TIMEOUT_MS, fetchImpl = fetch } = {},
): Promise<SortedResult[]> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const hybrid = await fetchHits(query, config, fetchImpl, controller.signal)
    const ranked = rankQuestion(hybrid, query)
    let hits = ranked ?? hybrid
    // A misspelling can leave even the best reranked candidate unrelated.
    if (!hasLexicalMatch(hits[0], query)) {
      try {
        const keyword = await fetchHits(query, config, fetchImpl, controller.signal, 0)
        if (keyword.length > 0) hits = keyword
      } catch {
        // Keep the candidate order when the keyword request fails or runs out of time.
      }
    }
    return mapHitsToResults(preferConfiguration(hits, query), query)
  } finally {
    clearTimeout(timer)
  }
}

type HybridOptions = {
  locale: string
  config: DocsSearchApiConfig | undefined
  fallback: SearchClient
  fetchImpl?: typeof fetch
  timeoutMs?: number
  now?: () => number
}

let apiDownUntil = 0

/** Test hook: forget a previous failure. */
export function resetDocsSearchApiCooldown() {
  apiDownUntil = 0
}

/**
 * Wraps the static client: English queries go to the hosted API when it is
 * configured and healthy; anything else, or any API failure, runs `fallback`.
 */
export function withDocsSearchApi({
  locale,
  config,
  fallback,
  fetchImpl,
  timeoutMs,
  now = Date.now,
}: HybridOptions): SearchClient {
  if (locale !== 'en' || !config) return fallback
  return {
    deps: fallback.deps,
    async search(query) {
      if (!query.trim()) return []
      if (now() >= apiDownUntil) {
        try {
          return await searchDocsApi(query, config, { fetchImpl, timeoutMs })
        } catch {
          apiDownUntil = now() + DOCS_SEARCH_API_COOLDOWN_MS
        }
      }
      return fallback.search(query)
    },
  }
}
