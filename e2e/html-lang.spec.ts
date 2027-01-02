import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from './fixtures'

const DOCS_DIR = join(process.cwd(), 'content/docs')
const LOCALES = ['zh', 'es', 'fr', 'de', 'ja', 'pt-BR', 'it', 'nl', 'pl', 'vi', 'ko', 'id', 'tr']

/** A docs page that one language has no translation for, or undefined once all are translated. */
function untranslatedPath(): string | undefined {
  const pages = readdirSync(DOCS_DIR, { recursive: true, encoding: 'utf8' })
    .filter((file) => /(^|\/)[^./]+\.mdx$/.test(file) && !/(^|\/)index\.mdx$/.test(file))
    .map((file) => file.slice(0, -'.mdx'.length))
    .sort()
  for (const page of pages) {
    const locale = LOCALES.find((lang) => !existsSync(join(DOCS_DIR, `${page}.${lang}.mdx`)))
    if (locale) return `/${locale}/docs/${page}`
  }
  return undefined
}

const untranslated = untranslatedPath()

const cases: [path: string, lang: string][] = [
  ['/', 'en'],
  ['/ja', 'ja'],
  ['/docs', 'en'],
  ['/ja/docs', 'ja'],
  ['/pt-BR/docs', 'pt-BR'],
  // No translation exists, so the English page is served.
  ...(untranslated ? [[untranslated, 'en'] as [string, string]] : []),
  ['/blog', 'en'],
]

test.describe('HTML language', () => {
  for (const [path, lang] of cases) {
    test(`${path} is marked as ${lang}`, async ({ request }) => {
      const response = await request.get(path, { headers: { 'Accept-Language': 'en' } })

      expect(response.ok()).toBe(true)
      expect(await response.text()).toMatch(new RegExp(`<html[^>]*\\slang="${lang}"`))
    })
  }
})
