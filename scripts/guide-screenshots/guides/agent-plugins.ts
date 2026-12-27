/**
 * Agent Plugins: a read-only skill bundled inside an Agent Plugin package, shown alongside
 * user skills in the Skills workspace with its "View only" indicator and "Available to agent"
 * switch.
 *
 * Start LibreChat with DEPLOYMENT_PLUGINS_DIR pointing to
 * scripts/guide-screenshots/fixtures/agent-plugins/plugin.
 */
import { DEMO_USER, mongosh } from '../lib'
import { SEED_SCRIPT, blurActive } from './account'
import { signUp } from './chatting'
import type { GuideContext } from './types'

async function apiToken(page: GuideContext['page']): Promise<string> {
  return page.evaluate(async () => {
    const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    return ((await res.json()) as { token: string }).token
  })
}

async function createUserSkill(page: GuideContext['page']): Promise<void> {
  const token = await apiToken(page)
  const status = await page.evaluate(async (authToken) => {
    const res = await fetch('/api/skills', {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'meeting-notes',
        description: 'Use when turning a transcript into action items and decisions.',
        body: 'List decisions first, then owners and due dates in a short table.',
      }),
    })
    return res.status
  }, token)
  if (status >= 300) {
    throw new Error(`creating user skill failed with ${status}`)
  }
}

export default async function agentPlugins({ page, baseURL, mongoURI, shoot }: GuideContext) {
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })
  await createUserSkill(page)

  await page.evaluate(() => localStorage.setItem('sidebarPresentation', '"workspace"'))
  await page.goto(`${baseURL}/workspace/skills`)
  await page.getByPlaceholder('Search skills').waitFor({ timeout: 30_000 })

  const pluginSkillRow = page.getByText('analyze-events', { exact: true }).first()
  await pluginSkillRow.waitFor({ timeout: 20_000 })
  await pluginSkillRow.click()
  await page.getByText('Deployment', { exact: true }).first().waitFor({ timeout: 15_000 })
  await blurActive(page)
  await page.mouse.move(1, 1)
  await page.waitForTimeout(800)
  await shoot('plugin-skill')
  await page.evaluate(() => localStorage.removeItem('sidebarPresentation'))
}
