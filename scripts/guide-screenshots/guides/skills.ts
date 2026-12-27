/**
 * Skills: the Skills panel (empty, populated, with bundled files), creating a skill,
 * importing one from a file or GitHub, picking a skill with `$` and from the composer's
 * + menu, a skill the model loads by itself, the full-page editor with its Files section,
 * editing, sharing and deleting, the Agent Builder's Skills section, and a skill someone else
 * shared with the demo account.
 *
 * Uses the `chatting` server and model stand-in (see the README). Nothing is downloaded
 * from GitHub: the browser answers the install request with a demo list of skills.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Page } from 'playwright'
import { DEMO_USER, DESKTOP, mongosh } from '../lib'
import type { ScriptedReply } from '../lib'
import type { GuideContext } from './types'
import { SEED_SCRIPT, blurActive } from './account'
import { send, signUp, waitForReply } from './chatting'

const BRAND_SKILL = {
  name: 'brand-guidelines',
  description:
    'Use when writing public-facing copy that must follow the company voice and terminology.',
  body: '# Brand guidelines\n\nWrite in a concise, practical tone.\n\n## Rules\n\n- Prefer active voice.\n- Say "workspace", never "project space".\n- Check product names against [the word list](references/word-list.md).\n',
}

const EXTRA_SKILLS = [
  {
    name: 'sql-review',
    description: 'Use when reviewing analytical SQL queries for correctness and readability.',
    body: 'Check join keys, date filters, and explicit column names before suggesting rewrites.',
  },
  {
    name: 'meeting-notes',
    description: 'Use when turning a transcript into action items and decisions.',
    body: 'List decisions first, then owners and due dates in a short table.',
  },
  {
    name: 'release-notes',
    description: 'Use when summarizing product changes for a release announcement.',
    body: 'Group changes into New, Improved, and Fixed.\nLead each item with the user-visible outcome.',
  },
]

const BUNDLED_FILES = [
  {
    path: 'references/word-list.md',
    text: '# Word list\n\n| Say | Do not say |\n| --- | --- |\n| workspace | project space |\n| sign in | log on |\n| teammate | resource |\n',
  },
  {
    path: 'assets/announcement-template.md',
    text: '# {{Product}} update\n\nWhat changed and why.\n',
  },
]

/** Created by the demo account and then handed to the teammate, so the account only views it. */
const SHARED_SKILL = {
  name: 'customer-reply',
  description: 'Use when drafting an answer to a customer question or complaint.',
  body: '# Customer replies\n\nAnswer the question first, then give the next step.\nKeep it under five sentences and never promise a date.\n',
}

const DEMO_GITHUB_COMMAND = 'npx skills add vercel-labs/agent-skills@web-design-guidelines'
const DEMO_GITHUB_REPO = 'acme-demo/team-skills'

const MANUAL_PROMPT = 'Write a two-sentence announcement for our new shared project space.'
const AUTO_PROMPT = 'Summarize this week’s product changes for the release announcement.'

const REPLIES: ScriptedReply[] = [
  {
    match: /two-sentence announcement/i,
    title: 'Shared workspace announcement',
    answers: [
      'Your team can now plan, write, and review together in one shared workspace. Invite your teammates today and pick up right where you left off.',
    ],
  },
  {
    match: /week.s product changes/i,
    title: 'Weekly release notes',
    toolCall: { name: 'skill', args: { skillName: 'release-notes' } },
    answers: [],
  },
  {
    // Once loaded, the skill's instructions are the latest user message.
    match: /New, Improved, and Fixed/,
    title: 'Weekly release notes',
    answers: [
      '**New**\n\n- Share a workspace with your whole team in one step.\n\n**Improved**\n\n- Search results load faster in long lists.\n\n**Fixed**\n\n- Reminders now arrive in your own time zone.',
    ],
  },
]

/** Tall enough for the whole skill editor, so one shot shows it without scrolling. */
const TALL = { width: DESKTOP.width, height: 1000 }

const DIAGNOSTICS = resolve(process.cwd(), 'screenshot-diagnostics')

/** Saves the accessibility tree when `GUIDE_SNAPSHOTS=1` to verify labels. */
async function snapshot(page: Page, name: string): Promise<void> {
  if (!process.env.GUIDE_SNAPSHOTS) {
    return
  }
  mkdirSync(DIAGNOSTICS, { recursive: true })
  const tree = await page
    .locator('body')
    .ariaSnapshot()
    .catch(() => '')
  writeFileSync(resolve(DIAGNOSTICS, `skills-${name}.yml`), tree)
}

async function settle(page: Page, ms = 400): Promise<void> {
  await blurActive(page)
  await page.mouse.move(1, 1)
  await page.waitForTimeout(ms)
}

/** Waits for success messages to go, so none covers a shot. */
async function toastsGone(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll('[role="alert"], [role="status"]')].some((el) =>
        /^(Skill (created|saved)|Uploaded )/.test(el.textContent?.trim() ?? ''),
      ),
    undefined,
    { timeout: 15_000 },
  )
  await page.waitForTimeout(400)
}

async function closeDialogs(page: Page): Promise<void> {
  for (let i = 0; i < 3 && (await page.getByRole('dialog').count()) > 0; i++) {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
  }
}

async function newChat(page: Page, baseURL: string): Promise<void> {
  await page.goto(`${baseURL}/c/new`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1000)
}

/** Starts a new chat without reloading the app, which is slow on a dev server. */
async function freshChat(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'New chat' }).first().click()
  await page.waitForURL(/\/c\/new/)
  await page.waitForTimeout(1000)
}

async function openSkillsPanel(page: Page): Promise<void> {
  const button = page.getByRole('button', { name: 'Skills', exact: true }).first()
  if ((await button.getAttribute('aria-pressed')) !== 'true') {
    await button.click()
  }
  await page.getByPlaceholder('Search skills').waitFor({ timeout: 20_000 })
  await page.waitForTimeout(500)
}

type NewSkill = { name: string; description: string; body: string }

/** Creates skills through the API, as the signed-in demo account. */
async function createSkills(page: Page, items: NewSkill[]): Promise<void> {
  await page.evaluate(async (skills) => {
    const refresh = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    const { token } = (await refresh.json()) as { token: string }
    for (const skill of skills) {
      const res = await fetch('/api/skills', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(skill),
      })
      if (!res.ok) {
        throw new Error(`Skill "${skill.name}" failed: ${res.status} ${await res.text()}`)
      }
    }
  }, items)
}

/** Adds the demo files to the named skill and returns the skill's id. */
async function addFiles(page: Page, name: string): Promise<string> {
  return page.evaluate(
    async ({ name, files }) => {
      const refresh = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
      const { token } = (await refresh.json()) as { token: string }
      const headers = { Authorization: `Bearer ${token}` }
      const list = (await (await fetch('/api/skills?limit=50', { headers })).json()) as {
        skills: { _id: string; name: string }[]
      }
      const skill = list.skills.find((one) => one.name === name)
      if (!skill) throw new Error(`Skill "${name}" not found`)
      for (const file of files) {
        const form = new FormData()
        form.append('relativePath', file.path)
        form.append(
          'file',
          new File([file.text], file.path.split('/').pop() ?? file.path, { type: 'text/markdown' }),
        )
        const res = await fetch(`/api/skills/${skill._id}/files`, {
          method: 'POST',
          headers,
          body: form,
        })
        if (!res.ok) throw new Error(`${file.path} failed: ${res.status} ${await res.text()}`)
      }
      return skill._id
    },
    { name, files: BUNDLED_FILES },
  )
}

export default async function skills({
  page,
  baseURL,
  mongoURI,
  shoot,
  startModel,
}: GuideContext): Promise<void> {
  await startModel(REPLIES)
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  // A regular user who may share skills, with a demo teammate and group to share with.
  mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'seed',
    ROLE: 'USER',
    SHARE_PERMS: '1',
  })
  await newChat(page, baseURL)

  const searchBox = page.getByPlaceholder('Search skills')
  const createButton = page.getByRole('button', { name: 'New skill' })
  const openCreateMenu = async (item: string) => {
    await createButton.click()
    await page.getByRole('menuitem', { name: item }).click()
  }

  // --- Empty panel -----------------------------------------------------------
  await openSkillsPanel(page)
  await page.getByText('No skills yet', { exact: true }).waitFor()
  await settle(page)
  await snapshot(page, 'skills-empty-panel')
  await shoot('skills-empty-panel')
  if (process.env.GUIDE_STEPS?.trim() === 'empty') {
    return
  }

  // --- New skill -------------------------------------------------------------
  await openCreateMenu('New skill')
  const newDialog = page.getByRole('dialog', { name: 'New skill' })
  await newDialog.waitFor()
  await newDialog.locator('#skill-name').fill(BRAND_SKILL.name)
  await newDialog.locator('#skill-description').fill(BRAND_SKILL.description)
  await newDialog.locator('#skill-body').fill(BRAND_SKILL.body)
  await page.setViewportSize(TALL)
  await settle(page)
  await snapshot(page, 'create-skill')
  await shoot('create-skill', { clip: newDialog, padding: 24 })
  await newDialog.getByRole('button', { name: 'Create', exact: true }).click()
  await page.getByRole('dialog', { name: 'Edit skill' }).waitFor({ timeout: 20_000 })
  await closeDialogs(page)
  await page.setViewportSize(DESKTOP)

  // --- Populated panel with the create menu ----------------------------------
  await createSkills(page, EXTRA_SKILLS)
  const skillId = await addFiles(page, BRAND_SKILL.name)
  await newChat(page, baseURL)
  await openSkillsPanel(page)
  const brandRow = page.getByRole('button', { name: BRAND_SKILL.name, exact: true })
  await brandRow.waitFor({ timeout: 20_000 })
  await createButton.click()
  const menu = page.getByRole('menu')
  await menu.getByRole('menuitem', { name: 'Install from GitHub' }).waitFor()
  await settle(page)
  await shoot('skills-panel', {
    clip: [searchBox, createButton, menu, brandRow],
    padding: 56,
    maxHeight: 460,
  })
  await page.keyboard.press('Escape')

  // --- Import from file --------------------------------------------------------
  await openCreateMenu('Import from file')
  const upload = page.getByRole('dialog').filter({ hasText: 'Import skill' })
  await upload.waitFor()
  await settle(page)
  await snapshot(page, 'import-file')
  await shoot('import-file', { clip: upload, padding: 24 })
  await closeDialogs(page)

  // --- Install from GitHub ------------------------------------------------------
  await openCreateMenu('Install from GitHub')
  const github = page.getByRole('dialog', { name: 'Install from GitHub' })
  await github.waitFor()
  const source = github.getByLabel('Public repository or skills command')
  await source.fill(DEMO_GITHUB_COMMAND)
  await settle(page)
  await shoot('install-from-github', { clip: github, padding: 24 })

  await page.route('**/api/skills/import/github', (route) =>
    route.fulfill({
      json: {
        commit: '0123456789abcdef0123456789abcdef01234567',
        choices: [
          { name: 'customer-reply', path: 'skills/customer-reply' },
          { name: 'incident-report', path: 'skills/incident-report' },
        ],
      },
    }),
  )
  await source.fill(DEMO_GITHUB_REPO)
  await github.getByRole('button', { name: 'Install', exact: true }).click()
  await github.getByText('Choose a skill').waitFor()
  await settle(page)
  await snapshot(page, 'github-choose')
  await shoot('github-choose', { clip: github, padding: 24 })
  await page.unroute('**/api/skills/import/github')
  await closeDialogs(page)

  // --- Bundled files in the panel, and one opened -------------------------------
  await page.getByRole('button', { name: `Toggle files for ${BRAND_SKILL.name}` }).click()
  await page.getByRole('button', { name: 'references' }).click()
  const wordList = page.getByRole('button', { name: 'word-list.md' })
  await wordList.waitFor()
  await settle(page)
  await snapshot(page, 'skill-files')
  const lowest = page.getByRole('button', { name: 'SKILL.md' })
  await shoot('skill-files', {
    clip: [searchBox, createButton, brandRow, wordList, lowest],
    padding: 24,
  })
  await wordList.click()
  const editDialog = page.getByRole('dialog', { name: 'Edit skill' })
  await editDialog.waitFor()
  await editDialog.getByRole('cell', { name: 'workspace', exact: true }).waitFor()
  await settle(page)
  await snapshot(page, 'skill-file-open')
  await shoot('skill-file-open', { clip: editDialog, padding: 24 })
  await closeDialogs(page)

  // --- Pick a skill with $ ------------------------------------------------------
  await freshChat(page)
  await openSkillsPanel(page)
  await page.getByRole('button', { name: 'Chats', exact: true }).first().click()
  const input = page.getByTestId('text-input')
  await input.click()
  await input.pressSequentially('$')
  const picker = page.getByPlaceholder('Select a skill by name')
  await picker.waitFor()
  const list = page.getByRole('listbox').last()
  await list.getByText(BRAND_SKILL.name).first().waitFor()
  await page.waitForTimeout(500)
  await snapshot(page, 'dollar-menu')
  const form = input.locator('xpath=ancestor::form[1]')
  await shoot('dollar-menu', { clip: [picker, list, form], padding: 24 })
  await picker.fill('brand')
  await page.waitForTimeout(300)
  await page.keyboard.press('Enter')
  await input.fill(MANUAL_PROMPT)
  await settle(page, 600)
  await snapshot(page, 'skill-staged')
  await shoot('skill-staged', { clip: form, padding: 32 })
  await input.press('Enter')
  await page.getByText('in one shared workspace').first().waitFor({ timeout: 60_000 })
  await waitForReply(page)
  await settle(page, 800)
  await snapshot(page, 'skill-used')
  await shoot('skill-used')

  // --- Pick a skill from the + menu, and let the model pick one ------------------
  await freshChat(page)
  await page.getByRole('button', { name: 'Attach and tools' }).click()
  const palette = page.getByRole('dialog', { name: 'Attach and tools' })
  await palette.waitFor()
  await page.waitForTimeout(800)
  await snapshot(page, 'palette')
  const row = palette.getByText('meeting-notes', { exact: true }).first()
  await row.scrollIntoViewIfNeeded()
  await row.hover()
  await page.waitForTimeout(400)
  await shoot('palette', { clip: [palette, form], padding: 24 })
  // The Skills tool lets the model choose a skill by itself. Picking a skill earlier turned
  // it on, and it stays on in new chats.
  await palette.getByPlaceholder('Search tools, skills and servers').fill('Skills')
  await page.waitForTimeout(400)
  const skillsTool = palette.getByRole('button', { name: 'Skills', exact: true }).first()
  if ((await skillsTool.getAttribute('aria-pressed')) !== 'true') {
    await skillsTool.click()
    await page.waitForTimeout(400)
  }
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  await send(page, AUTO_PROMPT)
  await page.getByText('Search results load faster').first().waitFor({ timeout: 60_000 })
  await waitForReply(page)
  await settle(page, 800)
  await snapshot(page, 'skill-auto')
  await shoot('skill-auto')

  // --- Edit, share and delete ------------------------------------------------------
  await freshChat(page)
  await openSkillsPanel(page)
  await brandRow.click()
  await editDialog.waitFor()
  await editDialog.locator('#skill-body').waitFor()
  await page.waitForTimeout(500)
  await editDialog.getByRole('button', { name: /^Details/ }).click()
  await page.waitForTimeout(500)
  await page.setViewportSize({ ...TALL, height: 1400 })
  await settle(page)
  await snapshot(page, 'edit-skill')
  await shoot('edit-skill', { clip: editDialog, padding: 24 })

  await page.setViewportSize(DESKTOP)
  await editDialog.getByRole('button', { name: /^Share / }).click()
  const share = page.getByRole('dialog', { name: /^Share / })
  await share.waitFor()
  await share.getByPlaceholder(/Search people/).fill('Sam')
  await page
    .getByRole('option', { name: /Sam Rivera/ })
    .first()
    .click()
  await page.waitForTimeout(500)
  await settle(page)
  await snapshot(page, 'share-skill')
  await shoot('share-skill', { clip: share, padding: 24 })
  await page.keyboard.press('Escape')
  await share.waitFor({ state: 'hidden' })

  await editDialog.getByRole('button', { name: 'Delete', exact: true }).click()
  const remove = page.getByRole('dialog', { name: 'Delete' })
  await remove.waitFor()
  await settle(page)
  await snapshot(page, 'delete-skill')
  await shoot('delete-skill', { clip: remove, padding: 24 })
  await remove.getByRole('button', { name: 'Cancel' }).click()
  await closeDialogs(page)

  // --- Skills in the Agent Builder ---------------------------------------------------
  await page.getByRole('button', { name: 'Agent Builder' }).click()
  const mode = page.getByRole('radiogroup', { name: 'Skills' })
  await mode.waitFor({ timeout: 20_000 })
  await mode.getByRole('radio', { name: 'Selected' }).click()
  await page.getByRole('button', { name: 'Add skill' }).click()
  const picks = page.getByRole('dialog', { name: 'Skills' })
  await picks.waitFor()
  await page.waitForTimeout(600)
  await picks.getByText(BRAND_SKILL.name).first().click()
  await settle(page)
  await snapshot(page, 'agent-add-skill')
  await shoot('agent-add-skill', { clip: picks, padding: 24, maxHeight: 440 })
  await closeDialogs(page)

  // --- Full-page mode: the only editor with a Files section -----------------------------
  await page.evaluate(() => localStorage.setItem('sidebarPresentation', '"workspace"'))
  await page.goto(`${baseURL}/workspace/skills?skill=${skillId}`)
  await page.getByRole('list', { name: 'Files' }).waitFor({ timeout: 20_000 })
  await toastsGone(page)
  await settle(page, 600)
  await snapshot(page, 'skill-page')
  await shoot('skill-page')

  // --- A skill shared with the demo account, with the switch for agents that selected it ---
  await createSkills(page, [SHARED_SKILL])
  mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'share-skill',
    SKILL_NAME: SHARED_SKILL.name,
  })
  await page.evaluate(() => localStorage.removeItem('sidebarPresentation'))
  await newChat(page, baseURL)
  await openSkillsPanel(page)
  await page.getByRole('button', { name: SHARED_SKILL.name, exact: true }).click()
  const shared = page.getByRole('dialog')
  await shared.getByText('Allow in agents that selected it', { exact: true }).waitFor()
  await page.setViewportSize({ ...TALL, height: 1400 })
  await toastsGone(page)
  // The dialog opens with the name selected, which a click elsewhere in it clears.
  await shared.getByRole('heading', { name: 'Edit skill' }).click()
  await settle(page, 600)
  await snapshot(page, 'shared-skill')
  await shoot('shared-skill', { clip: shared, padding: 24 })
}
