/**
 * Model provider configuration screenshots:
 * - Google Set API key dialog (`google-user-key`, for pre_configured_ai/google.mdx)
 * - AWS Bedrock region selector in Parameters (`bedrock-regions`, for pre_configured_ai/bedrock.mdx)
 *
 * Server settings:
 * - `GOOGLE_KEY=user_provided`
 * - `BEDROCK_AWS_DEFAULT_REGION=us-east-1`, `BEDROCK_AWS_BEARER_TOKEN=demo-bedrock-bearer`
 * - `librechat.yaml` with `endpoints.bedrock.availableRegions: ['us-east-1', 'us-west-2']`.
 */
import type { Locator, Page } from 'playwright'
import { DEMO_USER, mongosh } from '../lib'
import type { GuideContext } from './types'
import { SEED_SCRIPT, blurActive } from './account'
import { signUp } from './chatting'

const OUTPUT_DIR = 'public/images/configuration/providers'

async function newChat(page: Page, baseURL: string): Promise<void> {
  await page.goto(`${baseURL}/c/new`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1200)
}

const pickerMenu = (page: Page): Locator =>
  page
    .getByRole('combobox', { name: 'Search models...' })
    .locator('xpath=ancestor::*[@role="dialog"][1]')

async function openPicker(page: Page): Promise<Locator> {
  await page.getByTestId('model-selector-button').click()
  const menu = pickerMenu(page)
  await menu.waitFor()
  await page.waitForTimeout(400)
  return menu
}

async function closeMenus(page: Page): Promise<void> {
  for (let i = 0; i < 4 && (await page.getByRole('dialog').count()) > 0; i++) {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(250)
  }
}

async function pickModel(page: Page, endpoint: string, model: string): Promise<void> {
  await openPicker(page)
  const escapedEp = endpoint.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')
  await page
    .getByRole('treeitem', { name: new RegExp(`^${escapedEp}`) })
    .first()
    .hover()
  const submenu = page.getByRole('dialog', { name: new RegExp(`^${escapedEp}`) })
  await submenu.waitFor()
  await page.waitForTimeout(400)
  const escapedModel = model.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')
  await submenu.getByRole('option', { name: new RegExp(`^${escapedModel}(\\s|$)`) }).click()
  await page.waitForTimeout(600)
}

export default async function modelProviders({ page, baseURL, mongoURI, shoot }: GuideContext) {
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)

  // 1. Google user_provided Set API key dialog
  await newChat(page, baseURL)
  await openPicker(page)
  await page.getByRole('button', { name: 'Set API key Google' }).click()
  const keyDialog = page.getByRole('dialog').last()
  await keyDialog.waitFor()
  await page.waitForTimeout(500)
  await blurActive(page)
  await shoot('google-user-key', { clip: keyDialog, padding: 24, outputDir: OUTPUT_DIR })
  await closeMenus(page)

  // 2. AWS Bedrock Region dropdown in Parameters panel
  await newChat(page, baseURL)
  await pickModel(page, 'AWS Bedrock', 'global.anthropic.claude-sonnet-4-6')
  await page.getByRole('button', { name: 'Parameters' }).first().click()
  await page.waitForTimeout(700)
  const regionButton = page.getByRole('combobox', { name: /region/i }).first()
  await regionButton.waitFor({ timeout: 10_000 })
  await regionButton.scrollIntoViewIfNeeded()
  await regionButton.click()
  await page.waitForTimeout(400)
  const panel = page.locator('[data-panel-id], aside').last()
  const panelVisible = await panel.isVisible().catch(() => false)
  if (panelVisible) {
    await shoot('bedrock-regions', { clip: panel, padding: 16, outputDir: OUTPUT_DIR })
  } else {
    await shoot('bedrock-regions', { outputDir: OUTPUT_DIR })
  }
  await closeMenus(page)
}
