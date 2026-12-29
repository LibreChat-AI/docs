/**
 * Chatting: sending, stopping, editing, regenerating, the message actions and
 * their menu (rating, feedback, fork, delete), branches, temporary chat,
 * search, keyboard shortcuts and the chat list.
 *
 * Needs a server whose OpenAI endpoint points at the model stand-in, with
 * sign-up open and no email or two-factor requirement (see the README).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { Locator, Page } from 'playwright'
import { DEMO_USER, mongosh } from '../lib'
import type { ScriptedReply } from '../lib'
import type { GuideContext } from './types'
import { blurActive } from './account'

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

function assertInvariant(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Verification invariant failed: ${message}`)
  }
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

/**
 * Captures the UserPromptSubmit plugin cards: an opened note added to a sent message and a refused
 * message card with the text returned to the composer.
 * Requires `DEPLOYMENT_PLUGINS_DIR=<path to fixtures/chatting/plugins>`, `DEPLOYMENT_PLUGIN_DATA_DIR`,
 * `DEPLOYMENT_PLUGIN_HOOKS=true`, `OPENAI_API_KEY=sk-demo`, and `OPENAI_REVERSE_PROXY=http://127.0.0.1:4010/v1`.
 */
async function pluginHooks({
  page,
  baseURL,
  mongoURI,
  shoot,
  startModel,
}: GuideContext): Promise<void> {
  const notePrompt = 'Draft a short release announcement for our spring update.'
  const refusedPrompt = 'Draft a reply to customer ID #4821 about their billing question.'
  await startModel([
    ...REPLIES,
    {
      match: /release announcement/i,
      title: 'Spring update announcement',
      answers: [
        'Our spring update is now available. You can organise chats into projects, share team skills, and check usage from Settings. Update when ready to use the new layout and faster search.',
      ],
    },
  ])
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })

  await page.goto(`${baseURL}/c/new`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(800)

  const closeSidebar = page.getByRole('button', { name: 'Close sidebar' })
  if (await closeSidebar.isVisible().catch(() => false)) {
    await closeSidebar.click()
    await page.waitForTimeout(400)
  }

  // 1. Sent message where Style Guide adds a note for the model.
  await send(page, notePrompt)
  await page.getByText('Our spring update is now available.').waitFor({ timeout: 60_000 })
  await waitForReply(page)

  const notesWrap = page.getByTestId('plugin-notes').last()
  await notesWrap.waitFor({ timeout: 15_000 })
  const noteToggle = notesWrap.getByRole('button', { name: /Style Guide added a note/i })
  await noteToggle.click()
  await notesWrap.getByText('What the model was told', { exact: true }).waitFor({ timeout: 10_000 })
  await notesWrap
    .getByText('Use plain British English and keep announcements under 120 words.')
    .waitFor({ timeout: 10_000 })

  const userMsg = page.locator('main').getByText(notePrompt, { exact: true }).first()
  const toolbar = replyToolbar(page)
  await blurActive(page)
  await settle(page, 500)
  await snapshot(page, 'plugin-message-note')
  await shoot('plugin-message-note', {
    clip: [userMsg, notesWrap, toolbar],
    padding: 24,
  })

  // 2. Refused message in a fresh chat: card appears above the composer with no earlier turn
  // clipping into the top edge, and the draft returns to the input box.
  await page.goto(`${baseURL}/c/new`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(600)
  await send(page, refusedPrompt)
  const notice = page.getByTestId('plugin-notice').last()
  await notice.waitFor({ timeout: 30_000 })
  await notice
    .getByText('Style Guide did not let this message through', { exact: true })
    .waitFor({ timeout: 10_000 })
  await notice
    .getByText('Remove customer IDs before asking for a draft reply.', { exact: true })
    .waitFor({ timeout: 10_000 })

  const composer = page
    .locator('form')
    .filter({ has: page.getByTestId('text-input') })
    .last()
  const returnedText = await page.getByTestId('text-input').inputValue()
  assertInvariant(
    returnedText === refusedPrompt,
    `expected refused text back in composer, got ${JSON.stringify(returnedText)}`,
  )
  await blurActive(page)
  await settle(page, 500)
  await snapshot(page, 'plugin-message-refused')
  await shoot('plugin-message-refused', {
    clip: [notice, composer],
    padding: 24,
  })
}

/**
 * Captures the message-limit error card with countdown, kept question, and Regenerate button.
 * Requires `LIMIT_MESSAGE_USER=true MESSAGE_USER_MAX=1 MESSAGE_USER_WINDOW=5 BAN_VIOLATIONS=false`
 * and `OPENAI_API_KEY=sk-demo OPENAI_REVERSE_PROXY=http://127.0.0.1:4010/v1`.
 */
async function failedAnswersLimit({
  page,
  baseURL,
  mongoURI,
  shoot,
  startModel,
}: GuideContext): Promise<void> {
  await startModel([
    ...REPLIES,
    {
      match: /short checklist/i,
      title: 'Morning routine tips',
      answers: [
        'Here is a short checklist:\n\n- Write down your top three tasks the night before.\n- Drink water and step into daylight.\n- Start your hardest task first.',
      ],
    },
  ])
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })

  await page.goto(`${baseURL}/c/new`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(800)

  await send(page, PROMPT)
  await waitForReply(page)

  const secondPrompt = 'Turn those tips into a short checklist.'
  await send(page, secondPrompt)
  const alert = page
    .locator('[role="alert"]')
    .filter({ hasText: /reached your limit/i })
    .last()
  await alert.waitFor({ timeout: 30_000 })
  await alert.getByText(/You can send another message in /i).waitFor({ timeout: 10_000 })

  const keptQuestion = page.getByText(secondPrompt, { exact: true }).last()
  const regenBtn = page.getByTestId('regenerate-generation-button').last()
  await keptQuestion.waitFor({ timeout: 10_000 })
  await regenBtn.waitFor({ timeout: 10_000 })
  const continueCount = await page.getByTestId('continue-generation-button').count()
  assertInvariant(
    continueCount === 0,
    `expected Continue absent after limit error, got ${continueCount}`,
  )
  console.log(
    '[verify:limit]',
    JSON.stringify({
      keptQuestion: await keptQuestion.isVisible(),
      alertText: await alert.innerText(),
      regenerateVisible: await regenBtn.isVisible(),
      continueCount,
    }),
  )

  const toolbar = regenBtn.locator('xpath=..')
  const closeSidebar = page.getByRole('button', { name: 'Close sidebar' })
  if (await closeSidebar.isVisible().catch(() => false)) {
    await closeSidebar.click()
    await page.waitForTimeout(400)
  }
  await blurActive(page)
  await settle(page, 400)
  await snapshot(page, 'error-message-limit')
  await shoot('error-message-limit', {
    clip: [keptQuestion, alert, toolbar],
    padding: 24,
  })

  // Click Regenerate while limited to verify the question stays kept, Continue does not appear,
  // and the limit card returns cleanly.
  await regenBtn.click()
  await page.waitForTimeout(1200)
  const afterRegenAlert = page
    .locator('[role="alert"]')
    .filter({ hasText: /reached your limit/i })
    .last()
  await afterRegenAlert.waitFor({ timeout: 15_000 })
  const keptAfterRegen = await page.getByText(secondPrompt, { exact: true }).last().isVisible()
  const afterRegenContinueCount = await page.getByTestId('continue-generation-button').count()
  assertInvariant(
    keptAfterRegen,
    'expected question to stay visible after Regenerate while limited',
  )
  assertInvariant(
    afterRegenContinueCount === 0,
    `expected Continue absent after Regenerate while limited, got ${afterRegenContinueCount}`,
  )
  console.log(
    '[verify:limit-regenerate-while-limited]',
    JSON.stringify({
      stillLimited: await afterRegenAlert.isVisible(),
      keptQuestion: keptAfterRegen,
      continueCount: afterRegenContinueCount,
    }),
  )
}

/**
 * Captures the user-provided API key error cards (Add your key and Update your key) and verifies
 * that updating the key from the card and selecting Regenerate produces a real reply.
 * Requires `OPENAI_API_KEY=user_provided OPENAI_REVERSE_PROXY=http://127.0.0.1:4010/v1`.
 */
async function failedAnswersKey({
  page,
  baseURL,
  mongoURI,
  shoot,
  startModel,
}: GuideContext): Promise<void> {
  await startModel([
    {
      match: /[\s\S]*/,
      title: 'API key check',
      httpError: ({ authorization }) => {
        if (authorization !== 'Bearer sk-demo-valid') {
          return {
            status: 401,
            body: {
              error: {
                message: 'Incorrect API key provided.',
                type: 'invalid_request_error',
                code: 'invalid_api_key',
              },
            },
          }
        }
        return null
      },
      answers: ['Your API key is working now. Let me know what you would like to work on next.'],
    },
  ])
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })

  await page.goto(`${baseURL}/c/new`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(800)

  // Send with no saved key: renders the NO_USER_KEY card with the Add your key button.
  const keyPrompt = 'Summarize the main goals for next quarter.'
  await send(page, keyPrompt)
  const alert = page
    .locator('[role="alert"]')
    .filter({ hasText: /Add your own .* API key/i })
    .last()
  await alert.waitFor({ timeout: 30_000 })
  const addKeyBtn = alert.getByRole('button', { name: 'Add your key' })
  await addKeyBtn.waitFor({ timeout: 10_000 })
  const keptQuestion = page.getByText(keyPrompt, { exact: true }).last()
  const regenBtn = page.getByTestId('regenerate-generation-button').last()
  await keptQuestion.waitFor({ timeout: 10_000 })
  await regenBtn.waitFor({ timeout: 10_000 })
  const continueCount = await page.getByTestId('continue-generation-button').count()
  assertInvariant(
    continueCount === 0,
    `expected Continue absent after missing-key error, got ${continueCount}`,
  )
  console.log(
    '[verify:no-key-card]',
    JSON.stringify({
      keptQuestion: await keptQuestion.isVisible(),
      alertText: await alert.innerText(),
      addKeyVisible: await addKeyBtn.isVisible(),
      regenerateVisible: await regenBtn.isVisible(),
      continueCount,
    }),
  )

  const toolbar = regenBtn.locator('xpath=..')
  const closeSidebar = page.getByRole('button', { name: 'Close sidebar' })
  if (await closeSidebar.isVisible().catch(() => false)) {
    await closeSidebar.click()
    await page.waitForTimeout(400)
  }
  await blurActive(page)
  await settle(page, 400)
  await snapshot(page, 'error-api-key')
  await shoot('error-api-key', {
    clip: [keptQuestion, alert, toolbar],
    padding: 24,
  })

  // Click Add your key for real, save a valid key, then click Regenerate.
  await addKeyBtn.click()
  const keyDialog = page.locator('[role="dialog"][data-state="open"]').last()
  await keyDialog.waitFor({ timeout: 10_000 })
  const keyInput = keyDialog.locator('input').first()
  await keyInput.fill('sk-demo-valid')
  await keyDialog.getByRole('button', { name: /Submit/i }).click()
  await keyDialog.waitFor({ state: 'hidden', timeout: 15_000 })
  await page.waitForTimeout(500)

  await regenBtn.click()
  await page.getByText('Your API key is working now.').first().waitFor({ timeout: 30_000 })
  await waitForReply(page)
  console.log('[verify:key-add-and-regenerate]', JSON.stringify({ regeneratedSuccessfully: true }))
}

/**
 * Captures the attachment context-length error card with Retry without older files, Retry without
 * files, and Branch without files, and verifies all three recovery actions, Regenerate, Continue
 * absence, and mid-stream dropped connection partial-text retention.
 */
async function failedAnswersFiles({
  page,
  baseURL,
  mongoURI,
  shoot,
  startModel,
}: GuideContext): Promise<void> {
  await startModel([
    {
      match: /Summarize the attached notes/i,
      title: 'Project notes review',
      answers: [
        'The notes cover two priorities: finish the Q3 roadmap review and publish the updated onboarding guide.',
      ],
    },
    {
      match: /Combine both files into a timeline/i,
      title: 'Project notes review',
      httpError: ({ all }) => {
        if (all.includes('Q3 ROADMAP NOTES')) {
          return {
            status: 400,
            body: {
              error: {
                message:
                  "This model's maximum context length is 1050000 tokens. However, your messages resulted in 1084200 tokens.",
                type: 'invalid_request_error',
                code: 'context_length_exceeded',
              },
            },
          }
        }
        return null
      },
      answers: [
        'Here is a concise timeline based on the remaining details:\n\n1. **Week 1:** Finalize the draft.\n2. **Week 2:** Review with the team.\n3. **Week 3:** Publish and share.',
      ],
    },
    {
      match: /quarterly planning review/i,
      title: 'Quarterly planning guide',
      wordDelayMs: 60,
      dropAfterWords: (attempt) => (attempt === 0 ? 14 : undefined),
      answers: [
        'Start by collecting metrics from each team so everyone reviews the same numbers before the meeting. Next, list the top three goals for the coming quarter and note any dependencies or blockers.',
      ],
    },
  ])

  const dir = mkdtempSync(join(tmpdir(), 'guide-failed-files-'))
  const file1 = join(dir, 'roadmap-notes.txt')
  const file2 = join(dir, 'action-items.txt')
  writeFileSync(
    file1,
    'Q3 ROADMAP NOTES\n- Finish onboarding guide updates\n- Review support metrics\n',
  )
  writeFileSync(
    file2,
    'ACTION ITEMS\n- Draft release timeline\n- Confirm owners for each milestone\n',
  )

  const attachFile = async (filePath: string) => {
    await page.getByRole('button', { name: 'Attach and tools' }).click()
    const palette = page.getByRole('dialog', { name: 'Attach and tools' })
    await palette.waitFor({ timeout: 10_000 })
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      palette.getByRole('button', { name: 'From local computer' }).click(),
    ])
    await chooser.setFiles(filePath)
    await page.waitForTimeout(2000)
  }

  try {
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await signUp(page, baseURL)
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })

    await page.goto(`${baseURL}/c/new`)
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await page.waitForTimeout(800)

    // Turn 1: attach first public demo file and succeed.
    await attachFile(file1)
    await send(page, 'Summarize the attached notes.')
    await waitForReply(page)

    // Turn 2: attach second public demo file so the 400 context_length_exceeded card offers
    // Retry without older files, Retry without files, and Branch without files.
    await attachFile(file2)
    const prompt2 = 'Combine both files into a timeline.'
    await send(page, prompt2)

    const alert = page.locator('[role="alert"]').last()
    await alert.waitFor({ timeout: 30_000 })
    const retryOlderBtn = alert.getByRole('button', { name: 'Retry without older files' })
    const retryWithoutBtn = alert.getByRole('button', { name: 'Retry without files' })
    const branchWithoutBtn = alert.getByRole('button', { name: 'Branch without files' })
    await retryOlderBtn.waitFor({ timeout: 15_000 })
    await retryWithoutBtn.waitFor({ timeout: 10_000 })
    await branchWithoutBtn.waitFor({ timeout: 10_000 })

    const keptQuestion = page.getByText(prompt2, { exact: true }).last()
    const regenBtn = page.getByTestId('regenerate-generation-button').last()
    await keptQuestion.waitFor({ timeout: 10_000 })
    await regenBtn.waitFor({ timeout: 10_000 })
    const continueCount = await page.getByTestId('continue-generation-button').count()
    assertInvariant(
      continueCount === 0,
      `expected Continue absent after files 400 error, got ${continueCount}`,
    )
    console.log(
      '[verify:files-400]',
      JSON.stringify({
        keptQuestion: await keptQuestion.isVisible(),
        alertText: await alert.innerText(),
        retryOlderVisible: await retryOlderBtn.isVisible(),
        retryWithoutVisible: await retryWithoutBtn.isVisible(),
        branchWithoutVisible: await branchWithoutBtn.isVisible(),
        regenerateVisible: await regenBtn.isVisible(),
        continueCount,
      }),
    )

    const toolbar = regenBtn.locator('xpath=..')
    const closeSidebar = page.getByRole('button', { name: 'Close sidebar' })
    if (await closeSidebar.isVisible().catch(() => false)) {
      await closeSidebar.click()
      await page.waitForTimeout(400)
    }
    await blurActive(page)
    await settle(page, 400)
    await snapshot(page, 'error-files-recovery')
    await shoot('error-files-recovery', {
      clip: [keptQuestion, alert, toolbar],
      padding: 24,
    })

    // Test Regenerate directly on the error card (should replay with files and hit 400 again, keeping the question).
    await regenBtn.click()
    await page.waitForTimeout(1500)
    const regenAlert = page.locator('[role="alert"]').last()
    await regenAlert.waitFor({ timeout: 20_000 })
    const keptAfterFilesRegen = await page.getByText(prompt2, { exact: true }).last().isVisible()
    const regenContinueCount = await page.getByTestId('continue-generation-button').count()
    assertInvariant(
      keptAfterFilesRegen,
      'expected question to stay visible after Regenerate on 400',
    )
    assertInvariant(
      regenContinueCount === 0,
      `expected Continue absent after Regenerate on 400, got ${regenContinueCount}`,
    )
    console.log(
      '[verify:files-regenerate]',
      JSON.stringify({
        stillShowsError: await regenAlert.isVisible(),
        keptQuestion: keptAfterFilesRegen,
        continueCount: regenContinueCount,
      }),
    )

    // Test Retry without files (sends turn 2 without its own file; turn 1's file stays so 400 repeats cleanly).
    await regenAlert.getByRole('button', { name: 'Retry without files' }).click()
    await page.waitForTimeout(1500)
    const afterRetryWithout = page.locator('[role="alert"]').last()
    await afterRetryWithout.waitFor({ timeout: 20_000 })
    const retryWithoutGone =
      (await afterRetryWithout.getByRole('button', { name: 'Retry without files' }).count()) === 0
    const olderStillOffered = await afterRetryWithout
      .getByRole('button', { name: 'Retry without older files' })
      .isVisible()
    assertInvariant(
      retryWithoutGone,
      'expected Retry without files to disappear once turn 2 file is omitted',
    )
    assertInvariant(
      olderStillOffered,
      'expected Retry without older files to stay offered for turn 1 file',
    )
    console.log(
      '[verify:retry-without-files]',
      JSON.stringify({
        sentWithoutCurrentFile: retryWithoutGone,
        olderStillOffered,
      }),
    )

    // Test Branch without files (opens a new forked chat without files and keeps original).
    const origUrl = page.url()
    await afterRetryWithout.getByRole('button', { name: 'Branch without files' }).click()
    await page.waitForFunction((prev) => window.location.href !== prev, origUrl, {
      timeout: 20_000,
    })
    await page.waitForTimeout(1000)
    const stagedDraft = await page
      .getByTestId('text-input')
      .inputValue()
      .catch(async () => (await page.getByTestId('text-input').textContent()) ?? '')
    assertInvariant(
      stagedDraft.trim() === prompt2,
      `expected Branch without files to stage "${prompt2}", got "${stagedDraft.trim()}"`,
    )
    console.log(
      '[verify:branch-without-files]',
      JSON.stringify({ newUrl: page.url(), stagedDraft }),
    )

    // Go back to the original conversation and test Retry without older files (succeeds!).
    await page.goto(origUrl)
    await page
      .getByRole('button', { name: 'Retry without older files' })
      .waitFor({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Retry without older files' }).click()
    await page.getByText(/concise timeline/i).waitFor({ timeout: 30_000 })
    await waitForReply(page)
    console.log('[verify:retry-without-older-files]', JSON.stringify({ succeeded: true }))

    // Test mid-stream dropped connection: check partial text before/after reload, Continue absence, Regenerate.
    await page.goto(`${baseURL}/c/new`)
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await page.waitForTimeout(600)
    const dropPrompt = 'Explain how to prepare for a quarterly planning review.'
    await send(page, dropPrompt)
    const sawPartialLive = await page
      .getByText(/Start by collecting metrics/i)
      .first()
      .waitFor({ timeout: 15_000 })
      .then(() => true)
      .catch(() => false)
    const dropAlert = page.locator('[role="alert"]').last()
    await dropAlert.waitFor({ timeout: 30_000 })
    await page.waitForTimeout(1000)
    const keptDropQuestion = await page.getByText(dropPrompt, { exact: true }).last().isVisible()
    const partialKept = await page
      .getByText(/Start by collecting metrics/i)
      .first()
      .isVisible()
      .catch(() => false)
    const dropContinueCount = await page.getByTestId('continue-generation-button').count()
    const dropRegen = page.getByTestId('regenerate-generation-button').last()
    const dropRegenVisible = await dropRegen.isVisible()
    assertInvariant(sawPartialLive, 'expected streamed partial text before connection drop')
    assertInvariant(keptDropQuestion, 'expected question to stay visible after mid-stream drop')
    assertInvariant(partialKept, 'expected partial text to remain visible above error card')
    assertInvariant(dropRegenVisible, 'expected Regenerate button after mid-stream drop')
    assertInvariant(
      dropContinueCount === 0,
      `expected Continue absent after mid-stream drop, got ${dropContinueCount}`,
    )
    console.log(
      '[verify:mid-stream-drop]',
      JSON.stringify({
        sawPartialLive,
        keptQuestion: keptDropQuestion,
        partialKept,
        alertText: await dropAlert.innerText(),
        regenerateVisible: dropRegenVisible,
        continueCount: dropContinueCount,
      }),
    )
    await page.reload()
    await page.locator('[role="alert"]').last().waitFor({ timeout: 20_000 })
    const partialKeptAfterReload = await page
      .getByText(/Start by collecting metrics/i)
      .first()
      .isVisible()
      .catch(() => false)
    assertInvariant(partialKeptAfterReload, 'expected partial text to remain visible after reload')
    console.log('[verify:mid-stream-drop-reload]', JSON.stringify({ partialKeptAfterReload }))
    await page.getByTestId('regenerate-generation-button').last().click()
    await page
      .getByText(/note any dependencies or blockers/i)
      .first()
      .waitFor({ timeout: 30_000 })
    await waitForReply(page)
    console.log('[verify:mid-stream-drop-regenerate]', JSON.stringify({ succeeded: true }))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export default async function chatting(ctx: GuideContext) {
  const { page, baseURL, mongoURI, shoot, startModel } = ctx
  const defaultSteps = ['main', 'update-notice']
  const standaloneSteps = [
    'send-message',
    'compare-models',
    'mcp-url-preselect',
    'search-results',
    'failed-answers-limit',
    'failed-answers-key',
    'failed-answers-files',
    'plugin-hooks',
  ]
  const allSteps = [...defaultSteps, ...standaloneSteps]
  const requested = process.env.GUIDE_STEPS?.trim()
  const steps = requested ? requested.split(',').map((s) => s.trim()) : defaultSteps
  const unknown = steps.filter((s) => !allSteps.includes(s))
  if (unknown.length > 0) {
    throw new Error(`Unknown GUIDE_STEPS: ${unknown.join(', ')}. Use ${allSteps.join(', ')}.`)
  }
  const standaloneSelected = steps.filter((s) => standaloneSteps.includes(s))
  if (standaloneSelected.length > 0 && steps.length > 1) {
    throw new Error(
      `GUIDE_STEPS step(s) ${standaloneSelected.join(', ')} must be run alone (one step at a time).`,
    )
  }
  if (steps.length === 1 && steps[0] === 'failed-answers-limit') {
    await failedAnswersLimit(ctx)
    return
  }
  if (steps.length === 1 && steps[0] === 'failed-answers-key') {
    await failedAnswersKey(ctx)
    return
  }
  if (steps.length === 1 && steps[0] === 'failed-answers-files') {
    await failedAnswersFiles(ctx)
    return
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
    await popover.getByText('GPT-6 Luna (Everyday)', { exact: true }).first().click()
    await page.waitForTimeout(400)

    await page.getByRole('button', { name: 'Add multi-conversation', exact: true }).click()
    await page.getByText('+ GPT-6 Luna (Everyday)').waitFor({ timeout: 15_000 })
    await page.waitForTimeout(300)

    await picker.click()
    const nextPopover = page.locator(`[id="${await picker.getAttribute('aria-controls')}"]`)
    await nextPopover.getByText('GPT-6.2 Sol (Coding)', { exact: true }).first().click()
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
  if (steps.length === 1 && steps[0] === 'plugin-hooks') {
    await pluginHooks(ctx)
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
  await shoot('conversation-reply')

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
  await shoot('regenerate-answer')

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
  await shoot('branches-edited')

  // --- Chat list, Slack origin and shortcuts -------------------------------
  await page.getByRole('link', { name: 'Morning routine tips conversation' }).hover()
  await page.getByRole('button', { name: 'Conversation menu options' }).first().click()
  await page.getByRole('menu').first().waitFor()
  await page.waitForTimeout(400)
  await snapshot(page, 'chat-menu')
  await shoot('chat-list-menu')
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
  await shoot('slack-origin-chat')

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
  await shoot('stop-response-running')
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
