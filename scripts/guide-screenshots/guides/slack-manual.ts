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
import { DEMO_USER, extractLink, mongosh } from '../lib'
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

export default async function slackManual({ page, baseURL, mongoURI, mail, shoot }: GuideContext) {
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  if (process.env.GUIDE_STEPS?.trim() === 'choose-slack-bot') {
    await page.goto(`${baseURL}/register`)
    await page.getByTestId('name').fill(DEMO_USER.name)
    await page.getByTestId('username').fill(DEMO_USER.username)
    await page.getByTestId('email').fill(DEMO_USER.email)
    await page.getByTestId('password').fill(DEMO_USER.password)
    await page.getByTestId('confirm_password').fill(DEMO_USER.password)
    const seen = mail.count
    await page.locator('button[type="submit"]').click()
    const checkEmail = page.getByRole('heading', { name: 'Check your email' }).first()
    const chatComposer = page.getByTestId('text-input')
    const signInHeading = page.getByRole('heading', { name: /welcome|sign in/i }).first()
    await checkEmail.or(chatComposer).or(signInHeading).waitFor({ timeout: 30_000 })
    if (await checkEmail.isVisible().catch(() => false)) {
      const verifyMail = await mail.waitFor(DEMO_USER.email, seen)
      await page.goto(extractLink(verifyMail.data, '/verify', baseURL))
      await page.getByRole('button', { name: 'Confirm email' }).click()
      await page.getByRole('heading', { name: 'Email verified' }).waitFor({ timeout: 30_000 })
    }
  } else {
    await signUp(page, baseURL)
  }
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

  const session = await page.evaluate(async () => {
    const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    return (await res.json()) as { token: string; user: { id?: string; _id?: string } }
  })
  const { token } = session
  const userId = session.user.id ?? session.user._id ?? ''
  const agent = await page.evaluate(async (authToken) => {
    const res = await fetch('/api/agents', {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Support Assistant',
        description: 'Answers product questions from Slack.',
        instructions: 'Answer clearly and link to documentation when helpful.',
        provider: 'openAI',
        model: 'gpt-6-luna',
      }),
    })
    if (!res.ok) {
      throw new Error(`Creating agent failed: ${res.status} ${await res.text()}`)
    }
    return (await res.json()) as { id: string }
  }, token)

  const step = process.env.GUIDE_STEPS?.trim()

  if (step === 'manual-manage') {
    const channelId = 'demo-ch-manual-1'
    const channel = {
      channelId,
      agentId: agent.id,
      type: 'slack',
      status: 'active',
      createdBy: userId,
      credentialMode: 'per_user',
      threadContext: 'everyone',
      revision: 'demo-rev-1',
      slack: {
        teamId: 'T0DEMO0001',
        appId: 'A0123456789',
        botUserId: 'U0DEMO0001',
        appIdVerified: true,
      },
      gatewayStartedAt: Date.now() - 10 * 60 * 1000,
    }
    const manifest = {
      display_information: { name: 'Support Assistant' },
      features: {
        bot_user: { display_name: 'support_assistant' },
        app_home: {
          home_tab_enabled: true,
          messages_tab_enabled: true,
          messages_tab_read_only_enabled: false,
        },
      },
      oauth_config: {
        scopes: {
          bot: [
            'app_mentions:read',
            'chat:write',
            'commands',
            'reactions:read',
            'reactions:write',
            'files:read',
            'files:write',
            'im:write',
            'im:history',
            'channels:history',
            'groups:history',
            'users:read',
          ],
        },
      },
      settings: {
        socket_mode_enabled: true,
        org_deploy_enabled: false,
        token_rotation_enabled: false,
      },
    }
    await page.route(`**/api/agents/${agent.id}/channels`, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([channel]),
      }),
    )
    await page.route(`**/api/agents/${agent.id}/channels/${channelId}/manifest`, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(manifest),
      }),
    )
    await page.goto(`${baseURL}/c/new`)
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await page.getByRole('button', { name: 'Agent Builder' }).click()
    const form = page.getByRole('form', { name: 'Agent configuration form' })
    await form.waitFor()
    await form.getByRole('combobox', { name: 'Agent', exact: true }).click()
    await page.getByRole('option', { name: 'Support Assistant', exact: true }).click()
    const manage = form.getByRole('button', { name: 'Manage connection', exact: true })
    await manage.scrollIntoViewIfNeeded()
    await manage.click()
    const dialog = topDialog(page)
    await dialog.getByText('Use @support_assistant in Slack').waitFor({ timeout: 15_000 })
    await settle(page, 600)
    await shoot('manual-manage-connection', { clip: dialog, padding: 0, outputDir: OUTPUT_DIR })
    return
  }

  if (step === 'choose-slack-bot') {
    await page.route('**/api/channels/workspaces*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          configured: true,
          workspaces: [
            {
              workspaceId: 'demo-workspace-1',
              appId: 'A0DEMO0001',
              appName: 'Acme Assistant',
              teamId: 'T0DEMO0001',
              teamName: 'acme-demo',
              botUserId: 'U0DEMO0001',
              canManageBot: true,
              status: 'active',
              revision: 'demo-r1',
              scopes: [],
            },
          ],
          canManage: true,
          nextCursor: null,
        }),
      }),
    )
    await page.route(`**/api/agents/${agent.id}/channels`, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([]),
      }),
    )
    await page.goto(`${baseURL}/c/new`)
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await page.getByRole('button', { name: 'Agent Builder' }).click()
    const form = page.getByRole('form', { name: 'Agent configuration form' })
    await form.waitFor()
    await form.getByRole('combobox', { name: 'Agent', exact: true }).click()
    await page.getByRole('option', { name: 'Support Assistant', exact: true }).click()
    await page.waitForTimeout(600)
    const addChannel = form.getByRole('button', { name: 'Add channel' })
    await addChannel.scrollIntoViewIfNeeded()
    await addChannel.click()
    const library = topDialog(page)
    await library.getByText('Slack', { exact: true }).click()
    const dialog = topDialog(page)
    await dialog.getByRole('heading', { name: 'Add Slack channel' }).waitFor({ timeout: 15_000 })
    await dialog.getByRole('combobox', { name: 'Slack bot' }).click()
    await page.getByRole('option', { name: /Acme Assistant/ }).click()
    await settle(page, 600)
    await shoot('choose-slack-bot-dialog', { clip: dialog, padding: 0, outputDir: OUTPUT_DIR })
    return
  }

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
