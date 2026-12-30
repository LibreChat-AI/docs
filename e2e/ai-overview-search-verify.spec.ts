import { test, expect, type Page } from './fixtures'

const PAGE = '/docs/user_guides/ai_overview'

function searching(page: Page) {
  return page.locator('#nd-page h2#searching ~ *')
}

async function expectToolControls(page: Page, tool: RegExp) {
  const section = searching(page)
  const chat = section.filter({ hasText: /regular chat/i })
  await expect(chat).toContainText('+')
  await expect(chat).toContainText(/turn on|enable|select/i)
  await expect(chat).toContainText(tool)
  await expect(section.filter({ hasText: /agent builder/i })).toContainText(tool)
}

async function follow(page: Page, href: string) {
  const link = searching(page).locator(`a[href="${href}"]`)
  await expect(link).toBeVisible()
  await link.click()
  await expect(page).toHaveURL(href)
}

test.describe('AI Overview search guidance', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(PAGE)
    await expect(page.locator('#nd-page h2#searching')).toBeVisible()
  })

  test('@scenario:ai-overview-web-search-explained web search names the composer, agents and both required services', async ({
    page,
  }) => {
    await expectToolControls(page, /web search/i)
    const web = searching(page).filter({ hasText: /search provider/i })
    await expect(web).toContainText(/web search/i)
    await expect(web).toContainText(/scraper/i)
    await expect(web).toContainText(/admin/i)
    await expect(web).toContainText(/own (API )?keys/i)
    await expect(web).toContainText(/prompt|ask/i)
    await follow(page, '/docs/features/web_search')
    await expect(page.getByRole('heading', { level: 1, name: /web search/i })).toBeVisible()
  })

  test('@scenario:ai-overview-search-links-resolve the composer, missing-option and message search links reach their targets', async ({
    page,
  }) => {
    await follow(page, '/docs/features/composer')
    await expect(page.getByRole('heading', { level: 1, name: /composer/i })).toBeVisible()

    await page.goto(PAGE)
    await follow(page, '/docs/features/web_search#web-search-option-is-not-visible')
    // This anchor points to a titled callout, not a section heading.
    await expect(page.locator('#nd-page #web-search-option-is-not-visible')).toHaveCount(1)
    await expect(page.getByText(/web search.*(not visible|missing)/i)).toBeVisible()

    await page.goto(PAGE)
    await follow(page, '/docs/features/search')
    await expect(page.getByRole('heading', { level: 1, name: /message search/i })).toBeVisible()
  })

  test('@scenario:ai-overview-file-search-explained file search names the composer, agents and the RAG API it relies on', async ({
    page,
  }) => {
    await expectToolControls(page, /file search/i)
    const files = searching(page).filter({ hasText: /RAG API/i })
    await expect(files).toContainText(/file search/i)
    await expect(files).toContainText(/admin/i)
    const upload = searching(page).filter({ hasText: /more upload options/i })
    await expect(upload).toContainText('+')
    await expect(upload).toContainText(/upload for file search/i)
    await expect(upload).toContainText(/turn on|enable/i)
    await follow(page, '/docs/features/rag_api')
    await expect(page.getByRole('heading', { level: 1, name: /RAG API/i })).toBeVisible()
  })

  test('@scenario:ai-overview-missing-search-option-explained a reader missing Web Search or File Search learns the capability and role gates and where to look', async ({
    page,
  }) => {
    const missing = searching(page).filter({ hasText: /missing/i })
    await expect(missing).toContainText(/admin/i)
    await expect(missing).toContainText(/enable|turn on/i)
    await expect(missing).toContainText(/role/i)
    await expect(missing).toContainText(/permission/i)
    await follow(page, '/docs/configuration/librechat_yaml/object_structure/interface#filesearch')
    await expect(page.locator('#nd-page h2#filesearch')).toBeVisible()
  })

  test('@scenario:ai-overview-conversation-search-explained conversation search points to the sidebar and its Meilisearch condition', async ({
    page,
  }) => {
    const messages = searching(page).filter({ hasText: /Meilisearch/i })
    await expect(messages).toContainText(/messages/i)
    await expect(messages).toContainText(/sidebar/i)
    await expect(messages).toContainText(/search box/i)
    await expect(messages).toContainText(/only (when|if)/i)
    await expect(messages).toContainText(/admin/i)
    await expect(messages).toContainText(/enable|turn(s|ed)? on/i)
  })
})
