/**
 * Choosing a model: the model picker (endpoints, models, search and its empty state, pins,
 * agents), switching models mid-conversation, the Parameters panel, the composer's Thinking
 * control, and presets (empty menu, save, default, edit).
 *
 * Uses the same server as the `chatting` guide: the OpenAI endpoint points at the model
 * stand-in, and `OPENAI_MODELS` lists `gpt-6-luna,gpt-6.2-sol` so a reasoning model is in the list
 * (see the README).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Locator, Page } from 'playwright'
import { DEMO_USER, DESKTOP, mongosh } from '../lib'
import type { ScriptedReply } from '../lib'
import type { GuideContext } from './types'
import { SEED_SCRIPT, blurActive } from './account'
import { send, signUp, waitForReply } from './chatting'

const REPLIES: ScriptedReply[] = [
  {
    match: /product description/i,
    title: 'Water bottle description',
    answers: [
      'Meet the bottle that keeps up with you. Double-wall insulation keeps drinks cold for 24 hours, the leak-proof lid tosses safely into any bag, and the slim shape fits every cup holder.',
    ],
  },
  {
    match: /shorter/i,
    title: 'Water bottle description',
    answers: ['Cold for 24 hours, leak-proof, and slim enough for any cup holder.'],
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
  writeFileSync(resolve(DIAGNOSTICS, `models-${name}.yml`), tree)
}

async function settle(page: Page, ms = 500): Promise<void> {
  await page.mouse.move(1, 1)
  await page.waitForTimeout(ms)
}

async function newChat(page: Page, baseURL: string): Promise<void> {
  await page.goto(`${baseURL}/c/new`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1500)
}

/** The picker's first level: the search box and the endpoint list. */
const pickerMenu = (page: Page): Locator =>
  page
    .getByRole('combobox', { name: 'Search models...' })
    .locator('xpath=ancestor::*[@role="dialog"][1]')

async function openPicker(page: Page): Promise<Locator> {
  await page.getByTestId('model-selector-button').click()
  const menu = pickerMenu(page)
  await menu.waitFor()
  await page.waitForTimeout(500)
  return menu
}

/** Opens an endpoint's model list beside the picker and returns it. */
async function openEndpoint(page: Page, name: string): Promise<Locator> {
  await page
    .getByRole('treeitem', { name: new RegExp(`^${name}`) })
    .first()
    .hover()
  const submenu = page.getByRole('dialog', { name: new RegExp(`^${name}`) })
  await submenu.waitFor()
  await page.waitForTimeout(500)
  return submenu
}

async function closeMenus(page: Page): Promise<void> {
  for (let i = 0; i < 3 && (await page.getByRole('dialog').count()) > 0; i++) {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(250)
  }
}

async function pickModel(page: Page, endpoint: string, model: string): Promise<void> {
  await openPicker(page)
  const submenu = await openEndpoint(page, endpoint)
  await submenu
    .getByRole('option', { name: new RegExp(`^${model.replaceAll('.', '\\.')}( |$)`) })
    .click()
  await page.waitForTimeout(800)
}

async function apiToken(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    return ((await res.json()) as { token: string }).token
  })
}

async function createAgent(page: Page): Promise<void> {
  const token = await apiToken(page)
  const status = await page.evaluate(async (token) => {
    const res = await fetch('/api/agents', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Writing Coach',
        description: 'Gives friendly feedback on drafts',
        instructions: 'Give short, friendly feedback on writing.',
        provider: 'openAI',
        model: 'gpt-6-luna',
        tools: [],
      }),
    })
    return res.status
  }, token)
  if (status >= 300) throw new Error(`creating the demo agent failed with ${status}`)
}

const presetsMenu = (page: Page): Locator => page.getByRole('dialog', { name: 'Presets' })

async function openPresets(page: Page): Promise<Locator> {
  await page.getByTestId('presets-button').click()
  const menu = presetsMenu(page)
  await menu.waitFor()
  await page.waitForTimeout(500)
  return menu
}

/** Saves the current chat settings as a preset from the presets menu header. */
async function savePreset(
  page: Page,
  title: string,
  shotName?: string,
  shoot?: GuideContext['shoot'],
) {
  const menu = await openPresets(page)
  await menu.getByRole('button', { name: 'Save as preset' }).click()
  const dialog = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('textbox').first() })
    .last()
  await dialog.waitFor()
  const name = dialog.getByRole('textbox').first()
  await name.fill(title)
  await settle(page, 400)
  await snapshot(page, `save-preset-${title}`)
  if (shotName && shoot) {
    await shoot(shotName, { clip: dialog, padding: 24 })
  }
  await dialog.getByRole('button', { name: 'Save' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await closeMenus(page)
  await page.waitForTimeout(500)
}

export default async function models({ page, baseURL, mongoURI, shoot, startModel }: GuideContext) {
  await startModel(REPLIES)
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed' })
  await createAgent(page)

  // --- The picker -----------------------------------------------------------
  await newChat(page, baseURL)
  if (process.env.GUIDE_STEPS?.trim() === 'pinned-sidebar') {
    await openPicker(page)
    const openai = await openEndpoint(page, 'OpenAI')
    const row = openai.getByRole('option', { name: /^gpt-6\.2-sol/ })
    await row.hover()
    await page.waitForTimeout(400)
    await row.getByRole('button', { name: 'Pin' }).click()
    await page.waitForTimeout(600)
    await closeMenus(page)
    await newChat(page, baseURL)
    await page.getByText('Pinned', { exact: true }).first().waitFor({ timeout: 15_000 })
    await settle(page, 600)
    await snapshot(page, 'pinned-sidebar-chat')
    await shoot('pinned-sidebar-chat')
    return
  }

  await page.setViewportSize({ width: DESKTOP.width, height: 920 })
  const menu = await openPicker(page)
  const openai = await openEndpoint(page, 'OpenAI')
  await snapshot(page, 'picker')
  await page.mouse.move(640, 760)
  await page.waitForTimeout(300)
  await openEndpoint(page, 'OpenAI')
  await shoot('model-picker', {
    clip: [page.getByTestId('model-selector-button'), menu, openai],
    padding: 24,
    paddingBottom: 14,
  })

  // --- Pin a model ----------------------------------------------------------
  const row = openai.getByRole('option', { name: /^gpt-6\.2-sol/ })
  await row.hover()
  await page.waitForTimeout(400)
  await snapshot(page, 'pin')
  await shoot('pin-model', {
    clip: [page.getByTestId('model-selector-button'), menu, openai],
    padding: 24,
    paddingBottom: 14,
  })
  await row.getByRole('button', { name: 'Pin' }).click()
  await page.waitForTimeout(600)
  await closeMenus(page)
  await page.setViewportSize(DESKTOP)

  // --- Agents in the picker -------------------------------------------------
  await openPicker(page)
  const agents = await openEndpoint(page, 'My agents')
  await snapshot(page, 'agents')
  await shoot('picker-agents', {
    clip: [page.getByTestId('model-selector-button'), pickerMenu(page), agents],
    padding: 24,
  })
  await closeMenus(page)

  // --- Search and its empty state -------------------------------------------
  await openPicker(page)
  await page.keyboard.type('gpt-6')
  await page.waitForTimeout(800)
  await settle(page, 300)
  await snapshot(page, 'search')
  await shoot('picker-search', {
    clip: [page.getByTestId('model-selector-button'), pickerMenu(page)],
    padding: 24,
  })
  await page.keyboard.press('Control+A')
  await page.keyboard.type('llama')
  await page.waitForTimeout(800)
  await settle(page, 300)
  await snapshot(page, 'no-results')
  await shoot('picker-no-results', {
    clip: [page.getByTestId('model-selector-button'), pickerMenu(page)],
    padding: 24,
  })
  await closeMenus(page)

  // --- The pinned model in the sidebar ----------------------------------------
  await newChat(page, baseURL)
  await page.getByText('Pinned', { exact: true }).first().waitFor({ timeout: 15_000 })
  await settle(page, 600)
  await snapshot(page, 'pinned-sidebar-chat')
  await shoot('pinned-sidebar-chat')

  // --- Switch models mid-conversation ------------------------------------------
  await send(page, 'Write a product description for an insulated water bottle.')
  await waitForReply(page)
  await page.getByText('Water bottle description').first().waitFor({ timeout: 30_000 })
  await pickModel(page, 'OpenAI', 'gpt-6.2-sol')
  await send(page, 'Make it shorter.')
  await page.getByText('Cold for 24 hours, leak-proof').waitFor({ timeout: 60_000 })
  await waitForReply(page)
  await settle(page, 800)
  await snapshot(page, 'switched')
  await shoot('switch-model')

  // --- Parameters --------------------------------------------------------------
  await newChat(page, baseURL)
  await pickModel(page, 'OpenAI', 'gpt-6-luna')
  await page.getByRole('button', { name: 'Parameters' }).first().click()
  const temperature = page.getByRole('slider').first()
  await temperature.waitFor()
  await page.waitForTimeout(800)
  await blurActive(page)
  await settle(page, 400)
  await temperature.focus()
  for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(400)
  await blurActive(page)
  await settle(page, 400)
  await snapshot(page, 'parameters')
  await shoot('parameters-panel')

  const reset = page.getByRole('button', { name: 'Reset Model parameters' })
  await reset.scrollIntoViewIfNeeded()
  await settle(page, 600)
  await snapshot(page, 'parameters-bottom')
  const saveAs = page.getByRole('button', { name: 'Save as preset' }).last()
  await shoot('parameters-reset', { clip: [reset, saveAs], padding: 32 })
  await reset.click()
  await page.waitForTimeout(500)

  // --- Thinking control for a reasoning model -----------------------------------
  await newChat(page, baseURL)
  await pickModel(page, 'OpenAI', 'gpt-6.2-sol')
  const thinking = page.getByRole('button', { name: /^Thinking/ }).first()
  await thinking.waitFor({ timeout: 15_000 })
  await thinking.click()
  const levels = page.getByRole('dialog', { name: /^Thinking/ })
  await levels.waitFor()
  await levels.getByRole('button', { name: 'Auto' }).click()
  await levels.getByRole('radio', { name: 'High', exact: true }).click()
  await page.waitForTimeout(600)
  await snapshot(page, 'thinking')
  const composer = page.getByTestId('text-input').locator('xpath=ancestor::form[1]')
  await shoot('thinking-control', { clip: [composer, levels], padding: 24 })
  await closeMenus(page)

  // --- Switch with @ in the message box ------------------------------------------
  await newChat(page, baseURL)
  await pickModel(page, 'OpenAI', 'gpt-6-luna')
  await page.getByTestId('text-input').click()
  await page.keyboard.type('@gpt')
  await page.waitForTimeout(1000)
  await snapshot(page, 'mention')
  const suggestions = page.getByRole('listbox', { name: /^Mention an endpoint/ })
  const mentionComposer = page.getByTestId('text-input').locator('xpath=ancestor::form[1]')
  const mentionSearch = page.getByRole('combobox', { name: /^Mention an endpoint/ })
  await shoot('mention-model', { clip: [mentionSearch, suggestions, mentionComposer], padding: 24 })
  await page.keyboard.press('Escape')
  await page.getByTestId('text-input').fill('')

  // --- Presets -------------------------------------------------------------------
  await newChat(page, baseURL)
  await openPresets(page)
  await settle(page, 300)
  await snapshot(page, 'presets-empty')
  await shoot('presets-empty', {
    clip: [page.getByTestId('presets-button'), presetsMenu(page)],
    padding: 24,
  })
  await closeMenus(page)

  await pickModel(page, 'OpenAI', 'gpt-6-luna')
  await savePreset(page, 'Product copywriter', 'save-preset', shoot)
  await pickModel(page, 'OpenAI', 'gpt-6.2-sol')
  await savePreset(page, 'Code reviewer')

  await openPresets(page)
  const firstRow = page
    .getByTestId(/^preset-item-/)
    .first()
    .locator('xpath=..')
  await firstRow.hover()
  await firstRow.getByRole('button', { name: 'Pin' }).click()
  const toast = page.getByText(/is now the default preset/, { exact: false }).first()
  await toast.waitFor()
  await snapshot(page, 'default-toast')
  // The confirmation toast stays up for a while; a reload clears it and reads the default back.
  await closeMenus(page)
  await page.reload()
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1500)
  await page.setViewportSize({ width: DESKTOP.width, height: 920 })
  const reopened = await openPresets(page)
  await reopened.getByText(/^Default:/).waitFor()
  await firstRow.hover()
  await page.waitForTimeout(400)
  await snapshot(page, 'presets-menu')
  await shoot('presets-menu', {
    clip: [page.getByTestId('presets-button'), reopened],
    padding: 24,
    paddingBottom: 14,
  })
  await page.setViewportSize(DESKTOP)

  await firstRow.getByRole('button', { name: 'Edit' }).click()
  const edit = page.getByRole('dialog').last()
  await edit.waitFor()
  await page.waitForTimeout(800)
  await blurActive(page)
  await settle(page, 400)
  await snapshot(page, 'edit-preset')
  await shoot('edit-preset')
  await closeMenus(page)
}
