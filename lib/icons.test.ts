import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import matter from 'gray-matter'
import { describe, expect, it } from 'vitest'
import { resolveIcon } from './icons'

const REPO_ROOT = path.resolve(__dirname, '..')
const META_FILE_PATTERN = /^meta(?:\.[^.]+)?\.json$/
const PAGE_FILE_PATTERN = /\.mdx?$/
const META_LINK_ICON = /^(?:external:)?\[([^\]]+)\]\[[^\]]+\]\([^)]+\)$/
const META_SEPARATOR_ICON = /^---\[([^\]]+)\].+---$/
const FLOW_NODE_ICON = /<FlowNode\b[^>]*\bicon=(?:"([^"]+)"|'([^']+)')/g

function walkFiles(dir: string, results: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      walkFiles(fullPath, results)
    } else if (entry.isFile()) {
      results.push(fullPath)
    }
  }
  return results
}

function findUnknownIcons(dirs: string[], rootDir: string): string[] {
  const unknown: string[] = []

  const check = (filePath: string, icon: unknown) => {
    if (typeof icon !== 'string' || icon.length === 0) return
    if (!resolveIcon(icon)) {
      const relPath = path.relative(rootDir, filePath).split(path.sep).join('/')
      unknown.push(`${relPath}: unknown icon "${icon}"`)
    }
  }

  for (const dir of dirs) {
    for (const filePath of walkFiles(dir)) {
      const baseName = path.basename(filePath)
      if (PAGE_FILE_PATTERN.test(baseName)) {
        const raw = readFileSync(filePath, 'utf8')
        const { data, content } = matter(raw)
        check(filePath, data.icon)
        for (const match of content.matchAll(FLOW_NODE_ICON)) {
          check(filePath, match[1] ?? match[2])
        }
      } else if (META_FILE_PATTERN.test(baseName)) {
        const meta = JSON.parse(readFileSync(filePath, 'utf8')) as {
          icon?: unknown
          pages?: unknown
        }
        check(filePath, meta.icon)
        if (Array.isArray(meta.pages)) {
          for (const entry of meta.pages) {
            if (typeof entry !== 'string') continue
            const linkMatch = META_LINK_ICON.exec(entry)
            if (linkMatch) check(filePath, linkMatch[1])
            const separatorMatch = META_SEPARATOR_ICON.exec(entry)
            if (separatorMatch) check(filePath, separatorMatch[1])
          }
        }
      }
    }
  }

  return unknown.sort()
}

describe('docs icons', () => {
  it('resolves every icon named by docs pages, translations, archives, and meta.json files', () => {
    const unknown = findUnknownIcons(
      [path.join(REPO_ROOT, 'content/docs'), path.join(REPO_ROOT, 'content/docs-archive')],
      REPO_ROOT,
    )
    expect(unknown, unknown.join('\n')).toEqual([])
  })

  it('reports the file and icon name when a page or meta.json names an unknown icon', () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), 'docs-icons-test-'))
    try {
      writeFileSync(
        path.join(tempDir, 'guide.mdx'),
        '---\ntitle: Guide\nicon: MissingPageIcon\n---\n',
      )
      writeFileSync(
        path.join(tempDir, 'meta.json'),
        JSON.stringify({
          title: 'Section',
          icon: 'MissingMetaIcon',
          pages: ['---[MissingSepIcon]Group---', 'guide'],
        }),
      )

      const unknown = findUnknownIcons([tempDir], tempDir)
      expect(unknown).toEqual([
        'guide.mdx: unknown icon "MissingPageIcon"',
        'meta.json: unknown icon "MissingMetaIcon"',
        'meta.json: unknown icon "MissingSepIcon"',
      ])
    } finally {
      rmSync(tempDir, { recursive: true, force: true })
    }
  })
})
