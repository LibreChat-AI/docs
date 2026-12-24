import type * as PageTree from 'fumadocs-core/page-tree'

// Data the docs layout hands to client components is written into the HTML of every
// docs page, so anything the browser does not read is weight on each of them.

type TreeNode = PageTree.Root | PageTree.Folder | PageTree.Node

/**
 * The page tree without `$ref`, the source file paths only server code reads. Icons and
 * names are passed through as they are.
 */
export function withoutFileRefs<T extends TreeNode>(node: T): T {
  const copy: Record<string, unknown> = { ...node }
  delete copy.$ref
  if ('children' in node) copy.children = node.children.map((child) => withoutFileRefs(child))
  if ('index' in node && node.index) copy.index = withoutFileRefs(node.index)
  if ('fallback' in node && node.fallback) copy.fallback = withoutFileRefs(node.fallback)
  return copy as T
}

/** Which locales each docs slug is translated into. */
export interface LocaleAvailability {
  /** Slugs with every locale, listed once instead of repeating the locale list. */
  everyLocale: string[]
  /** Slugs with only some of them. A slug in neither field is English only. */
  someLocales: Record<string, string[]>
}

export function compactLocales(
  bySlug: Record<string, string[]>,
  languages: readonly string[],
): LocaleAvailability {
  const availability: LocaleAvailability = { everyLocale: [], someLocales: {} }
  for (const [slug, locales] of Object.entries(bySlug)) {
    if (locales.length === languages.length) availability.everyLocale.push(slug)
    else availability.someLocales[slug] = locales
  }
  return availability
}

export function localesForSlug(
  { everyLocale, someLocales }: LocaleAvailability,
  slug: string,
  languages: readonly string[],
  defaultLanguage: string,
): readonly string[] {
  if (everyLocale.includes(slug)) return languages
  return someLocales[slug] ?? [defaultLanguage]
}
