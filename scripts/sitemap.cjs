// Helpers for next-sitemap.config.js.

// Routes next-sitemap picks up from the build that are not pages: raw Markdown copies,
// APIs, machine-readable files, the old /toolkit addresses that redirect into the docs and
// the unsubscribe form target.
const NOT_A_PAGE_RE =
  /^\/(?:(?:llms\.mdx|api|\.well-known|toolkit)(?:\/|$)|(?:openapi\.json|auth\.md|llms\.txt|llms-full\.txt|unsubscribe)$)/

const isPageAddress = (path) => !NOT_A_PAGE_RE.test(path)

module.exports = { isPageAddress }
