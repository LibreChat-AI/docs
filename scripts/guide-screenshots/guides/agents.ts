/**
 * Agents and the Agent Builder: the builder panel, avatar, model and parameters, the Tool
 * library, the Web search keys dialog, an MCP server's tools and approval mode, an Action,
 * File search files, the footer actions (share, duplicate, delete), version history, starting
 * a chat with the agent, and the approval prompt when the agent calls a tool.
 *
 * Uses the `chatting` server and model stand-in, the `files` RAG API stand-in, and a
 * `librechat.yaml` with a `travel` MCP server (`fixtures/agents/mcp-travel.mjs`) and tool approval
 * turned on (see the README).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { Locator, Page } from 'playwright'
import sharp from 'sharp'
import { DEMO_USER, mongosh } from '../lib'
import type { ScriptedReply } from '../lib'
import type { GuideContext } from './types'
import { SEED_SCRIPT, blurActive, openSettings } from './account'
import { signUp, waitForReply } from './chatting'
import { simplePdf, startRagStandIn } from './files'

const TRIP_PROMPT = 'Plan a 3-day trip to Lisbon and save it to my trip notes.'
const TOOL_NOTES_PROMPT = 'Check my Lisbon trip weather, saved bookings, and calendar.'
const ASK_SINGLE_PROMPT = 'Deploy the updated pricing page.'
const ASK_MULTI_PROMPT = 'Prepare the next release rollout.'

const REPLIES: ScriptedReply[] = [
  {
    match: /updated pricing page/i,
    title: 'Deploy pricing page',
    toolCall: {
      name: 'ask_user_question',
      args: {
        questions: [
          {
            id: 'environment',
            question: 'Which environment should I deploy to?',
            description: 'Staging uses demo data.\nProduction is live for all customers.',
            options: [
              { label: 'Staging', value: 'staging' },
              { label: 'Preview', value: 'preview' },
              { label: 'Production', value: 'production' },
            ],
          },
        ],
      },
    },
    answers: ['Deploying the updated pricing page now.'],
  },
  {
    match: /next release rollout/i,
    title: 'Release rollout plan',
    toolCall: {
      name: 'ask_user_question',
      args: {
        questions: [
          {
            id: 'notes',
            question: 'What should I include in the release notes?',
            description:
              'List the highlights or paste a short summary.\nPress Shift+Enter for a new line.',
          },
          {
            id: 'region',
            question: 'Which region should roll out first?',
            options: [
              { label: 'Europe', value: 'europe' },
              { label: 'Americas', value: 'americas' },
            ],
          },
          {
            id: 'window',
            question: 'When should I notify the team?',
            options: [
              { label: 'Before rollout', value: 'before' },
              { label: 'After checks pass', value: 'after' },
            ],
          },
        ],
      },
    },
    answers: ['Rollout checklist prepared.'],
  },
  {
    match: /Lisbon trip weather/i,
    title: 'Lisbon trip check',
    toolCalls: [
      { name: 'tool_search', args: { query: 'calendar' } },
      { name: 'list_bookings', args: { city: 'Lisbon' } },
      { name: 'fetch_weather', args: { city: 'Lisbon' } },
    ],
    answers: [
      'I could not pull those details yet:\n\n- **Calendar:** no matching calendar tool was found.\n- **Bookings:** no saved bookings came back for Lisbon.\n- **Weather:** the weather lookup timed out.\n\nTry again in a moment, or tell me which dates you want to plan.',
    ],
  },
  {
    match: /trip to Lisbon/i,
    title: 'Lisbon weekend plan',
    toolCall: {
      name: 'save_itinerary',
      preface: 'Here is a relaxed plan. I will save it to your trip notes.',
      args: {
        destination: 'Lisbon',
        days: 3,
        summary: 'Day 1: Alfama and the castle. Day 2: Belém. Day 3: a day trip to Sintra.',
      },
    },
    answers: [
      'Saved to your trip notes. Here is the plan:\n\n1. **Day 1:** walk through Alfama and watch the sunset from the castle.\n2. **Day 2:** Belém, its tower and a famous custard tart.\n3. **Day 3:** a day trip to the palaces of Sintra.\n\nWant hotel ideas next?',
    ],
  },
]

const INSTRUCTIONS = `You are a friendly travel planner.
Ask how many days the trip lasts and what the traveler enjoys, then suggest a day-by-day plan.
Keep each day short and practical.`

/** A small drawn avatar, so the guide ships no third-party image. */
const AVATAR_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256">
<rect width="256" height="256" fill="#2f7d6d"/>
<circle cx="128" cy="128" r="72" fill="#e9f5f1"/>
<path d="M128 56 a72 72 0 0 1 0 144 M128 56 a36 72 0 0 0 0 144 M128 56 a36 72 0 0 1 0 144 M56 128 h144 M66 92 h124 M66 164 h124" stroke="#2f7d6d" stroke-width="6" fill="none"/>
</svg>`

const ACTION_SCHEMA = JSON.stringify(
  {
    openapi: '3.1.0',
    info: { title: 'Weather', version: '1.0.0', description: 'Daily weather forecasts' },
    servers: [{ url: 'https://weather.example.com' }],
    paths: {
      '/forecast': {
        get: {
          operationId: 'getForecast',
          summary: 'Get the forecast for a city',
          parameters: [
            { name: 'city', in: 'query', required: true, schema: { type: 'string' } },
            { name: 'days', in: 'query', required: false, schema: { type: 'integer' } },
          ],
          responses: { '200': { description: 'The forecast' } },
        },
      },
    },
  },
  null,
  2,
)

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
  writeFileSync(resolve(DIAGNOSTICS, `agents-${name}.yml`), tree)
  await page.screenshot({ path: resolve(DIAGNOSTICS, `agents-${name}.png`) })
}

async function settle(page: Page, ms = 500): Promise<void> {
  await page.mouse.move(1, 1)
  await page.waitForTimeout(ms)
}

const builder = (page: Page): Locator =>
  page.getByRole('form', { name: 'Agent configuration form' })

/** Scrolls the builder panel so `target` is in view, then lets it settle. */
async function reveal(page: Page, target: Locator): Promise<void> {
  await target.scrollIntoViewIfNeeded()
  await settle(page, 400)
}

async function closeDialogs(page: Page): Promise<void> {
  for (let i = 0; i < 3 && (await page.getByRole('dialog').count()) > 0; i++) {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
  }
}

async function apiToken(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    return ((await res.json()) as { token: string }).token
  })
}

/** Lets the USER role share agents with people and with everyone, as an admin would. */
async function allowAgentSharing(page: Page): Promise<void> {
  const token = await apiToken(page)
  const updates: [string, object][] = [
    ['people-picker', { VIEW_USERS: true, VIEW_GROUPS: true }],
    ['agents', { SHARE: true, SHARE_PUBLIC: true }],
  ]
  const failed: string[] = []
  for (const [path, body] of updates) {
    const status = await page.evaluate(
      async ({ token, path, body }) =>
        (
          await fetch(`/api/roles/USER/${path}`, {
            method: 'PUT',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          })
        ).status,
      { token, path, body },
    )
    if (status >= 300) failed.push(`${path} ${status}`)
  }
  if (failed.length) throw new Error(`updating role permissions failed: ${failed.join(', ')}`)
}

async function openToolLibrary(page: Page): Promise<Locator> {
  await builder(page).getByRole('button', { name: 'Add tools' }).click()
  const library = page.getByRole('dialog', { name: 'Tool library' })
  await library.waitFor()
  await page.waitForTimeout(800)
  return library
}

async function toolRatingDoubt({ page, baseURL, mongoURI, shoot }: GuideContext): Promise<void> {
  const token = await apiToken(page)
  const agentId = await page.evaluate(async (authToken) => {
    const res = await fetch('/api/agents', {
      method: 'POST',
      credentials: 'include',
      headers: {
        Authorization: `Bearer ${authToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Build Helper',
        description: 'Inspects recent CI runs and build logs',
        provider: 'openAI',
        model: 'gpt-4o',
        instructions: 'Check recent builds and explain test failures.',
      }),
    })
    if (!res.ok) {
      throw new Error(`Creating Build Helper agent failed: ${res.status}`)
    }
    const data = (await res.json()) as { id: string }
    return data.id
  }, token)
  const seeded = mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'tool-rating-doubt',
    AGENT_ID: agentId,
    AGENT_NAME: 'Build Helper',
  })
  const conversationId = /RATED_CONVERSATION=(\S+)/.exec(seeded)?.[1]
  if (!conversationId) {
    throw new Error(`Expected RATED_CONVERSATION in seed output, got: ${seeded}`)
  }
  await page.goto(`${baseURL}/c/${conversationId}`)
  const doubt = page.getByText('1 to look at', { exact: true })
  await doubt.waitFor({ timeout: 30_000 })
  await doubt.click()
  const note = page.getByTestId('doubt-note')
  await note.waitFor({ timeout: 15_000 })
  await note.getByRole('button', { name: 'Look again' }).waitFor()
  await note.getByRole('button', { name: "It's fine" }).waitFor()
  await blurActive(page)
  await settle(page, 600)
  await snapshot(page, 'tool-rating-doubt')
  await shoot('tool-rating-doubt')
}

async function toolCallNoResult({ page, baseURL, shoot }: GuideContext): Promise<void> {
  const token = await apiToken(page)
  const agentId = await page.evaluate(async (authToken) => {
    const res = await fetch('/api/agents', {
      method: 'POST',
      credentials: 'include',
      headers: {
        Authorization: `Bearer ${authToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Trip Planner',
        description: 'Checks weather, bookings, and calendars for upcoming trips',
        provider: 'openAI',
        model: 'gpt-4o',
        instructions: 'Check the trip tools and summarize what came back.',
        tools: ['list_bookings_mcp_notes', 'fetch_weather_mcp_notes', 'archive_notes_mcp_notes'],
        tool_options: {
          archive_notes_mcp_notes: { defer_loading: true },
        },
      }),
    })
    if (!res.ok) {
      throw new Error(`Creating Trip Planner agent failed: ${res.status} ${await res.text()}`)
    }
    const data = (await res.json()) as { id: string }
    return data.id
  }, token)

  await page.goto(`${baseURL}/c/new?agent_id=${agentId}`)
  const input = page.getByTestId('text-input')
  await input.waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1000)
  await input.fill(TOOL_NOTES_PROMPT)
  await input.press('Enter')

  await page.getByText('I could not pull those details yet').waitFor({ timeout: 60_000 })
  await waitForReply(page)
  await page.waitForTimeout(800)

  // Expand the tool call group if it collapsed so the header and all three notes show.
  const emptyCount = page.getByText('2 empty').first()
  await emptyCount.waitFor({ timeout: 15_000 })
  if (!(await page.getByText('nothing found').first().isVisible())) {
    await emptyCount.click()
  }
  await page.getByText('nothing found').first().waitFor({ timeout: 15_000 })
  await page.getByText('empty result').first().waitFor({ timeout: 15_000 })
  await page.getByText('timed out').first().waitFor({ timeout: 15_000 })
  await blurActive(page)
  await settle(page, 600)
  await snapshot(page, 'tool-call-no-result')
  await shoot('tool-call-no-result')
}

async function askUserQuestions({ page, baseURL, shoot }: GuideContext): Promise<void> {
  const token = await apiToken(page)
  const agentId = await page.evaluate(async (authToken) => {
    const res = await fetch('/api/agents', {
      method: 'POST',
      credentials: 'include',
      headers: {
        Authorization: `Bearer ${authToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Release Assistant',
        description: 'Asks clarifying questions before running a release',
        provider: 'openAI',
        model: 'gpt-4o',
        instructions: 'Ask the user for details before deploying.',
        tools: ['ask_user_question'],
      }),
    })
    if (!res.ok) {
      throw new Error(`Creating Release Assistant failed: ${res.status} ${await res.text()}`)
    }
    return ((await res.json()) as { id: string }).id
  }, token)

  // Single question with several choices (and line breaks in the description).
  await page.goto(`${baseURL}/c/new?endpoint=agents&agent_id=${encodeURIComponent(agentId)}`)
  const input = page.getByTestId('text-input')
  await input.waitFor({ timeout: 30_000 })
  await input.fill(ASK_SINGLE_PROMPT)
  await input.press('Enter')
  await page.getByText('Which environment should I deploy to?').waitFor({ timeout: 30_000 })
  await page.getByRole('button', { name: /Staging/ }).waitFor({ timeout: 15_000 })
  await blurActive(page)
  await settle(page, 600)
  await snapshot(page, 'ask-user-single')
  await shoot('ask-user-single')

  // Multiple questions with navigation and the two-line text box.
  await page.goto(`${baseURL}/c/new?endpoint=agents&agent_id=${encodeURIComponent(agentId)}`)
  await input.waitFor({ timeout: 30_000 })
  await input.fill(ASK_MULTI_PROMPT)
  await input.press('Enter')
  await page.getByText('What should I include in the release notes?').waitFor({ timeout: 30_000 })
  const answerBox = page.getByRole('textbox', {
    name: /^What should I include in the release notes\?/,
  })
  await answerBox.waitFor({ timeout: 15_000 })
  await answerBox.click()
  await page.keyboard.type('Add dark mode toggle for reports')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('Fix CSV export column headers')
  await blurActive(page)
  await settle(page, 600)
  await snapshot(page, 'ask-user-multi')
  await shoot('ask-user-multi')
}

async function agentSecrets({ page, baseURL, mongoURI, shoot }: GuideContext): Promise<void> {
  const outputDir = 'public/images/features/agent_secrets'
  const token = await apiToken(page)
  const agentId = await page.evaluate(async (authToken) => {
    const res = await fetch('/api/agents', {
      method: 'POST',
      credentials: 'include',
      headers: {
        Authorization: `Bearer ${authToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Release Helper',
        description: 'Checks package registries and gathers release notes',
        provider: 'openAI',
        model: 'gpt-4o',
        instructions: 'Check package status and search release docs when asked.',
        tools: ['execute_code', 'tavily_search_results_json', 'sys__all__sys_mcp_city_weather'],
      }),
    })
    if (!res.ok) {
      throw new Error(`Creating Release Helper failed: ${res.status} ${await res.text()}`)
    }
    return ((await res.json()) as { id: string }).id
  }, token)

  // Save a second secret for Tavily Search through the API so the Secrets page shows two secrets.
  await page.evaluate(
    async ({ authToken, id }) => {
      const res = await fetch(`/api/agents/${encodeURIComponent(id)}/secrets`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          Authorization: `Bearer ${authToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: 'TAVILY_API_KEY',
          value: 'demo-value-not-real-tavily',
          hosts: [],
          uses: {
            coding: false,
            fields: [{ tool: 'tavily_search_results_json', field: 'TAVILY_API_KEY' }],
          },
        }),
      })
      if (!res.ok) {
        throw new Error(`Creating TAVILY_API_KEY failed: ${res.status} ${await res.text()}`)
      }
    },
    { authToken: token, id: agentId },
  )

  // Open the agent on its full workspace page and navigate into Secrets.
  await page.evaluate(() =>
    localStorage.setItem('sidebarPresentation', JSON.stringify('workspace')),
  )
  await page.goto(`${baseURL}/workspace/agents?agent=${encodeURIComponent(agentId)}`)
  const secretsBtn = page.getByRole('button', { name: /^Secrets/ })
  await secretsBtn.waitFor({ timeout: 30_000 })
  await secretsBtn.scrollIntoViewIfNeeded()
  await secretsBtn.click()
  await page.getByRole('heading', { name: 'Secrets', exact: true }).waitFor({ timeout: 20_000 })
  await page.getByText('TAVILY_API_KEY').first().waitFor({ timeout: 15_000 })

  // Shoot the Add secret dialog filled with demo data before saving REGISTRY_TOKEN.
  // Use a taller viewport so the dialog renders without internal clipping.
  await page.setViewportSize({ width: 1280, height: 1100 })
  await page.getByRole('button', { name: 'Add secret', exact: true }).click()
  const addDialog = page.locator('[role="dialog"][data-state="open"]').last()
  await addDialog.waitFor()
  await addDialog.getByLabel('Name').fill('REGISTRY_TOKEN')
  await addDialog.getByLabel('Value').fill('demo-value-not-real')
  const hostInput = addDialog.getByPlaceholder('api.example.com')
  await hostInput.fill('registry.example.com')
  await hostInput.press('Enter')
  await addDialog.getByText('registry.example.com', { exact: true }).first().waitFor()
  await addDialog
    .getByLabel('Note (optional)')
    .fill('Read-only token for packages in registry.example.com.')
  await blurActive(page)
  await settle(page, 500)
  await snapshot(page, 'add-secret-dialog')
  await shoot('add-secret-dialog', { clip: addDialog, padding: 0, outputDir })

  // Save REGISTRY_TOKEN, expand it to show Who may use it alongside TAVILY_API_KEY, and shoot.
  await addDialog.getByRole('button', { name: 'Save', exact: true }).click()
  await addDialog.waitFor({ state: 'hidden', timeout: 15_000 })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.getByText('REGISTRY_TOKEN').first().waitFor({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Who may use REGISTRY_TOKEN' }).click()
  await page.getByRole('heading', { name: 'Who may use it', exact: true }).waitFor()
  await page.getByText('City Weather').first().waitFor({ timeout: 10_000 })
  await page.getByText('Tavily Search').first().waitFor({ timeout: 10_000 })
  // Wait for the save toast to clear before capturing.
  await page.waitForTimeout(5000)
  await blurActive(page)
  await settle(page, 600)
  await snapshot(page, 'secrets-page')
  await shoot('secrets-page', { outputDir })

  // Reset workspace presentation back to default panel mode for chat shots.
  await page.evaluate(() => localStorage.removeItem('sidebarPresentation'))

  // Hand Release Helper to Sam Rivera and seed one attached-workspace command output so the chat
  // shows the real Your own value is needed card from GET /api/agents/secrets/mine/:id.
  const seeded = mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'own-secret-needed',
    AGENT_ID: agentId,
    AGENT_NAME: 'Release Helper',
  })
  const conversationId = /OWN_SECRET_CONVERSATION=(\S+)/.exec(seeded)?.[1]
  if (!conversationId) {
    throw new Error(`Expected OWN_SECRET_CONVERSATION in seed output, got: ${seeded}`)
  }
  await page.goto(`${baseURL}/c/${conversationId}`)
  const neededCard = page.getByRole('group', { name: 'Your own value is needed' })
  await neededCard.waitFor({ timeout: 30_000 })
  await neededCard.getByRole('button', { name: 'Add my value', exact: true }).waitFor()
  await blurActive(page)
  await settle(page, 600)
  await snapshot(page, 'own-value-needed')
  await shoot('own-value-needed', { outputDir })

  // Save Alex Demo's own value through the real dialog, then open Settings > Data controls >
  // Code execution > My values for agents and shoot the list dialog.
  await neededCard.getByRole('button', { name: 'Add my value', exact: true }).click()
  const ownDialog = page.locator('[role="dialog"][data-state="open"]').last()
  await ownDialog.waitFor()
  await ownDialog.locator('input').first().fill('demo-value-not-real')
  await ownDialog.getByRole('button', { name: 'Save', exact: true }).click()
  await ownDialog.waitFor({ state: 'hidden', timeout: 15_000 })
  await page.waitForTimeout(5000)

  await openSettings(page, 'Data controls')
  const manageOwn = page.getByRole('button', { name: 'My values for agents', exact: true })
  await manageOwn.waitFor({ timeout: 15_000 })
  await manageOwn.click()
  const ownListDialog = page.locator('[role="dialog"][data-state="open"]').last()
  await ownListDialog.getByText('REGISTRY_TOKEN').waitFor({ timeout: 15_000 })
  await blurActive(page)
  await settle(page, 600)
  await snapshot(page, 'my-values-settings')
  await shoot('my-values-settings', { clip: ownListDialog, padding: 0, outputDir })
}

async function agentChatStart({ page, shoot }: GuideContext): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'guide-agents-start-'))
  const avatar = join(dir, 'trip-planner.png')
  await sharp(Buffer.from(AVATAR_SVG)).png().toFile(avatar)
  try {
    await page.getByRole('button', { name: 'Agent Builder' }).click()
    const form = builder(page)
    await form.getByRole('textbox', { name: 'Agent name' }).waitFor()
    await form.getByRole('button', { name: 'Upload agent avatar image' }).click()
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('menuitem', { name: 'Upload an image' }).click(),
    ])
    await chooser.setFiles(avatar)
    await page.waitForTimeout(1200)
    await closeDialogs(page)
    await form.getByRole('textbox', { name: 'Agent name' }).fill('Trip Planner')
    await form.getByRole('textbox', { name: 'Agent description' }).fill('Plans trips day by day')
    await form.getByRole('textbox', { name: 'Instructions' }).fill(INSTRUCTIONS)
    await form.getByRole('button', { name: /^Model/ }).click()
    await form.getByRole('button', { name: 'Back to builder' }).waitFor()
    await form.getByRole('button', { name: /^Model/ }).click()
    await page
      .getByRole('treeitem', { name: /^OpenAI/ })
      .first()
      .hover()
    await page.waitForTimeout(500)
    await page
      .getByRole('option', { name: /^gpt-4o( |$)/ })
      .first()
      .click()
    await page.waitForTimeout(600)
    await form.getByRole('button', { name: 'Back to builder' }).click()
    await page.waitForTimeout(500)
    const starter = form.getByRole('textbox', { name: 'Conversation starters' })
    await starter.fill(TRIP_PROMPT)
    await starter.press('Enter')
    await page.waitForTimeout(400)
    await form.getByRole('button', { name: 'Create', exact: true }).click()
    await page.getByRole('button', { name: 'Select agent' }).waitFor({ timeout: 30_000 })
    await page.getByRole('button', { name: 'Select agent' }).click()
    await page.waitForTimeout(1000)
    const chats = page.getByRole('button', { name: 'Chats', exact: true }).first()
    if ((await chats.getAttribute('aria-pressed')) !== 'true') {
      await chats.click()
      await page.waitForTimeout(800)
    }
    await page.getByText(TRIP_PROMPT).first().waitFor({ timeout: 15_000 })
    await blurActive(page)
    await settle(page, 600)
    await snapshot(page, 'agent-chat-start')
    await shoot('agent-chat-start')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export default async function agents(ctx: GuideContext) {
  const { page, baseURL, mongoURI, shoot, startModel } = ctx
  const defaultSteps = ['builder', 'tool-rating']
  const allSteps = [...defaultSteps, 'tool-notes', 'agent-chat', 'ask-user', 'agent-secrets']
  const requested = process.env.GUIDE_STEPS?.trim()
  const steps = requested ? requested.split(',').map((s) => s.trim()) : defaultSteps
  const unknown = steps.filter((s) => !allSteps.includes(s))
  if (unknown.length > 0) {
    throw new Error(`Unknown GUIDE_STEPS: ${unknown.join(', ')}. Use ${allSteps.join(', ')}.`)
  }
  if (steps.length === 1 && steps[0] === 'ask-user') {
    await startModel(REPLIES)
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await signUp(page, baseURL)
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })
    await page.reload()
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await askUserQuestions(ctx)
    return
  }
  if (steps.length === 1 && steps[0] === 'agent-secrets') {
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await signUp(page, baseURL)
    mongosh(mongoURI, SEED_SCRIPT, {
      GUIDE_EMAIL: DEMO_USER.email,
      ACTION: 'seed',
      ROLE: 'USER',
      SHARE_PERMS: '1',
    })
    await page.reload()
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await agentSecrets(ctx)
    return
  }
  if (steps.length === 1 && steps[0] === 'tool-rating') {
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await signUp(page, baseURL)
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })
    await page.reload()
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await toolRatingDoubt(ctx)
    return
  }
  if (steps.length === 1 && steps[0] === 'tool-notes') {
    await startModel(REPLIES)
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await signUp(page, baseURL)
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })
    await page.reload()
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await toolCallNoResult(ctx)
    return
  }
  if (steps.length === 1 && steps[0] === 'agent-chat') {
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await signUp(page, baseURL)
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })
    await page.reload()
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await agentChatStart(ctx)
    return
  }
  await startModel(REPLIES)
  const rag = await startRagStandIn(Number(process.env.GUIDE_RAG_PORT?.trim() || '4011'))
  const dir = mkdtempSync(join(tmpdir(), 'guide-agents-'))
  const avatar = join(dir, 'trip-planner.png')
  await sharp(Buffer.from(AVATAR_SVG)).png().toFile(avatar)
  const guidebook = join(dir, 'lisbon-guide.pdf')
  writeFileSync(
    guidebook,
    simplePdf([
      'Lisbon City Guide',
      'Alfama is the oldest district, best explored on foot.',
      'Tram 28 climbs to the castle viewpoints.',
      'Belem has the tower and the monastery.',
      'Sintra is a short train ride away.',
    ]),
  )

  try {
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await signUp(page, baseURL)
    // The first account on a server is an admin: let regular users share agents, then make the
    // account a regular user, as most readers are.
    await allowAgentSharing(page)
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })
    await page.reload()
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await page.waitForTimeout(1500)

    // --- An empty builder ------------------------------------------------------
    await page.getByRole('button', { name: 'Agent Builder' }).click()
    const form = builder(page)
    await form.getByRole('textbox', { name: 'Agent name' }).waitFor()
    await settle(page, 800)
    await snapshot(page, 'builder-new')
    await shoot('builder-new')

    // --- Profile: avatar, name, description, instructions ---------------------------
    await form.getByRole('button', { name: 'Upload agent avatar image' }).click()
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('menuitem', { name: 'Upload an image' }).click(),
    ])
    await chooser.setFiles(avatar)
    await page.waitForTimeout(1500)
    await closeDialogs(page)
    await form.getByRole('textbox', { name: 'Agent name' }).fill('Trip Planner')
    await form.getByRole('textbox', { name: 'Agent description' }).fill('Plans trips day by day')
    await form.getByRole('textbox', { name: 'Instructions' }).fill(INSTRUCTIONS)

    // --- Model and parameters ------------------------------------------------------
    await form.getByRole('button', { name: /^Model/ }).click()
    await form.getByRole('button', { name: 'Back to builder' }).waitFor()
    await form.getByRole('button', { name: /^Model/ }).click()
    await page
      .getByRole('treeitem', { name: /^OpenAI/ })
      .first()
      .hover()
    await page.waitForTimeout(600)
    await snapshot(page, 'model-picker')
    await page
      .getByRole('option', { name: /^gpt-4o( |$)/ })
      .first()
      .click()
    await page.waitForTimeout(1200)
    await blurActive(page)
    await settle(page, 400)
    await snapshot(page, 'model-parameters')
    await shoot('model-parameters')
    await form.getByRole('button', { name: 'Back to builder' }).click()
    await page.waitForTimeout(800)

    // --- Conversation starter -------------------------------------------------------
    const starter = form.getByRole('textbox', { name: 'Conversation starters' })
    await starter.fill(TRIP_PROMPT)
    await starter.press('Enter')
    await page.waitForTimeout(400)

    // Back to the top of the panel, which scrolled down to the starter.
    await page.evaluate(() => {
      for (const el of document.querySelectorAll('form[aria-label="Agent configuration form"] *')) {
        if (el.scrollTop > 0) el.scrollTop = 0
      }
    })
    await blurActive(page)
    await settle(page, 600)
    await snapshot(page, 'builder-filled')
    await shoot('builder-filled')

    // --- Tool library -----------------------------------------------------------------
    // Web search without a key opens its card with a button for the keys.
    let library = await openToolLibrary(page)
    await library.getByRole('button', { name: /^Web search Native/ }).click()
    await page.getByRole('button', { name: 'Add web search API keys' }).click()
    const keys = page
      .getByRole('dialog')
      .filter({ has: page.getByRole('button', { name: 'Save' }) })
      .last()
    await keys.waitFor()
    await page.waitForTimeout(600)
    await blurActive(page)
    await settle(page, 400)
    await snapshot(page, 'web-search-keys')
    await shoot('web-search-keys', { clip: keys, padding: 24 })
    await closeDialogs(page)

    library = await openToolLibrary(page)
    await library.getByRole('button', { name: /^File search Native/ }).click()
    await page.waitForTimeout(600)
    await library.getByRole('button', { name: /^Travel Tools/ }).click()
    await page.waitForTimeout(600)
    await settle(page, 300)
    await snapshot(page, 'tool-library')
    await shoot('tool-library')
    await closeDialogs(page)

    // --- Create ------------------------------------------------------------------------------
    await form.getByRole('button', { name: 'Create', exact: true }).click()
    await page.getByRole('button', { name: 'Select agent' }).waitFor({ timeout: 30_000 })
    await page.waitForTimeout(2500)

    // --- An Action (needs a saved agent) -------------------------------------------------------
    library = await openToolLibrary(page)
    await library.getByRole('button', { name: 'Create new…' }).click()
    await page.getByRole('menuitem', { name: 'Actions' }).click()
    const action = page.getByRole('dialog').last()
    await action.getByText('Authentication', { exact: true }).waitFor()
    await action.getByRole('textbox').last().fill(ACTION_SCHEMA)
    await action.getByText('getForecast').waitFor()
    await action
      .getByRole('textbox')
      .last()
      .evaluate((el) => (el.scrollTop = 0))
    await blurActive(page)
    await settle(page, 400)
    await snapshot(page, 'action-editor')
    await shoot('action-editor', { clip: action, padding: 24 })
    await closeDialogs(page)

    // --- Tools on the agent: File search files and an MCP server's tools ---------------------------
    const tools = form.getByRole('region', { name: 'Tools' })
    await reveal(page, tools)
    await tools
      .getByRole('listitem')
      .filter({ hasText: 'File search' })
      .getByRole('button', { name: 'Configure' })
      .click()
    const fileSearch = page.getByRole('dialog', { name: 'File search' })
    const [upload] = await Promise.all([
      page.waitForEvent('filechooser'),
      fileSearch.getByRole('button', { name: /^Upload for file search/ }).click(),
    ])
    await upload.setFiles(guidebook)
    await fileSearch.getByText('lisbon-guide.pdf').first().waitFor({ timeout: 30_000 })
    await page.waitForTimeout(2500)
    await blurActive(page)
    await settle(page, 400)
    await snapshot(page, 'file-search')
    await shoot('file-search', { clip: fileSearch, padding: 24 })
    await closeDialogs(page)

    await tools
      .getByRole('listitem')
      .filter({ hasText: 'Travel Tools' })
      .getByRole('button', { name: 'Configure' })
      .click()
    const server = page.getByRole('dialog', { name: 'Travel Tools' })
    await server.waitFor()
    await server.getByRole('button', { name: /^Approval mode for all listed tools/ }).click()
    const modes = page.getByRole('menu', { name: /^Approval mode for all listed tools/ })
    await modes.waitFor()
    await page.waitForTimeout(500)
    await snapshot(page, 'mcp-tools')
    await shoot('mcp-tools', { clip: [server, modes], padding: 24 })
    await modes.getByRole('menuitemcheckbox', { name: 'Always ask' }).click()
    await page.waitForTimeout(500)
    await closeDialogs(page)

    // --- Save, and the footer -------------------------------------------------------------------------
    await form.getByRole('button', { name: 'Save', exact: true }).click()
    await page.waitForTimeout(2500)
    const footer = form.getByRole('group', { name: 'Agent actions' })
    await reveal(page, footer)
    await settle(page, 600)
    await snapshot(page, 'builder-saved')
    await shoot('builder-saved')

    // --- Version history ----------------------------------------------------------------------------
    await form.getByRole('button', { name: 'Version' }).click()
    await page.getByRole('list', { name: 'Version history' }).waitFor()
    await settle(page, 600)
    await snapshot(page, 'version-history')
    await shoot('version-history')
    await page.getByRole('button', { name: 'Back to builder' }).click()
    await page.waitForTimeout(800)

    // --- Share -------------------------------------------------------------------------------------
    await page.getByRole('button', { name: /^Share Trip Planner/ }).click()
    const share = page.getByRole('dialog', { name: 'Share Trip Planner' })
    await share.waitFor()
    await share.getByRole('switch').first().click()
    await page.waitForTimeout(600)
    await blurActive(page)
    await settle(page, 400)
    await snapshot(page, 'share')
    await shoot('share-agent', { clip: share, padding: 24 })
    await closeDialogs(page)

    // --- Duplicate, then delete the copy --------------------------------------------------------------
    await page.getByRole('button', { name: 'Duplicate agent' }).click()
    await page.getByText('Agent duplicated successfully').first().waitFor()
    await page.waitForTimeout(2500)
    const picker = page.getByRole('combobox', { name: 'Agent', exact: true })
    await reveal(page, picker)
    await picker.click()
    const list = page.getByRole('listbox').last()
    await list.getByRole('option', { name: /^Trip Planner \(/ }).waitFor()
    await page.waitForTimeout(600)
    await snapshot(page, 'agent-list')
    await shoot('agent-list', { clip: [picker, list], padding: 24 })
    await list.getByRole('option', { name: /^Trip Planner \(/ }).click()
    await page.waitForTimeout(2000)
    await page.getByRole('button', { name: 'Delete agent' }).click()
    const remove = page.getByRole('dialog', { name: 'Delete agent' })
    await remove.waitFor()
    await page.waitForTimeout(500)
    await snapshot(page, 'delete')
    await shoot('delete-agent', { clip: remove, padding: 24 })
    await remove.getByRole('button', { name: 'Delete', exact: true }).click()
    await page.waitForTimeout(2500)

    // --- Start a chat with the agent ------------------------------------------------------------------
    await page.goto(`${baseURL}/c/new`)
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await page.waitForTimeout(1500)
    const chats = page.getByRole('button', { name: 'Chats', exact: true }).first()
    if ((await chats.getAttribute('aria-pressed')) !== 'true') {
      await chats.click()
      await page.waitForTimeout(800)
    }
    await page.getByTestId('model-selector-button').click()
    await page
      .getByRole('treeitem', { name: /^My agents/ })
      .first()
      .hover()
    const mine = page.getByRole('dialog', { name: /^My agents/ })
    await mine.getByRole('option', { name: /^Trip Planner/ }).waitFor()
    await page.waitForTimeout(600)
    const pickerMenu = page
      .getByRole('combobox', { name: 'Search models...' })
      .locator('xpath=ancestor::*[@role="dialog"][1]')
    await snapshot(page, 'picker')
    await shoot('picker-agent', {
      clip: [page.getByTestId('model-selector-button'), pickerMenu, mine],
      padding: 24,
    })
    await mine.getByRole('option', { name: /^Trip Planner/ }).click()
    await page.waitForTimeout(2000)
    await settle(page, 600)
    await snapshot(page, 'agent-chat-start')
    await shoot('agent-chat-start')

    // --- Approve a tool call ------------------------------------------------------------------------------
    await page.getByText(TRIP_PROMPT).first().click()
    await page.getByTestId('tool-approval').first().waitFor({ timeout: 60_000 })
    await page.getByRole('button', { name: 'Always allow' }).click()
    await page.waitForTimeout(800)
    await blurActive(page)
    await settle(page, 600)
    await snapshot(page, 'tool-approval')
    await shoot('tool-approval')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByText('Saved to your trip notes').waitFor({ timeout: 60_000 })
    await waitForReply(page)
    await settle(page, 600)
    await snapshot(page, 'tool-approved')
    await shoot('tool-approved')

    if (steps.includes('tool-rating')) {
      await toolRatingDoubt(ctx)
    }
    if (steps.includes('tool-notes')) {
      await toolCallNoResult(ctx)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
    await new Promise<void>((done) => rag.close(() => done()))
  }
}
