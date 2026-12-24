import { describe, expect, it } from 'vitest'
import { isPageAddress } from './sitemap.cjs'

describe('isPageAddress', () => {
  it.each(['/', '/ja', '/docs', '/docs/api', '/docs/toolkit', '/blog', '/subscribe'])(
    'keeps the page %s',
    (path) => {
      expect(isPageAddress(path)).toBe(true)
    },
  )

  it.each([
    '/llms.mdx/docs',
    '/llms.mdx/docs/local/docker',
    '/api/github-stats',
    '/api/search/en',
    '/.well-known/api-catalog',
    '/openapi.json',
    '/auth.md',
    '/llms.txt',
    '/llms-full.txt',
    '/unsubscribe',
    '/toolkit',
    '/toolkit/yaml-checker',
  ])('drops %s, which is not a page', (path) => {
    expect(isPageAddress(path)).toBe(false)
  })
})
