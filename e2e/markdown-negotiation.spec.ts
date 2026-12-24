import { expect, test } from '@playwright/test'

function varyTokens(varyHeader: string | undefined): string[] {
  return (varyHeader ?? '')
    .split(',')
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean)
}

test.describe('Markdown content negotiation', () => {
  test('@scenario:homepage-serves-html-default serves HTML from the homepage by default', async ({
    request,
  }) => {
    const response = await request.get('/', {
      headers: { 'Accept-Language': 'en' },
    })

    expect(response.ok()).toBe(true)
    expect(response.headers()['content-type']).toContain('text/html')
    expect(varyTokens(response.headers().vary)).not.toContain('accept')
  })

  test('@scenario:homepage-ignores-markdown-accept serves HTML from the homepage even when Markdown is preferred', async ({
    request,
  }) => {
    const response = await request.get('/', {
      headers: {
        Accept: 'text/markdown',
        'Accept-Language': 'en',
      },
      timeout: 60_000,
    })

    expect(response.ok()).toBe(true)
    expect(response.headers()['content-type']).toContain('text/html')
    expect(response.headers().link).toContain('</llms.txt>; rel="describedby"')
    expect(varyTokens(response.headers().vary)).not.toContain('accept')
  })

  test('@scenario:docs-negotiates-markdown-uncached serves uncached Markdown for content-negotiated docs requests', async ({
    request,
  }) => {
    const response = await request.get('/docs/local/docker', {
      headers: {
        Accept: 'text/markdown',
      },
    })

    expect(response.ok()).toBe(true)
    expect(response.headers()['content-type']).toContain('text/markdown')
    expect(response.headers()['cache-control']).toBe('private, no-store')
    expect(varyTokens(response.headers().vary)).toContain('accept')
  })

  test('@scenario:homepage-locale-redirect-ignores-markdown-accept keeps homepage locale redirects when Markdown is preferred', async ({
    request,
  }) => {
    const response = await request.get('/', {
      headers: {
        Accept: 'text/markdown',
        'Accept-Language': 'de-DE,de;q=0.9',
      },
      maxRedirects: 0,
    })

    expect(response.status()).toBe(307)
    expect(response.headers().location).toBe('/de')
    expect(response.headers()['cache-control']).toBe('private, no-store')
    expect(varyTokens(response.headers().vary)).toEqual(['cookie', 'accept-language'])
  })

  test('varies cached docs HTML on the Accept header', async ({ request }) => {
    const response = await request.get('/docs', {
      headers: { Accept: 'text/html' },
    })

    expect(response.ok()).toBe(true)
    expect(response.headers()['content-type']).toContain('text/html')
    expect(response.headers().vary).toContain('Accept')
  })
})

test.describe('Markdown search indexing', () => {
  test('keeps HTML pages indexable', async ({ request }) => {
    for (const path of ['/docs', '/docs/local/docker', '/ja/docs', '/blog']) {
      const response = await request.get(path, { headers: { Accept: 'text/html' } })

      expect(response.headers()['content-type'], path).toContain('text/html')
      expect(response.headers()['x-robots-tag'], path).toBeUndefined()
    }
  })

  test('marks Markdown addresses noindex', async ({ request }) => {
    for (const path of ['/docs.md', '/docs/local/docker.md', '/llms.mdx/docs/local/docker']) {
      const response = await request.get(path)

      expect(response.headers()['content-type'], path).toContain('text/markdown')
      expect(response.headers()['x-robots-tag'], path).toBe('noindex')
    }
  })

  test('leaves the Markdown answer of a page address without noindex', async ({ request }) => {
    const response = await request.get('/docs/local/docker', {
      headers: { Accept: 'text/markdown' },
    })

    expect(response.headers()['content-type']).toContain('text/markdown')
    expect(response.headers()['x-robots-tag']).toBeUndefined()
  })
})
