/**
 * Manual Slack connection setup wizard:
 *   - Create step (`manual-setup-create`)
 *   - Credentials step (`manual-setup-credentials`)
 *   - Activate step (`manual-setup-activate`)
 *
 * Requires `endpoints.agents.channels.enabled: true` (without `slackApp.enabled: true`)
 * and a placeholder `CHANNEL_SERVICE_TOKEN`. Runs completely against the real LibreChat
 * server without mocked API responses.
 */
import type { Page } from 'playwright'
import { DEMO_USER, mongosh } from '../lib'
import { SEED_SCRIPT, blurActive } from './account'
import { signUp } from './chatting'
import type { GuideContext } from './types'

const OUTPUT_DIR = 'public/images/features/agent_channels'

const topDialog = (page: Page) => page.locator('[role="dialog"][data-state="open"]').last()

async function settle(page: Page, ms = 500): Promise<void> {
  await blurActive(page)
  await page.mouse.move(1, 1)
  await page.waitForTimeout(ms)
}

async function apiToken(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    return ((await res.json()) as { token: string }).token
  })
}

export default async function slackManual({ page, baseURL, mongoURI, shoot }: GuideContext) {
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'set-role',
    ROLE: 'ADMIN',
  })

  // Re-sign in so the JWT reflects the ADMIN role.
  await page.context().clearCookies()
  await page.goto(`${baseURL}/login`)
  await page.locator('#email').fill(DEMO_USER.email)
  await page.locator('#password').fill(DEMO_USER.password)
  await page.getByTestId('login-button').click()
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })

  const token = await apiToken(page)
  const agent = await page.evaluate(async (authToken) => {
    const res = await fetch('/api/agents', {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Support Assistant',
        description: 'Answers product questions from Slack.',
        instructions: 'Answer clearly and link to documentation when helpful.',
        provider: 'openAI',
        model: 'gpt-4o',
      }),
    })
    if (!res.ok) {
      throw new Error(`Creating agent failed: ${res.status} ${await res.text()}`)
    }
    return (await res.json()) as { id: string }
  }, token)

  await page.goto(`${baseURL}/c/new`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Agent Builder' }).click()
  const form = page.getByRole('form', { name: 'Agent configuration form' })
  await form.waitFor()
  await form.getByRole('combobox', { name: 'Agent', exact: true }).click()
  await page.getByRole('option', { name: 'Support Assistant', exact: true }).click()
  await page.waitForTimeout(800)

  const addChannel = form.getByRole('button', { name: 'Add channel' })
  await addChannel.scrollIntoViewIfNeeded()
  await addChannel.click()
  const library = topDialog(page)
  await library.getByText('Slack', { exact: true }).waitFor()
  await settle(page, 500)
  await shoot('channel-library-slack', { clip: library, padding: 0, outputDir: OUTPUT_DIR })
  if (process.env.GUIDE_STEPS?.trim() === 'channel-library') {
    return
  }
  await library.getByText('Slack', { exact: true }).click()
  await page.waitForTimeout(500)

  const identityDialog = topDialog(page)
  await identityDialog.getByRole('button', { name: 'Continue', exact: true }).click()

  // Step 1: Create
  const wizard = topDialog(page)
  await wizard.getByRole('link', { name: /Create in Slack/ }).waitFor({ timeout: 15_000 })
  await settle(page, 600)
  await shoot('manual-setup-create', { clip: wizard, padding: 0, outputDir: OUTPUT_DIR })

  // Step 2: Credentials
  await wizard.getByRole('button', { name: 'Continue', exact: true }).click()
  await wizard.getByRole('textbox', { name: 'Slack app ID' }).waitFor()
  await wizard.getByRole('textbox', { name: 'Slack app ID' }).fill('A0123456789')
  await wizard.getByLabel('Bot token').fill('xoxb-demo-0000-not-a-real-token')
  await settle(page, 600)
  await shoot('manual-setup-credentials', { clip: wizard, padding: 0, outputDir: OUTPUT_DIR })

  // Step 3: Activate
  await wizard.getByRole('button', { name: 'Continue', exact: true }).click()
  await wizard.getByRole('heading', { name: 'Ready to activate' }).waitFor()
  await wizard.getByRole('button', { name: 'Activate channel', exact: true }).waitFor()
  await settle(page, 600)
  await shoot('manual-setup-activate', { clip: wizard, padding: 0, outputDir: OUTPUT_DIR })

  // Clean up the pending connection so the account has no stale manual channel.
  await page.evaluate(
    async ({ authToken, agentId }) => {
      const list = (await (
        await fetch(`/api/agents/${agentId}/channels`, {
          headers: { Authorization: `Bearer ${authToken}` },
        })
      ).json()) as { channelId: string }[]
      for (const ch of list) {
        await fetch(`/api/agents/${agentId}/channels/${ch.channelId}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${authToken}` },
        })
      }
    },
    { authToken: token, agentId: agent.id },
  )
}
