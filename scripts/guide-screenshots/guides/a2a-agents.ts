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
