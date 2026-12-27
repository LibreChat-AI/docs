import { create, insertMultiple, load, save, type AnyOrama } from '@orama/orama'
import { describe, expect, it } from 'vitest'
import { packSearchIndex, pruneSearchIndex, unpackSearchIndex } from '@/lib/search-index'
import { searchRanked } from '@/lib/search-ranking'

// Same shape fumadocs' createFromSource exports: every property is indexed and sorted, ids and
// urls derive from the page, and the client only searches `content`.
const schema = {
  content: 'string',
  page_id: 'string',
  type: 'string',
  breadcrumbs: 'string[]',
  tags: 'enum[]',
  url: 'string',
} as const

type Fragment = [type: 'text' | 'heading', content: string, urlSuffix?: string]

function page(url: string, title: string, ...fragments: Fragment[]) {
  return [
    {
      id: url,
      page_id: url,
      type: 'page',
      content: title,
      url,
      breadcrumbs: ['Docs'],
      tags: [] as string[],
    },
    ...fragments.map(([type, content, suffix = ''], i) => ({
      id: `${url}-${i}`,
      page_id: url,
      type,
      content,
      url: url + suffix,
      tags: [] as string[],
    })),
  ]
}

const docs = [
  ...page('/docs/docker', 'Docker', ['text', 'Run docker compose up']),
  // A page without fragments.
  ...page('/docs/empty', 'Empty'),
  ...page(
    '/docs/overview',
    'Overview',
    // A repeated word, a heading with an anchor and text under it.
    ['text', 'docker and docker again'],
    ['heading', 'Install the constructor', '#install'],
    ['text', 'Install docker first', '#install'],
  ),
]

const QUERIES = ['docker', 'doc', 'install', 'compose up', 'again', 'constructor', 'dokcer', 'none']

async function exported(documents: typeof docs, keepRepeats = false) {
  const tokenizer = { language: 'english', allowDuplicates: keepRepeats }
  const db = create({ schema, components: { tokenizer } })
  await insertMultiple(db, documents)
  return save(db)
}

function clientDb(data: unknown): AnyOrama {
  const db = create({ schema: { _: 'string' } })
  load(db, data as Parameters<typeof load>[1])
  return db
}

/** What the reader downloads and rebuilds: the packed index after a trip through JSON. */
function sent(full: unknown) {
  return unpackSearchIndex(JSON.parse(JSON.stringify(packSearchIndex(full))))
}

async function results(data: unknown) {
  const db = clientDb(data)
  return Promise.all(QUERIES.map((query) => searchRanked(db, query)))
}

describe('packed search index', () => {
  it.each([
    ['one entry per word and fragment', false],
    ['repeated words counted', true],
  ])('returns the same ranked results as the full index, with %s', async (_name, keepRepeats) => {
    const full = await exported(docs, keepRepeats)
    const unpacked = sent(full)

    expect(unpacked).toEqual(JSON.parse(JSON.stringify(pruneSearchIndex(full))))
    await expect(results(unpacked)).resolves.toEqual(await results(full))
  })

  it('keeps the anchor of a heading in its results', async () => {
    const found = await searchRanked(clientDb(sent(await exported(docs))), 'install')
    expect(found.map((result) => [result.type, result.url])).toEqual([
      ['page', '/docs/overview'],
      ['heading', '/docs/overview#install'],
      ['text', '/docs/overview#install'],
    ])
  })

  it('finds nothing in the index of a locale without translations', async () => {
    const full = await exported([])
    await expect(results(sent(full))).resolves.toEqual(QUERIES.map(() => []))
  })

  it('refuses an export it could not restore', async () => {
    const tagged = docs.map((doc) => ({ ...doc, tags: ['api'] }))
    await expect(exported(tagged).then(packSearchIndex)).rejects.toThrow('has tags')
  })
})
