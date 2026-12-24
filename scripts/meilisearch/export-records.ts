/**
 * Export the English docs as Meilisearch section records (lib/search-records.ts).
 *
 * Usage:
 *   pnpm search:records [out-file]
 *
 * Writes a JSON array to the given file, else $RECORDS, else
 * $SNAPSHOT_OUT/records.json (default scripts/meilisearch/out/records.json). Pure file
 * reading and remark parsing: no Next build and no network.
 */
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import matter from 'gray-matter'
import { i18n } from '../../lib/i18n'
import { buildSectionRecords, type SectionRecord } from '../../lib/search-records'

const DOCS_DIRECTORY = join(process.cwd(), 'content', 'docs')
// Same defaults as build-snapshot.ts so the two commands agree on where records live.
const DEFAULT_OUT =
  process.env.RECORDS ??
  join(
    process.env.SNAPSHOT_OUT ?? join(process.cwd(), 'scripts', 'meilisearch', 'out'),
    'records.json',
  )
const LOCALIZED_SUFFIXES = i18n.languages
  .filter((language) => language !== i18n.defaultLanguage)
  .map((language) => `.${language}.mdx`)

async function collectMdxFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = await Promise.all(
    entries.map((entry) => {
      const entryPath = join(directory, entry.name)
      return entry.isDirectory() ? collectMdxFiles(entryPath) : [entryPath]
    }),
  )
  return files.flat()
}

const isEnglishPage = (file: string) =>
  file.endsWith('.mdx') && !LOCALIZED_SUFFIXES.some((suffix) => file.endsWith(suffix))

function titleize(name: string): string {
  return name
    .split(/[-_]/)
    .filter(Boolean)
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join(' ')
}

const folderNames = new Map<string, Promise<string>>()

/** Sidebar folder name, resolved like fumadocs: meta.json title, then the folder's index page title. */
function folderName(directory: string): Promise<string> {
  let name = folderNames.get(directory)
  if (!name) {
    name = (async () => {
      const meta = join(directory, 'meta.json')
      if (existsSync(meta)) {
        const { title } = JSON.parse(await readFile(meta, 'utf8')) as { title?: unknown }
        if (typeof title === 'string' && title) return title
      }
      const index = join(directory, 'index.mdx')
      if (existsSync(index)) {
        const { title } = matter(await readFile(index, 'utf8')).data as { title?: unknown }
        if (typeof title === 'string' && title) return title
      }
      return titleize(directory.split(sep).at(-1) ?? '')
    })()
    folderNames.set(directory, name)
  }
  return name
}

/** Folder names from the docs root down to the page, excluding the page itself. */
async function breadcrumbsFor(file: string): Promise<string[]> {
  const isIndex = file.endsWith(`${sep}index.mdx`)
  let directory = dirname(file)
  if (isIndex) directory = dirname(directory)
  const chain: string[] = []
  while (directory.startsWith(DOCS_DIRECTORY) && directory !== DOCS_DIRECTORY) {
    chain.unshift(directory)
    directory = dirname(directory)
  }
  return Promise.all(chain.map(folderName))
}

function pageUrl(file: string): string {
  const slug = relative(DOCS_DIRECTORY, file)
    .split(sep)
    .join('/')
    .replace(/\.mdx$/, '')
    .replace(/(^|\/)index$/, '')
  return `/docs${slug ? `/${slug}` : ''}`
}

async function main() {
  const out = process.argv[2] ?? DEFAULT_OUT
  const files = (await collectMdxFiles(DOCS_DIRECTORY)).filter(isEnglishPage).sort()
  const records: SectionRecord[] = []
  for (const file of files) {
    const { content, data } = matter(await readFile(file, 'utf8'))
    const url = pageUrl(file)
    records.push(
      ...buildSectionRecords({
        url,
        title: typeof data.title === 'string' ? data.title : titleize(url.split('/').at(-1) ?? ''),
        description: typeof data.description === 'string' ? data.description : '',
        breadcrumbs: await breadcrumbsFor(file),
        source: content,
      }),
    )
  }
  await mkdir(dirname(out), { recursive: true })
  await writeFile(out, JSON.stringify(records))
  const withOptions = records.filter((r) => r.options).length
  console.log(JSON.stringify({ pages: files.length, records: records.length, withOptions, out }))
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
