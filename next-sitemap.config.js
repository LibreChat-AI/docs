const { isPageAddress, lastModifiedByPage } = require('./scripts/sitemap.cjs')

const ARCHIVED_DOCS_PATH_RE = /^\/v\d+\.\d+(?:\.\d+|\.x)?(?:-rc\d*)?(?:\/|$)/

const { VERCEL, VERCEL_GIT_REPO_OWNER, VERCEL_GIT_REPO_SLUG } = process.env
const lastModified = lastModifiedByPage(__dirname, {
  // Only the Vercel build deepens its clone; a developer's checkout is left alone.
  remote: VERCEL
    ? `https://github.com/${VERCEL_GIT_REPO_OWNER || 'LibreChat-AI'}/${VERCEL_GIT_REPO_SLUG || 'docs'}.git`
    : undefined,
})

/** @type {import('next-sitemap').IConfig} */
module.exports = {
  siteUrl: 'https://www.librechat.ai',
  generateRobotsTxt: true,
  robotsTxtOptions: {
    transformRobotsTxt: async (_, robotsTxt) =>
      robotsTxt.replace(
        'User-agent: *',
        'User-agent: *\nContent-Signal: ai-train=no, search=yes, ai-input=yes',
      ),
  },
  changefreq: 'weekly',
  priority: 0.7,
  autoLastmod: false,
  exclude: ['*/_meta', '/v*.*.x/docs*', '/v*.*.*/docs*', '/v*.*-rc*/docs*', '/v*.*.*-rc*/docs*'],
  // Per-route freshness + priority so search engines crawl the home page and
  // docs more aggressively than legal/utility pages.
  transform: async (config, path) => {
    if (ARCHIVED_DOCS_PATH_RE.test(path) || !isPageAddress(path)) return null

    let { changefreq } = config
    let { priority } = config

    if (path === '/') {
      changefreq = 'daily'
      priority = 1.0
    } else if (path.startsWith('/docs')) {
      changefreq = 'weekly'
      priority = 0.9
    } else if (path.startsWith('/blog') || path.startsWith('/changelog')) {
      changefreq = 'daily'
      priority = 0.7
    } else if (/^\/(privacy|tos|cookie|subscribe)/.test(path)) {
      changefreq = 'yearly'
      priority = 0.3
    }

    return {
      loc: path,
      changefreq,
      priority,
      // Pages built from code rather than a content file have no date.
      lastmod: lastModified.get(path),
    }
  },
}
