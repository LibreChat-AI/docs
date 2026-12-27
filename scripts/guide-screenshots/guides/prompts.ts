/**
 * Prompts: the Prompts panel (empty and populated), creating a prompt with variables,
 * category and command shortcut, using prompts from the slash menu and variable fill-in
 * dialog, Auto-send on and off, previewing, editing, version history and Deploy, sharing,
 * and deleting.
 *
 * Uses the `chatting` server and model stand-in (see the README).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Locator, Page } from 'playwright'
import { DEMO_USER, mongosh } from '../lib'
import type { ScriptedReply } from '../lib'
import type { GuideContext } from './types'
import { SEED_SCRIPT, blurActive, openSettings } from './account'
import { signUp, waitForReply } from './chatting'

const NOTES_PROMPT = {
  name: 'Summarize meeting notes',
  oneliner: 'Turns raw meeting notes into concise bullets',
  category: 'write',
  command: 'notes',
  text: 'Summarize these notes in {{length:3 bullets|5 bullets}}.\n\nDate: {{current_date}}\n\nNotes: {{notes}}',
  editedText:
    'Summarize these notes in {{length:3 bullets|5 bullets}}.\n\nDate: {{current_date}}\n\nNotes: {{notes}}\n\nEnd with action items and owners.',
}

const EXTRA_PROMPTS = [
  {
    name: 'Explain like I am new',
    oneliner: 'Plain-language overview of a topic',
    category: 'teach_or_explain',
    command: 'explain',
    text: 'Explain {{topic}} to someone new to it.',
  },
  {
    name: 'Write a release note',
    oneliner: 'Short user-facing note for a change',
    category: 'idea',
    command: 'release',
    text: 'Write a short release note for: {{change}}',
  },
  {
    name: 'Draft a polite reply',
    oneliner: 'Helpful, concise reply to a message',
    category: 'write',
    command: 'reply',
    text: 'Draft a polite reply to this message: {{message}}',
  },
]

const REPLIES: ScriptedReply[] = [
  {
    match: /Agreed on Tuesday launch/i,
    title: 'Launch meeting summary',
    answers: [
      'Here is a 3-bullet summary:\n\n- **Launch date:** The team agreed on a Tuesday launch.\n- **Checklist:** Alex will update the launch checklist.\n- **FAQ:** Sam will prepare the customer FAQ.',
    ],
  },
]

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
  writeFileSync(resolve(DIAGNOSTICS, `prompts-${name}.yml`), tree)
  await page.screenshot({ path: resolve(DIAGNOSTICS, `prompts-${name}.png`) })
}

async function settle(page: Page, ms = 500): Promise<void> {
  await page.mouse.move(1, 1)
  await page.waitForTimeout(ms)
}

async function closeDialogs(page: Page): Promise<void> {
  for (let i = 0; i < 3 && (await page.getByRole('dialog').count()) > 0; i++) {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
  }
}

async function scrollDialog(dialog: Locator, position: 'top' | 'bottom'): Promise<void> {
  await dialog.evaluate((el, pos) => {
    const candidates = [el, ...el.querySelectorAll('*')]
    for (const node of candidates) {
      if (node.scrollHeight > node.clientHeight + 4) {
        node.scrollTop = pos === 'top' ? 0 : node.scrollHeight
      }
    }
  }, position)
}

async function apiToken(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    return ((await res.json()) as { token: string }).token
  })
}

/** Lets the USER role share prompts with people and with everyone, as an admin would. */
async function allowPromptSharing(page: Page): Promise<void> {
  const token = await apiToken(page)
  const updates: [string, object][] = [
    ['people-picker', { VIEW_USERS: true, VIEW_GROUPS: true }],
    ['prompts', { SHARE: true, SHARE_PUBLIC: true }],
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

async function openPromptsPanel(page: Page): Promise<void> {
  const button = page.getByRole('button', { name: 'Prompts', exact: true }).first()
  if ((await button.getAttribute('aria-pressed')) !== 'true') {
    await button.click()
  }
  await page.getByText('Auto-send', { exact: true }).waitFor()
  await page.waitForTimeout(600)
}

async function openRowMenu(page: Page, name: string): Promise<Locator> {
  const row = page
    .locator('#prompts-panel')
    .locator('div.group')
    .filter({ has: page.getByText(name, { exact: true }) })
    .first()
  await row.hover()
  await page.waitForTimeout(300)
  await row.getByRole('button', { name: 'Options' }).click()
  const menu = page.getByRole('menu').last()
  await menu.waitFor()
  await page.waitForTimeout(300)
  return menu
}

export default async function prompts({
  page,
  baseURL,
  mongoURI,
  shoot,
  startModel,
}: GuideContext) {
  await startModel(REPLIES)
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  // The first account on a server is an admin: enable prompt sharing for regular users,
  // then switch the demo account to a regular user, as most readers are.
  await allowPromptSharing(page)
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })
  await page.reload()
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1200)

  if (process.env.GUIDE_STEPS?.trim() === 'auto-send-off') {
    const token = await apiToken(page)
    for (const prompt of [NOTES_PROMPT, ...EXTRA_PROMPTS]) {
      const status = await page.evaluate(
        async ({ token, prompt }) => {
          const res = await fetch('/api/prompts', {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              prompt: { prompt: prompt.text, type: 'text' },
              group: {
                name: prompt.name,
                oneliner: prompt.oneliner,
                category: prompt.category,
                command: prompt.command,
              },
            }),
          })
          return res.status
        },
        { token, prompt },
      )
      if (status >= 300) throw new Error(`creating prompt "${prompt.name}" failed with ${status}`)
    }
    await page.goto(`${baseURL}/c/new`)
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await openPromptsPanel(page)
    await page.getByRole('switch', { name: 'Auto-send' }).click()
    await page.waitForTimeout(300)
    await page
      .locator('#prompts-panel')
      .getByRole('button', { name: /Draft a polite reply/ })
      .click()
    const replyDialog = page.getByRole('dialog', { name: 'Draft a polite reply' })
    await replyDialog.waitFor()
    await replyDialog
      .getByLabel('message')
      .fill("Could we move Thursday's design review to Friday morning?")
    await replyDialog.getByRole('button', { name: 'Submit', exact: true }).click()
    await page.waitForTimeout(600)
    await settle(page, 500)
    await snapshot(page, 'auto-send-off-draft')
    await shoot('auto-send-off-draft')
    return
  }

  // --- Empty Prompts panel (#20781-#20783) -----------------------------------
  await openPromptsPanel(page)
  await page.getByText('No prompts yet', { exact: true }).waitFor()
  await blurActive(page)
  await settle(page, 600)
  await snapshot(page, 'prompts-empty-panel')
  await shoot('prompts-empty-panel')
  if (process.env.GUIDE_STEPS?.trim() === 'empty') {
    return
  }

  // --- Create a prompt (name, description, text with variables, category, command)
  await page.getByRole('button', { name: 'New prompt' }).click()
  const createDialog = page.getByRole('dialog', { name: 'New prompt' })
  await createDialog.waitFor()
  await createDialog.locator('#prompt-name').fill(NOTES_PROMPT.name)
  await createDialog.locator('#prompt-oneliner').fill(NOTES_PROMPT.oneliner)
  await createDialog.locator('#prompt-text').fill(NOTES_PROMPT.text)
  await createDialog.getByRole('combobox', { name: 'Category' }).click()
  await page.getByRole('option', { name: 'Writing', exact: true }).click()
  await page.waitForTimeout(300)
  await createDialog.getByPlaceholder('command-name').fill(NOTES_PROMPT.command)
  await createDialog.getByText('Current date', { exact: true }).waitFor()

  // Top half: Name, Description, Text with Write/Preview and Special variables.
  await scrollDialog(createDialog, 'top')
  await blurActive(page)
  await settle(page, 500)
  await snapshot(page, 'create-prompt')
  await shoot('create-prompt', { clip: createDialog, padding: 24 })

  // Bottom half: Settings (Category, Command) and live Variables summary.
  await scrollDialog(createDialog, 'bottom')
  await blurActive(page)
  await settle(page, 500)
  await snapshot(page, 'create-prompt-settings')
  await shoot('create-prompt-settings', { clip: createDialog, padding: 24 })

  await createDialog.getByRole('button', { name: 'Create', exact: true }).click()
  await page.getByRole('dialog', { name: 'Edit prompt' }).waitFor({ timeout: 20_000 })
  await closeDialogs(page)
  await page.waitForTimeout(500)

  // --- Seed the remaining demo prompts and capture the populated panel -------
  const token = await apiToken(page)
  for (const prompt of EXTRA_PROMPTS) {
    const status = await page.evaluate(
      async ({ token, prompt }) => {
        const res = await fetch('/api/prompts', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: { prompt: prompt.text, type: 'text' },
            group: {
              name: prompt.name,
              oneliner: prompt.oneliner,
              category: prompt.category,
              command: prompt.command,
            },
          }),
        })
        return res.status
      },
      { token, prompt },
    )
    if (status >= 300) throw new Error(`creating prompt "${prompt.name}" failed with ${status}`)
  }

  await page.goto(`${baseURL}/c/new`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await openPromptsPanel(page)
  await page.getByText(NOTES_PROMPT.name, { exact: true }).first().waitFor()
  await page.getByText(EXTRA_PROMPTS[0].name, { exact: true }).first().waitFor()
  await blurActive(page)
  await settle(page, 600)
  const panel = page.locator('#prompts-panel')
  const last = panel.getByText(NOTES_PROMPT.name, { exact: true }).first()
  const panelBox = await panel.boundingBox()
  const lastBox = await last.boundingBox()
  if (!panelBox || !lastBox) throw new Error('Prompts panel is not visible')
  /** Down to the last prompt's preview line, without the empty space below the list. */
  const maxHeight = Math.ceil(lastBox.y + lastBox.height - panelBox.y + 64)
  await snapshot(page, 'prompts-panel')
  await shoot('prompts-panel', { clip: panel, padding: 0, maxHeight })

  // --- Slash command in the composer -----------------------------------------
  const input = page.getByTestId('text-input')
  await input.click()
  await input.pressSequentially('/')
  const slashSearch = page.getByPlaceholder('Select a prompt by command or name')
  await slashSearch.waitFor()
  const slashList = page.getByRole('listbox', { name: 'Select a prompt by command or name' })
  await slashList.waitFor()
  await page.getByText('/notes').first().waitFor()
  await page.waitForTimeout(500)
  const composer = input.locator('xpath=ancestor::form[1]')
  await snapshot(page, 'slash-command')
  await shoot('slash-command', { clip: [slashSearch, slashList, composer], padding: 24 })

  // --- Fill-in variable dialog -----------------------------------------------
  await slashSearch.fill('notes')
  await page.waitForTimeout(300)
  await page.keyboard.press('Enter')
  const varDialog = page.getByRole('dialog', { name: NOTES_PROMPT.name })
  await varDialog.waitFor()
  await varDialog.getByPlaceholder('length').click()
  await page.getByRole('option', { name: '3 bullets', exact: true }).click()
  await page.waitForTimeout(200)
  await varDialog
    .getByLabel('notes')
    .fill('Agreed on Tuesday launch. Alex updates the checklist. Sam prepares the FAQ.')
  await varDialog.getByText('3 bullets').first().waitFor()
  await blurActive(page)
  await settle(page, 400)
  await snapshot(page, 'fill-variables')
  await shoot('fill-variables', { clip: varDialog, padding: 24 })

  // --- Auto-send on: submits immediately and streams reply -------------------
  await varDialog.getByRole('button', { name: 'Submit', exact: true }).click()
  await page.getByText('Here is a 3-bullet summary').waitFor({ timeout: 60_000 })
  await waitForReply(page)
  await settle(page, 600)
  await snapshot(page, 'prompt-sent')
  await shoot('prompt-sent')

  // --- Auto-send off: places text in composer for review ---------------------
  await page.goto(`${baseURL}/c/new`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await openPromptsPanel(page)
  const autoSend = page.getByRole('switch', { name: 'Auto-send' })
  await autoSend.click()
  await page.waitForTimeout(300)
  await page
    .locator('#prompts-panel')
    .getByRole('button', { name: /Draft a polite reply/ })
    .click()
  const replyDialog = page.getByRole('dialog', { name: 'Draft a polite reply' })
  await replyDialog.waitFor()
  await replyDialog
    .getByLabel('message')
    .fill("Could we move Thursday's design review to Friday morning?")
  await replyDialog.getByRole('button', { name: 'Submit', exact: true }).click()
  await page.waitForTimeout(600)
  await settle(page, 500)
  await snapshot(page, 'auto-send-off-draft')
  await shoot('auto-send-off-draft')

  // Turn Auto-send back on and clear the draft box.
  await autoSend.click()
  await page.getByTestId('text-input').fill('')
  await page.waitForTimeout(300)

  // --- Preview a prompt from its row menu ------------------------------------
  let menu = await openRowMenu(page, NOTES_PROMPT.name)
  await menu.getByRole('menuitem', { name: 'Preview' }).click()
  const previewDialog = page.getByRole('dialog', { name: 'Preview' })
  await previewDialog.waitFor()
  await previewDialog.getByRole('button', { name: 'Use prompt' }).waitFor()
  await blurActive(page)
  await settle(page, 400)
  await snapshot(page, 'prompt-preview')
  await shoot('prompt-preview', { clip: previewDialog, padding: 24 })
  await closeDialogs(page)

  // --- Turn off "Always make new prompt versions production" so v2 shows LATEST & Deploy
  await openSettings(page, 'Chat')
  await page.getByRole('switch', { name: 'Always make new prompt versions production' }).click()
  await page.waitForTimeout(300)
  await closeDialogs(page)

  // --- Edit a prompt ---------------------------------------------------------
  menu = await openRowMenu(page, NOTES_PROMPT.name)
  await menu.getByRole('menuitem', { name: 'Edit' }).click()
  const editDialog = page.getByRole('dialog', { name: 'Edit prompt' })
  await editDialog.waitFor()
  await editDialog.locator('#prompt-text').waitFor()
  await page.waitForTimeout(500)
  await scrollDialog(editDialog, 'top')
  await blurActive(page)
  await settle(page, 400)
  await snapshot(page, 'edit-prompt')
  await shoot('edit-prompt', { clip: editDialog, padding: 24 })

  // --- Save a new version, view Version history and Deploy -------------------
  await editDialog.locator('#prompt-text').fill(NOTES_PROMPT.editedText)
  await editDialog.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByText('Prompt saved').first().waitFor({ timeout: 20_000 })
  await page.waitForTimeout(500)
  await editDialog.getByRole('radio', { name: 'Versions' }).click()
  await editDialog.getByText('2 versions').waitFor()
  await editDialog.getByText('Version 2', { exact: true }).waitFor()
  // Hover Version 2 so the Deploy rocket button is revealed in the screenshot.
  await editDialog.getByRole('button', { name: 'Version 2', exact: true }).hover()
  await page.waitForTimeout(500)
  await snapshot(page, 'prompt-versions')
  await shoot('prompt-versions', { clip: editDialog, padding: 24 })

  // Promote Version 2 to live.
  await editDialog.getByRole('button', { name: 'Deploy Version 2' }).click()
  await page.waitForTimeout(800)

  // --- Share a prompt --------------------------------------------------------
  // The button's name ends in who has access, such as "Only you have access".
  await editDialog.getByRole('button', { name: /^Share / }).click()
  const shareDialog = page.getByRole('dialog', { name: `Share ${NOTES_PROMPT.name}` })
  await shareDialog.waitFor()
  await shareDialog.getByRole('switch').first().click()
  await page.waitForTimeout(500)
  await blurActive(page)
  await settle(page, 400)
  await snapshot(page, 'share-prompt')
  await shoot('share-prompt', { clip: shareDialog, padding: 24 })
  await shareDialog.getByRole('button', { name: 'Save', exact: true }).click()
  await page.waitForTimeout(600)
  await closeDialogs(page)

  // --- Delete a prompt -------------------------------------------------------
  menu = await openRowMenu(page, EXTRA_PROMPTS[0].name)
  await menu.getByRole('menuitem', { name: 'Delete' }).click()
  const deleteDialog = page.getByRole('dialog', { name: 'Delete prompt?' })
  await deleteDialog.waitFor()
  await blurActive(page)
  await settle(page, 400)
  await snapshot(page, 'delete-prompt')
  await shoot('delete-prompt', { clip: deleteDialog, padding: 24 })
  await closeDialogs(page)
}
