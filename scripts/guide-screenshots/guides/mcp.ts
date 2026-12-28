/**
 * MCP tools: finding servers in the composer, the Show all dialog and the side panel, the
 * dialog for a server's values and connection, signing in with OAuth, the messages for a server
 * that is down, refuses a key or needs a new sign-in, tool calls and their approval in a reply,
 * and adding, editing, sharing, deleting and disconnecting a server.
 *
 * Uses the `chatting` server and model stand-in with `fixtures/mcp/librechat.yaml`, and the demo
 * MCP servers in `fixtures/mcp/servers.mjs`, which have to run before LibreChat starts.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Locator, Page } from 'playwright'
import { DEMO_USER, mongosh } from '../lib'
import type { ScriptedReply } from '../lib'
import type { GuideContext } from './types'
import { SEED_SCRIPT, blurActive, signIn } from './account'
import { send, signUp, waitForReply } from './chatting'

const MCP_ORIGIN = `http://127.0.0.1:${process.env.GUIDE_MCP_PORT?.trim() || '4013'}`
const TALL = { width: 1280, height: 1100 }
const DESKTOP = { width: 1280, height: 800 }

const HANDBOOK_PROMPT = 'What does the handbook say about remote work?'
const EVENT_PROMPT = 'Add a design review to my calendar for Friday at 13:00.'
const AGENDA_PROMPT = 'What is on my calendar on Friday?'

const TRAVEL_PROMPT = 'What does the handbook say about travel costs?'
const DELIVERY_FORM_PROMPT = 'Schedule delivery for order #4821.'
const DELIVERY_LINK_PROMPT = 'Confirm my delivery address for order #4821.'

const REPLIES: ScriptedReply[] = [
  {
    match: /schedule delivery/i,
    title: 'Delivery window for order #4821',
    toolCall: { name: 'schedule_delivery', args: { orderId: '4821' } },
    answers: ['Done. Your delivery window for order #4821 is booked.'],
  },
  {
    match: /confirm my delivery address/i,
    title: 'Confirm address for order #4821',
    toolCall: { name: 'confirm_pickup', args: { orderId: '4821' } },
    answers: ['Your delivery address for order #4821 is confirmed.'],
  },
  {
    match: /travel costs/i,
    title: 'Travel costs',
    toolCall: { name: 'search_handbook', args: { query: 'travel costs' } },
    answers: [
      'I could not reach the handbook just now, so I cannot quote the travel rules. Try again in a few minutes.',
    ],
  },
  {
    match: /handbook/i,
    title: 'Remote work policy',
    toolCall: { name: 'search_handbook', args: { query: 'remote work' } },
    answers: [
      'You can work remotely **up to three days a week**. Core hours are 10:00 to 15:00, and longer stays need a week of notice to your team lead.',
    ],
  },
  {
    match: /design review/i,
    title: 'Design review on Friday',
    toolCall: {
      name: 'create_event',
      args: { title: 'Design review', start: '2026-03-13 13:00' },
    },
    answers: ['Done. **Design review** is in your calendar for Friday, 13 March at 13:00.'],
  },
  {
    match: /on my calendar/i,
    title: 'Agenda for Friday',
    toolCall: { name: 'list_events', args: { date: '2026-03-13' } },
    answers: [
      'On Friday you have a team standup at 9:30, a design review at 13:00 and planning at 16:00.',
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
  writeFileSync(resolve(DIAGNOSTICS, `mcp-${name}.yml`), tree)
  await page.screenshot({ path: resolve(DIAGNOSTICS, `mcp-${name}.png`) })
}

async function settle(page: Page, ms = 500): Promise<void> {
  await blurActive(page)
  await page.mouse.move(1, 1)
  await page.waitForTimeout(ms)
}

async function closeDialogs(page: Page): Promise<void> {
  for (let i = 0; i < 4 && (await page.getByRole('dialog').count()) > 0; i++) {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
  }
}

/** Closes one dialog with its own button: Escape is lost once `settle` has moved focus away. */
async function closeDialog(dialog: Locator): Promise<void> {
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
}

/** Changes what the demo servers do, such as taking one down. */
async function control(change: Record<string, unknown>): Promise<void> {
  const res = await fetch(`${MCP_ORIGIN}/control`, { method: 'POST', body: JSON.stringify(change) })
  if (!res.ok) throw new Error(`The demo MCP servers answered ${res.status}`)
}

/** Opens a new chat, with `server` already turned on if given. */
async function newChat(page: Page, baseURL: string, server?: string): Promise<void> {
  await page.goto(`${baseURL}/c/new${server ? `?mcp=${server}` : ''}`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1500)
}

const composer = (page: Page): Locator =>
  page.locator('form').filter({ has: page.getByTestId('text-input') })

/** The prompt and the reply of a chat with one exchange. */
const messages = (page: Page): Locator[] => [
  page.getByRole('group', { name: 'Message 1' }),
  page.getByRole('group', { name: 'Message 2' }),
]

async function openPalette(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Attach and tools' }).click()
  const palette = page.getByRole('dialog', { name: 'Attach and tools' })
  await palette.waitFor()
  await page.waitForTimeout(600)
  return palette
}

const row = (page: Page, title: string): Locator =>
  page
    .getByRole('region', { name: 'MCP Servers' })
    .getByRole('group', { name: new RegExp(`^${title}`) })

async function openPanel(page: Page): Promise<Locator> {
  const panel = page.getByRole('region', { name: 'MCP Servers' })
  if (!(await panel.isVisible())) {
    await page.getByRole('button', { name: 'MCP Servers', exact: true }).first().click()
    await panel.waitFor()
  }
  await page.waitForTimeout(1200)
  return panel
}

/** Turns a server on or off in the composer menu, then closes the menu. */
async function pick(page: Page, title: string): Promise<void> {
  const palette = await openPalette(page)
  await palette.getByRole('button', { name: new RegExp(`^${title}`) }).click()
  await page.waitForTimeout(1200)
  await closeDialogs(page)
}

/** The composer menu, the Show all dialog, the pinned button and the side panel. */
async function finding({ page, baseURL, shoot }: GuideContext) {
  await newChat(page, baseURL)
  const palette = await openPalette(page)
  await palette.getByRole('button', { name: /^Travel Tools/ }).scrollIntoViewIfNeeded()
  await page.waitForTimeout(400)
  await shoot('composer-menu', { clip: [composer(page), palette], padding: 16 })

  await palette.getByRole('button', { name: 'Show all MCP Servers' }).click()
  await page.getByRole('searchbox', { name: 'Search MCP servers' }).waitFor()
  await settle(page, 1000)
  await shoot('all-servers')
  await closeDialogs(page)

  await pick(page, 'Docs Search')
  await settle(page)
  await snapshot(page, 'server-on')
  await shoot('server-on', { clip: composer(page), padding: 24 })

  const again = await openPalette(page)
  await again.getByRole('button', { name: 'Pin MCP Servers' }).click()
  await closeDialogs(page)
  await settle(page)
  await snapshot(page, 'pinned')
  await shoot('pinned-button', { clip: composer(page), padding: 24 })

  await openPanel(page)
  await settle(page)
  await shoot('server-panel')

  // Leave the composer as it was for the next sections.
  await composer(page).getByRole('button', { name: 'Docs Search' }).click()
  const last = await openPalette(page)
  await last.getByRole('button', { name: 'Pin MCP Servers' }).click()
  await closeDialogs(page)
}

/** Opens a server's row menu in the side panel. */
async function rowMenu(page: Page, title: string): Promise<Locator> {
  await row(page, title).hover()
  await row(page, title).getByRole('button', { name: 'More options' }).click()
  const menu = page.getByRole('menu').first()
  await menu.waitFor()
  await page.waitForTimeout(400)
  return menu
}

/** Waits for a toast and keeps it open by focusing it, so both themes can be shot. */
async function holdToast(page: Page, message: RegExp): Promise<void> {
  const toast = page.locator('[data-toast=message]', { hasText: message }).first()
  await toast.waitFor({ timeout: 45_000 })
  const item = toast.locator('xpath=ancestor::li[1]')
  // Focus immediately to pause the timer, then re-focus after a closing dialog restores focus.
  await item.focus()
  await page.waitForTimeout(600)
  await item.focus().catch(() => {})
  await page.mouse.move(900, 700)
  // Let the server rows behind it settle.
  await page.waitForTimeout(8000)
}

/** Shows a public host in links, which would otherwise carry this machine's address. */
async function printPublicLinks(page: Page, origin: string): Promise<void> {
  await page.evaluate((publicOrigin) => {
    for (const input of document.querySelectorAll('input')) {
      const link = input.value.match(/^http:\/\/(?:127\.0\.0\.1|localhost):\d+(\/.*)$/)
      if (link) input.value = `${publicOrigin}${link[1].replace(/^\/[a-z]+\/mcp$/, '/mcp')}`
    }
  }, origin)
}

/** The values a server asks for, a refused key, a changed value and an OAuth sign-in. */
async function connecting({ page, baseURL, shoot }: GuideContext) {
  await newChat(page, baseURL)
  const palette = await openPalette(page)
  await palette.getByRole('button', { name: /^City Weather/ }).click()
  const dialog = page.getByRole('dialog', { name: /^City Weather/ })
  await dialog.waitFor()
  await settle(page, 800)
  await snapshot(page, 'variables')
  await shoot('configure-variables', { clip: dialog })

  await dialog.getByLabel(/^Weather API key/).fill('an-old-key')
  await dialog.getByLabel(/^Units/).fill('metric')
  await dialog.getByRole('button', { name: 'Connect', exact: true }).click()
  await dialog.getByText(/refused these values/).waitFor({ timeout: 30_000 })
  await settle(page, 800)
  await snapshot(page, 'values-refused')
  await shoot('values-refused', { clip: dialog })
  await closeDialog(dialog)

  await openPanel(page)
  await rowMenu(page, 'City Weather')
  await page.getByRole('menuitem', { name: 'Connect' }).click()
  await holdToast(page, /refused access/i)
  await snapshot(page, 'refused')
  await shoot('credentials-refused')

  // Replace the refused key with the one the demo server accepts.
  await rowMenu(page, 'City Weather')
  await page.getByRole('menuitem', { name: 'Configure' }).click()
  await dialog.waitFor()
  await dialog.getByLabel(/^Weather API key/).fill('demo-weather-key')
  await dialog.getByLabel(/^Default city/).fill('Lisbon')
  await dialog.getByRole('button', { name: 'Connect', exact: true }).click()
  await dialog.getByRole('button', { name: 'Reconnect', exact: true }).waitFor({ timeout: 30_000 })
  // A changed value turns the main button into Save.
  await dialog.getByLabel(/^Units/).fill('imperial')
  await dialog.getByRole('button', { name: 'Save', exact: true }).waitFor()
  await settle(page, 800)
  await snapshot(page, 'change-value')
  await shoot('change-value', { clip: dialog })
  await closeDialog(dialog)

  const menu = await rowMenu(page, 'Team Calendar')
  await shoot('server-actions', { clip: [row(page, 'Team Calendar'), menu], padding: 32 })
  await page.getByRole('menuitem', { name: 'Connect' }).click()
  const connect = page.getByRole('dialog', { name: /^Team Calendar/ })
  const signInLink = connect.getByRole('link', { name: /^Sign in/ })
  await signInLink.waitFor({ timeout: 30_000 })
  await settle(page, 800)
  await snapshot(page, 'connect')
  await printPublicLinks(page, 'https://calendar.example.com')
  await shoot('connect-sign-in', { clip: connect })

  const [popup] = await Promise.all([page.context().waitForEvent('page'), signInLink.click()])
  await popup.getByRole('link', { name: 'Allow' }).click()
  // The dialog closes once connected and hands focus back, which would let the toast run out.
  await connect.waitFor({ state: 'hidden', timeout: 45_000 })
  await holdToast(page, /authenticated successfully/)
  await snapshot(page, 'signed-in')
  await shoot('signed-in')
}

/** A server that is down. */
async function unreachable({ page, baseURL, shoot }: GuideContext) {
  await newChat(page, baseURL)
  await openPanel(page)
  await row(page, 'Inventory').hover()
  await row(page, 'Inventory').getByRole('button', { name: 'Connect' }).click()
  await holdToast(page, /connection attempt/i)
  await snapshot(page, 'unreachable')
  await shoot('server-unreachable')
}

/** Tool calls in a reply: a result and an approval. */
async function chat({ page, baseURL, shoot }: GuideContext) {
  await newChat(page, baseURL, 'docs_search')
  await send(page, HANDBOOK_PROMPT)
  await waitForReply(page)
  await page.getByRole('button', { name: /^Ran / }).first().click()
  await settle(page, 900)
  await snapshot(page, 'tool-call')
  await shoot('tool-call')

  await newChat(page, baseURL, 'team_calendar')
  await send(page, EVENT_PROMPT)
  await page
    .getByText(/Review 1 action/)
    .first()
    .waitFor({ timeout: 45_000 })
  await settle(page, 900)
  await snapshot(page, 'approval')
  await shoot('approve-tool')
  await page.getByRole('button', { name: 'Approve', exact: true }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await waitForReply(page)
  await settle(page)
  await snapshot(page, 'approved')
  await shoot('approved-tool')
}

/** A sign-in that ended and a server that stopped answering, seen from a chat. */
async function trouble({ page, baseURL, shoot }: GuideContext) {
  await control({ endSignIns: true })
  await newChat(page, baseURL, 'team_calendar')
  await send(page, AGENDA_PROMPT)
  const signInAgain = page.getByRole('button', { name: /^Sign-in to/ })
  await signInAgain.waitFor({ timeout: 45_000 })
  await settle(page)
  await snapshot(page, 'sign-in-again')
  await shoot('sign-in-in-reply', { clip: messages(page), padding: 24 })
  const [popup] = await Promise.all([page.context().waitForEvent('page'), signInAgain.click()])
  await popup.getByRole('link', { name: 'Allow' }).click()
  await waitForReply(page)
  await snapshot(page, 'sign-in-done')

  await control({ down: 'docs' })
  await newChat(page, baseURL, 'docs_search')
  await send(page, TRAVEL_PROMPT)
  await waitForReply(page)
  await settle(page)
  await snapshot(page, 'failed-call')
  await shoot('failed-call', { clip: messages(page), padding: 24 })
  await control({ up: 'docs' })
}

/** Adding a server with each way of signing in. */
async function managing({ page, baseURL, shoot }: GuideContext) {
  await page.setViewportSize(TALL)
  await newChat(page, baseURL)
  const panel = await openPanel(page)
  await panel.getByRole('button', { name: 'New MCP server' }).click()
  const add = page.getByRole('dialog', { name: 'Add MCP server' })
  await add.waitFor()
  await add.getByRole('textbox', { name: 'MCP server URL' }).fill('https://recipes.example.com/mcp')
  await add.getByRole('textbox', { name: 'Name' }).fill('Recipe Box')
  await add.getByRole('textbox', { name: 'Description' }).fill('Find recipes by ingredient')
  await add.getByRole('radio', { name: 'API key' }).click()
  await add.getByRole('textbox', { name: 'API key' }).fill('demo-recipes-key')
  await add.getByRole('checkbox', { name: 'I trust this application' }).click()
  await settle(page, 800)
  await shoot('add-server', { clip: add })

  await add.getByRole('radio', { name: 'OAuth' }).click()
  await settle(page, 800)
  await snapshot(page, 'add-oauth')
  await shoot('add-server-oauth', { clip: add })

  await add.getByRole('radio', { name: /^None/ }).click()
  await add.getByRole('textbox', { name: 'MCP server URL' }).fill(`${MCP_ORIGIN}/recipes/mcp`)
  await add.getByRole('button', { name: 'Create MCP server' }).click()
  await add.waitFor({ state: 'hidden', timeout: 30_000 })
  await page.waitForTimeout(1500)
  await snapshot(page, 'created')

  await panel.getByRole('button', { name: 'New MCP server' }).click()
  await add.waitFor()
  await add.getByRole('textbox', { name: 'MCP server URL' }).fill(`${MCP_ORIGIN}/calendar/mcp`)
  await add.getByRole('textbox', { name: 'Name' }).fill('Family Calendar')
  await add.getByRole('radio', { name: 'OAuth' }).click()
  await add.getByRole('textbox', { name: /^Client ID/ }).fill('demo-client')
  await add.getByRole('checkbox', { name: 'I trust this application' }).click()
  await add.getByRole('button', { name: 'Create MCP server' }).click()
  const redirect = page.getByRole('dialog', { name: 'MCP server created successfully' })
  await redirect.waitFor({ timeout: 30_000 })
  await settle(page, 800)
  await snapshot(page, 'redirect')
  await printPublicLinks(page, 'https://chat.example.com')
  await shoot('redirect-uri', { clip: redirect })
  await redirect.getByRole('button', { name: 'Done' }).click()
  await page.waitForTimeout(1000)
  await snapshot(page, 'two-made')
}

/** Changing a server made in `managing`, and disconnecting from one. */
async function changing({ page, baseURL, shoot }: GuideContext) {
  await page.setViewportSize(TALL)
  await newChat(page, baseURL)
  await openPanel(page)
  await snapshot(page, 'made')
  await rowMenu(page, 'Recipe Box')
  await snapshot(page, 'made-menu')
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  const edit = page.getByRole('dialog', { name: 'Edit MCP server' })
  await edit.waitFor()
  await settle(page, 800)
  await snapshot(page, 'edit')
  await printPublicLinks(page, 'https://recipes.example.com')
  await shoot('edit-server', { clip: edit })

  await edit.getByRole('button', { name: 'Share Recipe Box' }).click()
  const share = page.getByRole('dialog', { name: /^Share/ })
  await share.waitFor()
  await settle(page, 1000)
  await snapshot(page, 'share')
  await shoot('share-server', { clip: share })
  await closeDialog(share)

  await edit.getByRole('button', { name: 'Delete MCP server Recipe Box' }).click()
  const remove = page
    .getByRole('dialog', { name: 'Delete MCP server?' })
    .or(page.getByRole('alertdialog'))
  await remove.waitFor()
  await settle(page, 800)
  await snapshot(page, 'delete')
  await shoot('delete-server', { clip: remove })
  await remove.getByRole('button', { name: 'Delete' }).click()
  await page.waitForTimeout(2000)
  await snapshot(page, 'deleted')

  await rowMenu(page, 'Team Calendar')
  const disconnect = page.getByRole('menuitem', { name: 'Disconnect' })
  if (!(await disconnect.isVisible())) {
    // The idle connection was closed: connect again with the stored sign-in.
    await page.getByRole('menuitem', { name: 'Connect' }).click()
    await page.waitForTimeout(5000)
    await rowMenu(page, 'Team Calendar')
  }
  await disconnect.click()
  const confirm = page.getByRole('alertdialog')
  await confirm.waitFor()
  await settle(page, 800)
  await snapshot(page, 'disconnect')
  await shoot('disconnect-confirm', { clip: confirm })
  await confirm.getByRole('button', { name: 'Disconnect' }).click()
  await page.waitForTimeout(2500)
  await snapshot(page, 'disconnected')
}

/** The pages LibreChat shows after a sign-in, opened from the copied link as on another device. */
async function signInPages({ page, baseURL, shoot }: GuideContext) {
  await page.setViewportSize(DESKTOP)
  for (const [choice, name] of [
    ['Deny', 'sign-in-failed'],
    ['Allow', 'sign-in-finished'],
  ]) {
    await newChat(page, baseURL)
    await openPanel(page)
    await rowMenu(page, 'Team Calendar')
    await page.getByRole('menuitem', { name: /^(Connect|Reconnect)$/ }).click()
    const link = page
      .getByRole('dialog', { name: /^Team Calendar/ })
      .getByRole('link', { name: /^Sign in/ })
    await link.waitFor({ timeout: 30_000 })
    await page.goto((await link.getAttribute('href')) ?? '')
    await page.getByRole('link', { name: choice }).click()
    await page.waitForURL(/\/oauth\/(success|error)/)
    // A dev setup has no client where the sign-in redirects to, so open the same result in the app.
    const { pathname, search } = new URL(page.url())
    await newChat(page, baseURL)
    await page.evaluate((result) => {
      history.pushState({}, '', result)
      dispatchEvent(new PopStateEvent('popstate'))
    }, pathname + search)
    await page.getByRole('heading', { name: /^Authentication/ }).waitFor()
    await shoot(name, {
      clip: page.getByRole('heading', { name: /^Authentication/ }).locator('xpath=..'),
      padding: 60,
    })
  }
}

/** Form and link question cards asked by a protocol: auto MCP server during a tool call. */
async function questions({ page, baseURL, shoot }: GuideContext) {
  await page.setViewportSize(DESKTOP)
  const closeSidebar = page.getByRole('button', { name: 'Close sidebar' })

  // 1. Form card under the tool call, with demo values filled in before sending.
  await newChat(page, baseURL, 'parcel_post')
  if (await closeSidebar.isVisible().catch(() => false)) {
    await closeSidebar.click()
    await page.waitForTimeout(400)
  }
  await send(page, DELIVERY_FORM_PROMPT)
  const formCard = page.getByTestId('tool-input').last()
  await formCard.waitFor({ timeout: 60_000 })
  await formCard.getByText('Parcel Post is asking', { exact: true }).waitFor({ timeout: 10_000 })
  await formCard.locator('input[type="date"]').fill('2026-04-16')
  const combo = formCard.getByRole('combobox').first()
  await combo.click()
  await page.getByRole('option', { name: 'Morning (09:00-12:00)' }).click()
  await settle(page, 400)
  await snapshot(page, 'tool-question-form')
  await shoot('tool-question-form', {
    clip: [page.locator('main').getByText(DELIVERY_FORM_PROMPT, { exact: true }).first(), formCard],
    padding: 24,
  })
  // Decline cleanly so no run stays paused before the next chat.
  await formCard.getByRole('button', { name: 'Decline' }).click()
  await waitForReply(page)

  // 2. Link card under the tool call showing the full example.com address and Open page button.
  await newChat(page, baseURL, 'parcel_post')
  if (await closeSidebar.isVisible().catch(() => false)) {
    await closeSidebar.click()
    await page.waitForTimeout(400)
  }
  await send(page, DELIVERY_LINK_PROMPT)
  const linkCard = page.getByTestId('tool-input').last()
  await linkCard.waitFor({ timeout: 60_000 })
  await linkCard.getByText('Parcel Post is asking', { exact: true }).waitFor({ timeout: 10_000 })
  await linkCard
    .getByText('https://delivery.example.com/orders/4821/confirm', { exact: true })
    .waitFor({ timeout: 10_000 })
  await settle(page, 400)
  await snapshot(page, 'tool-question-link')
  await shoot('tool-question-link', {
    clip: [page.locator('main').getByText(DELIVERY_LINK_PROMPT, { exact: true }).first(), linkCard],
    padding: 24,
  })
  await linkCard.getByRole('button', { name: 'Decline' }).click()
  await waitForReply(page)
}

const SECTIONS: Record<string, (ctx: GuideContext) => Promise<void>> = {
  finding,
  connecting,
  unreachable,
  chat,
  trouble,
  managing,
  changing,
  signInPages,
  questions,
}

export default async function mcp(ctx: GuideContext) {
  const { page, baseURL, mongoURI, startModel } = ctx
  await startModel(REPLIES)
  // `GUIDE_STEPS=connecting` repeats one section with the account of an earlier full run.
  const only = process.env.GUIDE_STEPS?.trim()
  if (only === 'notices') {
    const wanted = new Set(['credentials-refused', 'signed-in', 'server-unreachable'])
    const filteredCtx: GuideContext = {
      ...ctx,
      shoot: async (name, options) => {
        if (wanted.has(name)) {
          await ctx.shoot(name, options)
        }
      },
    }
    await control({ down: 'inventory' })
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await signUp(page, baseURL)
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })
    await connecting(filteredCtx)
    await unreachable(filteredCtx)
    return
  }
  if (only === 'questions') {
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await signUp(page, baseURL)
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })
    await questions(ctx)
    return
  }
  await control({ down: 'inventory' })
  if (only) {
    await signIn(page, baseURL)
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  } else {
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await signUp(page, baseURL)
    // The first account on a server is an admin: continue as a regular user, as most readers are.
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })
  }
  for (const [name, section] of Object.entries(SECTIONS)) {
    if (name === 'questions' && !only) continue
    if (!only || only.split(',').includes(name)) await section(ctx)
  }
}
