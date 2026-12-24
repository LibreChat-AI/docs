import type * as PageTree from 'fumadocs-core/page-tree'
import { describe, expect, it } from 'vitest'
import { compactLocales, localesForSlug, withoutFileRefs } from './docs-client-data'

describe('withoutFileRefs', () => {
  it('drops the file paths at every level and keeps what the sidebar shows', () => {
    const tree: PageTree.Root = {
      name: 'Docs',
      children: [
        { type: 'separator', name: 'Guides' },
        {
          type: 'folder',
          name: 'Features',
          $ref: { folder: 'features' },
          index: { type: 'page', name: 'Features', url: '/docs/features', $ref: 'index.mdx' },
          children: [
            {
              type: 'page',
              name: 'Agents',
              description: 'Build agents',
              url: '/docs/features/agents',
              $ref: 'features/agents.mdx',
            },
          ],
        },
      ],
    }

    expect(withoutFileRefs(tree)).toStrictEqual({
      name: 'Docs',
      children: [
        { type: 'separator', name: 'Guides' },
        {
          type: 'folder',
          name: 'Features',
          index: { type: 'page', name: 'Features', url: '/docs/features' },
          children: [
            {
              type: 'page',
              name: 'Agents',
              description: 'Build agents',
              url: '/docs/features/agents',
            },
          ],
        },
      ],
    })
  })
})

describe('locale availability', () => {
  const languages = ['en', 'de', 'ja']
  const bySlug = { '': ['en', 'de', 'ja'], 'features/agents': ['en', 'ja'] }
  const availability = compactLocales(bySlug, languages)
  const lookup = (slug: string) => localesForSlug(availability, slug, languages, 'en')

  it('answers the same locales as the full map', () => {
    expect(lookup('')).toEqual(['en', 'de', 'ja'])
    expect(lookup('features/agents')).toEqual(['en', 'ja'])
  })

  it('offers only English for an untranslated slug', () => {
    expect(lookup('features/settings')).toEqual(['en'])
  })
})
