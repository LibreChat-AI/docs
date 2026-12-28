import { create, insertMultiple } from '@orama/orama'
import { describe, expect, it } from 'vitest'
import { mapHitsToResults } from './docs-search-api'
import { staticResults } from './search-client'
import { excerpt } from './search-excerpt'

const page = { id: 'guide', page_id: 'guide', title: 'Guide', url: '/docs/guide' }
const text = (parts: ReturnType<typeof excerpt>) => parts?.map((part) => part.content).join('')

describe('search excerpts', () => {
  it('keeps the matched section and highlights a corrected spelling alongside a legacy result', () => {
    const rows = mapHitsToResults(
      [
        {
          ...page,
          heading: 'Install',
          url: '/docs/guide#install',
          _formatted: { content: 'Install \uE000Docker\uE001 here.' },
        },
        { ...page, id: 'other', page_id: 'other', url: '/docs/other' },
      ],
      'dockre',
    )
    expect(rows.map((row) => row.url)).toEqual(['/docs/guide#install', '/docs/other'])
    expect(rows[0].section).toBe('Install')
    expect(
      rows[0].excerpt?.filter((part) => part.styles?.highlight).map((part) => part.content),
    ).toEqual(['Docker'])
    expect(rows[1].excerpt).toBeUndefined()
  })

  it('highlights whole words and keys without marking shared prefixes', () => {
    const marked = (query: string) =>
      excerpt(
        '\uE000CREDS\uE001_\uE000KEY\uE001 CREDS_IV keys RESET_PASSWORD_WINDOW password',
        query,
      )
        ?.filter((part) => part.styles?.highlight)
        .map((part) => part.content)
    expect(marked('CREDS_KEY')).toEqual(['CREDS_KEY'])
    expect(marked('reset password')).toEqual(['password'])
    expect(text(excerpt('Default: 2.…', 'default'))).toBe('Default: 2.')
  })

  it('uses the opening sentence or description when no words match', () => {
    expect(text(excerpt('Start here. Then continue.', 'begin'))).toBe('Start here.')
    const [row] = mapHitsToResults(
      [{ ...page, _formatted: { content: '   ', description: 'Start here.' } }],
      'begin',
    )
    expect(text(row.excerpt)).toBe('Start here.')
  })

  it('removes imports, tags, Markdown and table separators without losing a key', () => {
    const source = [
      "import Box from './Box'",
      '<Box>**Config**</Box>',
      '| --- | --- |',
      '| `CREDS_KEY` | [Details](/guide) |',
      '```yaml',
      '```',
    ].join('\n')
    expect(text(excerpt(source, 'CREDS_KEY'))).toBe('Config CREDS_KEY Details')
  })

  it('shows one anchored excerpt for a static text hit even when its heading did not match', async () => {
    const db = create({
      schema: { id: 'string', page_id: 'string', type: 'string', url: 'string', content: 'string' },
    })
    const url = '/fr/docs/guide#installer'
    await insertMultiple(db, [
      { ...page, url: '/fr/docs/guide', type: 'page', content: 'Guide' },
      { ...page, id: 'guide-0', url, type: 'heading', content: 'Installer' },
      { ...page, id: 'guide-1', url, type: 'text', content: 'Installer Docker ici.' },
    ])
    const [exact] = await staticResults(db, 'guide')
    expect(exact.url).toBe('/fr/docs/guide')
    const rows = await staticResults(db, 'docker')
    expect(rows.map((row) => [row.url, row.section, text(row.excerpt)])).toEqual([
      [url, 'Installer', 'Installer Docker ici.'],
    ])
  })
})
