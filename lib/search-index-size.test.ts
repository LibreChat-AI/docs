/**
 * Guards the size of the prerendered search index. Vercel fails a deployment
 * whose prerendered response is over 20 MB (FALLBACK_BODY_TOO_LARGE), which
 * stops the whole site from being published, so this fails well before that.
 *
 * It runs the real route over the real English docs, the largest index because
 * every other locale holds only its translated pages. The one stand-in is for
 * the MDX bundler: fumadocs' `structure` extracts each page's text, with the
 * same plugin source.config.ts adds for OptionTable rows.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import matter from 'gray-matter'
import { structure } from 'fumadocs-core/mdx-plugins'
import remarkMdx from 'remark-mdx'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/source', async () => {
  const { loader } = await import('fumadocs-core/source')
  const { i18n } = await import('@/lib/i18n')
  const { remarkOptionTableStructure } = await import('@/lib/option-table-structure')

  const root = resolve(__dirname, '../content/docs')
  const translated = new RegExp(`\\.(${i18n.languages.join('|')})\\.(mdx|json)$`)

  const files = readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((path) => /\.mdx$|(^|\/)meta\.json$/.test(path) && !translated.test(path))
    .sort()
    .map((path) => {
      const source = readFileSync(resolve(root, path), 'utf8')
      if (path.endsWith('.json')) {
        return { type: 'meta' as const, path, data: JSON.parse(source) }
      }
      const { data, content } = matter(source)
      const structuredData = structure(content, [remarkMdx, remarkOptionTableStructure])
      return {
        type: 'page' as const,
        path,
        data: {
          title: data.title as string,
          description: data.description as string | undefined,
          load: async () => ({ structuredData }),
          structuredData: async () => structuredData,
        },
      }
    })

  return { docsSource: loader({ baseUrl: '/docs', i18n, source: { files } }) }
})

const LIMIT_BYTES = 20_000_000
const BUDGET_BYTES = 15_000_000

describe('search index size', () => {
  it('stays far below the limit for a prerendered response', { timeout: 120_000 }, async () => {
    const { GET } = await import('@/app/api/search/[lang]/route')
    const response = await GET(new Request('https://www.librechat.ai/api/search/en'), {
      params: Promise.resolve({ lang: 'en' }),
    })
    const body = await response.text()
    const bytes = Buffer.byteLength(body)

    // An index built from nothing would pass any budget.
    expect(JSON.parse(body).data.en.pages.length).toBeGreaterThan(200)
    expect(
      bytes,
      `/api/search/en (app/api/search/[lang]/route.ts) is ${bytes} bytes. Vercel refuses to ` +
        `publish a prerendered response over ${LIMIT_BYTES} bytes, and the budget here is ` +
        `${BUDGET_BYTES}. Make the format in lib/search-index.ts smaller.`,
    ).toBeLessThan(BUDGET_BYTES)
  })
})
