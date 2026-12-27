/**
 * Automations: schedules (creating one, frequency, time, running it now, turning it off and
 * deleting it), the Activity page and a run's chat, what a run does when it needs an approval or
 * an MCP sign-in, a schedule that turned itself off, and event triggers on a webhook source.
 *
 * Uses the `chatting` server and model stand-in with `fixtures/automations/librechat.yaml`, the
 * demo MCP servers in `fixtures/mcp/servers.mjs`, which have to run before LibreChat starts, and
 * Redis (`USE_REDIS=true`, `USE_REDIS_STREAMS=true`), which a run that waits for an approval needs.
 */
import { createHmac, randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Locator, Page } from 'playwright'
import { DEMO_USER, mongosh } from '../lib'
import type { ScriptedReply } from '../lib'
import type { GuideContext } from './types'
import { SEED_SCRIPT, blurActive, openSettings } from './account'
import { signUp } from './chatting'

const DESKTOP = { width: 1280, height: 800 }
const TALL = { width: 1280, height: 1000 }

const BRIEFING_PROMPT =
  'It is {{weekday}}, {{date}}. Write my morning briefing: three priorities for today and one thing to prepare for tomorrow.'

const REPLIES: ScriptedReply[] = [
  {
    match: /morning briefing/i,
    title: 'Morning briefing',
    answers: [
      '**Today**\n1. Review the launch checklist with the design team.\n2. Reply to the two open customer questions.\n3. Finish the draft of the status report.\n\n**For tomorrow:** prepare the agenda for the planning meeting.',
    ],
  },
  {
    match: /status report/i,
    title: 'Weekly status summary',
    answers: [
      'The launch is on track. Two tasks are open: the pricing page and the help articles. Next week the team tests the sign-up flow.',
    ],
    wordDelayMs: 700,
  },
  {
    match: /trip notes/i,
    title: 'Weekend in Lisbon',
    toolCall: {
      name: 'save_itinerary',
      args: { city: 'Lisbon', days: 2, notes: 'Alfama on Saturday, Belem on Sunday' },
    },
    answers: ['The Lisbon weekend is saved to your trip notes.'],
  },
  {
    match: /handbook/i,
    title: 'Handbook check',
    toolCall: { name: 'search_handbook', args: { query: 'remote work' } },
    answers: [
      'The remote work policy has not changed: up to three days a week, with core hours from 10:00 to 15:00.',
    ],
  },
  { match: /sales figures/i, title: 'Nightly figures', answers: [''], refuse: true },
  {
    match: /build/i,
    title: 'Build 482 failed',
    toolCall: { name: 'search_handbook', args: { query: 'failed build' } },
    answers: [
      '**Build 482 of the website failed** in the test step.\n\n- Failing test: `checkout total includes tax`\n- Last change: "Round prices to two decimals"\n\nStart with the rounding change, because the test compares a price with three decimals.',
    ],
  },
]

const DIAGNOSTICS = resolve(process.cwd(), 'screenshot-diagnostics')

/** Saves the accessibility tree, to check labels after a UI change (`GUIDE_SNAPSHOTS=1`). */
async function snapshot(page: Page, name: string): Promise<void> {
  if (!process.env.GUIDE_SNAPSHOTS) {
    return
  }
  mkdirSync(DIAGNOSTICS, { recursive: true })
  const tree = await page
    .locator('body')
    .ariaSnapshot()
    .catch(() => '')
  writeFileSync(resolve(DIAGNOSTICS, `automations-${name}.yml`), tree)
  await page.screenshot({ path: resolve(DIAGNOSTICS, `automations-${name}.png`) })
}

async function settle(page: Page, ms = 500): Promise<void> {
  await blurActive(page)
  await page.mouse.move(700, 1)
  await page.waitForTimeout(ms)
}

/** Calls the LibreChat API as the signed-in demo user. */
async function api<T>(page: Page, method: string, path: string, body?: unknown): Promise<T> {
  return page.evaluate(
    async ([verb, url, payload]) => {
      const refresh = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
      const { token } = (await refresh.json()) as { token: string }
      const res = await fetch(url, {
        method: verb,
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: payload == null ? undefined : JSON.stringify(payload),
      })
      if (!res.ok) {
        throw new Error(`${verb} ${url} answered ${res.status}: ${await res.text()}`)
      }
      const text = await res.text()
      return text ? JSON.parse(text) : undefined
    },
    [method, path, body] as const,
  ) as Promise<T>
}

type Schedule = {
  id: string
  name: string
  enabled?: boolean
  failureCount?: number
  lastRun?: { status: string; conversationId?: string }
  mcpWait?: { scheduledFor: string; until: string; servers: string[]; decision?: string }
}

const MCP_CONTROL_URL = `http://127.0.0.1:${process.env.GUIDE_MCP_PORT?.trim() || '4013'}/control`

async function mcpControl(change: Record<string, unknown>): Promise<void> {
  const res = await fetch(MCP_CONTROL_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(change),
  })
  if (!res.ok) {
    throw new Error(`MCP control ${JSON.stringify(change)} answered ${res.status}`)
  }
}

const listSchedules = (page: Page) =>
  api<{ schedules: Schedule[] }>(page, 'GET', '/api/schedules').then((res) => res.schedules)

async function findSchedule(page: Page, name: string): Promise<Schedule> {
  const found = (await listSchedules(page)).find((one) => one.name === name)
  if (!found) throw new Error(`No schedule named ${name}`)
  return found
}

/** Waits for a schedule to reach a state, and stops the run rather than shoot another one. */
async function waitForSchedule(
  page: Page,
  name: string,
  state: string,
  reached: (schedule: Schedule) => boolean,
  seconds = 60,
): Promise<Schedule> {
  for (let i = 0; i < seconds; i++) {
    const schedule = await findSchedule(page, name)
    if (reached(schedule)) return schedule
    await page.waitForTimeout(1000)
  }
  throw new Error(`${name} did not reach ${state}`)
}

const waitForRun = (page: Page, name: string, statuses: string[]) =>
  waitForSchedule(page, name, statuses.join(' or '), ({ lastRun }) =>
    Boolean(lastRun && statuses.includes(lastRun.status)),
  )

async function createAgent(
  page: Page,
  name: string,
  description: string,
  tools: string[] = [],
): Promise<string> {
  const agent = await api<{ id: string }>(page, 'POST', '/api/agents', {
    name,
    description,
    instructions: 'Write short, structured answers with clear next steps.',
    provider: 'openAI',
    model: 'gpt-4o-mini',
    tools,
  })
  return agent.id
}

function createSchedule(page: Page, schedule: Record<string, unknown>): Promise<Schedule> {
  return api<Schedule>(page, 'POST', '/api/schedules', {
    timezone: 'UTC',
    target: 'new',
    enabled: true,
    clientRequestId: randomUUID(),
    ...schedule,
  })
}

const panel = (page: Page): Locator => page.getByTestId('automations-panel')
const editor = (page: Page): Locator => page.getByTestId('automations-schedule-panel-editor')
const eventEditor = (page: Page): Locator => page.getByTestId('automations-event-panel-editor')
const rowOf = (page: Page, name: string): Locator =>
  page.getByTestId('automation-row').filter({ hasText: name })

/** Opens the Automations panel beside a new chat. */
async function openPanel(page: Page, baseURL: string): Promise<void> {
  await page.goto(`${baseURL}/c/new`)
  await page.getByTestId('text-input').waitFor({ timeout: 60_000 })
  await page.waitForTimeout(800)
  if (!(await panel(page).isVisible())) {
    await page.getByRole('button', { name: 'Automations', exact: true }).first().click()
  }
  await panel(page).waitFor({ timeout: 20_000 })
  await page.waitForTimeout(1000)
}

async function openRow(page: Page, name: string): Promise<void> {
  await rowOf(page, name).getByRole('button').first().click()
  await page.waitForTimeout(800)
}

async function openRowMenu(page: Page, name: string): Promise<Locator> {
  await rowOf(page, name).hover()
  await rowOf(page, name)
    .getByRole('button', { name: /^More options/ })
    .click()
  const menu = page.getByRole('menu').last()
  await menu.waitFor()
  await page.waitForTimeout(400)
  return menu
}

/** Picks an option in one of the editor's searchable lists. */
async function choose(page: Page, scope: Locator, label: string, option: string): Promise<void> {
  await scope.getByRole('combobox', { name: label, exact: true }).click()
  await page.getByRole('option', { name: option }).first().click()
  await page.waitForTimeout(400)
}

// --- Schedules -------------------------------------------------------------

async function creating({ page, baseURL, shoot }: GuideContext): Promise<void> {
  await openPanel(page, baseURL)
  await page.getByTestId('automations-create-menu').click()
  await page.getByRole('menuitem', { name: 'Schedule', exact: true }).waitFor()
  await page.waitForTimeout(500)
  await snapshot(page, 'new-automation-menu-open')
  await shoot('new-automation-menu-open')
  await page.getByRole('menuitem', { name: 'Schedule', exact: true }).click()

  const form = editor(page)
  await form.waitFor()
  await snapshot(page, 'new')
  await form.getByLabel('Name').first().fill('Morning briefing')
  await form.getByRole('radio', { name: 'Weekdays', exact: true }).click()
  await choose(page, form, 'Agent', 'Briefing Assistant')
  await form.getByRole('textbox', { name: 'Prompt' }).fill(BRIEFING_PROMPT)
  await page.setViewportSize(TALL)
  await settle(page)
  await snapshot(page, 'new-filled')
  await shoot('new-schedule-form')

  await form.getByRole('radio', { name: 'Custom', exact: true }).click()
  await form.getByTestId('schedule-cron-input').fill('0 9,17 * * 1-5')
  await settle(page)
  await snapshot(page, 'cron')
  await shoot('schedule-custom-form', { clip: form, padding: 0, maxHeight: 560 })
  await form.getByTestId('schedule-cron-input').fill('*/15 * * * *')
  await settle(page)
  await snapshot(page, 'cron-short')
  await form.getByRole('radio', { name: 'Weekdays', exact: true }).click()
  await form.getByRole('button', { name: 'Create', exact: true }).click()
  await rowOf(page, 'Morning briefing').waitFor({ timeout: 20_000 })
  await page.setViewportSize(DESKTOP)
}

/** The schedule list with a row menu open. */
async function panelMenu({ page, baseURL, shoot }: GuideContext): Promise<void> {
  await openPanel(page, baseURL)
  await openRowMenu(page, 'Weekly status summary')
  await shoot('automations-panel-menu')
  await page.keyboard.press('Escape')
}

/** The editor of a saved schedule and its time picker. */
async function managing({ page, baseURL, shoot }: GuideContext): Promise<void> {
  await openPanel(page, baseURL)
  await openRow(page, 'Weekly status summary')
  const form = editor(page)
  await form.waitFor()
  await settle(page)
  await shoot('schedule-editor-form')
  const time = form.locator('button[aria-labelledby^="schedule-panel-time-label"]')
  await time.scrollIntoViewIfNeeded()
  await time.click()
  const picker = page.locator('[data-radix-popper-content-wrapper] > div').last()
  await picker.waitFor()
  await page.waitForTimeout(400)
  await shoot('schedule-time-picker', { clip: [time, picker], padding: 20 })
  await page.keyboard.press('Escape')
}

/** Run now, the saved schedule's recent runs, the run's chat and the delete dialog. */
async function running({ page, baseURL, shoot }: GuideContext): Promise<void> {
  await openPanel(page, baseURL)
  let menu = await openRowMenu(page, 'Morning briefing')
  await menu.getByRole('menuitem', { name: 'Run now' }).click()
  await page.getByText('Run started').first().waitFor()
  await page.waitForTimeout(500)
  await snapshot(page, 'run-started-toast')
  await shoot('run-started-toast')
  const done = await waitForRun(page, 'Morning briefing', ['success'])

  await page.setViewportSize(TALL)
  await openPanel(page, baseURL)
  await openRow(page, 'Morning briefing')
  await editor(page).getByText('Recent runs').waitFor()
  await editor(page).getByText('Recent runs').scrollIntoViewIfNeeded()
  await settle(page, 1000)
  await snapshot(page, 'saved')
  await shoot('schedule-saved-form')
  await page.setViewportSize(DESKTOP)

  await page.goto(`${baseURL}/c/${done.lastRun?.conversationId}`)
  await page.getByText('prepare the agenda').first().waitFor({ timeout: 30_000 })
  await settle(page, 1200)
  await snapshot(page, 'run-chat')
  await shoot('run-chat')

  await openPanel(page, baseURL)
  menu = await openRowMenu(page, 'Daily standup digest')
  await menu.getByRole('menuitem', { name: 'Delete' }).click()
  const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog')).last()
  await dialog.waitFor()
  await settle(page)
  await snapshot(page, 'delete')
  await shoot('delete-schedule', { clip: dialog, padding: 0 })
  await page.keyboard.press('Escape')
}

/** Runs that skip, wait for an answer, go without a server, wait for a down server, and fail until the schedule stops. */
async function trouble({ page, baseURL, mongoURI, shoot }: GuideContext): Promise<void> {
  const run = async (name: string) => {
    const { id } = await findSchedule(page, name)
    return api(page, 'POST', `/api/schedules/${id}/run`)
  }

  // A second start while the slow run is still answering.
  await run('Weekly status summary')
  await openPanel(page, baseURL)
  const menu = await openRowMenu(page, 'Weekly status summary')
  await menu.getByRole('menuitem', { name: 'Run now' }).click()
  await page.waitForTimeout(1500)
  await snapshot(page, 'overlap')

  // A tool that needs an approval.
  await run('Weekend trip notes')
  const paused = await waitForRun(page, 'Weekend trip notes', ['requires_action'])
  await page.goto(`${baseURL}/c/${paused.lastRun?.conversationId}`)
  await page.getByRole('button', { name: 'Approve' }).first().waitFor({ timeout: 30_000 })
  await settle(page, 1200)
  await snapshot(page, 'approval')
  await shoot('run-approval')

  // A server that needs a sign-in: the run goes ahead without it, and the open schedule names it with a Sign in button.
  await run('Handbook check')
  await waitForRun(page, 'Handbook check', ['success'])
  await page.setViewportSize(TALL)
  await openPanel(page, baseURL)
  await openRow(page, 'Handbook check')
  await editor(page).getByText('Recent runs').waitFor()
  await editor(page)
    .getByRole('button', { name: /Sign in/ })
    .first()
    .waitFor({ timeout: 20_000 })
  await settle(page, 1000)
  await snapshot(page, 'server-sign-in')
  await shoot('schedule-server-sign-in', { clip: editor(page), padding: 0, maxHeight: 420 })
  await page.setViewportSize(DESKTOP)

  // A server that cannot be reached: the due run waits and offers Run without it and Skip this run.
  const stockAgent = await createAgent(page, 'Inventory Helper', 'Checks items in stock.', [
    'sys__all__sys_mcp_inventory',
  ])
  const stockSchedule = await createSchedule(page, {
    name: 'Inventory check',
    agent_id: stockAgent,
    prompt: 'Check how many notebooks are in stock today.',
    cadence: { frequency: 'daily', hour: 11, minute: 0 },
  })
  await mcpControl({ down: 'inventory' })
  try {
    mongosh(mongoURI, SEED_SCRIPT, {
      GUIDE_EMAIL: DEMO_USER.email,
      ACTION: 'schedule-due',
      SCHEDULE_NAME: 'Inventory check',
    })
    await waitForSchedule(
      page,
      'Inventory check',
      'waiting for Inventory',
      (schedule) => Boolean(schedule.mcpWait?.servers?.includes('inventory')),
      90,
    )

    // The Automations list shows Handbook check with Sign in to Team Calendar + Sign in button,
    // and Inventory check waiting for Inventory.
    await openPanel(page, baseURL)
    await rowOf(page, 'Handbook check')
      .getByRole('button', { name: 'Team Calendar: Sign in', exact: true })
      .waitFor({ timeout: 20_000 })
    await rowOf(page, 'Inventory check')
      .getByText(/Waiting for Inventory/)
      .waitFor({ timeout: 20_000 })
    await settle(page, 800)
    await snapshot(page, 'server-fix')
    await shoot('automations-server-fix')

    // The open schedule waiting for Inventory shows until when it keeps trying, Run without it, and Skip this run.
    await page.setViewportSize(TALL)
    await openRow(page, 'Inventory check')
    await editor(page)
      .getByRole('button', { name: 'Run without it', exact: true })
      .waitFor({ timeout: 20_000 })
    await editor(page)
      .getByRole('button', { name: 'Skip this run', exact: true })
      .waitFor({ timeout: 20_000 })
    await settle(page, 800)
    await snapshot(page, 'server-wait')
    await shoot('schedule-server-wait', { clip: editor(page), padding: 0, maxHeight: 455 })
    await page.setViewportSize(DESKTOP)

    // End the wait and remove the temporary schedule before shooting Needs attention and Activity.
    await editor(page).getByRole('button', { name: 'Skip this run', exact: true }).click()
    await page.waitForTimeout(1000)
    await api(page, 'DELETE', `/api/schedules/${stockSchedule.id}`)
  } finally {
    await mcpControl({ up: 'inventory' })
  }

  // Five failures in a row turn the schedule off.
  for (let i = 0; i < 5; i++) {
    const before = (await findSchedule(page, 'Nightly figures')).failureCount ?? 0
    await run('Nightly figures')
    await waitForSchedule(
      page,
      'Nightly figures',
      `failure ${before + 1}`,
      ({ failureCount, enabled }) => !enabled || (failureCount ?? 0) > before,
    )
  }
  await waitForSchedule(page, 'Nightly figures', 'off', ({ enabled }) => !enabled)
  await openPanel(page, baseURL)
  await settle(page)
  await snapshot(page, 'attention')
  await shoot('automations-needs-attention')
  await openRow(page, 'Nightly figures')
  await editor(page).waitFor()
  await settle(page, 1000)
  await snapshot(page, 'disabled')
  await shoot('schedule-disabled', { clip: editor(page), padding: 0, maxHeight: 440 })
}

/** Every run in one table, a missed one among them. */
async function activity({ page, baseURL, mongoURI, shoot }: GuideContext): Promise<void> {
  // A run that could not start in time: the schedule is overdue when the engine next looks. It
  // has not run before, because a schedule's last run only moves to a later time.
  const name = 'Daily standup digest'
  const { id } = await findSchedule(page, name)
  await api(page, 'PATCH', `/api/schedules/${id}`, { enabled: true })
  mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'schedule-overdue',
    SCHEDULE_NAME: name,
  })
  await waitForRun(page, name, ['missed'])
  await page.goto(`${baseURL}/workspace/automations/activity`)
  await page.getByTestId('automations-activity-page').waitFor({ timeout: 30_000 })
  await settle(page, 2000)
  await snapshot(page, 'activity')
  await shoot('automations-activity')
}

/** Posts a signed delivery to a webhook source, as the sender's system does. */
async function deliver(address: string, secret: string, payload: unknown): Promise<void> {
  const body = JSON.stringify(payload)
  const id = `msg_${randomUUID()}`
  const timestamp = String(Math.floor(Date.now() / 1000))
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64')
  const signature = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64')
  const res = await fetch(address, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'webhook-id': id,
      'webhook-timestamp': timestamp,
      'webhook-signature': `v1,${signature}`,
    },
    body,
  })
  if (!res.ok) throw new Error(`The delivery was refused: ${res.status} ${await res.text()}`)
}

/** An event trigger on a webhook source: creating it with tool access, storing it, dialog, testing, run, and chat notice. */
async function events({ page, baseURL, mongoURI, shoot }: GuideContext): Promise<void> {
  const agent = await createAgent(page, 'Build Watcher', 'Explains failed builds.', [
    'search_handbook_mcp_docs_search',
    'read_page_mcp_docs_search',
  ])
  const base = '/api/agents/events'
  // Leftovers of an earlier run would make the connection a choice.
  const { subscriptions } = await api<{ subscriptions: { id: string }[] }>(
    page,
    'GET',
    `${base}/subscriptions`,
  )
  for (const { id } of subscriptions) await api(page, 'DELETE', `${base}/subscriptions/${id}`)
  const { sources } = await api<{ sources: { id: string }[] }>(page, 'GET', `${base}/setup/sources`)
  for (const { id } of sources) await api(page, 'DELETE', `${base}/setup/sources/${id}`)
  const { source, secret } = await api<{ source: { url: string }; secret: string }>(
    page,
    'POST',
    `${base}/setup/sources`,
    { name: 'Build alerts' },
  )
  await page.setViewportSize(TALL)
  await openPanel(page, baseURL)
  await page.getByTestId('automations-create-menu').click()
  await page.getByRole('menuitem', { name: 'Webhook', exact: true }).click()
  const form = eventEditor(page)
  await form.waitFor()
  await settle(page)
  await snapshot(page, 'event-new')
  await form.getByRole('combobox', { name: 'Start a run when' }).click()
  await page.getByRole('option').first().click()
  await page.keyboard.press('Escape')
  await choose(page, form, 'Agent', 'Build Watcher')
  await form
    .getByRole('textbox', { name: 'Instructions' })
    .fill('A build of our website failed. Say which test broke and where to start looking.')
  // Wait for the new Tool access section to load, then untick one tool.
  const readPageBox = form.getByRole('checkbox', { name: /read_page/i })
  await readPageBox.waitFor({ timeout: 20_000 })
  await readPageBox.uncheck()
  await form.getByText(/Allowed until/i).scrollIntoViewIfNeeded()
  await settle(page, 600)
  await snapshot(page, 'event-filled')
  await shoot('event-trigger')
  await form.getByRole('button', { name: 'Create', exact: true }).click()
  await form.waitFor({ state: 'hidden', timeout: 20_000 })
  await page.waitForTimeout(1000)
  await snapshot(page, 'event-list')

  // The printed address is the server's public one; the shots reach it through the app.
  await page.setViewportSize(DESKTOP)
  await deliver(`${baseURL}${new URL(source.url).pathname}`, secret, {
    type: 'build.failed',
    timestamp: new Date().toISOString(),
    data: { project: 'website', build: 482, step: 'test', failing: 'checkout total includes tax' },
  })
  await page.goto(`${baseURL}/workspace/automations/activity`)
  const row = page.getByRole('row').filter({ hasText: 'Build Watcher' }).filter({ hasText: 'Ran' })
  // The table is not refreshed while the run is still answering.
  for (let i = 0; i < 10 && !(await row.first().isVisible()); i++) {
    await page.waitForTimeout(3000)
    await page.reload()
  }
  await row.first().waitFor({ timeout: 30_000 })
  await row.first().getByRole('link', { name: 'Open chat' }).click()
  await page.getByText('Start with the rounding change').first().waitFor({ timeout: 30_000 })
  const eventChatURL = page.url()
  await settle(page, 1500)
  await snapshot(page, 'event-run')
  await shoot('event-run')

  // Stored trigger showing Allowed until, Saving allows these tools until, and Recent runs.
  await page.setViewportSize(TALL)
  await openPanel(page, baseURL)
  await openRow(page, 'Build Watcher')
  await form.waitFor()
  await form.getByText(/Allowed until/i).waitFor({ timeout: 20_000 })
  await form.getByText(/Recent runs/i).scrollIntoViewIfNeeded()
  await settle(page, 1000)
  await snapshot(page, 'event-saved')
  await shoot('event-saved')

  // Tool access dialog with single tools listed by name, Allowed until, and Select all.
  await form.getByRole('button', { name: 'Tool access' }).last().click()
  let dialog = page.getByRole('dialog').last()
  await dialog.waitFor()
  await dialog.getByText(/Allowed until/i).waitFor({ timeout: 20_000 })
  await settle(page, 800)
  await snapshot(page, 'event-tools')
  await shoot('event-tool-access', { clip: dialog, padding: 0 })
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })

  await form.getByRole('button', { name: 'Test with a sample event' }).click()
  dialog = page.getByRole('dialog').last()
  await dialog.waitFor()
  await dialog.getByRole('button', { name: 'Test', exact: true }).click()
  await dialog.getByText('It would').first().waitFor()
  await settle(page, 600)
  await snapshot(page, 'event-test')
  await shoot('event-test', { clip: dialog, padding: 0 })
  await page.keyboard.press('Escape')
  await page.setViewportSize(DESKTOP)

  // Expire tool access so the event run's chat shows the Tool access expired notice with Choose tools.
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'event-grant-expired' })
  await page.goto(eventChatURL)
  await page.getByText('Tool access expired').first().waitFor({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Choose tools' }).first().waitFor({ timeout: 15_000 })
  await settle(page, 1000)
  await snapshot(page, 'event-chat-notice')
  await shoot('event-chat-notice')

  // The same automations, reached from the agent they run.
  await page.goto(`${baseURL}/c/new?agent_id=${agent}`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Agent Builder' }).click()
  const section = page.getByTestId('agent-automations')
  await section.waitFor({ timeout: 20_000 })
  await section.scrollIntoViewIfNeeded()
  await settle(page, 1000)
  await snapshot(page, 'agent')
  await shoot('agent-automations', { clip: section, padding: 4 })
}

/**
 * The background sign-in someone who signs in with OpenID needs. Starts the demo account over
 * through the local provider in `fixtures/automations/identity.mjs`, so it has to come last.
 */
async function backgroundSignIn({ page, baseURL, mongoURI, shoot }: GuideContext): Promise<void> {
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await page.context().clearCookies()
  await page.goto(`${baseURL}/login`)
  await page.getByText('Continue with Acme').click()
  await page.getByTestId('text-input').waitFor({ timeout: 60_000 })
  await createSchedule(page, {
    name: 'Morning briefing',
    agent_id: await createAgent(page, 'Briefing Assistant', 'Prepares concise briefings.'),
    prompt: BRIEFING_PROMPT,
    cadence: { frequency: 'weekdays', hour: 9, minute: 0 },
  })

  await openPanel(page, baseURL)
  const menu = await openRowMenu(page, 'Morning briefing')
  await menu.getByRole('menuitem', { name: 'Run now' }).click()
  await page.waitForTimeout(1500)
  await snapshot(page, 'sign-in-run-now')

  // The schedule comes due without a stored sign-in and turns itself off.
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'schedules-due' })
  await waitForSchedule(page, 'Morning briefing', 'off', ({ enabled }) => !enabled, 90)
  await openPanel(page, baseURL)
  await openRow(page, 'Morning briefing')
  await editor(page).waitFor()
  await settle(page, 1000)
  await snapshot(page, 'sign-in-disabled')
  await shoot('schedule-sign-in', { clip: editor(page), padding: 0, maxHeight: 440 })

  await page.goto(`${baseURL}/c/new`)
  await openSettings(page, 'Integrations')
  const card = page.getByTestId('background-sign-in')
  await card.waitFor()
  await settle(page, 800)
  await snapshot(page, 'sign-in-card')
  await shoot('background-sign-in', { clip: card, padding: 16 })
  await card.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByText('Active until').first().waitFor({ timeout: 30_000 })
  await settle(page, 800)
  await snapshot(page, 'sign-in-done')
}

/** Only the new-automation menu and the run-started toast (without overwriting other shots). */
async function menuAndRunStarted({ page, baseURL, shoot }: GuideContext): Promise<void> {
  await openPanel(page, baseURL)
  await page.getByTestId('automations-create-menu').click()
  await page.getByRole('menuitem', { name: 'Schedule', exact: true }).waitFor()
  await page.waitForTimeout(500)
  await snapshot(page, 'new-automation-menu-open')
  await shoot('new-automation-menu-open')
  await page.keyboard.press('Escape')

  await createSchedule(page, {
    name: 'Morning briefing',
    agent_id: await createAgent(page, 'Briefing Assistant', 'Prepares concise briefings.'),
    prompt: BRIEFING_PROMPT,
    cadence: { frequency: 'weekdays', hour: 9, minute: 0 },
  })
  await openPanel(page, baseURL)
  const menu = await openRowMenu(page, 'Morning briefing')
  await menu.getByRole('menuitem', { name: 'Run now' }).click()
  await page.getByText('Run started').first().waitFor()
  await page.waitForTimeout(500)
  await snapshot(page, 'run-started-toast')
  await shoot('run-started-toast')
  await waitForRun(page, 'Morning briefing', ['success'])
}

const SECTIONS: Record<string, (ctx: GuideContext) => Promise<void>> = {
  creating,
  panel: panelMenu,
  managing,
  running,
  trouble,
  events,
  activity,
  backgroundSignIn,
}

/** Agents, a project and the schedules the sections change. */
async function prepare(page: Page): Promise<void> {
  const project = await api<{ _id: string }>(page, 'POST', '/api/projects', {
    name: 'Q3 Launch',
    description: 'Launch checklist, milestones, and weekly status reports.',
  })
  const briefing = await createAgent(
    page,
    'Briefing Assistant',
    'Prepares concise briefings and checklists.',
  )
  const trips = await createAgent(page, 'Trip Planner', 'Plans short city trips.', [
    'save_itinerary_mcp_travel',
  ])
  const handbook = await createAgent(page, 'Handbook Helper', 'Watches the staff handbook.', [
    'search_handbook_mcp_docs_search',
    'sys__all__sys_mcp_team_calendar',
  ])
  await createSchedule(page, {
    name: 'Weekly status summary',
    agent_id: briefing,
    prompt: 'Write the status report for the week of {{date}} with the open tasks.',
    cadence: { frequency: 'weekly', hour: 9, minute: 0, daysOfWeek: [1] },
    chatProjectId: project._id,
  })
  await createSchedule(page, {
    name: 'Daily standup digest',
    agent_id: briefing,
    prompt: 'Draft a quick standup checklist for {{weekday}}, {{date}}.',
    cadence: { frequency: 'weekdays', hour: 8, minute: 30 },
    enabled: false,
  })
  await createSchedule(page, {
    name: 'Weekend trip notes',
    agent_id: trips,
    prompt: 'Plan a two-day city trip and save it to my trip notes.',
    cadence: { frequency: 'weekly', hour: 17, minute: 0, daysOfWeek: [4] },
  })
  await createSchedule(page, {
    name: 'Handbook check',
    agent_id: handbook,
    prompt: 'Check the handbook for changes to the remote work policy.',
    cadence: { frequency: 'weekly', hour: 10, minute: 0, daysOfWeek: [2] },
  })
  await createSchedule(page, {
    name: 'Nightly figures',
    agent_id: briefing,
    prompt: 'Summarize the sales figures of {{date}}.',
    cadence: { frequency: 'daily', hour: 22, minute: 0 },
  })
}

export default async function automations(ctx: GuideContext): Promise<void> {
  const { page, baseURL, mongoURI, startModel } = ctx
  await startModel(REPLIES)
  page.on('response', (res) => {
    if (process.env.GUIDE_SNAPSHOTS && res.status() >= 400 && res.url().includes('/api/')) {
      console.log(`  ${res.status()} ${res.request().method()} ${new URL(res.url()).pathname}`)
    }
  })
  // `GUIDE_STEPS=events` shoots one section. The sections before it still run, without shooting,
  // because they create what it needs and `backgroundSignIn` leaves no account to reuse.
  const names = Object.keys(SECTIONS)
  const steps = process.env.GUIDE_STEPS?.trim()
  if (steps === 'menu-and-run-started') {
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await signUp(page, baseURL)
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed' })
    await prepare(page)
    await menuAndRunStarted(ctx)
    return
  }
  const chosen = steps ? steps.split(',').map((name) => name.trim()) : names
  const unknown = chosen.filter((name) => !names.includes(name))
  if (unknown.length > 0) {
    throw new Error(`Unknown GUIDE_STEPS: ${unknown.join(', ')}. Use ${names.join(', ')}.`)
  }
  if (chosen.length === 1 && chosen[0] === 'backgroundSignIn') {
    // This section brings its own account.
    await backgroundSignIn(ctx)
    return
  }
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed' })
  await prepare(page)
  const last = Math.max(...chosen.map((name) => names.indexOf(name)))
  for (const name of names.slice(0, last + 1)) {
    await SECTIONS[name](chosen.includes(name) ? ctx : { ...ctx, shoot: async () => {} })
  }
}
