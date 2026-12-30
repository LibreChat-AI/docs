/**
 * Integrations: Settings > Integrations, each provider's dialog, and an agent's Slack connection.
 *
 * GitHub, GitLab, Linear, Langfuse, Discord and Webhooks are the real screens, served by the
 * server's own config (see the README). Slack workspaces, personal account links and the
 * agent's Slack connection need a registered Slack app on a public HTTPS URL, so the browser
 * answers those few reads with demo data in the shapes LibreChat's own end-to-end tests use.
 * The Langfuse connection test is answered the same way: the guide run has no Langfuse project.
 * GitHub sign-in (`integrations.github`) needs an OAuth App on github.com, so the browser also
 * answers the integrations list with demo GitHub accounts, one of them backing an event
 * connection, in the shapes LibreChat's own tests use.
 */
import type { Page, Route } from 'playwright'
import { DEMO_USER, mongosh } from '../lib'
import type { GuideContext } from './types'
import {
  SEED_SCRIPT,
  blurActive,
  freshDemoAccount,
  openSettings,
  settingsContentHeight,
  settingsPanel,
} from './account'

const topDialog = (page: Page) => page.locator('[role="dialog"][data-state="open"]').last()

/** A public-looking origin for every URL the screens print. */
const PUBLIC_ORIGIN = 'https://chat.example.com'
const DEMO_SECRET = 'whsec_demo_0000_not_a_real_secret_0123456789abcdef0123456789abcdef'

const workspace = {
  workspaceId: 'demo-workspace',
  appId: 'A0DEMO0001',
  appName: 'Support Bot',
  teamId: 'T0DEMO0001',
  teamName: 'acme-demo',
  botUserId: 'U0DEMO0001',
  canManageBot: true,
  status: 'active',
  revision: 'demo-r1',
  scopes: [],
  lastEventAt: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
}

const slackApps = [
  {
    appId: workspace.appId,
    clientId: '1000000000.2000000000',
    name: 'Support Bot',
    revision: 'demo-app-r1',
  },
  {
    appId: 'A0DEMO0002',
    clientId: '1000000000.2000000002',
    name: 'Ops Bot',
    revision: 'demo-app-r2',
  },
]

const commandsBaseUrl = `${PUBLIC_ORIGIN}/slack/commands`

const slackManifest = {
  display_information: { name: 'Support Bot' },
  features: {
    bot_user: { display_name: 'support_bot' },
    app_home: {
      home_tab_enabled: true,
      messages_tab_enabled: true,
      messages_tab_read_only_enabled: false,
    },
  },
  oauth_config: {
    redirect_urls: [`${PUBLIC_ORIGIN}/api/channels/workspaces/oauth/callback`],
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
        'channels:read',
        'groups:read',
        'assistant:write',
      ],
    },
  },
  settings: {
    socket_mode_enabled: false,
    org_deploy_enabled: false,
    token_rotation_enabled: false,
  },
}

const slackManagers = [
  {
    id: '000000000000000000000002',
    name: 'Alex Morgan',
    email: 'alex.morgan@example.com',
  },
]

const slackWorkspaceAgents = [
  {
    agentId: 'agent_demo_support',
    channelId: 'demo-ch-support',
    name: 'Support agent',
  },
  {
    agentId: 'agent_demo_research',
    channelId: 'demo-ch-research',
    name: 'Research agent',
  },
]

const slackWorkspaceRoutes = [
  {
    channelId: 'demo-ch-support',
    agentId: 'agent_demo_support',
    agentName: 'Support agent',
    revision: 'demo-rt-0',
  },
  {
    externalChannelId: 'C0DEMO0001',
    channelName: 'general',
    private: false,
    channelId: 'demo-ch-support',
    agentId: 'agent_demo_support',
    agentName: 'Support agent',
    revision: 'demo-rt-1',
  },
  {
    externalChannelId: 'C0DEMO0002',
    channelName: 'engineering',
    private: true,
    channelId: 'demo-ch-research',
    agentId: 'agent_demo_research',
    agentName: 'Research agent',
    revision: 'demo-rt-2',
  },
]

const slackWorkspaceChannels = [
  { id: 'C0DEMO0001', name: 'general', private: false, routed: true },
  { id: 'C0DEMO0002', name: 'engineering', private: true, routed: true },
  { id: 'C0DEMO0003', name: 'support', private: false, routed: false },
  { id: 'C0DEMO0004', name: 'incidents', private: true, routed: false },
]

const agentNames: Record<string, string> = {
  agent_demo_support: 'Support agent',
  agent_demo_research: 'Research agent',
}

const slackLinks = [
  {
    linkId: 'demo-s1',
    revision: 'demo-s1-r1',
    scopeType: 'agent',
    agentId: 'agent_demo_support',
    actorHandle: 'U0DEMO0002',
    workspaceName: 'acme-demo',
    state: 'active',
    expiresAtMs: Date.UTC(2027, 5, 30),
  },
  {
    linkId: 'demo-s2',
    revision: 'demo-s2-r1',
    scopeType: 'agent',
    agentId: 'agent_demo_research',
    actorHandle: 'U0DEMO0002',
    workspaceName: 'acme-demo',
    state: 'active',
    expiresAtMs: Date.UTC(2027, 5, 30),
  },
]

const discordLinks = [
  {
    linkId: 'demo-d1',
    revision: 'demo-d1-r1',
    scopeType: 'channel',
    workspaceName: 'Example Server',
    channelName: 'support',
    state: 'active',
    expiresAtMs: Date.UTC(2027, 5, 30),
  },
]

/** GitHub sign-in through an OAuth App, offering pull requests (once `pulls` is on) and events. */
const githubProvider = {
  provider: 'github',
  host: 'github.com',
  client: 'oauth_app',
  features: ['pulls', 'events'],
}

const githubAccount = (
  id: string,
  login: string,
  options: { status?: string; pullsDefault?: boolean } = {},
) => ({
  id,
  user: 'demo-user',
  provider: 'github',
  host: 'github.com',
  account: { id: `${id}-gh`, login, name: login },
  client: 'oauth_app',
  scopes: ['admin:repo_hook', 'admin:org_hook'],
  features: { pulls: true, events: true, tools: false },
  defaults: { pulls: options.pullsDefault === true, events: false, tools: false },
  status: options.status ?? 'active',
  ...(options.status === 'reconnect' ? { reason: 'invalid_grant' } : {}),
  missing: {},
})

const githubAccounts = [
  githubAccount('demo-gh-1', 'alex-demo', { pullsDefault: true }),
  githubAccount('demo-gh-2', 'example-org-bot'),
  githubAccount('demo-gh-3', 'alex-archive', { status: 'reconnect' }),
]

/** The event connection the first account backs: GitHub events reach agents through it. */
const backedConnection = {
  id: 'demo-connection-gh-1',
  provider: 'github',
  kind: 'github_token',
  installation: 'demo-token-1',
  account: { id: 'demo-gh-1-gh', name: 'alex-demo' },
  status: 'active',
  createdBy: 'demo-user',
  integration: 'demo-gh-1',
  hooks: [{ target: 'example-org/website', events: ['pull_request', 'push'], status: 'active' }],
}

/** An organization GitHub App installation so the dialog shows Organizations and chat follow status. */
const demoOrgConnection = {
  id: 'demo-connection-org-1',
  provider: 'github',
  kind: 'github_app',
  installation: '4400',
  account: { id: '9001', name: 'acme-robotics', type: 'Organization' },
  status: 'active',
  createdBy: 'demo-user',
}

async function settle(page: Page): Promise<void> {
  await blurActive(page)
  await page.mouse.move(1, 1)
  await page.waitForTimeout(500)
}

/** Every printed URL and input value names the public demo origin, never the local server. */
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

/** Demo answers for the reads that need a real Slack app; `links` turns personal links on. */
async function routeDemoData(
  page: Page,
  state: {
    links: boolean
    pulls: boolean
    github: false | 'single' | 'multi'
    githubOrg?: boolean
    githubEnabled?: boolean
    githubCleanupFailed?: boolean
    agentId?: string
  },
) {
  await page.route(/\/api\/integrations(\?.*)?$/, (route: Route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    const accounts =
      state.github === 'single'
        ? [githubAccounts[0]]
        : state.github === 'multi'
          ? githubAccounts
          : []
    const providers =
      state.githubEnabled === false
        ? []
        : [
            {
              ...githubProvider,
              features: state.pulls ? githubProvider.features : ['events'],
            },
          ]
    return route.fulfill({
      json: {
        providers,
        accounts,
        ...(state.githubCleanupFailed ? { cleanupFailed: true } : {}),
      },
    })
  })

  await page.route(/\/api\/agents\/events\/setup\/connections(\?.*)?$/, async (route: Route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    if (state.githubEnabled === false) {
      return route.fulfill({ json: { connections: [], tokens: false, setups: [] } })
    }
    if (!state.github && !state.githubOrg) {
      return route.fallback()
    }
    const response = await route.fetch()
    const json = (await response.json()) as { connections?: unknown[] }
    const added = [
      ...(state.github === 'multi' ? [backedConnection] : []),
      ...(state.githubOrg ? [demoOrgConnection] : []),
    ]
    return route.fulfill({
      response,
      json: { ...json, connections: [...(json.connections ?? []), ...added] },
    })
  })
  await page.route(`**/api/agents/events/setup/connections/${backedConnection.id}/usage`, (route) =>
    route.fulfill({ json: { subscriptions: 2, watches: 1 } }),
  )

  await page.route('**/api/channels/workspaces**', (route: Route) => {
    const url = new URL(route.request().url())
    const path = url.pathname
    if (path.endsWith('/apps')) {
      return route.fulfill({
        json: {
          configured: true,
          canManage: true,
          apps: slackApps.map((app) => ({
            ...app,
            manifest: {
              ...slackManifest,
              display_information: { name: app.name },
              features: {
                ...slackManifest.features,
                slash_commands: [{ command: '/agent', url: `${commandsBaseUrl}/_/${app.appId}` }],
                shortcuts: [
                  { type: 'message', name: 'Ask LibreChat', callback_id: 'librechat_ask' },
                  {
                    type: 'message',
                    name: 'Summarize thread',
                    callback_id: 'librechat_summarize_thread',
                  },
                ],
              },
            },
          })),
          setup: {
            redirectUri: `${PUBLIC_ORIGIN}/api/channels/workspaces/oauth/callback`,
            eventsBaseUrl: `${PUBLIC_ORIGIN}/slack/events`,
            interactionsBaseUrl: `${PUBLIC_ORIGIN}/slack/interactions`,
            commandsBaseUrl,
            manifest: slackManifest,
          },
        },
      })
    }
    if (path.endsWith(`/${workspace.workspaceId}/managers/search`)) {
      const q = (url.searchParams.get('q') ?? '').toLowerCase()
      return route.fulfill({
        json: slackManagers.filter(
          (m) => m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q),
        ),
      })
    }
    if (path.endsWith(`/${workspace.workspaceId}/managers`)) {
      return route.fulfill({
        json: { revision: workspace.revision, managers: slackManagers, maxManagers: 50 },
      })
    }
    if (path.endsWith(`/${workspace.workspaceId}/routes`)) {
      return route.fulfill({
        json: { routes: slackWorkspaceRoutes, agents: slackWorkspaceAgents },
      })
    }
    if (path.endsWith(`/${workspace.workspaceId}/channels`)) {
      const q = (url.searchParams.get('q') ?? '').replace(/^#/, '').toLowerCase()
      return route.fulfill({
        json: {
          channels: slackWorkspaceChannels.filter((c) => c.name.includes(q)),
        },
      })
    }
    if (path.endsWith(`/${workspace.workspaceId}`)) {
      return route.fulfill({
        json: { configured: true, canManage: true, workspace, gatewaySeen: true },
      })
    }
    return route.fulfill({ json: { configured: true, canManage: true, workspaces: [workspace] } })
  })

  await page.route('**/api/channels/links**', (route: Route) => {
    const url = new URL(route.request().url())
    const parts = url.pathname.split('/').slice(4)
    const on = state.links
    if (parts[0] === 'summary') {
      const providers = on
        ? [
            {
              provider: 'slack',
              activeCount: 2,
              attentionCount: 0,
              totalCount: 2,
              status: 'active',
            },
            {
              provider: 'discord',
              activeCount: 1,
              attentionCount: 0,
              totalCount: 1,
              status: 'active',
            },
          ]
        : []
      return route.fulfill({ json: { providers } })
    }
    if (parts.length === 0) return route.fulfill({ json: [] })
    const provider = parts[0]
    const byProvider: Record<string, unknown[]> = { slack: slackLinks, discord: discordLinks }
    const items = on ? (byProvider[provider] ?? []) : []
    return route.fulfill({ json: { provider, items, nextCursor: null } })
  })

  await page.route('**/api/agents/agent_demo_*', (route: Route) => {
    const id = new URL(route.request().url()).pathname.split('/').pop() ?? ''
    if (!agentNames[id]) return route.fulfill({ status: 404, json: {} })
    return route.fulfill({
      json: { id, name: agentNames[id], provider: 'openAI', model: 'gpt-6-luna' },
    })
  })

  /** Saving verifies the keys with Langfuse; the demo keys are fake, so the browser answers. */
  let saved: Record<string, unknown> | undefined
  await page.route('**/api/admin/langfuse/connection', async (route: Route) => {
    const request = route.request()
    if (request.method() === 'PUT') {
      const body = request.postDataJSON() as {
        enabled: boolean
        destination: string
        publicKey: string
      }
      saved = {
        configured: true,
        enabled: body.enabled,
        destination: body.destination,
        publicKey: body.publicKey,
        secretKeyPreview: 'sk-lf-...-key',
        updatedAt: new Date().toISOString(),
      }
    }
    const response = await route.fetch({ method: 'GET', postData: undefined })
    const json = (await response.json()) as Record<string, unknown>
    return route.fulfill({ response, json: { ...json, ...saved } })
  })
  await page.route('**/api/admin/langfuse/connection/test', (route: Route) =>
    route.fulfill({ json: { success: true } }),
  )
}

/** The agent's Slack connection: an active per-user connection on the demo workspace. */
async function routeAgentChannel(page: Page, agentId: string, userId: string) {
  const now = Date.now()
  const channel = {
    channelId: 'demo-connection-0001',
    agentId,
    createdBy: userId,
    type: 'slack',
    credentialMode: 'per_user',
    workspaceId: workspace.workspaceId,
    status: 'active',
    revision: 'demo-channel-r1',
    slack: { teamId: workspace.teamId, appId: workspace.appId },
    lastMessageAt: new Date(now - 12 * 60 * 1000).toISOString(),
  }
  await page.route(`**/api/agents/${agentId}/channels**`, (route: Route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/workspace-routes')) {
      return route.fulfill({
        json: url.searchParams.has('target')
          ? {
              canReplace: true,
              occupied: true,
              assignedToThisChannel: true,
              revision: 'demo-route',
            }
          : { routes: [{ revision: 'demo-route' }] },
      })
    }
    if (url.pathname.endsWith('/channels')) return route.fulfill({ json: [channel] })
    return route.fulfill({ json: channel })
  })
}

async function openRow(page: Page, id: string) {
  await settingsPanel(page).getByTestId(id).click()
  await page.waitForTimeout(1500)
}

async function closeDialog(page: Page) {
  await page.keyboard.press('Escape')
  await page.waitForTimeout(600)
}

export default async function integrations(ctx: GuideContext) {
  const { page, shoot } = ctx
  const rawSteps = (process.env.GUIDE_STEPS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const wantStep = (name: string) => rawSteps.length === 0 || rawSteps.includes(name)
  const state: {
    links: boolean
    pulls: boolean
    github: false | 'single' | 'multi'
    githubOrg: boolean
    githubEnabled: boolean
    githubCleanupFailed: boolean
  } = {
    links: false,
    pulls: false,
    github: false,
    githubOrg: false,
    githubEnabled: true,
    githubCleanupFailed: false,
  }
  await routeDemoData(page, state)
  await freshDemoAccount(ctx)
  mongosh(ctx.mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'set-role',
    ROLE: 'ADMIN',
  })
  await page.setViewportSize({ width: 1280, height: 1100 })

  const shootGithubWindow = async () => {
    // Cleanup warning after a disconnect whose GitHub cleanup could not be confirmed.
    state.githubEnabled = true
    state.pulls = true
    state.github = false
    state.githubOrg = true
    state.githubCleanupFailed = true
    await page.reload()
    await openSettings(page, 'Integrations')
    await page.waitForTimeout(2000)
    await openRow(page, 'integration-github')
    await topDialog(page)
      .getByText(/Cleanup after a disconnect could not be confirmed/)
      .waitFor()
    await topDialog(page).getByText('acme-robotics').waitFor()
    await settle(page)
    await shoot('integrations-github-cleanup-notice', { clip: topDialog(page), padding: 0 })
    await closeDialog(page)

    // Stored GitHub sign-in when this server no longer uses it.
    state.githubEnabled = false
    state.pulls = false
    state.github = 'single'
    state.githubOrg = false
    state.githubCleanupFailed = false
    await page.reload()
    await openSettings(page, 'Integrations')
    await page.waitForTimeout(2000)
    await openRow(page, 'integration-github')
    await topDialog(page).getByText('Not in use on this server', { exact: true }).waitFor()
    await topDialog(page).getByText('alex-demo', { exact: true }).waitFor()
    await settle(page)
    await shoot('integrations-github-not-in-use', { clip: topDialog(page), padding: 0 })
    await closeDialog(page)

    state.githubEnabled = true
  }

  if (rawSteps.length > 0) {
    if (wantStep('github')) {
      state.githubEnabled = true
      state.pulls = true
      state.github = 'single'
      state.githubOrg = true
      state.githubCleanupFailed = false
      await page.reload()
      await openSettings(page, 'Integrations')
      await page.waitForTimeout(2000)
      await openRow(page, 'integration-github')
      await topDialog(page).getByText('acme-robotics').waitFor()
      await settle(page)
      await shoot('integrations-github', { clip: topDialog(page), padding: 0 })
      await closeDialog(page)

      state.github = 'multi'
      await page.reload()
      await openSettings(page, 'Integrations')
      await page.waitForTimeout(2000)
      await openRow(page, 'integration-github')
      await topDialog(page)
        .getByText(/example-org-bot/)
        .waitFor()
      await settle(page)
      await shoot('integrations-github-accounts', { clip: topDialog(page), padding: 0 })
      await closeDialog(page)
    }

    if (wantStep('github-window')) {
      await shootGithubWindow()
    }

    if (wantStep('linked-slack')) {
      state.links = true
      await page.reload()
      await openSettings(page, 'Integrations')
      await page.waitForTimeout(2500)
      await settingsPanel(page)
        .getByRole('button', { name: /Slack/ })
        .filter({ hasText: /Manage|View/ })
        .first()
        .click()
      await topDialog(page).getByRole('heading', { name: 'Slack connections' }).waitFor()
      await page.waitForTimeout(1000)
      await settle(page)
      await shoot('integrations-slack-connections', { clip: topDialog(page), padding: 0 })
    }
    return
  }

  // The tab, connected and available providers.
  await openSettings(page, 'Integrations')
  await page.waitForTimeout(2500)
  await settle(page)
  await shoot('integrations-overview', {
    clip: settingsPanel(page),
    padding: 0,
    maxHeight: await settingsContentHeight(page),
  })

  // GitLab is the pull request sign-in here, so GitHub offers events only, as the server would.
  await openRow(page, 'integration-gitlab')
  await settle(page)
  await shoot('integrations-gitlab', { clip: topDialog(page), padding: 0 })
  await closeDialog(page)

  // GitHub sign-in for pull requests and events, with one connected account and one organization.
  state.pulls = true
  state.github = 'single'
  state.githubOrg = true
  await page.reload()
  await openSettings(page, 'Integrations')
  await page.waitForTimeout(2500)
  await openRow(page, 'integration-github')
  await topDialog(page).getByText('acme-robotics').waitFor()
  await settle(page)
  await shoot('integrations-github', { clip: topDialog(page), padding: 0 })
  await closeDialog(page)

  // GitHub accounts: one backing an event connection, one to choose, one to reconnect.
  state.github = 'multi'
  await page.reload()
  await openSettings(page, 'Integrations')
  await page.waitForTimeout(2500)
  await openRow(page, 'integration-github')
  await topDialog(page)
    .getByText(/example-org-bot/)
    .waitFor()
  await settle(page)
  await shoot('integrations-github-accounts', { clip: topDialog(page), padding: 0 })
  await topDialog(page)
    .getByRole('button', { name: /Disconnect.*alex-demo/ })
    .click()
  const confirm = page.getByRole('alertdialog')
  await confirm.getByText('Event subscriptions that stop').waitFor()
  await settle(page)
  await shoot('integrations-github-disconnect', { clip: confirm, padding: 0 })
  await confirm.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.waitForTimeout(600)
  await closeDialog(page)

  await shootGithubWindow()
  // Restore GitHub state before continuing to the remaining sections.
  state.github = 'multi'
  state.pulls = true
  state.githubOrg = true
  await page.reload()
  await openSettings(page, 'Integrations')
  await page.waitForTimeout(2000)

  // Slack workspaces: unified Manage Slack dialog (list, workspace, channel picker, edit app, add).
  const panel = settingsPanel(page)
  await panel
    .getByLabel('Slack', { exact: true })
    .getByRole('button', { name: 'Manage', exact: true })
    .click()
  await topDialog(page).getByRole('button', { name: 'Manage acme-demo', exact: true }).waitFor()
  await publicOrigin(page)
  await settle(page)
  await shoot('integrations-slack', { clip: topDialog(page), padding: 0 })

  // Workspace view: Status checks, Routing table, Bot access, Edit app / Reconnect / Disconnect.
  await topDialog(page).getByRole('button', { name: 'Manage acme-demo', exact: true }).click()
  await topDialog(page).getByText('Online', { exact: true }).waitFor()
  await topDialog(page).getByText('DMs and mentions', { exact: true }).waitFor()
  await topDialog(page).getByText('Alex Morgan', { exact: true }).waitFor()
  await settle(page)
  await shoot('integrations-slack-workspace', { clip: topDialog(page), padding: 0 })

  // Workspace routing table with the searchable channel picker open.
  await topDialog(page).getByRole('button', { name: 'Add channel', exact: true }).click()
  const channelSearch = topDialog(page).getByRole('combobox', {
    name: 'Search channels',
    exact: true,
  })
  await channelSearch.waitFor()
  await channelSearch.click()
  const channelList = page.getByRole('listbox')
  await channelList.getByText('support', { exact: true }).waitFor()
  await page.mouse.move(1, 1)
  await page.waitForTimeout(500)
  await shoot('integrations-slack-routing-picker', {
    clip: [topDialog(page), channelList],
    padding: 0,
  })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  await topDialog(page).getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.waitForTimeout(300)

  // Edit app view: Connection URLs, Manifest, Credentials, Remove app.
  await topDialog(page).getByRole('button', { name: 'Edit app', exact: true }).click()
  await topDialog(page).getByRole('button', { name: 'Copy Commands URL', exact: true }).waitFor()
  await topDialog(page).getByRole('button', { name: 'Copy manifest', exact: true }).waitFor()
  await topDialog(page).getByRole('button', { name: 'Remove app', exact: true }).waitFor()
  await publicOrigin(page)
  await settle(page)
  await shoot('integrations-slack-edit-app', { clip: topDialog(page), padding: 0 })

  // Back to workspace, back to list, then Add workspace and Add Slack app dialog.
  await topDialog(page).getByRole('button', { name: 'Back', exact: true }).click()
  await page.waitForTimeout(300)
  await topDialog(page).getByRole('button', { name: 'Back', exact: true }).click()
  await page.waitForTimeout(300)
  await topDialog(page).getByRole('button', { name: 'Add workspace', exact: true }).click()
  await topDialog(page).getByText('Ops Bot', { exact: true }).waitFor()
  await settle(page)
  await shoot('integrations-slack-add', { clip: topDialog(page), padding: 0 })

  await topDialog(page).getByRole('button', { name: 'Add Slack app', exact: true }).click()
  await topDialog(page)
    .getByRole('link', { name: /Create in Slack/ })
    .waitFor()
  await settle(page)
  await shoot('integrations-slack-add-app', { clip: topDialog(page), padding: 0 })
  await closeDialog(page)
  await closeDialog(page)

  // Discord applications.
  await panel.getByRole('button', { name: 'Manage Discord applications', exact: true }).click()
  await page.waitForTimeout(1500)
  await settle(page)
  await shoot('integrations-discord', { clip: topDialog(page), padding: 0 })
  await closeDialog(page)

  // Langfuse: saved and tested.
  await openRow(page, 'integration-langfuse')
  let dialog = topDialog(page)
  await dialog.getByTestId('langfuse-destination').click()
  await page.getByRole('option').first().click()
  await dialog.locator('#langfuse-public-token').fill('pk-lf-demo-0000-not-a-real-key')
  await dialog.locator('#langfuse-private-token').fill('sk-lf-demo-0000-not-a-real-key')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await dialog.getByRole('status').filter({ hasText: 'Connected' }).waitFor({ state: 'attached' })
  await page.waitForTimeout(5000)
  await settle(page)
  await shoot('integrations-langfuse-connected', { clip: topDialog(page), padding: 0 })
  await closeDialog(page)

  // Webhooks: add one and show the one-time secret.
  await openRow(page, 'integration-webhook')
  await settle(page)
  await page.getByRole('button', { name: 'Add webhook' }).first().click()
  await page.waitForTimeout(800)
  dialog = topDialog(page)
  await dialog.getByRole('textbox').first().fill('Build alerts')
  await settle(page)
  await shoot('integrations-webhook-add', { clip: topDialog(page), padding: 0 })
  await topDialog(page).getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByText('Signing secret').first().waitFor()
  await page.waitForTimeout(1000)
  await publicOrigin(page)
  await page.evaluate((secret) => {
    const label = Array.from(document.querySelectorAll('label')).find(
      (el) => el.textContent?.trim() === 'Signing secret',
    )
    const input = label?.htmlFor
      ? (document.getElementById(label.htmlFor) as HTMLInputElement)
      : null
    if (input) {
      input.value = secret
      input.scrollLeft = 0
    }
  }, DEMO_SECRET)
  await settle(page)
  await shoot('integrations-webhook-secret', { clip: topDialog(page), padding: 0 })
  await closeDialog(page)
  await closeDialog(page)

  // The tab once everything above is connected, with personal links listed.
  state.links = true
  await page.reload()
  await openSettings(page, 'Integrations')
  await page.waitForTimeout(2500)
  await settle(page)
  await shoot('integrations-connected', {
    clip: settingsPanel(page),
    padding: 0,
    maxHeight: await settingsContentHeight(page),
  })
  await settingsPanel(page)
    .getByRole('button', { name: /Slack/ })
    .filter({ hasText: /Manage|View/ })
    .first()
    .click()
  await page.waitForTimeout(1500)
  await settle(page)
  await shoot('integrations-slack-connections', { clip: topDialog(page), padding: 0 })
  await closeDialog(page)
  await closeDialog(page)

  // Agent builder > Channels > Slack.
  const session = await page.evaluate(async () => {
    const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    return (await res.json()) as { token: string; user: { id?: string; _id?: string } }
  })
  const userId = session.user.id ?? session.user._id ?? ''
  const agent = await page.evaluate(async (token) => {
    const res = await fetch('/api/agents', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Support agent',
        description: 'Answers questions from the support channel.',
        instructions: 'Answer briefly and link to the help center.',
        provider: 'openAI',
        model: 'gpt-6-luna',
      }),
    })
    return (await res.json()) as { id: string }
  }, session.token)
  await routeAgentChannel(page, agent.id, userId)
  await page.goto(`${ctx.baseURL}/c/new`)
  const builder = page.getByRole('button', { name: 'Agent Builder' })
  await builder.click()
  const form = page.getByRole('form', { name: 'Agent configuration form' })
  await form.waitFor()
  await form.getByRole('combobox', { name: 'Agent', exact: true }).click()
  await page.getByRole('option', { name: 'Support agent', exact: true }).click()
  const manage = form.getByRole('button', { name: 'Manage connection', exact: true })
  await manage.scrollIntoViewIfNeeded()
  await page.waitForTimeout(1000)
  const channels = form
    .locator('section')
    .filter({ has: page.getByRole('button', { name: 'Manage connection', exact: true }) })
    .last()
  await settle(page)
  await shoot('agent-channels', { clip: channels, padding: 12 })
  await manage.click()
  await page.waitForTimeout(1500)
  await page.getByRole('button', { name: 'Connection details', exact: true }).hover()
  await page.getByText('Connection ID').waitFor()
  await page.waitForTimeout(600)
  const card = page.locator('[data-radix-popper-content-wrapper]').last()
  await shoot('agent-channel-details', { clip: [topDialog(page), card], padding: 0 })
}
