/**
 * Chatting: sending, stopping, editing, regenerating, the message actions and
 * their menu (rating, feedback, fork, delete), branches, temporary chat,
 * search, keyboard shortcuts and the chat list.
 *
 * Needs a server whose OpenAI endpoint points at the model stand-in, with
 * sign-up open and no email or two-factor requirement (see the README).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Locator, Page } from 'playwright'
import { DEMO_USER, mongosh } from '../lib'
import type { ScriptedReply } from '../lib'
import type { GuideContext } from './types'

const SEED_SCRIPT = resolve(process.cwd(), 'scripts/guide-screenshots/seed.js')

const PROMPT = 'Give me three tips for a productive morning.'
const EDITED_PROMPT = 'Give me three tips for a calm, productive morning.'
const STORY_PROMPT = 'Write a short story about a lighthouse keeper.'

const REPLIES: ScriptedReply[] = [
  {
    match: /calm, productive morning/i,
    title: 'Morning routine tips',
    answers: [
      'Here are three tips for a calm start:\n\n1. **Wake up at the same time** every day, even on weekends.\n2. **Skip your phone** for the first 30 minutes.\n3. **Write down one priority** before you open your inbox.',
    ],
  },
  {
    match: /productive morning/i,
    title: 'Morning routine tips',
    answers: [
      'Here are three tips:\n\n1. **Plan the night before.** Write down your top three tasks.\n2. **Start with a glass of water** and a few minutes of daylight.\n3. **Do the hardest task first,** before meetings fill the day.',
      'Try these three habits:\n\n1. **Keep a steady wake-up time.**\n2. **Move for ten minutes,** even just a short walk.\n3. **Block your first hour** for focused work.',
    ],
  },
  {
    match: /lighthouse keeper/i,
    title: 'Lighthouse keeper story',
    wordDelayMs: 140,
    answers: [
      'Every evening at dusk, Mara climbed the one hundred and twelve steps of the old lighthouse. She knew each step by its sound: the third one creaked, the fortieth rang like a bell, and the last one always felt colder than the rest. For twenty years she had kept the lamp burning through storms and calm nights alike, and in all that time no ship had been lost on the rocks below. One winter night, a small boat appeared out of the fog, its lantern flickering. Mara watched it drift closer and closer to the reef, and she knew the light alone would not be enough.',
    ],
  },
]

const DIAGNOSTICS = resolve(process.cwd(), 'screenshot-diagnostics')

/** Saves the accessibility tree next to the failure output, to check labels after a UI change. */
async function snapshot(page: Page, name: string): Promise<void> {
  if (!process.env.GUIDE_SNAPSHOTS) {
    return
  }
  mkdirSync(DIAGNOSTICS, { recursive: true })
  const tree = await page
    .locator('body')
    .ariaSnapshot()
    .catch(() => '')
  writeFileSync(resolve(DIAGNOSTICS, `chatting-${name}.yml`), tree)
}

async function settle(page: Page, ms = 500): Promise<void> {
  await page.mouse.move(1, 1)
  await page.waitForTimeout(ms)
}

export async function signUp(page: Page, baseURL: string): Promise<void> {
  await page.goto(`${baseURL}/register`)
  await page.getByTestId('name').fill(DEMO_USER.name)
  await page.getByTestId('username').fill(DEMO_USER.username)
  await page.getByTestId('email').fill(DEMO_USER.email)
  await page.getByTestId('password').fill(DEMO_USER.password)
  await page.getByTestId('confirm_password').fill(DEMO_USER.password)
  await page.locator('button[type="submit"]').click()
  // Depending on the server, sign-up lands in the app or back on the sign-in screen.
  await page.waitForURL(/\/(c|login)\b/, { timeout: 30_000 })
  await page.waitForTimeout(1500)
  if (page.url().includes('/login')) {
    await page.locator('#email').fill(DEMO_USER.email)
    await page.locator('#password').fill(DEMO_USER.password)
    await page.getByTestId('login-button').click()
  }
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
}

export async function send(page: Page, text: string): Promise<void> {
  const input = page.getByTestId('text-input')
  await input.click()
  await input.fill(text)
  await page.keyboard.press('Enter')
}

/** Waits until the latest reply has finished streaming and shows its actions. */
export async function waitForReply(page: Page): Promise<void> {
  await page.getByTestId('copy-response-button').last().waitFor({ timeout: 60_000 })
  await page.waitForTimeout(800)
}

/** The action row under the latest reply. */
const replyToolbar = (page: Page): Locator =>
  page.getByTestId('copy-response-button').last().locator('xpath=..')

async function openMoreOptions(page: Page): Promise<Locator> {
  await replyToolbar(page).getByRole('button', { name: 'More options' }).click()
  const menu = page.getByRole('menu').first()
  await menu.waitFor()
  await page.waitForTimeout(300)
  return menu
}

async function closeMenus(page: Page): Promise<void> {
  for (let i = 0; i < 3 && (await page.getByRole('menu').count()) > 0; i++) {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(200)
  }
}

/**
 * Update notice in the expanded sidebar and in the collapsed rail popover.
 * Requires a server serving built client assets (so `<meta name="app-revision">` is present)
 * with `interface.updateNotice: true` (default).
 */
async function updateNotice({ page, baseURL, shoot }: GuideContext): Promise<void> {
  // Rewrite x-app-revision on /health (and any /api/* reply) to simulate a newer server build.
  const routePattern = /\/(health|api\/)/
  const handler = async (route: import('playwright').Route) => {
    const response = await route.fetch()
    const headers = { ...response.headers() }
    const current = headers['x-app-revision']
    if (current) {
      const settingsPart = current.includes('.') ? `.${current.split('.')[1]}` : ''
      headers['x-app-revision'] = `ffffffffffff${settingsPart}`
    } else {
      headers['x-app-revision'] = 'ffffffffffff'
    }
    await route.fulfill({ response, headers })
  }

  await page.addInitScript(() => {
    const entries = performance.getEntriesByType.bind(performance)
    Object.assign(window, { __guidePerfEntries: entries })
  })
  await page.clock.install()
  await page.addInitScript(() => {
    performance.getEntriesByType = Reflect.get(window, '__guidePerfEntries')
  })
  await page.route(routePattern, handler)

  try {
    await page.goto(`${baseURL}/c/new`)
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    // Open the first seeded conversation so the chat screen looks populated.
    const firstChat = page.getByRole('link', { name: /conversation$/ }).first()
    if (await firstChat.isVisible().catch(() => false)) {
      await firstChat.click()
      await page.waitForTimeout(800)
    }
    // Wait for a health check (which carries the simulated new x-app-revision) and advance the
    // 1-minute presence window so the real Watch component surfaces the update notice.
    const health = page.waitForResponse('**/health', { timeout: 30_000 })
    await page.clock.fastForward(10 * 60_000)
    await health
    await page.clock.runFor(65_000)

    const line = page.getByTestId('update-line')
    await line.waitFor({ timeout: 15_000 })
    await line.getByRole('button', { name: 'Update' }).waitFor()
    await settle(page, 600)
    await snapshot(page, 'update-notice-sidebar')
    await shoot('update-notice-sidebar')

    // Collapse the sidebar to show the rail refresh button with its blue dot and open its popover.
    await page.getByRole('button', { name: 'Close sidebar' }).click()
    const railBtn = page.getByTestId('update-button')
    await railBtn.waitFor({ timeout: 10_000 })
    await railBtn.click()
    const popover = page.getByRole('dialog', { name: /was updated/ })
    await popover.waitFor({ timeout: 10_000 })
    await popover.getByText(/Reload to get the changes\./).waitFor()
    await popover.getByRole('button', { name: 'Update' }).waitFor()
    await popover.getByRole('button', { name: 'Later' }).waitFor()
    await settle(page, 600)
    await snapshot(page, 'update-notice-popover')
    await shoot('update-notice-popover')
  } finally {
    await page.unroute(routePattern, handler)
  }
}

export default async function chatting(ctx: GuideContext) {
  const { page, baseURL, mongoURI, shoot, startModel } = ctx
  const allSteps = [
    'main',
    'update-notice',
    'send-message',
    'compare-models',
    'mcp-url-preselect',
    'search-results',
  ]
  const requested = process.env.GUIDE_STEPS?.trim()
  const steps = requested ? requested.split(',').map((s) => s.trim()) : allSteps
  const unknown = steps.filter((s) => !allSteps.includes(s))
  if (unknown.length > 0) {
    throw new Error(`Unknown GUIDE_STEPS: ${unknown.join(', ')}. Use ${allSteps.join(', ')}.`)
  }
  if (steps.length === 1 && steps[0] === 'send-message') {
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await signUp(page, baseURL)
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed' })
    await page.goto(`${baseURL}/c/new`)
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await page.waitForTimeout(1500)
    await page.getByTestId('text-input').fill(PROMPT)
    await settle(page)
    await shoot('send-message-draft')
    return
  }
  if (steps.length === 1 && steps[0] === 'compare-models') {
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await signUp(page, baseURL)
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })
    await page.goto(`${baseURL}/c/new`)
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await page.waitForTimeout(1000)

    const picker = page.getByRole('button', { name: 'Select a model' }).first()
    await picker.click()
    const popover = page.locator(`[id="${await picker.getAttribute('aria-controls')}"]`)
    await popover.getByText('GPT-4o (Everyday)', { exact: true }).first().click()
    await page.waitForTimeout(400)

    await page.getByRole('button', { name: 'Add multi-conversation', exact: true }).click()
    await page.getByText('+ GPT-4o (Everyday)').waitFor({ timeout: 15_000 })
    await page.waitForTimeout(300)

    await picker.click()
    const nextPopover = page.locator(`[id="${await picker.getAttribute('aria-controls')}"]`)
    await nextPopover.getByText('GPT-4.1 (Coding)', { exact: true }).first().click()
    await page.waitForTimeout(500)
    await settle(page, 600)
    await shoot('compare-models-bar')
    return
  }
  if (steps.length === 1 && steps[0] === 'mcp-url-preselect') {
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await signUp(page, baseURL)
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })
    await page.goto(
      `${baseURL}/c/new?mcp=docs_search,travel&prompt=Find+the+Lisbon+guide+and+save+a+3-day+itinerary`,
    )
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await page.getByText('Docs Search', { exact: true }).first().waitFor({ timeout: 20_000 })
    await page.getByText('Travel Tools', { exact: true }).first().waitFor({ timeout: 20_000 })
    await settle(page, 2000)
    await shoot('mcp-url-preselect-chips')
    return
  }
  if (steps.length === 1 && steps[0] === 'search-results') {
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await signUp(page, baseURL)
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })
    const raw = mongosh(mongoURI, SEED_SCRIPT, {
      GUIDE_EMAIL: DEMO_USER.email,
      ACTION: 'search-demo',
    })
    const jsonLine = raw.split('\n').find((line) => line.startsWith('SEARCH_DATA='))
    if (!jsonLine) throw new Error(`Expected SEARCH_DATA in seed output, got: ${raw}`)
    const data = JSON.parse(jsonLine.slice('SEARCH_DATA='.length)) as {
      conversations: { conversationId: string; title: string; endpoint: string; model: string }[]
      messages: Record<string, unknown>[]
    }
    const orderedMessages = [
      data.messages.find((m) => m.sender === 'Claude' && String(m.text).includes('Docker image')),
      data.messages.find((m) => m.sender === 'User' && String(m.text).includes('Docker Compose')),
      data.messages.find(
        (m) => m.sender === 'User' && String(m.text).includes('difference between'),
      ),
      data.messages.find((m) => m.sender === 'User' && String(m.text).includes('shrink a Docker')),
      data.messages.find((m) => m.sender === 'User' && String(m.text).includes('Dockerfile')),
      ...data.messages.filter(
        (m) => m.sender === 'Claude' && !String(m.text).includes('Docker image'),
      ),
    ].filter(Boolean)

    await page.route('**/api/search/enable', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: 'true' }),
    )
    await page.route('**/api/convos?*', async (route) => {
      const url = new URL(route.request().url())
      if (url.searchParams.get('search')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            conversations: data.conversations,
            nextCursor: null,
          }),
        })
      }
      await route.continue()
    })
    await page.route('**/api/messages?*', async (route) => {
      const url = new URL(route.request().url())
      if (url.searchParams.get('search')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            messages: orderedMessages,
            nextCursor: null,
          }),
        })
      }
      await route.continue()
    })

    await page.goto(`${baseURL}/c/new`)
    const searchBox = page.getByRole('textbox', { name: 'Search messages' })
    await searchBox.waitFor({ timeout: 30_000 })
    await searchBox.click()
    await searchBox.fill('docker')
    await page.waitForURL(/\/search/, { timeout: 30_000 })
    await page.getByText('8 results found').waitFor({ timeout: 20_000 })
    await page.getByText('Docker Images vs Containers').first().waitFor({ timeout: 15_000 })
    await settle(page, 800)
    await shoot('search-results', { outputDir: 'public/images/features/search' })
    return
  }
  if (steps.length === 1 && steps[0] === 'update-notice') {
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await signUp(page, baseURL)
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed' })
    await updateNotice(ctx)
    return
  }
  await startModel(REPLIES)
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed' })

  // --- Start a chat and send ----------------------------------------------
  await page.goto(`${baseURL}/c/new`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1500)
  await snapshot(page, 'new-chat')
  await page.getByTestId('text-input').fill(PROMPT)
  await settle(page)
  await shoot('send-message-draft')

  await page.keyboard.press('Enter')
  await waitForReply(page)
  await page.getByText('Morning routine tips').first().waitFor({ timeout: 30_000 })
  await settle(page, 1000)
  await snapshot(page, 'conversation')
  await shoot('conversation')

  const gauge = page.getByRole('button', { name: /^Context window:/ })
  await gauge.click()
  const usage = page.getByRole('dialog', { name: 'Context usage' })
  await usage.getByText('Last response', { exact: true }).waitFor()
  await usage.getByText('Cost so far', { exact: true }).waitFor()
  await settle(page)
  await shoot('context-usage', { clip: [usage, gauge], padding: 20 })
  await page.keyboard.press('Escape')
  await usage.waitFor({ state: 'hidden' })

  // --- Earlier context reloaded notice -------------------------------------
  // Mark the generated reply with the server's promptCacheReset metadata, reload
  // so LibreChat renders the notice, capture it, then clear it before later shots.
  mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'mark-context-reloaded',
  })
  await page.reload()
  await waitForReply(page)
  const reloadNotice = page.getByText('Earlier context was reloaded; the next reply may be slower.')
  await reloadNotice.waitFor({ timeout: 30_000 })
  const reloadLastTip = page.locator('main ol').last()
  const reloadToolbar = replyToolbar(page)
  await settle(page, 300)
  await snapshot(page, 'context-reloaded')
  await shoot('context-reloaded', {
    clip: [reloadLastTip, reloadNotice, reloadToolbar],
    padding: 24,
  })
  mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'clear-context-reloaded',
  })
  await page.reload()
  await waitForReply(page)

  // --- Message actions ------------------------------------------------------
  // The latest reply keeps its actions visible, so no hover (and no tooltip) is needed.
  const toolbar = replyToolbar(page)
  const lastTip = page.locator('main ol').last()
  await settle(page, 300)
  await shoot('message-actions', { clip: [lastTip, toolbar], padding: 24 })

  const menu = await openMoreOptions(page)
  await snapshot(page, 'more-options')
  await shoot('more-options', { clip: [toolbar, menu], padding: 16 })

  // --- Rating ---------------------------------------------------------------
  await menu.getByRole('menuitem', { name: 'Love this' }).click()
  const tags = page.getByRole('menu', { name: 'Love this' })
  await tags.waitFor()
  await page.waitForTimeout(300)
  await snapshot(page, 'rate')
  await shoot('rate-response', { clip: [menu, tags], padding: 16 })
  await tags.getByRole('menuitem', { name: 'Clear and well-written' }).focus()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(800)
  await closeMenus(page)
  // Read the saved rating back from the server.
  await page.reload()
  await waitForReply(page)
  await settle(page)

  const ratedMenu = await openMoreOptions(page)
  await ratedMenu.getByRole('menuitem', { name: /Love this/i }).click()
  const rated = page.getByRole('menu', { name: /Love this/ })
  await rated.waitFor()
  await page.waitForTimeout(300)
  await snapshot(page, 'rated')
  await shoot('rating-panel', { clip: [ratedMenu, rated], padding: 16 })

  await rated.getByRole('menuitem', { name: 'Add details' }).click()
  const dialog = page.getByRole('dialog', { name: 'Feedback' })
  await dialog.waitFor()
  await dialog.getByRole('textbox').fill('Short and easy to follow.')
  await settle(page, 400)
  await snapshot(page, 'feedback')
  await shoot('feedback-dialog', { clip: dialog, padding: 24 })
  await dialog.getByRole('button', { name: 'Save' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await closeMenus(page)

  // --- Fork -----------------------------------------------------------------
  const forkMenu = await openMoreOptions(page)
  await forkMenu.getByRole('menuitem', { name: 'Fork' }).click()
  const fork = page.getByRole('menu', { name: 'Fork' })
  await fork.waitFor()
  await page.waitForTimeout(300)
  await snapshot(page, 'fork')
  await shoot('fork', { clip: [forkMenu, fork], padding: 16 })
  await closeMenus(page)

  // --- Delete ---------------------------------------------------------------
  const deleteMenu = await openMoreOptions(page)
  await deleteMenu.getByRole('menuitem', { name: 'Delete message' }).click()
  const confirm = page.getByRole('dialog').or(page.getByRole('alertdialog')).first()
  await confirm.waitFor()
  await page.waitForTimeout(400)
  await snapshot(page, 'delete')
  await shoot('delete-message', { clip: confirm, padding: 24 })
  await confirm.getByRole('button', { name: 'Cancel' }).click()
  await confirm.waitFor({ state: 'hidden' })

  // --- Regenerate -----------------------------------------------------------
  await replyToolbar(page).getByRole('button', { name: 'Regenerate' }).click()
  await page.getByText('Try these three habits').waitFor({ timeout: 60_000 })
  await waitForReply(page)
  await settle(page, 800)
  await snapshot(page, 'regenerated')
  await shoot('regenerate')

  // --- Edit -----------------------------------------------------------------
  const userMessage = page.getByText(PROMPT, { exact: true }).last()
  await userMessage.hover()
  await page.waitForTimeout(300)
  await page.locator('[id^="edit-"]').first().click()
  const editor = page.getByTestId('message-text-editor')
  await editor.waitFor()
  await editor.fill(EDITED_PROMPT)
  await settle(page, 300)
  await snapshot(page, 'edit')
  const editSection = editor.locator('xpath=ancestor::section[1]')
  await shoot('edit-message', { clip: editSection, padding: 16 })
  await editSection.getByRole('button').last().click()
  await page.getByText('Here are three tips for a calm start').waitFor({ timeout: 60_000 })
  await waitForReply(page)
  await settle(page, 800)
  await snapshot(page, 'branches')
  await shoot('branches')

  // --- Chat list, Slack origin and shortcuts -------------------------------
  await page.getByRole('link', { name: 'Morning routine tips conversation' }).hover()
  await page.getByRole('button', { name: 'Conversation menu options' }).first().click()
  await page.getByRole('menu').first().waitFor()
  await page.waitForTimeout(400)
  await snapshot(page, 'chat-menu')
  await shoot('chat-list')
  await closeMenus(page)

  // Seed one Slack-origin conversation and open it to show the sidebar mark, header chip and Open in Slack.
  const slackSeed = mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'slack-origin',
  })
  const slackConvoId = /SLACK_CONVERSATION=(\S+)/.exec(slackSeed)?.[1]
  if (!slackConvoId) {
    throw new Error(`Expected SLACK_CONVERSATION in seed output, got: ${slackSeed}`)
  }
  await page.goto(`${baseURL}/c/${slackConvoId}`)
  await page.getByRole('link', { name: 'Open in Slack', exact: true }).waitFor({ timeout: 30_000 })
  await page.getByText('Slack · #general', { exact: true }).first().waitFor({ timeout: 30_000 })
  await settle(page, 1000)
  await snapshot(page, 'slack-origin')
  await shoot('slack-origin')

  await page.keyboard.press('Control+Shift+/')
  const shortcuts = page.getByRole('dialog').first()
  await shortcuts.waitFor()
  await page.waitForTimeout(500)
  await snapshot(page, 'shortcuts')
  await shoot('keyboard-shortcuts')
  await page.keyboard.press('Escape')

  // --- Temporary chat ---------------------------------------------------------
  await page.goto(`${baseURL}/c/new`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Temporary chat' }).first().click()
  await settle(page, 800)
  await snapshot(page, 'temporary')
  await shoot('temporary-chat')

  // --- Stop a response --------------------------------------------------------
  await page.goto(`${baseURL}/c/new`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await send(page, STORY_PROMPT)
  await page.getByText('Every evening at dusk').waitFor({ timeout: 60_000 })
  await page.waitForTimeout(2500)
  await snapshot(page, 'streaming')
  await shoot('stop-response')
  await page.getByRole('button', { name: /stop/i }).first().click()
  await waitForReply(page)

  // --- Search -----------------------------------------------------------------
  const search = page.getByRole('textbox', { name: 'Search messages' })
  await search.click()
  await search.fill('lighthouse')
  await page.waitForURL(/\/search/, { timeout: 30_000 })
  await page
    .getByText(/lighthouse/i)
    .nth(1)
    .waitFor({ timeout: 30_000 })
  await settle(page, 1500)
  await snapshot(page, 'search')
  await shoot('search-chats')

  if (steps.includes('update-notice')) {
    await updateNotice(ctx)
  }
}
