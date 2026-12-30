/**
 * Marketplace: the empty page, browsing, filters, a listing, installing, updating and
 * uninstalling, reporting, publishing, the author's own listings, and the moderator's
 * Review queue. `agentMarketplace` shoots the page LibreChat shows while
 * `marketplace.enabled` is off, and `agentCategories` that page with the categories changed by
 * `fixtures/agent-categories/librechat.yaml`.
 *
 * Needs `marketplace.enabled: true` and `interface.marketplace` with `use` and `publish`
 * in librechat.yaml (see the README). Sends no messages, so it needs no model stand-in.
 */
import type { Locator, Page } from 'playwright'
import { DEMO_USER, mongosh } from '../lib'
import type { GuideContext } from './types'
import { SEED_SCRIPT, blurActive } from './account'
import { signUp } from './chatting'

/** Other people on the demo server: Sam writes most listings, Morgan moderates. */
const SAM = { name: 'Sam Rivera', username: 'samrivera', email: 'sam@example.com' }
const MORGAN = { name: 'Morgan Lee', username: 'morganlee', email: 'morgan@example.com' }

const MARKETPLACE = '/workspace/marketplace'
const REVIEW = `${MARKETPLACE}/review`

type Kind = 'prompt' | 'skill' | 'agent'

interface Card {
  name: string
  summary: string
  category: string
  tags?: string[]
}

interface DemoAgent {
  card: Card
  instructions: string
  conversation_starters?: string[]
  /** The agent's own category, which the Agent Marketplace groups by. Default: `general`. */
  category?: string
}

const SOURCE_TYPE: Record<Kind, string> = {
  prompt: 'promptGroup',
  skill: 'skill',
  agent: 'agent',
}

const PROMPTS: { card: Card; text: string }[] = [
  {
    card: {
      name: 'Explain like I am new',
      summary: 'Plain-language overview of any topic',
      category: 'Learning',
      tags: ['learning'],
    },
    text: 'Explain {{topic}} to someone who has never heard of it. Use one everyday example.',
  },
  {
    card: {
      name: 'Summarize meeting notes',
      summary: 'Turns raw meeting notes into decisions and action items',
      category: 'Writing',
      tags: ['meetings', 'summary'],
    },
    text: 'Summarize these notes in {{length:3 bullets|5 bullets}}, then list action items with owners.\n\nNotes: {{notes}}',
  },
]

const SKILLS: { card: Card; body: string }[] = [
  {
    card: {
      name: 'brand-guidelines',
      summary: 'Use when writing public copy that must follow the company voice.',
      category: 'Writing',
      tags: ['copywriting'],
    },
    body: 'Write in a concise, practical tone.\nPrefer active voice.\nSay "workspace", never "project space".',
  },
  {
    card: {
      name: 'sql-review',
      summary: 'Use when reviewing analytical SQL for correctness and readability.',
      category: 'Data',
      tags: ['sql'],
    },
    body: 'Check join keys, date filters and explicit column names before suggesting rewrites.',
  },
]

const SUPPORT_AGENT: DemoAgent = {
  card: {
    name: 'Support Reply Coach',
    summary: 'Drafts friendly, on-brand answers to customer questions',
    category: 'Support',
    tags: ['support', 'email'],
  },
  instructions:
    'Draft a reply to the customer message. Follow the brand-guidelines skill. Keep it under 120 words and end with one clear next step.',
  conversation_starters: ['Reply to a late delivery complaint', 'Explain how refunds work'],
}

const TRIP_AGENT: DemoAgent = {
  card: {
    name: 'Trip Planner',
    summary: 'Plans short trips with a day-by-day itinerary',
    category: 'Travel',
    tags: ['travel'],
  },
  instructions:
    'Ask for the city, dates and budget, then plan each day with a morning, afternoon and evening.',
}

const SHARED_AGENT: DemoAgent = {
  card: {
    name: 'Spanish Practice Partner',
    summary: 'Chats in simple Spanish and corrects gently',
    category: 'general',
  },
  instructions: 'Hold a short conversation in simple Spanish and correct mistakes kindly.',
}

/** The prompt Alex publishes through the dialog. */
const RELEASE_PROMPT: { card: Card; text: string } = {
  card: {
    name: 'Write a release note',
    summary: 'Short, user-facing note for a product change',
    category: 'Writing',
  },
  text: 'Write a short release note for this change: {{change}}\n\nLead with what the reader can do now.',
}

/** Alex's skills: one still waiting for a moderator, one sent back with a reason. */
const WAITING_SKILL = {
  card: {
    name: 'weekly-status',
    summary: 'Use when turning scattered updates into a weekly status report.',
    category: 'Writing',
  },
  body: 'Group updates into Done, Next and Blocked. Keep each line short.',
}
const REJECTED_SKILL = {
  card: {
    name: 'spreadsheet-cleanup',
    summary: 'Use when cleaning up a messy spreadsheet before analysis.',
    category: 'Data',
  },
  body: 'Remove empty rows, fix date formats and name every column.',
}
const REJECTION =
  'Please say which spreadsheet apps this works with, then submit it again. The rest looks good.'

/** Alex's skill that is approved after their role lost the right to share with all users. */
const UNSHARED_SKILL = {
  card: {
    name: 'meeting-minutes',
    summary: 'Use when turning meeting notes into short minutes.',
    category: 'Writing',
  },
  body: 'List who attended, what was decided and who does what next.',
}

/** Sam's submission, waiting in the Review queue. */
const SUBMITTED_SKILL = {
  card: {
    name: 'release-checklist',
    summary: 'Use when preparing a product release, from freeze to announcement.',
    category: 'Product',
    tags: ['release'],
  },
  body: 'Confirm the freeze date.\nRun the smoke tests.\nDraft the announcement.\nTell support what changed.',
}

type Api = <T = unknown>(method: string, path: string, body?: unknown) => Promise<T>

/** Calls LibreChat's API from the page as another account, leaving the page's session alone. */
async function call(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
  token?: string,
): Promise<unknown> {
  const { status, text } = await page.evaluate(
    async (request) => {
      const res = await fetch(request.path, {
        method: request.method,
        credentials: 'omit',
        headers: {
          'Content-Type': 'application/json',
          ...(request.token && { Authorization: `Bearer ${request.token}` }),
        },
        body: request.body === undefined ? undefined : JSON.stringify(request.body),
      })
      return { status: res.status, text: await res.text() }
    },
    { method, path, body, token },
  )
  if (status >= 300) {
    throw new Error(`${method} ${path} failed: ${status} ${text.slice(0, 300)}`)
  }
  return text ? JSON.parse(text) : {}
}

async function register(page: Page, person: typeof SAM): Promise<void> {
  await call(page, 'POST', '/api/auth/register', {
    ...person,
    password: DEMO_USER.password,
    confirm_password: DEMO_USER.password,
  })
}

async function apiAs(page: Page, email: string): Promise<Api> {
  const { token } = (await call(page, 'POST', '/api/auth/login', {
    email,
    password: DEMO_USER.password,
  })) as { token?: string }
  if (!token) {
    throw new Error(`No token for ${email}`)
  }
  return <T>(method: string, path: string, body?: unknown) =>
    call(page, method, path, body, token) as Promise<T>
}

async function createPrompt(api: Api, { card, text }: { card: Card; text: string }) {
  const { prompt } = await api<{ prompt: { groupId: string } }>('POST', '/api/prompts', {
    prompt: { prompt: text, type: 'text' },
    group: { name: card.name, oneliner: card.summary },
  })
  return prompt.groupId
}

async function createSkill(api: Api, { card, body }: { card: Card; body: string }) {
  const { _id } = await api<{ _id: string }>('POST', '/api/skills', {
    name: card.name,
    description: card.summary,
    body,
  })
  return _id
}

async function createAgent(api: Api, agent: DemoAgent, skills: string[] = []): Promise<string> {
  const { _id } = await api<{ _id: string }>('POST', '/api/agents', {
    name: agent.card.name,
    description: agent.card.summary,
    instructions: agent.instructions,
    provider: 'openAI',
    model: 'gpt-6-luna',
    category: agent.category ?? 'general',
    ...(agent.conversation_starters && { conversation_starters: agent.conversation_starters }),
    ...(skills.length > 0 && { skills, skills_enabled: true, skills_scope: 'selected' }),
  })
  return _id
}

interface Published {
  listingId: string
  slug: string
  versionId: string
}

/** `audience: 'tenant'` is what **All users** sends: the server shares the listing on approval. */
const publish = (api: Api, kind: Kind, id: string, card: Card, audience?: 'tenant') =>
  api<Published>('POST', '/api/marketplace/listings', {
    source: { type: SOURCE_TYPE[kind], id },
    card,
    ...(audience && { audience }),
  })

/** What "All users" does: every account on the server can open the resource. */
const shareWithEveryone = (api: Api, resource: 'listing' | 'agent', id: string) =>
  api('PUT', `/api/permissions/${resource}/${id}`, {
    updated: [],
    removed: [],
    public: true,
    publicAccessRoleId: `${resource}_viewer`,
  })

const approve = (api: Api, versionId: string) =>
  api('POST', `/api/marketplace/versions/${versionId}/approve`, {})

const install = (api: Api, { listingId }: Published) =>
  api('POST', `/api/marketplace/listings/${listingId}/install`, {
    idempotencyKey: `guide-${listingId}`,
  })

/** Lets regular users share these resources, so they can offer a listing to all users. */
async function allowSharing(admin: Api): Promise<void> {
  for (const path of ['prompts', 'skills', 'agents']) {
    await admin('PUT', `/api/roles/USER/${path}`, {
      USE: true,
      CREATE: true,
      SHARE: true,
      SHARE_PUBLIC: true,
    })
  }
  await admin('PUT', '/api/roles/USER/people-picker', { VIEW_USERS: true, VIEW_GROUPS: true })
}

function setRole(mongoURI: string, email: string, role: string): void {
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: email, ACTION: 'set-role', ROLE: role })
}

/** Fresh accounts: Alex (the reader) is a regular user, Sam an author, Morgan a moderator. */
async function prepareAccounts({ page, baseURL, mongoURI }: GuideContext) {
  for (const email of [MORGAN.email, SAM.email, DEMO_USER.email]) {
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: email, ACTION: 'reset' })
  }
  await signUp(page, baseURL)
  await register(page, SAM)
  await register(page, MORGAN)
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })
  setRole(mongoURI, MORGAN.email, 'ADMIN')
  const morgan = await apiAs(page, MORGAN.email)
  await allowSharing(morgan)
  return {
    morgan,
    sam: await apiAs(page, SAM.email),
    alex: await apiAs(page, DEMO_USER.email),
  }
}

async function settle(page: Page, ms = 500): Promise<void> {
  await blurActive(page)
  await page.mouse.move(1, 799)
  await page.waitForTimeout(ms)
}

async function closeDialog(page: Page): Promise<void> {
  for (let i = 0; i < 3 && (await page.getByRole('dialog').count()) > 0; i++) {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
  }
}

export default async function marketplace(ctx: GuideContext) {
  const { page, baseURL, mongoURI, shoot } = ctx
  const dialog = page.getByRole('dialog').last()
  const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true })
  const heading = (name: string) => page.getByRole('heading', { name, exact: true })
  const inDialog = (name: string) => dialog.getByRole('button', { name, exact: true })
  const goto = async (path: string, ready: Locator) => {
    await page.goto(`${baseURL}${path}`)
    // A busy development server sometimes leaves the app on its loading screen; reload once.
    await ready
      .first()
      .waitFor({ timeout: 20_000 })
      .catch(async () => {
        console.log(`  (reloading ${path})`)
        await page.reload()
        await ready.first().waitFor({ timeout: 30_000 })
      })
    await settle(page, 900)
  }
  const shootDialog = async (name: string) => {
    await settle(page)
    await shoot(name, { clip: dialog, padding: 24 })
  }
  const listing = ({ slug }: Published) => `${MARKETPLACE}/l/${slug}`
  const selected = process.env.GUIDE_STEPS?.trim()
    ? new Set(
        process.env.GUIDE_STEPS.split(',')
          .map((step) => step.trim())
          .filter(Boolean),
      )
    : null
  const want = (step: string) => selected == null || selected.has(step)

  const { alex, sam, morgan } = await prepareAccounts(ctx)

  // --- Nothing published yet ---------------------------------------------------
  if (want('empty')) {
    await goto(MARKETPLACE, page.getByText('No listings yet'))
    await shoot('marketplace-empty')
  }

  // --- Sam's listings, approved by Morgan --------------------------------------
  const [explain, notes] = [
    await publish(sam, 'prompt', await createPrompt(sam, PROMPTS[0]), PROMPTS[0].card),
    await publish(sam, 'prompt', await createPrompt(sam, PROMPTS[1]), PROMPTS[1].card),
  ]
  const brandSkill = await createSkill(sam, SKILLS[0])
  const brand = await publish(sam, 'skill', brandSkill, SKILLS[0].card)
  await approve(morgan, brand.versionId)
  const sql = await publish(sam, 'skill', await createSkill(sam, SKILLS[1]), SKILLS[1].card)
  await approve(morgan, sql.versionId)
  const trip = await publish(sam, 'agent', await createAgent(sam, TRIP_AGENT), TRIP_AGENT.card)
  await approve(morgan, trip.versionId)
  // After its skill: an agent can only be listed once everything it needs is listed.
  const support = await publish(
    sam,
    'agent',
    await createAgent(sam, SUPPORT_AGENT, [brandSkill]),
    SUPPORT_AGENT.card,
  )
  await approve(morgan, support.versionId)
  for (const one of [explain, notes, brand, sql, trip, support]) {
    await shareWithEveryone(sam, 'listing', one.listingId)
  }
  for (const one of [notes, brand, trip]) {
    await install(morgan, one)
  }
  for (const one of [support, notes]) {
    await morgan('POST', `/api/marketplace/listings/${one.listingId}/promote`, {})
  }
  // An agent Sam shared directly and never published.
  await shareWithEveryone(sam, 'agent', await createAgent(sam, SHARED_AGENT))

  // --- Browse, filter, search --------------------------------------------------
  if (want('browse')) {
    await goto(MARKETPLACE, heading('Promoted'))
    await page.getByRole('link', { name: 'sql-review' }).waitFor()
    await shoot('marketplace-browse')

    await button(/^Filters/).click()
    await page.getByRole('menu').waitFor()
    await page.waitForTimeout(500)
    await shoot('marketplace-filters')
    await page.keyboard.press('Escape')

    await goto(`${MARKETPLACE}?q=invoices`, page.getByText('No matching listings'))
    await shoot('marketplace-no-matches')

    await goto(`${MARKETPLACE}?kind=agent`, page.getByText(SHARED_AGENT.card.name))
    await shoot('marketplace-agents-tab')
  }

  // --- One listing, and installing it ------------------------------------------
  if (want('install')) {
    await goto(listing(support), heading(SUPPORT_AGENT.card.name))
    await page.getByText('brand-guidelines').first().waitFor()
    await shoot('listing-page')

    await button('Install').click()
    await dialog.getByText('Will install and turn on').waitFor({ timeout: 20_000 })
    await shootDialog('install-agent')
    await closeDialog(page)

    await goto(listing(sql), heading('sql-review'))
    await button('Install').click()
    await inDialog('Install').click()
    await dialog.getByText('Skill installed').waitFor({ timeout: 30_000 })
    await dialog.getByRole('switch', { name: 'Use in chat' }).waitFor()
    await shootDialog('install-skill-done')
    await closeDialog(page)
  } else if (want('rights')) {
    await install(alex, sql)
  }

  // --- A newer version of something installed -----------------------------------
  if (want('update')) {
    await install(alex, explain)
    await sam('POST', `/api/marketplace/listings/${explain.listingId}/versions`, {
      card: { summary: 'Plain-language overview of any topic, with an example' },
      changelog: 'Clearer summary, and a better everyday example.',
    })
    await goto(listing(explain), button('Update'))
    await shoot('listing-update')
    await button('Update').click()
    await dialog.getByText('What changed').waitFor()
    await shootDialog('update-dialog')
    await closeDialog(page)
    await button('Uninstall').click()
    await dialog.getByText('Also delete my copy').waitFor()
    await shootDialog('uninstall-dialog')
    await closeDialog(page)
  }

  // --- Missing create right: Install off (via required skill), delete copy off ---
  if (want('rights')) {
    await morgan('PUT', '/api/roles/USER/skills', { CREATE: false })
    try {
      await goto(listing(support), page.getByText("You don't have permission to create skills"))
      await shoot('listing-no-create')

      await goto(listing(sql), button('Uninstall'))
      await button('Uninstall').click()
      await dialog.getByText("You don't have permission to delete your copy").waitFor()
      await shootDialog('uninstall-no-delete')
      await closeDialog(page)
    } finally {
      await morgan('PUT', '/api/roles/USER/skills', { CREATE: true })
    }
  }

  if (selected != null && !['report', 'publish', 'moderate'].some((step) => want(step))) {
    return
  }

  // --- Report a listing ---------------------------------------------------------
  await goto(listing(trip), heading(TRIP_AGENT.card.name))
  await button('Report').click()
  await dialog.getByRole('combobox').click()
  await page.getByRole('option', { name: 'Broken' }).click()
  await dialog
    .getByLabel('Details (optional)')
    .fill('It stops after the first day and never plans the evening.')
  await shootDialog('report-listing')
  await inDialog('Send report').click()
  await page.getByText('Report sent').first().waitFor()
  await morgan('POST', `/api/marketplace/listings/${trip.listingId}/report`, {
    reason: 'other',
    note: 'The summary says short trips, but it also plans full months.',
  })

  // --- Publish a prompt through the dialog --------------------------------------
  // Only the full page has the menu, so open sidebar sections as pages for this part.
  const release = await createPrompt(alex, RELEASE_PROMPT)
  await page.evaluate(() => localStorage.setItem('sidebarPresentation', '"workspace"'))
  await goto(`/workspace/prompts?prompt=${release}`, button('More options'))
  await button('More options').last().click()
  await page.getByRole('menuitem', { name: 'Publish to marketplace' }).waitFor()
  await page.waitForTimeout(500)
  await shoot('publish-menu')
  await page.getByRole('menuitem', { name: 'Publish to marketplace' }).click()
  await dialog.getByRole('heading', { name: 'Listing details' }).waitFor()
  await dialog.getByLabel('Category').fill(RELEASE_PROMPT.card.category)
  await dialog.getByPlaceholder('writing, research').fill('product, writing')
  await shootDialog('publish-details')
  await inDialog('Continue').click()
  await dialog.getByRole('heading', { name: 'What will be published' }).waitFor({ timeout: 20_000 })
  await shootDialog('publish-review')
  await inDialog('Continue').click()
  await dialog.getByRole('radio', { name: 'All users' }).click()
  await shootDialog('publish-audience')
  await inDialog('Submit listing').click()
  await dialog.getByText('View listing').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1000)
  await shootDialog('publish-done')
  await closeDialog(page)
  await page.evaluate(() => localStorage.setItem('sidebarPresentation', '"panel"'))

  // --- Alex's own listings: published, waiting and rejected ----------------------
  await publish(alex, 'skill', await createSkill(alex, WAITING_SKILL), WAITING_SKILL.card)
  const rejected = await publish(
    alex,
    'skill',
    await createSkill(alex, REJECTED_SKILL),
    REJECTED_SKILL.card,
  )
  await morgan('POST', `/api/marketplace/versions/${rejected.versionId}/reject`, {
    notes: REJECTION,
  })
  await goto(`${MARKETPLACE}?mine=1`, page.getByRole('link', { name: WAITING_SKILL.card.name }))
  await shoot('my-listings')
  await goto(listing(rejected), page.getByText(REJECTION))
  await shoot('review-history')

  // --- Moderation, with Alex as a moderator --------------------------------------
  const submitted = await createSkill(sam, SUBMITTED_SKILL)
  await publish(sam, 'skill', submitted, SUBMITTED_SKILL.card, 'tenant')
  setRole(mongoURI, DEMO_USER.email, 'ADMIN')
  const queueButton = page.getByRole('link', { name: /Review queue/ })
  await goto(MARKETPLACE, queueButton)
  await page.getByText('Items awaiting review').waitFor({ state: 'attached', timeout: 20_000 })
  await settle(page)
  await shoot('review-button', { clip: [button('Admin settings'), queueButton], padding: 16 })
  await shoot('marketplace-moderator')
  await button('Admin settings').click()
  await dialog.waitFor()
  await page.waitForTimeout(500)
  await shootDialog('admin-settings')
  await closeDialog(page)

  await goto(REVIEW, button(`Review ${SUBMITTED_SKILL.card.name}`))
  await shoot('review-queue')
  await button(`Review ${SUBMITTED_SKILL.card.name}`).click()
  await dialog.getByText('Skill body').first().waitFor({ timeout: 20_000 })
  await shootDialog('review-version')
  await inDialog('Reject').click()
  await dialog
    .getByLabel(/Reason for rejection/)
    .fill('Add who signs off on each step, then submit it again.')
  await shootDialog('review-reject')
  await closeDialog(page)

  await goto(`${REVIEW}?view=reported`, button(`Review ${TRIP_AGENT.card.name}`))
  await shoot('review-reported')
  await button(`Review ${TRIP_AGENT.card.name}`).click()
  await dialog.getByText('Broken').first().waitFor()
  await shootDialog('reported-listing')
  await inDialog('Take down').click()
  await dialog.getByLabel(/Reason for takedown/).fill('Does not do what the listing says.')
  await shootDialog('take-down')
  await closeDialog(page)

  await goto(listing(sql), heading('sql-review'))
  await button('More options').last().click()
  await page.getByRole('menuitem', { name: 'Promote' }).waitFor()
  await page.waitForTimeout(500)
  await shoot('listing-moderator-menu')
  await page.keyboard.press('Escape')

  // --- Everything decided: an empty queue ------------------------------------------
  const { items } = await morgan<{ items: { versionId: string }[] }>(
    'GET',
    '/api/marketplace/review',
  )
  for (const { versionId } of items) {
    await approve(morgan, versionId)
  }
  await goto(REVIEW, page.getByText('No pending reviews'))
  await shoot('review-empty')

  // --- Approved, but not shared: the author may no longer share with all users ------
  setRole(mongoURI, DEMO_USER.email, 'USER')
  const unshared = await publish(
    alex,
    'skill',
    await createSkill(alex, UNSHARED_SKILL),
    UNSHARED_SKILL.card,
    'tenant',
  )
  await morgan('PUT', '/api/roles/USER/skills', { SHARE_PUBLIC: false })
  const { shared } = await morgan<{ shared?: boolean }>(
    'POST',
    `/api/marketplace/versions/${unshared.versionId}/approve`,
    {},
  )
  if (shared !== false) {
    throw new Error(`Expected an approval that could not share, got shared=${shared}`)
  }
  await morgan('PUT', '/api/roles/USER/skills', { SHARE_PUBLIC: true })
  await goto(listing(unshared), page.getByText('Approved, but not shared with all users'))
  await shoot('listing-unshared')
}

/** The Agent Marketplace: what the same address shows while `marketplace.enabled` is off. */
export async function agentMarketplace(ctx: GuideContext) {
  const { page, baseURL, shoot } = ctx
  const { sam } = await prepareAccounts(ctx)
  for (const agent of [SHARED_AGENT, TRIP_AGENT, SUPPORT_AGENT]) {
    await shareWithEveryone(sam, 'agent', await createAgent(sam, agent))
  }
  await page.goto(`${baseURL}${MARKETPLACE}/all`)
  await page.getByText(SUPPORT_AGENT.card.name).first().waitFor({ timeout: 30_000 })
  await settle(page, 900)
  await shoot('agent-marketplace')
}

/** One agent for a built-in category, one for the renamed one and one for the added one. */
const CATEGORIZED_AGENTS: DemoAgent[] = [
  { ...SUPPORT_AGENT, category: 'aftersales' },
  {
    card: {
      name: 'Study Buddy',
      summary: 'Explains a topic, then quizzes you on it',
      category: 'Learning',
    },
    instructions: 'Explain the topic simply, then ask three short questions about it.',
    category: 'Education',
  },
  {
    card: {
      name: 'Onboarding Helper',
      summary: 'Answers common questions from new colleagues',
      category: 'People',
    },
    instructions: 'Answer questions about a first week at work in short, friendly steps.',
    category: 'hr',
  },
]

/** The Agent Marketplace after `librechat.yaml` adds one category and renames another. */
export async function agentCategories(ctx: GuideContext) {
  const { page, baseURL, shoot } = ctx
  const { sam } = await prepareAccounts(ctx)
  for (const agent of CATEGORIZED_AGENTS) {
    await shareWithEveryone(sam, 'agent', await createAgent(sam, agent))
  }
  await page.goto(`${baseURL}${MARKETPLACE}/all`)
  await page.getByRole('tab', { name: /Customer Success/ }).waitFor({ timeout: 30_000 })
  await page.getByText(SUPPORT_AGENT.card.name).first().waitFor({ timeout: 30_000 })
  await settle(page, 900)
  await shoot('agent-categories')
}
