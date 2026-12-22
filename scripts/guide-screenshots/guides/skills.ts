/**
 * Skills workspace: the Skills side panel with the Create Skill menu open
 * (New skill, Import from file, Install from GitHub) and the Install from
 * GitHub dialog filled with a public demo skills command.
 *
 * Uses a server with registration enabled, email unset, and default
 * `interface.skills.githubImport` (true). Does not perform a live GitHub
 * download during capture.
 */
import type { Page } from 'playwright'
import { DEMO_USER, mongosh } from '../lib'
import type { GuideContext } from './types'
import { SEED_SCRIPT, blurActive } from './account'
import { signUp } from './chatting'

const DEMO_SKILLS = [
  {
    name: 'brand-guidelines',
    description:
      'Use when writing public-facing copy that must follow the company voice and terminology.',
    body: 'Write in a concise, practical tone.\nPrefer active voice.\nSay "workspace", never "project space".',
  },
  {
    name: 'release-notes',
    description: 'Use when summarizing product changes for a release announcement.',
    body: 'Group changes into New, Improved, and Fixed.\nLead each item with the user-visible outcome.',
  },
  {
    name: 'meeting-notes',
    description: 'Use when turning a transcript into action items and decisions.',
    body: 'List decisions first, then owners and due dates in a short table.',
  },
  {
    name: 'sql-review',
    description: 'Use when reviewing analytical SQL queries for correctness and readability.',
    body: 'Check join keys, date filters, and explicit column names before suggesting rewrites.',
  },
]

const DEMO_GITHUB_COMMAND = 'npx skills add vercel-labs/agent-skills@web-design-guidelines'

async function settle(page: Page, ms = 400): Promise<void> {
  await page.mouse.move(1, 1)
  await page.waitForTimeout(ms)
}

export default async function skills({
  page,
  baseURL,
  mongoURI,
  shoot,
}: GuideContext): Promise<void> {
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'seed',
    ROLE: 'USER',
  })
  await page.reload()
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(800)

  // Seed four generic skills so the flat list below Search skills looks realistic.
  await page.evaluate(async (items) => {
    const refresh = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    const { token } = (await refresh.json()) as { token: string }
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    }
    for (const item of items) {
      const res = await fetch('/api/skills', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify(item),
      })
      if (!res.ok) {
        throw new Error(`Skill "${item.name}" failed: ${res.status} ${await res.text()}`)
      }
    }
  }, DEMO_SKILLS)

  await page.reload()
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(800)

  // --- Skills side panel with Create Skill menu open ------------------------
  await page.getByRole('button', { name: 'Skills' }).first().click()
  await page.getByText('brand-guidelines').first().waitFor({ timeout: 20_000 })
  await page.getByText('sql-review').first().waitFor({ timeout: 20_000 })
  await page.waitForTimeout(400)

  const createBtn = page.getByRole('button', { name: 'Create Skill' })
  await createBtn.waitFor({ timeout: 10_000 })
  await createBtn.click()

  const menu = page.getByRole('menu')
  const githubItem = menu.getByRole('menuitem', { name: 'Install from GitHub' })
  await githubItem.waitFor({ timeout: 10_000 })
  await settle(page, 400)

  const searchBox = page.getByPlaceholder('Search skills')
  const lastSkill = page.getByText('brand-guidelines').first()
  await shoot('skills-panel', {
    clip: [searchBox, createBtn, menu, lastSkill],
    padding: 56,
    maxHeight: 460,
  })

  // --- Install from GitHub dialog filled with a public demo command ---------
  await githubItem.click()
  const dialog = page.getByRole('dialog', { name: 'Install from GitHub' })
  await dialog.waitFor({ timeout: 10_000 })

  const sourceInput = dialog.getByLabel('Public repository or skills command')
  await sourceInput.fill(DEMO_GITHUB_COMMAND)
  await blurActive(page)
  await settle(page, 400)
  await shoot('install-from-github', { clip: dialog, padding: 24 })

  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
}
