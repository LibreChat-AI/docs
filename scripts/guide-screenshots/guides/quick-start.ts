/**
 * Quick Start screenshots: the "Set API key for OpenAI" modal dialog and a configured
 * custom endpoint (OpenRouter) with its fetched models open in the model picker.
 *
 * Run with GUIDE_STEPS=set-api-key (with OPENAI_API_KEY=user_provided) and
 * GUIDE_STEPS=custom-endpoint (with endpoints.custom configured in librechat.yaml).
 */
import type { Locator, Page } from 'playwright'
import { DEMO_USER, mongosh } from '../lib'
import { SEED_SCRIPT, blurActive } from './account'
import { signUp } from './chatting'
import type { GuideContext } from './types'

const OUTPUT_DIR = 'public/images/quick_start'

const OPENROUTER_MODELS = [
  'meta-llama/llama-3.3-70b-instruct',
  'anthropic/claude-sonnet-5-6',
  'openai/gpt-6-luna',
  'google/gemini-3.8-flash',
]

const pickerMenu = (page: Page): Locator =>
  page
    .getByRole('combobox', { name: 'Search models...' })
    .locator('xpath=ancestor::*[@role="dialog"][1]')

async function openPicker(page: Page): Promise<Locator> {
  await page.getByTestId('model-selector-button').click()
  const menu = pickerMenu(page)
  await menu.waitFor({ timeout: 15_000 })
  await page.waitForTimeout(500)
  return menu
}

async function openEndpoint(page: Page, name: string): Promise<Locator> {
  await page
    .getByRole('treeitem', { name: new RegExp(`^${name}`) })
    .first()
    .hover()
  const submenu = page.getByRole('dialog', { name: new RegExp(`^${name}`) })
  await submenu.waitFor({ timeout: 15_000 })
  await page.waitForTimeout(500)
  return submenu
}

export default async function quickStart({
  page,
  baseURL,
  mongoURI,
  shoot,
  startModel,
}: GuideContext) {
  const rawSteps = (process.env.GUIDE_STEPS ?? '')
    .split(',')
    .map((one) => one.trim())
    .filter(Boolean)
  const steps = new Set(rawSteps.length > 0 ? rawSteps : ['set-api-key'])

  if (steps.has('custom-endpoint')) {
    await startModel([], { models: OPENROUTER_MODELS })
  }

  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })

  await page.goto(`${baseURL}/c/new`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1200)

  if (steps.has('set-api-key')) {
    const menu = await openPicker(page)
    const openaiRow = menu.getByRole('treeitem', { name: /^OpenAI/ }).first()
    await openaiRow.hover()
    await page.waitForTimeout(300)
    const gear = openaiRow.getByRole('button').first()
    await gear.click()

    const dialog = page.getByRole('dialog').filter({ hasText: 'Set API key for OpenAI' }).last()
    await dialog.waitFor({ timeout: 15_000 })
    await blurActive(page)
    await page.mouse.move(1, 1)
    await page.waitForTimeout(500)
    await shoot('set-api-key-dialog', { clip: dialog, padding: 24, outputDir: OUTPUT_DIR })
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden', timeout: 10_000 })
    await page.waitForTimeout(300)
  }

  if (steps.has('custom-endpoint')) {
    const menu = await openPicker(page)
    const openrouter = await openEndpoint(page, 'OpenRouter')
    await page.mouse.move(640, 760)
    await page.waitForTimeout(300)
    await openEndpoint(page, 'OpenRouter')
    await shoot('custom-endpoint-picker', {
      clip: [page.getByTestId('model-selector-button'), menu, openrouter],
      padding: 24,
      outputDir: OUTPUT_DIR,
    })
  }
}
