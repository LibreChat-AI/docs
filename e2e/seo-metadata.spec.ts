import { expect, test } from '@playwright/test'

const SITE = 'https://www.librechat.ai'

test.describe('Canonical and breadcrumbs', () => {
  for (const path of ['/about', '/authors', '/authors/danny', '/blog', '/changelog']) {
    test(`${path} names itself as canonical and describes its trail`, async ({ request }) => {
      const html = await (await request.get(path)).text()

      expect(html).toContain(`<link rel="canonical" href="${SITE}${path}"/>`)

      const data = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)]
      const trail = data
        .flatMap((match) => JSON.parse(match[1]))
        .find((item) => item['@type'] === 'BreadcrumbList')
      expect(trail?.itemListElement.at(-1).item).toBe(`${SITE}${path}`)
    })
  }
})

test.describe('Home page titles', () => {
  for (const path of ['/', '/de']) {
    test(`${path} names LibreChat once`, async ({ request }) => {
      const html = await (await request.get(path)).text()
      const title = html.match(/<title>(.*?)<\/title>/)?.[1] ?? ''

      expect(title.match(/LibreChat/g)).toHaveLength(1)
    })
  }
})
