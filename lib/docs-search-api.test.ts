import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SearchClient } from 'fumadocs-core/search/client'
import {
  DOCS_SEARCH_API_COOLDOWN_MS,
  getDocsSearchApiConfig,
  mapHitsToResults,
  resetDocsSearchApiCooldown,
  searchDocsApi,
  withDocsSearchApi,
  type SearchHit,
} from '@/lib/docs-search-api'

const config = { url: 'https://search.example.com', key: 'search-only' }

const hits: SearchHit[] = [
  {
    id: 'configuration__dotenv--port',
    page_id: 'configuration/dotenv',
    url: '/docs/configuration/dotenv#port',
    title: 'Environment Variables',
    heading: 'Port',
    breadcrumbs: ['Configuration'],
  },
  {
    id: 'local__docker',
    page_id: 'local/docker',
    url: '/docs/local/docker',
    title: 'Docker',
    heading: '',
    breadcrumbs: ['Local'],
  },
]

function okResponse(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200 })
}

function staticFallback(): SearchClient & { search: ReturnType<typeof vi.fn> } {
  return {
    deps: ['en'],
    search: vi.fn(async () => [
      { id: 'orama', type: 'page' as const, content: 'Orama', url: '/docs' },
    ]),
  }
}

describe('getDocsSearchApiConfig', () => {
  it('is off unless both the URL and the key are set', () => {
    expect(getDocsSearchApiConfig(undefined, undefined)).toBeUndefined()
    expect(getDocsSearchApiConfig('https://search.example.com', '')).toBeUndefined()
    expect(getDocsSearchApiConfig('  ', 'key')).toBeUndefined()
    expect(getDocsSearchApiConfig('https://search.example.com/', ' key ')).toEqual({
      url: 'https://search.example.com',
      key: 'key',
    })
  })
})

describe('mapHitsToResults', () => {
  it('emits a page row per hit plus the matched section', () => {
    const results = mapHitsToResults(hits, 'port')
    expect(results.map((r) => [r.type, r.id, r.url])).toEqual([
      ['page', 'configuration/dotenv', '/docs/configuration/dotenv'],
      ['heading', 'configuration__dotenv--port', '/docs/configuration/dotenv#port'],
      ['page', 'local/docker', '/docs/local/docker'],
    ])
    expect(results[0].breadcrumbs).toEqual(['Configuration'])
    // highlighted with the same markdown highlighter as the static search
    expect(JSON.stringify(results[1].content)).toContain('Port')
  })

  it('drops duplicate pages and malformed hits', () => {
    const results = mapHitsToResults(
      [hits[1], { ...hits[1], id: 'other' }, { id: 'x' } as unknown as SearchHit],
      'docker',
    )
    expect(results).toHaveLength(1)
  })
})

describe('searchDocsApi', () => {
  it('posts a hybrid query with the search key', async () => {
    const fetchImpl = vi.fn(async () => okResponse({ hits }))
    await searchDocsApi('port', config, { fetchImpl })
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://search.example.com/indexes/docs/search')
    expect(init.method).toBe('POST')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer search-only')
    const body = JSON.parse(init.body as string)
    expect(body).toMatchObject({ q: 'port', hybrid: { embedder: 'bge', semanticRatio: 0.5 } })
  })

  it('re-ranks with a keyword-only request when the top hit has no query word', async () => {
    const unrelated = [{ ...hits[1], page_id: 'other', url: '/docs/other', title: 'Traefik' }]
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(okResponse({ hits: unrelated }))
      .mockResolvedValueOnce(okResponse({ hits }))
    const results = await searchDocsApi('docker', config, { fetchImpl })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    const [, init] = fetchImpl.mock.calls[1] as unknown as [string, RequestInit]
    expect(JSON.parse(init.body as string).hybrid.semanticRatio).toBe(0)
    expect(results[0].url).toBe('/docs/configuration/dotenv')
  })

  it('keeps the hybrid order when the keyword request fails or the top hit matches', async () => {
    const unrelated = [{ ...hits[1], page_id: 'other', url: '/docs/other', title: 'Traefik' }]
    const failing = vi
      .fn()
      .mockResolvedValueOnce(okResponse({ hits: unrelated }))
      .mockResolvedValueOnce(new Response('no', { status: 500 }))
    const results = await searchDocsApi('docker', config, { fetchImpl: failing })
    expect(results[0].url).toBe('/docs/other')

    const matching = vi.fn(async () => okResponse({ hits }))
    await searchDocsApi('environment', config, { fetchImpl: matching })
    expect(matching).toHaveBeenCalledTimes(1)
  })

  it('keeps a direct answer to a full question ahead of incidental references', async () => {
    const answer = {
      id: 'files',
      page_id: 'features/files',
      url: '/docs/features/files',
      title: 'Uploaded Files',
    }
    const results = await searchDocsApi('where can I find uploaded files?', config, {
      fetchImpl: async (_, init) =>
        okResponse({
          hits: JSON.parse(String(init?.body)).hybrid.semanticRatio ? [...hits, answer] : hits,
        }),
    })
    expect(results[0].url).toBe(answer.url)
  })

  it('recovers a misspelled name absent from the hybrid answers to a question', async () => {
    const results = await searchDocsApi('how do I install dockre?', config, {
      fetchImpl: async (_, init) =>
        okResponse({
          hits: JSON.parse(String(init?.body)).hybrid.semanticRatio ? [hits[0]] : [hits[1]],
        }),
    })
    expect(results[0].url).toBe('/docs/local/docker')
  })

  it('prefers a top configuration match for an environment key', async () => {
    const results = await searchDocsApi('CREDS_KEY', config, {
      fetchImpl: async () => okResponse({ hits: [hits[1], hits[0]] }),
    })
    expect(results[0].url).toBe('/docs/configuration/dotenv')
  })

  it('rejects on HTTP errors and bodies without hits', async () => {
    await expect(
      searchDocsApi('x', config, { fetchImpl: async () => new Response('no', { status: 403 }) }),
    ).rejects.toThrow('403')
    await expect(
      searchDocsApi('x', config, { fetchImpl: async () => okResponse({ message: 'nope' }) }),
    ).rejects.toThrow('hits')
  })

  it('aborts after the timeout', async () => {
    const fetchImpl = (_url: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      })
    await expect(searchDocsApi('x', config, { fetchImpl, timeoutMs: 10 })).rejects.toThrow(
      'aborted',
    )
  })
})

describe('withDocsSearchApi', () => {
  beforeEach(() => resetDocsSearchApiCooldown())
  afterEach(() => vi.restoreAllMocks())

  it('returns the static client unchanged when the flag is off', () => {
    const fallback = staticFallback()
    expect(withDocsSearchApi({ locale: 'en', config: undefined, fallback })).toBe(fallback)
  })

  it('always uses the static client for non-English locales', () => {
    const fallback = staticFallback()
    expect(withDocsSearchApi({ locale: 'de', config, fallback })).toBe(fallback)
  })

  it('uses the API for English and skips the static index', async () => {
    const fallback = staticFallback()
    const client = withDocsSearchApi({
      locale: 'en',
      config,
      fallback,
      fetchImpl: async () => okResponse({ hits }),
    })
    const results = await client.search('port')
    expect(results[0].id).toBe('configuration/dotenv')
    expect(fallback.search).not.toHaveBeenCalled()
  })

  it('falls back on errors and backs off for the cooldown', async () => {
    let now = 1_000
    const fetchImpl = vi.fn(async () => {
      throw new Error('network down')
    })
    const fallback = staticFallback()
    const client = withDocsSearchApi({
      locale: 'en',
      config,
      fallback,
      fetchImpl,
      now: () => now,
    })

    expect((await client.search('port'))[0].id).toBe('orama')
    expect(fetchImpl).toHaveBeenCalledTimes(1)

    now += DOCS_SEARCH_API_COOLDOWN_MS - 1
    expect((await client.search('port'))[0].id).toBe('orama')
    expect(fetchImpl).toHaveBeenCalledTimes(1)

    now += 1
    await client.search('port')
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('falls back when the API is slower than the timeout', async () => {
    const fallback = staticFallback()
    const client = withDocsSearchApi({
      locale: 'en',
      config,
      fallback,
      timeoutMs: 10,
      fetchImpl: (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
        }),
    })
    expect((await client.search('port'))[0].id).toBe('orama')
  })
})
