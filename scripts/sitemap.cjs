// Helpers for next-sitemap.config.js.
const { execFileSync } = require('node:child_process')

const CONTENT_DIRS = ['content/docs', 'content/blog', 'content/changelog']

// Routes next-sitemap picks up from the build that are not pages: raw Markdown copies,
// APIs, machine-readable files, the old /toolkit addresses that redirect into the docs and
// the unsubscribe form target.
const NOT_A_PAGE_RE =
  /^\/(?:(?:llms\.mdx|api|\.well-known|toolkit)(?:\/|$)|(?:openapi\.json|auth\.md|llms\.txt|llms-full\.txt|unsubscribe)$)/

const isPageAddress = (path) => !NOT_A_PAGE_RE.test(path)

/** The page a content file builds, or null for files that are not a page. */
function pagePath(file) {
  const match = file.match(/^content\/(docs|blog|changelog)\/(.+)\.mdx$/)
  if (!match) return null
  const [, section, name] = match
  if (section !== 'docs') return `/${section}/${name}`

  // Translations are named `<page>.<locale>.mdx` and live at `/<locale>/docs/<page>`.
  const [, page, locale] = name.match(/^(.*?)(?:\.([a-z]{2}(?:-[A-Z]{2})?))?$/)
  const slug = page.replace(/(^|\/)index$/, '')
  return `${locale ? `/${locale}` : ''}/docs${slug ? `/${slug}` : ''}`
}

function git(cwd, args, options) {
  return execFileSync('git', ['-C', cwd, '-c', 'core.quotePath=false', ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  }).trim()
}

const isShallow = (cwd) => git(cwd, ['rev-parse', '--is-shallow-repository']) === 'true'

/**
 * Date of the last commit that changed each content page. A shallow clone (Vercel
 * fetches ten commits) would date every older page to the oldest commit it has, so
 * the history is fetched from `remote` first. Without full history there are no dates:
 * a missing lastmod is better than a wrong one.
 */
function lastModifiedByPage(cwd, { remote } = {}) {
  const dates = new Map()
  try {
    if (isShallow(cwd) && remote) {
      const head = git(cwd, ['rev-parse', 'HEAD'])
      // Blobless: only commits and trees are needed to list the changed files.
      git(
        cwd,
        ['fetch', '--quiet', '--unshallow', '--filter=blob:none', '--no-tags', remote, head],
        { timeout: 60_000 },
      )
    }
    if (isShallow(cwd)) {
      console.warn('[sitemap] shallow clone, leaving lastmod out')
      return dates
    }

    // --no-renames: rename detection would download file contents in a blobless clone.
    const log = git(cwd, [
      'log',
      '--no-renames',
      '--format=%x00%ct',
      '--name-only',
      'HEAD',
      '--',
      ...CONTENT_DIRS,
    ])
    const newest = new Map()
    for (const commit of log.split('\0').slice(1)) {
      const [seconds, ...files] = commit.split('\n').filter(Boolean)
      for (const file of files) {
        const path = pagePath(file)
        if (path) newest.set(path, Math.max(newest.get(path) ?? 0, Number(seconds)))
      }
    }
    for (const [path, seconds] of newest) dates.set(path, new Date(seconds * 1000).toISOString())
  } catch (error) {
    console.warn(`[sitemap] no git history, leaving lastmod out: ${error.message}`)
  }
  return dates
}

module.exports = { isPageAddress, lastModifiedByPage }
