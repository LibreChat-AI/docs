/**
 * Pull requests: chat header PR chip with hover card (`pr-header-ready`) and
 * sidebar conversation rows with PR status marks (`pr-sidebar-rows`).
 *
 * Requires `endpoints.agents.pullRequests` enabled in `librechat.yaml` (e.g.
 * with a placeholder `GITHUB_PULL_REQUEST_TOKEN` and `allowedRepositories`) so
 * `/api/config` advertises `pullRequestsEnabled: true` and
 * `pullRequestsBatchVersion: 1`. Pull request lookup responses are answered in
 * the browser with demo payloads matching `TConversationPullRequestResponse`
 * and `TConversationPullRequestsResponse` so no external GitHub API is called.
 */
import { DEMO_USER, mongosh } from '../lib'
import { SEED_SCRIPT, blurActive } from './account'
import { signUp } from './chatting'
import type { GuideContext } from './types'

const OUTPUT_DIR = 'public/images/pull-requests'

export default async function pullRequests({ page, baseURL, mongoURI, shoot }: GuideContext) {
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })
  const raw = mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'pull-requests',
  })

  const ids = [1, 2, 3, 4, 5].map((n) => {
    const match = new RegExp(`PR_CONVO_${n}=(\\S+)`).exec(raw)
    if (!match) throw new Error(`Missing PR_CONVO_${n} in seed output: ${raw}`)
    return match[1]
  })

  const prByConvo: Record<string, Record<string, unknown> | null> = {
    [ids[0]]: {
      number: 1234,
      title: 'Add rate limiting to the public API routes',
      url: 'https://github.com/acme-demo/api/pull/1234',
      provider: 'github',
      additions: 214,
      deletions: 37,
      state: 'open',
      isDraft: false,
      mergeable: 'clean',
      checks: 'passing',
    },
    [ids[1]]: {
      number: 1229,
      title: 'Upgrade date-fns to v4',
      url: 'https://github.com/acme-demo/api/pull/1229',
      provider: 'github',
      additions: 88,
      deletions: 62,
      state: 'open',
      isDraft: false,
      mergeable: 'conflicting',
      checks: 'failing',
    },
    [ids[2]]: {
      number: 1238,
      title: 'Dark mode for the settings page',
      url: 'https://github.com/acme-demo/api/pull/1238',
      provider: 'github',
      additions: 145,
      deletions: 29,
      state: 'open',
      isDraft: true,
      mergeable: 'clean',
      checks: 'running',
    },
    [ids[3]]: {
      number: 1210,
      title: 'Fix flaky login redirect test',
      url: 'https://github.com/acme-demo/api/pull/1210',
      provider: 'github',
      additions: 19,
      deletions: 4,
      state: 'merged',
      isDraft: false,
      mergeable: 'unknown',
      checks: 'none',
    },
    [ids[4]]: null,
  }

  await page.route('**/api/convos/pull-requests', async (route) => {
    const body = (route.request().postDataJSON() ?? { conversationIds: [] }) as {
      conversationIds: string[]
    }
    const results = body.conversationIds.map((conversationId) => ({
      conversationId,
      pullRequest: prByConvo[conversationId] ?? null,
    }))
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ results }),
    })
  })

  await page.route('**/api/convos/*/pull-request', async (route) => {
    const match = /\/api\/convos\/([^/?#]+)\/pull-request/.exec(route.request().url())
    const convoId = match ? decodeURIComponent(match[1]) : ''
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ pullRequest: prByConvo[convoId] ?? null }),
    })
  })

  await page.goto(`${baseURL}/c/${ids[0]}`)
  await page.getByText('I added a token bucket limiter').waitFor({ timeout: 30_000 })
  const prChip = page.getByTestId('header-pull-request-button')
  await prChip.waitFor({ timeout: 20_000 })
  await page.waitForTimeout(800)

  // Capture sidebar rows first (cropped to left sidebar down to the last chat row).
  await blurActive(page)
  await page.mouse.move(1, 1)
  await page.waitForTimeout(400)
  const nav = page.locator('nav').first()
  const navBox = await nav.boundingBox()
  if (!navBox) throw new Error('Sidebar nav not visible')
  await shoot('pr-sidebar-rows', {
    clip: nav,
    padding: 0,
    maxHeight: 540,
    outputDir: OUTPUT_DIR,
  })

  // Hover header PR chip to open the details card and capture the top band (matching hdr-ready).
  await prChip.hover()
  await page.getByText('PR #1234').waitFor({ timeout: 15_000 })
  await page.getByText('Checks: Passing').waitFor({ timeout: 15_000 })
  await page.waitForTimeout(400)
  const body = page.locator('body')
  await shoot('pr-header-ready', {
    clip: body,
    padding: 0,
    maxHeight: 280,
    outputDir: OUTPUT_DIR,
  })
}
