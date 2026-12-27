/**
 * The wire format of the per-locale search index.
 *
 * app/api/search/[lang]/route.ts sends `packSearchIndex(exported)` and the reader
 * turns it back into an Orama database with `unpackSearchIndex` before `load`.
 * Vercel refuses a prerendered response over 20 MB and a plain Orama export of the
 * English docs passes that, so the file carries only what cannot be worked out
 * from the rest. lib/search-index-size.test.ts fails long before the limit.
 *
 * Packing has two steps. Pruning drops the lookup structures the client never
 * queries: lib/search-ranking.ts only searches `content` and never sorts or
 * filters, but the export also indexes `page_id`, `type`, `url`, `breadcrumbs`
 * and `tags` and carries a sorting index. Packing then leaves out:
 *
 * - fragment ids and the page part of every url: fragments are numbered in order
 *   under their page, so both follow from the page id
 * - the internal id store, which is the same ids in the same order
 * - `frequencies`, `fieldLengths` and `tokenOccurrences`: the word tree already
 *   says which fragment has which word
 *
 * Unpacking returns the pruned export unchanged. Packing throws when the export
 * stops matching these assumptions, so an Orama or fumadocs upgrade fails the
 * build instead of silently changing search results.
 */

/** Keep in step with the properties searchRanked queries. */
export const SEARCHED_PROPERTIES = ['content'] as const

const PROPERTY = SEARCHED_PROPERTIES[0]

type PropertyMap = Record<string, unknown>

type ExportedDoc = {
  id: string
  page_id: string
  type: string
  content: string
  url: string
  tags: string[]
  breadcrumbs?: string[]
}

type ExportedNode = {
  w: string
  s: string
  e: boolean
  k: string
  d: number[]
  c: [string, ExportedNode][]
}

type Scores = {
  frequencies: Record<number, Record<string, number>>
  fieldLengths: Record<number, number>
  tokenOccurrences: Record<string, number>
}

type ExportedLocale = {
  internalDocumentIDStore: { internalIdToId: string[] }
  index: {
    indexes: PropertyMap
    searchableProperties: string[]
    searchablePropertiesWithTypes: PropertyMap
    frequencies: PropertyMap
    tokenOccurrences: PropertyMap
    avgFieldLength: PropertyMap
    fieldLengths: PropertyMap
  } & Record<string, unknown>
  docs: { docs: Record<number, ExportedDoc>; count: number }
  sorting: unknown
} & Record<string, unknown>

/** Characters this node adds, gaps between its fragment ids, child nodes. */
type PackedNode = [string, number[], ...PackedNode[]]

/** `content` alone is a text fragment at the page's own url. */
type PackedFragment = string | [content: string, urlSuffix: string, type?: string]

type PackedPage = [
  pageId: string,
  title: string,
  breadcrumbs: string[] | null,
  ...fragments: PackedFragment[],
]

/** Values that differ from what the word tree implies. */
type Exceptions = {
  /** Words a fragment holds more than once, when the tokenizer keeps repeats. */
  counts: [id: number, word: string, count: number][]
  lengths: [id: number, length: number][]
  /** Orama stores a garbage counter for words such as "constructor". */
  occurrences: [word: string, value: number][]
}

export type PackedSearchIndex = {
  packed: 1
  pages: PackedPage[]
  tree: PackedNode
  exceptions: Exceptions
  /** The pruned export without the parts rebuilt from `pages` and `tree`. */
  rest: PropertyMap & { index: PropertyMap }
}

function pick(map: PropertyMap): PropertyMap {
  return Object.fromEntries(
    SEARCHED_PROPERTIES.filter((prop) => prop in map).map((prop) => [prop, map[prop]]),
  )
}

export function pruneSearchIndex<T>(locale: T): T {
  const data = locale as unknown as ExportedLocale
  const { index } = data
  return {
    ...data,
    index: {
      ...index,
      indexes: pick(index.indexes),
      searchableProperties: index.searchableProperties.filter((prop) =>
        (SEARCHED_PROPERTIES as readonly string[]).includes(prop),
      ),
      searchablePropertiesWithTypes: pick(index.searchablePropertiesWithTypes),
      frequencies: pick(index.frequencies),
      tokenOccurrences: pick(index.tokenOccurrences),
      avgFieldLength: pick(index.avgFieldLength),
      fieldLengths: pick(index.fieldLengths),
    },
    // Orama's loader accepts a disabled sorter as `{ enabled: false }`.
    sorting: { enabled: false },
  } as unknown as T
}

function assume(condition: boolean, what: string): asserts condition {
  if (!condition) throw new Error(`cannot pack the search index: ${what}`)
}

function packPages({ docs, internalDocumentIDStore }: ExportedLocale): PackedPage[] {
  const ids = internalDocumentIDStore.internalIdToId
  assume(ids.length === docs.count, 'the id store and the documents differ in length')

  const pages: PackedPage[] = []
  for (let i = 0; i < docs.count; i++) {
    const doc = docs.docs[i + 1]
    assume(doc?.id === ids[i], `document ${i + 1} is out of order`)
    const { id, page_id, type, content, url, tags, breadcrumbs, ...unknown } = doc
    assume(Object.keys(unknown).length === 0, `${id} has a new field`)
    assume(tags.length === 0, `${id} has tags`)
    assume(url.startsWith(page_id), `${id} has a url outside its page`)

    if (type === 'page') {
      assume(id === page_id && url === page_id, `${id} is not a plain page document`)
      pages.push([page_id, content, breadcrumbs ?? null])
      continue
    }

    const page = pages.at(-1)
    assume(page?.[0] === page_id, `${id} does not follow its page`)
    assume(id === `${page_id}-${page.length - 3}`, `${id} is not numbered in order`)
    assume(breadcrumbs === undefined, `${id} has breadcrumbs`)
    const suffix = url.slice(page_id.length)
    if (type === 'text') page.push(suffix ? [content, suffix] : content)
    else page.push([content, suffix, type])
  }
  return pages
}

function unpackDocs(pages: PackedPage[]) {
  const docs: Record<number, ExportedDoc> = {}
  const ids: string[] = []
  const add = (doc: ExportedDoc) => {
    ids.push(doc.id)
    docs[ids.length] = doc
  }

  for (const [pageId, title, breadcrumbs, ...fragments] of pages) {
    add({
      id: pageId,
      page_id: pageId,
      type: 'page',
      content: title,
      url: pageId,
      tags: [],
      ...(breadcrumbs && { breadcrumbs }),
    })
    for (const [i, fragment] of fragments.entries()) {
      const [content, suffix, type = 'text'] =
        typeof fragment === 'string' ? [fragment, ''] : fragment
      add({
        id: `${pageId}-${i}`,
        page_id: pageId,
        type,
        content,
        url: pageId + suffix,
        tags: [],
      })
    }
  }

  return { docs: { docs, count: ids.length }, internalDocumentIDStore: { internalIdToId: ids } }
}

function packNode(node: ExportedNode, parentWord: string): PackedNode {
  const { w, s, e, k, d, c } = node
  assume(w === parentWord + s && k === (s[0] ?? ''), `the word tree is inconsistent at "${w}"`)
  assume(e === d.length > 0, `the word tree has an empty word at "${w}"`)
  return [
    s,
    d.map((id, i) => id - (d[i - 1] ?? 0)),
    ...c.map(([key, child]) => {
      assume(key === child.k, `the word tree has a misfiled child under "${w}"`)
      return packNode(child, w)
    }),
  ]
}

/** Rebuilds the exported tree and lists every word with the fragments that hold it. */
function unpackNode(
  [s, gaps, ...children]: PackedNode,
  parentWord: string,
  words: [string, number[]][],
): ExportedNode {
  const w = parentWord + s
  let id = 0
  const d = gaps.map((gap) => (id += gap))
  if (d.length > 0) words.push([w, d])
  return {
    w,
    s,
    e: d.length > 0,
    k: s[0] ?? '',
    d,
    c: children.map((child) => {
      const node = unpackNode(child, w, words)
      return [node.k, node]
    }),
  }
}

/**
 * An empty object that V8 keeps as a hash table from the start. Filling ordinary
 * objects with a few hundred thousand mostly different keys costs several times
 * longer, which a reader would notice when the search dialog first loads.
 */
function emptyDictionary(): Record<string, number> {
  const object: Record<string, number> = { first: 0, last: 0 }
  // Deleting a property other than the newest one switches V8 to a hash table.
  delete object.first
  delete object.last
  return object
}

/** The same sums Orama makes while inserting, run over the word list. */
function rebuildScores(
  words: [string, number[]][],
  docCount: number,
  { counts, lengths, occurrences }: Exceptions,
): Scores {
  const repeats = new Map(counts.map(([id, word, count]) => [`${id} ${word}`, count]))
  const countOf = (id: number, word: string) =>
    repeats.size > 0 ? (repeats.get(`${id} ${word}`) ?? 1) : 1

  const fieldLengths: Scores['fieldLengths'] = {}
  for (let id = 1; id <= docCount; id++) fieldLengths[id] = 0
  for (const [word, ids] of words) for (const id of ids) fieldLengths[id] += countOf(id, word)
  for (const [id, length] of lengths) fieldLengths[id] = length

  const frequencies: Scores['frequencies'] = {}
  for (let id = 1; id <= docCount; id++) frequencies[id] = emptyDictionary()
  const tokenOccurrences: Scores['tokenOccurrences'] = {}
  for (const [word, ids] of words) {
    let total = 0
    for (const id of ids) {
      const count = countOf(id, word)
      frequencies[id][word] = count / fieldLengths[id]
      total += count
    }
    tokenOccurrences[word] = total
  }
  for (const [word, value] of occurrences) tokenOccurrences[word] = value

  return { frequencies, fieldLengths, tokenOccurrences }
}

function findExceptions(words: [string, number[]][], original: Scores, docCount: number) {
  const exceptions: Exceptions = { counts: [], lengths: [], occurrences: [] }

  for (const [word, ids] of words) {
    for (const id of ids) {
      // `count / length` as Orama computed it, so the division gives the same number back.
      const tf = original.frequencies[id]?.[word]
      const count = Math.round(tf * original.fieldLengths[id])
      if (count > 1) exceptions.counts.push([id, word, count])
    }
  }

  const rebuilt = rebuildScores(words, docCount, exceptions)
  for (let id = 1; id <= docCount; id++) {
    if (original.fieldLengths[id] !== rebuilt.fieldLengths[id]) {
      exceptions.lengths.push([id, original.fieldLengths[id]])
    }
  }
  for (const [word, value] of Object.entries(original.tokenOccurrences)) {
    if (rebuilt.tokenOccurrences[word] !== value) exceptions.occurrences.push([word, value])
  }

  const final = rebuildScores(words, docCount, exceptions)
  const sameKeys = (a: object, b: object) => Object.keys(a).length === Object.keys(b).length
  assume(
    sameKeys(original.frequencies, final.frequencies) &&
      sameKeys(original.fieldLengths, final.fieldLengths) &&
      sameKeys(original.tokenOccurrences, final.tokenOccurrences),
    'the scores name documents or words the tree does not have',
  )
  for (let id = 1; id <= docCount; id++) {
    const before = original.frequencies[id]
    const after = final.frequencies[id]
    assume(
      sameKeys(before, after) && Object.keys(after).every((word) => before[word] === after[word]),
      `the word frequencies of document ${id} cannot be rebuilt`,
    )
  }
  return exceptions
}

export function packSearchIndex(locale: unknown): PackedSearchIndex {
  const data = pruneSearchIndex(locale) as ExportedLocale
  // The id store is left out of `rest`: unpacking rebuilds it from the documents.
  const { docs, index, ...others } = data
  const rest = Object.fromEntries(
    Object.entries(others).filter(([key]) => key !== 'internalDocumentIDStore'),
  )
  const { indexes, frequencies, tokenOccurrences, fieldLengths, ...restIndex } = index
  const { node, ...tree } = indexes[PROPERTY] as { node: ExportedNode }

  const packedTree = packNode(node, '')
  const words: [string, number[]][] = []
  unpackNode(packedTree, '', words)

  return {
    packed: 1,
    pages: packPages(data),
    tree: packedTree,
    exceptions: findExceptions(
      words,
      {
        frequencies: frequencies[PROPERTY],
        fieldLengths: fieldLengths[PROPERTY],
        tokenOccurrences: tokenOccurrences[PROPERTY],
      } as Scores,
      docs.count,
    ),
    rest: { ...rest, index: { ...restIndex, indexes: { [PROPERTY]: tree } } },
  }
}

/** The inverse of `packSearchIndex`: the pruned Orama export, ready for `load`. */
export function unpackSearchIndex(packed: PackedSearchIndex) {
  const { pages, tree, exceptions, rest } = packed
  const { docs, internalDocumentIDStore } = unpackDocs(pages)
  const words: [string, number[]][] = []
  const node = unpackNode(tree, '', words)
  const scores = rebuildScores(words, docs.count, exceptions)
  const indexes = rest.index.indexes as Record<string, object>

  return {
    ...rest,
    internalDocumentIDStore,
    docs,
    index: {
      ...rest.index,
      indexes: { [PROPERTY]: { ...indexes[PROPERTY], node } },
      frequencies: { [PROPERTY]: scores.frequencies },
      tokenOccurrences: { [PROPERTY]: scores.tokenOccurrences },
      fieldLengths: { [PROPERTY]: scores.fieldLengths },
    },
  }
}
