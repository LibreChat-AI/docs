import { expect, test } from '@playwright/test'

const cases = [
  ['/', 'en'],
  ['/ja', 'ja'],
  ['/docs', 'en'],
  ['/ja/docs', 'ja'],
  ['/pt-BR/docs', 'pt-BR'],
  // No translation exists, so the English page is served.
  ['/zh/docs/user_guides/automations', 'en'],
  ['/blog', 'en'],
] as const

test.describe('HTML language', () => {
  for (const [path, lang] of cases) {
    test(`${path} is marked as ${lang}`, async ({ request }) => {
      const response = await request.get(path, { headers: { 'Accept-Language': 'en' } })

      expect(response.ok()).toBe(true)
      expect(await response.text()).toMatch(new RegExp(`<html[^>]*\\slang="${lang}"`))
    })
  }
})
