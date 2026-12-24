import type { Metadata } from 'next'

interface TitledPage {
  title: string
  /** Optional front matter: the title for search results and social cards only. */
  seoTitle?: string
}

/** The title for search results. The visible heading and the sidebar keep `title`. */
export function searchTitleText(page: TitledPage): string {
  return page.seoTitle ?? page.title
}

/**
 * The `<title>` of a page. The root layout appends "| LibreChat" to plain
 * strings, so a title that already names LibreChat is returned as absolute.
 */
export function searchTitle(page: TitledPage): Metadata['title'] {
  const title = searchTitleText(page)
  return title.includes('LibreChat') ? { absolute: title } : title
}

/**
 * Changelog titles are bare names behind an emoji ("⚙️ Config v1.3.19"), so
 * unless the entry sets `seoTitle`, say what kind of page it is.
 */
export function changelogSearchPage(page: TitledPage): TitledPage {
  if (page.seoTitle) return page
  const name = page.title.replace(/^[^\p{L}\p{N}]+/u, '')
  if (/^LibreChat v\S+$/.test(name)) return { title: `${name} Release Notes` }
  if (/^Config v\S+$/.test(name)) return { title: `librechat.yaml ${name} Changes` }
  return { title: name }
}
