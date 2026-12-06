import { createContentHighlighter, type SortedResult } from 'fumadocs-core/search'
import type { SearchClient } from 'fumadocs-core/search/client'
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
  heading?: string
  breadcrumbs?: string[]
}

/**
 * One page row per hit (the index is distinct on page_id), followed by the
 * matched section when the hit is a heading rather than the page intro. This is
 * the same page-then-fragments shape lib/search-ranking.ts returns for Orama.
 */
export function mapHitsToResults(hits: SearchHit[], query: string): SortedResult[] {
  const highlighter = createContentHighlighter(query)
  const seen = new Set<string>()
  const list: SortedResult[] = []
  for (const hit of hits) {
    if (!hit?.page_id || !hit.url || seen.has(hit.page_id)) continue
    seen.add(hit.page_id)
    const pageUrl = hit.url.split('#')[0]
    list.push({
      id: hit.page_id,
      type: 'page',
      content: highlighter.highlightMarkdown(hit.title || pageUrl),
      breadcrumbs: hit.breadcrumbs,
      url: pageUrl,
    })
    if (hit.heading && hit.url !== pageUrl) {
      list.push({
        id: hit.id,
        type: 'heading',
        content: highlighter.highlightMarkdown(hit.heading),
        breadcrumbs: hit.breadcrumbs,
        url: hit.url,
      })
    }
  }
  return list
}

/** Queries the hosted index; rejects on timeout, HTTP errors and malformed bodies. */
export async function searchDocsApi(
  query: string,
  config: DocsSearchApiConfig,
  { timeoutMs = DOCS_SEARCH_API_TIMEOUT_MS, fetchImpl = fetch } = {},
): Promise<SortedResult[]> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchImpl(`${config.url}/indexes/${indexConfig.uid}/search`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...indexConfig.search, q: query }),
      signal: controller.signal,
    })
    if (!res.ok) throw new Error(`docs search API returned ${res.status}`)
    const body = (await res.json()) as { hits?: unknown }
    if (!Array.isArray(body?.hits)) throw new Error('docs search API returned no hits array')
    return mapHitsToResults(body.hits as SearchHit[], query)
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
