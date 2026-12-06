import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkMdx from 'remark-mdx'
import remarkGfm from 'remark-gfm'
import { remarkHeading, remarkStructure } from 'fumadocs-core/mdx-plugins'
import {
  extractOptionKeys,
  optionTableAttribute,
  remarkOptionTableStructure,
  type MdastNode,
} from '@/lib/option-table-structure'

/**
 * One search record per docs section for the hosted (Meilisearch) docs index.
 *
 * Records come from the same structured data the static Orama index uses: the
 * fumadocs remarkHeading + remarkStructure pair, with <OptionTable> rows added
 * by remarkOptionTableStructure (see source.config.ts). Section 0 is the page
 * intro (description plus text before the first heading); every heading after
 * it is its own record, so a hit can link straight to the anchor. The `options`
 * field repeats the OptionTable keys of that section (env var names, YAML keys)
 * so they can be ranked above body text.
 */
export type SectionRecord = {
  id: string
  page_id: string
  url: string
  title: string
  description: string
  breadcrumbs: string[]
  heading: string
  heading_path: string
  content: string
  options: string
  section_rank: number
}

export type PageInput = {
  /** Page URL without anchor, e.g. `/docs/configuration/dotenv`. */
  url: string
  title: string
  description: string
  breadcrumbs: string[]
  /** MDX body without frontmatter. */
  source: string
}

type Structure = {
  headings: { id: string; content: string }[]
  contents: { heading?: string; content: string }[]
}
type TocItem = { url: string; depth: number }

type Captured = { tree: MdastNode; structure: Structure; toc: TocItem[] }

function analyze(source: string): Captured {
  let captured: Captured | undefined
  const processor = unified()
    .use(remarkParse)
    .use(remarkMdx)
    .use(remarkGfm)
    .use(remarkHeading, { generateToc: true })
    .use(remarkOptionTableStructure)
    .use(remarkStructure)
    .use(() => (tree, file) => {
      captured = {
        tree: tree as unknown as MdastNode,
        structure: file.data.structuredData as Structure,
        toc: (file.data.toc ?? []) as TocItem[],
      }
    })
  processor.runSync(processor.parse(source), source)
  if (!captured) throw new Error('remark pipeline produced no structured data')
  return captured
}

/** OptionTable keys grouped by the id of the heading they sit under ('' = intro). */
function optionKeysByHeading(tree: MdastNode): Map<string, string[]> {
  const byHeading = new Map<string, string[]>()
  let current = ''
  const walk = (node: MdastNode) => {
    if (node.type === 'heading') {
      const id = (node.data?.hProperties as { id?: unknown } | undefined)?.id
      if (typeof id === 'string') current = id
      return
    }
    const attribute = optionTableAttribute(node)
    if (attribute) {
      const keys = extractOptionKeys(attribute)
      if (keys.length > 0) byHeading.set(current, [...(byHeading.get(current) ?? []), ...keys])
      return
    }
    for (const child of node.children ?? []) walk(child)
  }
  walk(tree)
  return byHeading
}

/** Meilisearch document ids allow only [A-Za-z0-9_-]. */
export function recordId(pageId: string, anchor: string): string {
  const raw = `${pageId.replaceAll('/', '__')}${anchor ? `--${anchor}` : ''}`
  return raw.replaceAll(/[^A-Za-z0-9_-]/g, '_')
}

/** `/docs/configuration/dotenv` -> `configuration/dotenv`; the docs root is `index`. */
export function pageIdFromUrl(url: string): string {
  return url.replace(/^\/docs\/?/, '').replace(/\/$/, '') || 'index'
}

export function buildSectionRecords(page: PageInput): SectionRecord[] {
  const { tree, structure, toc } = analyze(page.source)
  const optionKeys = optionKeysByHeading(tree)

  const depthById = new Map(toc.map((item) => [item.url.replace(/^#/, ''), item.depth]))
  const pathById = new Map<string, string[]>()
  const stack: { depth: number; text: string }[] = []
  for (const heading of structure.headings) {
    const depth = depthById.get(heading.id) ?? 2
    while (stack.length > 0 && stack[stack.length - 1].depth >= depth) stack.pop()
    stack.push({ depth, text: heading.content })
    pathById.set(
      heading.id,
      stack.map((s) => s.text),
    )
  }

  const textByHeading = new Map<string, string[]>()
  for (const item of structure.contents) {
    const key = item.heading ?? ''
    textByHeading.set(key, [...(textByHeading.get(key) ?? []), item.content])
  }

  const pageId = pageIdFromUrl(page.url)
  const record = (
    anchor: string,
    heading: string,
    path: string[],
    content: string,
    rank: number,
  ): SectionRecord => ({
    id: recordId(pageId, anchor),
    page_id: pageId,
    url: anchor ? `${page.url}#${anchor}` : page.url,
    title: page.title,
    description: page.description,
    breadcrumbs: page.breadcrumbs,
    heading,
    heading_path: path.join(' > '),
    content,
    options: (optionKeys.get(anchor) ?? []).join(' '),
    section_rank: rank,
  })

  const intro = [page.description, ...(textByHeading.get('') ?? [])].filter(Boolean).join('\n')
  return [
    record('', '', [], intro, 0),
    ...structure.headings.map((heading, index) =>
      record(
        heading.id,
        heading.content,
        pathById.get(heading.id) ?? [heading.content],
        (textByHeading.get(heading.id) ?? []).join('\n'),
        index + 1,
      ),
    ),
  ]
}
