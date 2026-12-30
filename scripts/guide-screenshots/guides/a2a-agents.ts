/**
 * Remote A2A Agents: selecting a registered remote A2A runtime under "Runs on" in the Agent
 * Builder, showing the remote agent's name, host, description, and simplified builder fields.
 *
 * Requires `endpoints.agents.sdkRuntimes.travel` configured for the demo role in `librechat.yaml`.
 * Mocks `GET /api/agents/a2a/travel` so the card summary shows `travel.example.com` without
 * contacting an external service.
 */
import { DEMO_USER, mongosh } from '../lib'
import { SEED_SCRIPT, blurActive } from './account'
import { signUp } from './chatting'
import type { GuideContext } from './types'

export default async function a2aAgents({ page, baseURL, mongoURI, shoot }: GuideContext) {
  if (process.env.GUIDE_STEPS?.trim() === 'a2a-serving') {
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await signUp(page, baseURL)
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed' })

    await page.goto(`${baseURL}/c/new`)
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await page.evaluate(async () => {
      const auth = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
      const { token } = (await auth.json()) as { token: string }
      const res = await fetch('/api/agents', {
        method: 'POST',
        credentials: 'include',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: 'Release Assistant',
          description: 'Checks release readiness and summarizes open items.',
          provider: 'openAI',
          model: 'gpt-6-luna',
          instructions: 'Help teams prepare releases.',
        }),
      })
      if (!res.ok) throw new Error(`Creating demo agent failed: ${res.status}`)
    })
    await page.reload()
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await page.getByRole('button', { name: 'Agent Builder' }).click()
    const selectAgent = page
      .locator('button')
      .filter({ hasText: /^Create new agent$/ })
      .or(page.getByRole('button', { name: 'Select agent' }))
      .first()
    await selectAgent.waitFor({ timeout: 15_000 })
    await selectAgent.click()
    await page
      .getByRole('option', { name: /Release Assistant/ })
      .first()
      .click()
    await page.waitForTimeout(800)

    const apiAccessBtn = page.getByRole('button', { name: 'API access' }).first()
    await apiAccessBtn.waitFor({ timeout: 15_000 })
    await apiAccessBtn.click()
    const dialog = page.locator('[role="dialog"][data-state="open"]').last()
    await dialog.getByRole('heading', { name: 'A2A address' }).waitFor({ timeout: 15_000 })
    await dialog.evaluate((root) => {
      const demo = 'https://chat.example.com/api/agents/a2a/v1/agent_demo/agent-card.json'
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (/\/api\/agents\/a2a\/v1\/.*\/agent-card\.json/.test(node.textContent ?? '')) {
          node.textContent = demo
        }
      }
    })
    await blurActive(page)
    await page.mouse.move(1, 1)
    await page.waitForTimeout(500)
    await shoot('a2a-api-access', {
      clip: dialog,
      padding: 24,
      outputDir: 'public/images/features/a2a_serving',
    })
    return
  }

  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })

  await page.route('**/api/agents/a2a/travel', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        name: 'Travel desk',
        host: 'travel.example.com',
        description:
          'Plans multi-day itineraries, compares routes, and suggests stays over the A2A protocol.',
      }),
    })
  })

  try {
    await page.goto(`${baseURL}/c/new`)
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await page.waitForTimeout(1000)

    await page.getByRole('button', { name: 'Agent Builder' }).click()
    const form = page.getByRole('form', { name: 'Agent configuration form' })
    await form.getByRole('textbox', { name: 'Agent name' }).waitFor({ timeout: 15_000 })
    await form.getByRole('textbox', { name: 'Agent name' }).fill('Travel Desk')
    await form
      .getByRole('textbox', { name: 'Agent description' })
      .fill('Remote trip planning assistant over A2A')

    const runsOn = form.getByTestId('agent-runs-on')
    await runsOn.waitFor({ timeout: 15_000 })
    await runsOn.click()
    await page.getByRole('option', { name: 'Travel desk' }).click()
    await form.getByText('(travel.example.com)').waitFor({ timeout: 15_000 })
    await blurActive(page)
    await page.mouse.move(1, 1)
    await page.waitForTimeout(600)
    await shoot('a2a-runs-on')
  } finally {
    await page.unroute('**/api/agents/a2a/travel')
  }
}
