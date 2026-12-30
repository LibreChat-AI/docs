/**
 * Admin Insights: the full-page `/workspace/insights` dashboard with multi-day demo activity,
 * What to fix, Compare usage, and Tool results.
 *
 * Keeps the demo account as ADMIN, creates demo agents, prompts, and skills through the API,
 * and seeds conversations, transactions, item usage, tool results, and tool error/rating counts
 * directly in MongoDB in the exact shape LibreChat writes.
 *
 * Requires `scripts/guide-screenshots/fixtures/insights/librechat.yaml` (`interface.usageStats: true`,
 * `interface.sidebarPresentation: workspace`, `endpoints.agents.toolRating.enabled: true`, and
 * configured `helpdesk` and `analytics` MCP servers). Needs no model stand-in.
 */
import type { Page } from 'playwright'
import { DEMO_USER, DESKTOP, mongosh } from '../lib'
import { SEED_SCRIPT, blurActive } from './account'
import { signUp } from './chatting'
import type { GuideContext } from './types'

async function apiToken(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    return ((await res.json()) as { token: string }).token
  })
}

async function apiPost<T>(page: Page, token: string, path: string, body: unknown): Promise<T> {
  return page.evaluate(
    async ({ authToken, url, payload }) => {
      const res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!res.ok) {
        throw new Error(`POST ${url} failed with ${res.status}: ${await res.text()}`)
      }
      return (await res.json()) as T
    },
    { authToken: token, url: path, payload: body },
  )
}

async function settle(page: Page): Promise<void> {
  await blurActive(page)
  await page.mouse.move(1, 1)
  await page.waitForTimeout(600)
}

export default async function insights({ page, baseURL, mongoURI, shoot }: GuideContext) {
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'set-role',
    ROLE: 'ADMIN',
  })
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'insights-demo' })

  // Re-sign in so the session JWT reflects the ADMIN role, and open sidebar sections as pages.
  await page.context().clearCookies()
  await page.goto(`${baseURL}/login`)
  await page.locator('#email').fill(DEMO_USER.email)
  await page.locator('#password').fill(DEMO_USER.password)
  await page.getByTestId('login-button').click()
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.evaluate(() => localStorage.setItem('sidebarPresentation', '"workspace"'))

  // Create real agents, prompts, and skills so Insights resolves live names and buttons.
  const token = await apiToken(page)
  const createAgent = (name: string, description: string) =>
    apiPost<{ id: string }>(page, token, '/api/agents', {
      name,
      description,
      instructions: `Assist the team as ${name}.`,
      provider: 'openAI',
      model: 'gpt-6-luna',
    }).then((res) => res.id)

  const createPrompt = (name: string, oneliner: string, text: string) =>
    apiPost<{ prompt: { groupId: string } }>(page, token, '/api/prompts', {
      prompt: { prompt: text, type: 'text' },
      group: { name, oneliner },
    }).then((res) => res.prompt.groupId)

  const createSkill = (name: string, description: string, body: string) =>
    apiPost<{ _id: string }>(page, token, '/api/skills', {
      name,
      description,
      body,
    }).then((res) => res._id)

  const seededItems = {
    agents: {
      support: await createAgent('Support agent', 'Answers customer questions and checks tickets.'),
      research: await createAgent('Research agent', 'Searches docs and web sources for answers.'),
      triage: await createAgent('Triage agent', 'Classifies incoming support requests.'),
      docs: await createAgent('Docs agent', 'Drafts and reviews product documentation.'),
    },
    prompts: {
      release: await createPrompt(
        'Release notes',
        'Summarize merged changes for a release post',
        'Summarize these changes into New, Improved, and Fixed sections.',
      ),
      triage: await createPrompt(
        'Bug triage',
        'Extract reproduction steps and severity',
        'List the reproduction steps, affected component, and severity.',
      ),
      reply: await createPrompt(
        'Customer reply',
        'Draft a clear response to a support ticket',
        'Write a short, helpful reply to this support question.',
      ),
    },
    skills: {
      sql: await createSkill(
        'sql-helper',
        'Write and check read-only analytics queries.',
        '# SQL helper\n\nWrite safe read-only SQL queries and explain the filters.\n',
      ),
      incident: await createSkill(
        'incident-summary',
        'Structure post-incident timelines and follow-ups.',
        '# Incident summary\n\nSummarize timeline, impact, root cause, and next steps.\n',
      ),
    },
  }

  mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'insights-usage',
    INSIGHTS_ITEMS: JSON.stringify(seededItems),
  })

  await page.setViewportSize(DESKTOP)
  await page.goto(`${baseURL}/workspace/insights`)
  await page.getByText('Active users', { exact: true }).waitFor({ timeout: 30_000 })
  await page.getByText('Activity', { exact: true }).waitFor({ timeout: 30_000 })

  const fixesCard = page.getByRole('region', { name: 'What to fix' })
  await fixesCard.getByText('Check the sign-in for Helpdesk').waitFor({ timeout: 30_000 })
  await fixesCard.getByText('Automatic check').waitFor({ timeout: 15_000 })
  await page.waitForTimeout(1200)
  await settle(page)

  // 1. Full top of the dashboard, now showing "What to fix" under the headline tiles.
  await shoot('insights-overview')

  // 2. Focused view of the "What to fix" card with all four line kinds and buttons.
  await fixesCard.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await page.waitForTimeout(300)
  await settle(page)
  await shoot('insights-what-to-fix', { clip: fixesCard, padding: 6 })

  // 3. Compare usage table showing agents, MCP servers, prompts, and skills.
  const compareCard = page.getByRole('region', { name: 'Compare usage' })
  await compareCard.getByText('Support agent').waitFor({ timeout: 30_000 })
  await compareCard.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await page.waitForTimeout(400)
  await settle(page)
  await shoot('insights-compare-usage', { clip: compareCard, padding: 6 })

  // 4. Tool results card showing No usable result, causes, Other exit code, Calls, and Users.
  const toolsCard = page.getByRole('region', { name: 'Tool results' })
  await toolsCard.getByText('Web search').waitFor({ timeout: 30_000 })
  await toolsCard.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await page.waitForTimeout(400)
  await settle(page)
  await shoot('insights-tool-results', { clip: toolsCard, padding: 6 })

  await page.evaluate(() => localStorage.removeItem('sidebarPresentation'))
}
