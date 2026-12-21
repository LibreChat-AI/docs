/**
 * Scheduled automations: the Automations side panel (status dots on clock icons,
 * paused rows without Off text, open More options menu with Pause/Play and trash
 * icons), the schedule editor (agent avatar, Insert field beside Prompt, Project
 * for results), and the time picker (Hour/Minute columns with AM/PM switch).
 *
 * Uses a server with `interface.schedules: true` and `SCHEDULES_SINGLE_PROCESS=true`
 * (or `USE_REDIS_STREAMS=true`), registration enabled, and email unset.
 */
import { resolve } from 'node:path'
import { DEMO_USER, mongosh } from '../lib'
import type { GuideContext } from './types'
import { signUp } from './chatting'

const SEED_SCRIPT = resolve(process.cwd(), 'scripts/guide-screenshots/seed.js')

export default async function automations({
  page,
  baseURL,
  mongoURI,
  shoot,
}: GuideContext): Promise<void> {
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  const seeded = mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed' })
  const conversationId = seeded.match(/FIRST_CONVERSATION=(\S+)/)?.[1]

  // Create a demo agent, demo project, and two schedules (one active, one paused).
  await page.evaluate(async () => {
    const refresh = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    const { token } = (await refresh.json()) as { token: string }
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    }

    const projectRes = await fetch('/api/projects', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        name: 'Q3 Launch',
        description: 'Launch checklist, milestones, and weekly status reports.',
      }),
    })
    if (!projectRes.ok) {
      throw new Error(`Project creation failed: ${projectRes.status} ${await projectRes.text()}`)
    }
    const project = (await projectRes.json()) as { _id: string }

    const agentRes = await fetch('/api/agents', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        name: 'Briefing Assistant',
        description: 'Prepares concise weekly summaries and checklists.',
        instructions: 'Write short, structured briefings with clear action items.',
        provider: 'openAI',
        model: 'gpt-4o-mini',
      }),
    })
    if (!agentRes.ok) {
      throw new Error(`Agent creation failed: ${agentRes.status} ${await agentRes.text()}`)
    }
    const agent = (await agentRes.json()) as { id: string }

    const activeRes = await fetch('/api/schedules', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        name: 'Weekly status summary',
        agent_id: agent.id,
        prompt:
          'Summarize key updates for {{date}} and list the top three priorities for the week.',
        cadence: { frequency: 'weekly', hour: 9, minute: 0, daysOfWeek: [1] },
        timezone: 'UTC',
        target: 'new',
        chatProjectId: project._id,
        enabled: true,
        clientRequestId: crypto.randomUUID(),
      }),
    })
    if (!activeRes.ok) {
      throw new Error(`Active schedule failed: ${activeRes.status} ${await activeRes.text()}`)
    }

    const pausedRes = await fetch('/api/schedules', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        name: 'Daily standup digest',
        agent_id: agent.id,
        prompt: 'Draft a quick standup checklist for {{weekday}}, {{date}}.',
        cadence: { frequency: 'weekdays', hour: 8, minute: 30 },
        timezone: 'UTC',
        target: 'new',
        enabled: false,
        clientRequestId: crypto.randomUUID(),
      }),
    })
    if (!pausedRes.ok) {
      throw new Error(`Paused schedule failed: ${pausedRes.status} ${await pausedRes.text()}`)
    }
  })

  if (conversationId) {
    await page.goto(`${baseURL}/c/${conversationId}`)
    await page.getByText('Here is a simple plan').waitFor({ timeout: 30_000 })
  } else {
    await page.reload()
  }
  await page.waitForTimeout(1000)

  // --- Automations side panel with More options open ------------------------
  await page.getByRole('button', { name: 'Automations' }).first().click()
  await page.getByText('Weekly status summary').first().waitFor({ timeout: 20_000 })
  await page.getByText('Daily standup digest').first().waitFor({ timeout: 20_000 })
  await page.waitForTimeout(400)

  const menuBtn = page.getByRole('button', { name: 'More options: Weekly status summary' })
  await menuBtn.click()
  await page.getByRole('menuitem', { name: 'Turn off' }).waitFor({ timeout: 10_000 })
  await page.waitForTimeout(300)
  await shoot('automations-panel')

  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)

  // --- Schedule editor in the side panel ------------------------------------
  await page
    .locator('[data-testid="automation-row"]')
    .filter({ hasText: 'Weekly status summary' })
    .getByRole('button')
    .first()
    .click()
  const editor = page.getByTestId('automations-schedule-panel-editor')
  await editor.waitFor({ timeout: 20_000 })
  await page.waitForTimeout(500)
  await shoot('schedule-editor')

  // --- Time picker popover (Hour/Minute columns + AM/PM switch) -------------
  const timeTrigger = editor.locator('button[aria-labelledby^="schedule-panel-time-label"]')
  await timeTrigger.scrollIntoViewIfNeeded()
  await timeTrigger.click()
  const timeDialog = page.locator('[data-radix-popper-content-wrapper] > div').last()
  await timeDialog.waitFor({ timeout: 10_000 })
  await page.waitForTimeout(400)
  await shoot('schedule-time-picker', { clip: [timeTrigger, timeDialog], padding: 20 })
  await page.keyboard.press('Escape')
}
