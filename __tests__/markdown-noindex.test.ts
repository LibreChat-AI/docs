import { unstable_getResponseFromNextConfig } from 'next/experimental/testing/server'
import { describe, expect, it } from 'vitest'
import nextConfig from '../next.config.mjs'

async function robotsTag(path: string, headers: Record<string, string> = {}) {
  const response = await unstable_getResponseFromNextConfig({
    url: `https://www.librechat.ai${path}`,
    nextConfig,
    headers,
  })
  return response.headers.get('x-robots-tag')
}

describe('X-Robots-Tag', () => {
  it.each([
    '/docs.md',
    '/docs/local/docker.md',
    '/docs/local/docker.mdx',
    '/llms.mdx/docs',
    '/llms.mdx/docs/local/docker',
    '/auth.md',
  ])('keeps the Markdown address %s out of search indexes', async (path) => {
    expect(await robotsTag(path)).toBe('noindex')
  })

  it.each(['/', '/docs', '/docs/local/docker', '/ja/docs', '/blog', '/llms.txt', '/robots.txt'])(
    'leaves %s indexable',
    async (path) => {
      expect(await robotsTag(path)).toBeNull()
    },
  )

  it('adds nothing to a page address asked for as Markdown, which shares a cache key with the HTML', async () => {
    expect(await robotsTag('/docs/local/docker', { accept: 'text/markdown' })).toBeNull()
    expect(await robotsTag('/docs', { accept: 'text/markdown' })).toBeNull()
  })
})
