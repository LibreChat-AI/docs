import { create, insertMultiple, load, save } from '@orama/orama'
import { describe, expect, it } from 'vitest'
import { pruneSearchIndex } from '@/lib/search-index'
import { searchRanked } from '@/lib/search-ranking'

// Same shape fumadocs' createFromSource exports: every property is indexed and sorted, but the
// client only searches `content`.
const schema = {
  content: 'string',
  page_id: 'string',
  type: 'string',
  breadcrumbs: 'string[]',
  tags: 'enum[]',
  url: 'string',
} as const

const docs = [
  { id: 'p1', page_id: 'p1', type: 'page', content: 'Docker', url: '/docs/docker' },
  {
    id: 'p1-0',
    page_id: 'p1',
    type: 'text',
    content: 'Run docker compose up',
    url: '/docs/docker',
  },
  { id: 'p2', page_id: 'p2', type: 'page', content: 'Overview', url: '/docs/overview' },
  {
    id: 'p2-0',
    page_id: 'p2',
    type: 'text',
    content: 'docker and docker again',
    url: '/docs/overview',
  },
  { id: 'p2-1', page_id: 'p2', type: 'heading', content: 'Install', url: '/docs/overview#install' },
].map((doc) => ({ ...doc, breadcrumbs: ['Docs'], tags: [] as string[] }))

async function exported() {
  const db = create({ schema })
  await insertMultiple(db, docs)
  return save(db)
}

async function clientDb(data: ReturnType<typeof save>) {
  const db = create({ schema: { _: 'string' } })
  load(db, data)
  return db
}

type PrunedIndex = {
  index: { indexes: object; frequencies: object }
  sorting: unknown
}

describe('pruneSearchIndex', () => {
  it('returns the same ranked results as the full index', async () => {
    const full = await exported()
    const pruned = pruneSearchIndex(full)
    for (const query of ['docker', 'doc', 'install', 'compose up', 'missing']) {
      await expect(searchRanked(await clientDb(pruned), query)).resolves.toEqual(
        await searchRanked(await clientDb(full), query),
      )
    }
  })

  it('drops the structures the client never queries', async () => {
    const full = await exported()
    const pruned = pruneSearchIndex(full) as unknown as PrunedIndex
    expect(Object.keys(pruned.index.indexes)).toEqual(['content'])
    expect(Object.keys(pruned.index.frequencies)).toEqual(['content'])
    expect(pruned.sorting).toEqual({ enabled: false })
    expect(JSON.stringify(pruned).length).toBeLessThan(JSON.stringify(full).length * 0.7)
  })
})
