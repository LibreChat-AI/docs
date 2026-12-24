/**
 * Trim an exported Orama database to what the static search client reads.
 *
 * lib/search-ranking.ts only ever queries `properties: ['content']` and never
 * sorts or filters, but fumadocs' exported schema also indexes `page_id`, `type`,
 * `url`, `breadcrumbs` and `tags` and ships a sorting index for every string
 * property. Those structures were about half of each locale's JSON (the English
 * index is ~20 MB, close to Vercel's 20 MB limit for a prerendered response).
 * The stored documents are untouched, so result rows still carry the same url,
 * breadcrumbs and page ids; only the unused lookup structures are dropped.
 *
 * Keep this in step with the properties searchRanked queries.
 */
export const SEARCHED_PROPERTIES = ['content'] as const

type PropertyMap = Record<string, unknown>

type ExportedLocale = {
  index: {
    indexes: PropertyMap
    searchableProperties: string[]
    searchablePropertiesWithTypes: PropertyMap
    frequencies: PropertyMap
    tokenOccurrences: PropertyMap
    avgFieldLength: PropertyMap
    fieldLengths: PropertyMap
  } & Record<string, unknown>
  sorting: unknown
} & Record<string, unknown>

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
