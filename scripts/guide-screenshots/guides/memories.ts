/**
 * Memories: empty Memories tab in Settings, enabling the Memory tool from the
 * composer palette, saving memories in chat (showing the inline memory step),
 * viewing and searching saved memories with the usage bar, creating, editing
 * and deleting a memory, and pausing memory with Reference saved memories.
 *
 * Uses the `chatting` server and model stand-in with a `memory` block in
 * `librechat.yaml` (`disabled: false`, `tokenLimit: 2000`, `personalize: true`).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Page } from 'playwright'
import { DEMO_USER, mongosh } from '../lib'
import type { ScriptedReply } from '../lib'
import type { GuideContext } from './types'
import {
  SEED_SCRIPT,
  blurActive,
  openSettings,
  settingsContentHeight,
  settingsPanel,
} from './account'
import { send, signUp, waitForReply } from './chatting'

const REMEMBER_PROMPT = 'Remember that I prefer metric units and work as a product designer.'

const REPLIES: ScriptedReply[] = [
  {
    match: /metric units/i,
    title: 'Save preferences',
    toolCalls: [
      {
        name: 'set_memory',
        args: {
          key: 'units',
          value: 'Prefers metric units (kilometers, Celsius, kilograms).',
        },
      },
      {
        name: 'set_memory',
        args: {
          key: 'role',
          value: 'Works as a product designer.',
        },
      },
    ],
    answers: [
      'Got it. I saved both to your memories:\n\n- **Units:** Metric (kilometers, Celsius, kilograms).\n- **Role:** Product designer.\n\nI will keep these in mind in future conversations.',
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
  writeFileSync(resolve(DIAGNOSTICS, `memories-${name}.yml`), tree)
}

async function settle(page: Page, ms = 500): Promise<void> {
  await blurActive(page)
  await page.mouse.move(1, 1)
  await page.waitForTimeout(ms)
}

async function closeDialogs(page: Page): Promise<void> {
  for (let i = 0; i < 3 && (await page.getByRole('dialog').count()) > 0; i++) {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
  }
}

const topDialog = (page: Page) => page.locator('[role="dialog"][data-state="open"]').last()

export default async function memories({
  page,
  baseURL,
  mongoURI,
  shoot,
  startModel,
}: GuideContext) {
  await startModel(REPLIES)
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  // Switch the demo account to a regular user so no admin-only controls show.
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })
  await page.reload()
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1200)

  // --- Empty Memories tab in Settings ---------------------------------------
  await openSettings(page, 'Memories')
  await page.getByText('No memories yet', { exact: true }).waitFor()
  await settle(page, 600)
  await snapshot(page, 'memories-empty')
  await shoot('memories-empty', {
    clip: settingsPanel(page),
    padding: 0,
    maxHeight: await settingsContentHeight(page, 40),
  })
  await closeDialogs(page)

  // --- Turning on the Memory tool from the composer + menu ------------------
  await page.goto(`${baseURL}/c/new`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1000)
  const composer = page
    .getByTestId('text-input')
    .locator('xpath=ancestor::*[.//button[@aria-label="Attach and tools"]][1]')
  await page.getByRole('button', { name: 'Attach and tools' }).click()
  const toolsMenu = page.getByRole('dialog', { name: 'Attach and tools' })
  await toolsMenu.waitFor()
  const memoryOption = toolsMenu.getByRole('button', { name: 'Memory', exact: true }).first()
  await memoryOption.waitFor()
  await memoryOption.hover()
  await page.waitForTimeout(300)
  await snapshot(page, 'composer-memory-menu')
  await shoot('composer-memory-menu', { clip: [composer, toolsMenu], padding: 24 })

  // Enable Memory and send a message asking the model to remember two facts.
  await memoryOption.click()
  await page.waitForTimeout(300)
  // Close the palette if it stays open after toggling a tool.
  if (await toolsMenu.isVisible()) {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(200)
  }
  await send(page, REMEMBER_PROMPT)
  await page.getByText('I saved both to your memories').waitFor({ timeout: 60_000 })
  await waitForReply(page)
  await page.waitForTimeout(600)

  // Expand the grouped action step and the first saved memory so both rows and a value are visible.
  const actionsToggle = page.getByRole('button', { name: /Ran 2 actions/i }).first()
  await actionsToggle.click()
  await page.waitForTimeout(400)
  const savedUnits = page.getByRole('button', { name: /Saved memory.*units/i }).first()
  await savedUnits.click()
  await page.getByText('Prefers metric units (kilometers, Celsius, kilograms).').waitFor()
  await settle(page, 600)
  await snapshot(page, 'chat-memory-saved')
  await shoot('chat-memory-saved')

  // --- Create a memory manually in Settings > Memories ----------------------
  await openSettings(page, 'Memories')
  const panel = settingsPanel(page)
  await panel.getByText('units', { exact: true }).waitFor()
  await panel.getByRole('button', { name: 'Create Memory' }).click()
  const createDialog = topDialog(page)
  await createDialog.getByText('Create Memory', { exact: true }).waitFor()
  await createDialog.locator('#memory-key').fill('response_style')
  await createDialog.locator('#memory-value').fill('Prefers short answers with bullet points.')
  await settle(page, 400)
  await snapshot(page, 'create-memory')
  await shoot('create-memory', { clip: createDialog, padding: 0 })

  await createDialog.getByRole('button', { name: 'Create Memory' }).click()
  await panel.getByText('response_style', { exact: true }).waitFor({ timeout: 15_000 })
  // Wait for the success toast to clear before capturing the populated list.
  await page.waitForTimeout(5500)
  await settle(page, 500)
  await snapshot(page, 'memories-tab')
  await shoot('memories-tab', {
    clip: panel,
    padding: 0,
    maxHeight: await settingsContentHeight(page, 40),
  })

  // --- Edit a memory --------------------------------------------------------
  const roleRow = panel
    .locator('div.group')
    .filter({ has: page.getByText('role', { exact: true }) })
    .first()
  await roleRow.hover()
  await page.waitForTimeout(300)
  await roleRow.getByRole('button', { name: 'Edit' }).click()
  const editDialog = topDialog(page)
  await editDialog.getByText('Edit Memory', { exact: true }).waitFor()
  await editDialog.locator('#memory-value').fill('Works as a product designer on a team of eight.')
  await settle(page, 400)
  await snapshot(page, 'edit-memory')
  await shoot('edit-memory', { clip: editDialog, padding: 0 })

  await editDialog.getByRole('button', { name: 'Save', exact: true }).click()
  await panel
    .getByText('Works as a product designer on a team of eight.', { exact: true })
    .waitFor({ timeout: 15_000 })
  await page.waitForTimeout(5500)

  // --- Delete a memory ------------------------------------------------------
  const styleRow = panel
    .locator('div.group')
    .filter({ has: page.getByText('response_style', { exact: true }) })
    .first()
  await styleRow.hover()
  await page.waitForTimeout(300)
  await styleRow.getByRole('button', { name: 'Delete' }).click()
  const deleteDialog = topDialog(page)
  await deleteDialog.getByText('Delete Memory', { exact: true }).waitFor()
  await settle(page, 400)
  await snapshot(page, 'delete-memory')
  await shoot('delete-memory', { clip: deleteDialog, padding: 0 })
  await deleteDialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.waitForTimeout(400)

  // --- Turn off Reference saved memories ------------------------------------
  const toggle = panel.getByRole('switch', { name: 'Reference saved memories' })
  await toggle.click()
  await page.waitForTimeout(5500)
  await settle(page, 500)
  await snapshot(page, 'memories-off')
  await shoot('memories-off', {
    clip: panel,
    padding: 0,
    maxHeight: await settingsContentHeight(page, 40),
  })

  // Turn it back on before finishing.
  await toggle.click()
  await page.waitForTimeout(400)
  await closeDialogs(page)
}
