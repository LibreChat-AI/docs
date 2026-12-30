/**
 * Discord Agent Channels and Agent Channels overview:
 *   - Add Discord app dialog (Settings > Integrations > Discord > Add Discord app)
 *   - Discord app management dialog with Slash commands / Register commands
 *   - Agent Builder > Channels library (showing both Discord and Slack)
 *   - Agent Builder > Discord channels binding dialog (Available + Assign)
 *   - Account link page (/channels/link) with Verify and link
 *   - Account linked result page (/channels/link/result?provider=discord&result=linked)
 *
 * Requires `scripts/guide-screenshots/fixtures/discord/librechat.yaml` (`endpoints.agents.channels`
 * enabled with both `slackApp.enabled: true` and `discord.enabled: true`). States that depend on
 * Discord's own API (a saved Discord app, command registration status, installed server, channel
 * inspection, and link ticket preview) use browser-mocked API responses matching LibreChat's types
 * with invented IDs and demo names. Needs no model stand-in.
 */
import type { Page, Route } from 'playwright'
import { DEMO_USER, DESKTOP, mongosh } from '../lib'
import { SEED_SCRIPT, blurActive, openSettings, settingsPanel } from './account'
import { signUp } from './chatting'
import type { GuideContext } from './types'

const OUTPUT_DIR = 'public/images/features/agent_channels'
const PUBLIC_ORIGIN = 'https://chat.example.com'
const DEMO_APP_ID = '123456789012345678'
const DEMO_BOT_USER_ID = '123456789012345679'
const DEMO_GUILD_ID = '900000000000000001'
const DEMO_GENERAL_CHANNEL_ID = '900000000000000011'
const DEMO_SUPPORT_CHANNEL_ID = '900000000000000012'
const DEMO_INSTALL_ID = 'demo-install-1'

const topDialog = (page: Page) => page.locator('[role="dialog"][data-state="open"]').last()

async function settle(page: Page): Promise<void> {
  await blurActive(page)
  await page.mouse.move(1, 1)
  await page.waitForTimeout(500)
}

/** Rewrite any local server origin printed on screen to the public demo origin. */
async function publicOrigin(page: Page): Promise<void> {
  await page.evaluate((origin) => {
    const local = /https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/g
    for (const input of Array.from(document.querySelectorAll('input'))) {
      const value = input.value.replaceAll(local, origin)
      if (value !== input.value) input.value = value
    }
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.nodeValue?.replaceAll(local, origin)
      if (text != null && text !== node.nodeValue) node.nodeValue = text
    }
  }, PUBLIC_ORIGIN)
}

async function apiToken(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    return ((await res.json()) as { token: string }).token
  })
}

export default async function discord({ page, baseURL, mongoURI, shoot }: GuideContext) {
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

  // Create a real saved agent for the Agent Builder channel binding shots.
  const token = await apiToken(page)
  const agent = await page.evaluate(async (authToken) => {
    const res = await fetch('/api/agents', {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Support agent',
        description: 'Answers product and account questions for the support team.',
        instructions: 'Answer briefly and cite the relevant help article.',
        provider: 'openAI',
        model: 'gpt-6-luna',
      }),
    })
    if (!res.ok) {
      throw new Error(`creating agent failed with ${res.status}: ${await res.text()}`)
    }
    return (await res.json()) as { id: string }
  }, token)

  await page.setViewportSize({ width: DESKTOP.width, height: 960 })

  // 1. Add Discord app dialog (real server empty state -> Add Discord app form).
  await openSettings(page, 'Integrations')
  const panel = settingsPanel(page)
  const manageDiscord = panel.getByRole('button', {
    name: 'Manage Discord applications',
    exact: true,
  })
  await manageDiscord.waitFor({ timeout: 20_000 })
  await manageDiscord.click()
  const addAppButton = topDialog(page).getByRole('button', {
    name: 'Add Discord app',
    exact: true,
  })
  await addAppButton.waitFor({ timeout: 15_000 })
  await addAppButton.click()

  const addDialog = topDialog(page)
  await addDialog.getByLabel('Application ID').waitFor({ timeout: 15_000 })
  await addDialog.getByLabel('Application ID').fill(DEMO_APP_ID)
  await addDialog.getByLabel(/^Name/).fill('Support Bot')
  await addDialog.getByLabel('Bot token').fill('demo-bot-token-not-real-0000')
  await addDialog.getByLabel('Client secret').fill('demo-client-secret-not-real-0000')
  await publicOrigin(page)
  await settle(page)
  await shoot('discord-add-app', { clip: addDialog, padding: 0, outputDir: OUTPUT_DIR })

  // Close dialogs before installing mocked Discord inventory for steps that need Discord's API.
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)

  const mockState = { connectedServer: false }
  await page.route('**/api/channels/discord/apps**', (route: Route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/commands')) {
      return route.fulfill({ json: { state: 'pending' } })
    }
    return route.fulfill({
      json: {
        applications: [
          {
            applicationId: DEMO_APP_ID,
            revision: 'demo-app-rev-1',
            botUserId: DEMO_BOT_USER_ID,
            publicKey: '0000000000000000000000000000000000000000000000000000000000000000',
            name: 'Support Bot',
          },
        ],
        setup: {
          oauthCallbackUrl: `${PUBLIC_ORIGIN}/api/channels/discord/oauth/callback`,
        },
      },
    })
  })

  await page.route('**/api/channels/discord/guilds**', (route: Route) => {
    return route.fulfill({
      json: {
        guilds: mockState.connectedServer
          ? [
              {
                installationId: DEMO_INSTALL_ID,
                applicationId: DEMO_APP_ID,
                guildId: DEMO_GUILD_ID,
                revision: 'demo-guild-rev-1',
                name: 'Acme Demo',
                state: 'active',
              },
            ]
          : [],
      },
    })
  })

  await page.route(`**/api/channels/discord/agents/${agent.id}/**`, (route: Route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/bindings')) {
      return route.fulfill({
        json: {
          bindings: [
            {
              installationId: DEMO_INSTALL_ID,
              externalChannelId: DEMO_GENERAL_CHANNEL_ID,
              applicationId: DEMO_APP_ID,
              guildId: DEMO_GUILD_ID,
              serverName: 'Acme Demo',
              channelName: 'general',
              revision: 'demo-binding-rev-1',
            },
          ],
        },
      })
    }
    if (url.pathname.endsWith('/binding')) {
      return route.fulfill({
        json: {
          inspection: {
            applicationRevision: 'demo-app-rev-1',
            installationRevision: 'demo-guild-rev-1',
            canAssign: true,
          },
          occupied: false,
          assignedToThisAgent: false,
        },
      })
    }
    return route.fallback()
  })

  // 2. Discord app dialog showing Slash commands with Register commands.
  await page.reload()
  await openSettings(page, 'Integrations')
  await settingsPanel(page)
    .getByRole('button', { name: 'Manage Discord applications', exact: true })
    .click()
  const manageBot = topDialog(page).getByRole('button', {
    name: 'Manage Support Bot',
    exact: true,
  })
  await manageBot.waitFor({ timeout: 15_000 })
  await manageBot.click()
  const botDialog = topDialog(page)
  await botDialog.getByRole('button', { name: 'Register commands', exact: true }).waitFor({
    timeout: 15_000,
  })
  await botDialog.getByText('No servers connected').waitFor({ timeout: 15_000 })
  await settle(page)
  await shoot('discord-register-commands', { clip: botDialog, padding: 0, outputDir: OUTPUT_DIR })

  // 3. Agent Builder > Channels library (showing Discord and Slack) and Discord channel binding.
  mockState.connectedServer = true
  await page.setViewportSize(DESKTOP)
  await page.goto(`${baseURL}/c/new`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Agent Builder' }).click()
  const form = page.getByRole('form', { name: 'Agent configuration form' })
  await form.waitFor({ timeout: 20_000 })
  await form.getByRole('combobox', { name: 'Agent', exact: true }).click()
  await page.getByRole('option', { name: 'Support agent', exact: true }).click()

  const addChannelButton = form.getByRole('button', { name: 'Add channel', exact: true })
  await addChannelButton.scrollIntoViewIfNeeded()
  await page.waitForTimeout(500)
  await addChannelButton.click()

  const libraryDialog = topDialog(page)
  await libraryDialog.getByRole('button', { name: /Discord/ }).waitFor({ timeout: 15_000 })
  await libraryDialog.getByRole('button', { name: /Slack/ }).waitFor({ timeout: 15_000 })
  await settle(page)
  // Full window shows where Channels lives (Agent Builder side panel + Channels library dialog).
  await shoot('agent-channels-overview', { outputDir: OUTPUT_DIR })

  // Select Discord in the channel library to open the Discord channels binding dialog.
  await libraryDialog.getByRole('button', { name: /Discord/ }).click()
  const bindDialog = topDialog(page)
  await bindDialog.getByText('Acme Demo / #general').waitFor({ timeout: 15_000 })
  await bindDialog
    .getByLabel('Discord channel link or ID')
    .fill(`https://discord.com/channels/${DEMO_GUILD_ID}/${DEMO_SUPPORT_CHANNEL_ID}`)
  await bindDialog.getByText('Available', { exact: true }).waitFor({ timeout: 15_000 })
  await page.waitForTimeout(400)
  await settle(page)
  await shoot('discord-bind-channel', { clip: bindDialog, padding: 0, outputDir: OUTPUT_DIR })

  // 4. Account link page (/channels/link) with Verify and link.
  await page.route('**/api/channels/links/preview', (route: Route) => {
    return route.fulfill({
      json: {
        ok: true,
        value: {
          provider: 'discord',
          state: 'pending',
          revision: 'demo-link-rev-1',
          expiresAtMs: Date.now() + 10 * 60 * 1000,
          accountLabel: DEMO_USER.email,
          scopeType: 'channel',
          workspaceName: 'Acme Demo',
          channelName: 'support',
          actorHandle: DEMO_USER.username,
          authMode: 'oauth',
        },
      },
    })
  })
  const demoTicket = 'discord.' + 'demo_ticket_0000000000000000000000000000000'
  await page.setViewportSize({ width: DESKTOP.width, height: 900 })
  await page.goto(`${baseURL}/channels/link#${demoTicket}`)
  await page
    .getByRole('heading', { name: 'Connect your account to Discord', exact: true })
    .waitFor({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Verify and link', exact: true }).waitFor({
    timeout: 15_000,
  })
  await settle(page)
  await shoot('discord-link-verify', {
    clip: page.locator('main > div').first(),
    padding: 20,
    outputDir: OUTPUT_DIR,
  })

  // 5. Account linked result page (/channels/link/result?provider=discord&result=linked, real page).
  await page.goto(`${baseURL}/channels/link/result?provider=discord&result=linked`)
  await page
    .getByRole('heading', { name: 'Discord account linked', exact: true })
    .waitFor({ timeout: 20_000 })
  await page.getByText('Return to Discord and try /ask.', { exact: true }).waitFor({
    timeout: 15_000,
  })
  await settle(page)
  await shoot('discord-link-connected', {
    clip: page.locator('main > section').first(),
    padding: 20,
    outputDir: OUTPUT_DIR,
  })

  await page.setViewportSize(DESKTOP)
}
