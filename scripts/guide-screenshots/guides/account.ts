/**
 * Shared steps for guides that start from a signed-in demo account instead of
 * walking through sign-up themselves.
 */
import { resolve } from 'node:path'
import type { Page } from 'playwright'
import { DEMO_USER, extractLink, mongosh } from '../lib'
import type { GuideContext } from './types'

export const SEED_SCRIPT = resolve(process.cwd(), 'scripts/guide-screenshots/seed.js')

export async function signIn(page: Page, baseURL: string, password = DEMO_USER.password) {
  await page.goto(`${baseURL}/login`)
  await page.locator('#email').fill(DEMO_USER.email)
  await page.locator('#password').fill(password)
  await page.getByTestId('login-button').click()
}

/**
 * Deletes any earlier demo account, signs up through the UI, follows the
 * verification link, signs in, and seeds the demo conversations.
 */
export async function freshDemoAccount(
  { page, baseURL, mongoURI, mail }: GuideContext,
  seed: Record<string, string> = {},
): Promise<string | undefined> {
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })

  await page.goto(`${baseURL}/register`)
  await page.getByRole('heading', { name: 'Create your account' }).waitFor({ timeout: 30_000 })
  await page.getByTestId('name').fill(DEMO_USER.name)
  await page.getByTestId('username').fill(DEMO_USER.username)
  await page.getByTestId('email').fill(DEMO_USER.email)
  await page.getByTestId('password').fill(DEMO_USER.password)
  await page.getByTestId('confirm_password').fill(DEMO_USER.password)
  const seen = mail.count
  await page.locator('button[type="submit"]').click()
  const verifyMail = await mail.waitFor(DEMO_USER.email, seen)
  await page.goto(extractLink(verifyMail.data, '/verify', baseURL))
  await page.getByRole('button', { name: 'Confirm email' }).click()
  await page.getByRole('heading', { name: 'Email verified' }).waitFor({ timeout: 30_000 })

  const seeded = mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'seed',
    ...seed,
  })

  await signIn(page, baseURL)
  await page.waitForURL(/\/c\//, { timeout: 30_000 })
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1000)
  return seeded.match(/FIRST_CONVERSATION=(\S+)/)?.[1]
}

/** The visible Settings panel (the dialog element itself is a zero-size wrapper). */
export const settingsPanel = (page: Page) =>
  page
    .getByRole('button', { name: 'Close Settings' })
    .locator('xpath=ancestor::div[contains(@class, "rounded-theme-surface")][1]')

/** Opens Settings from the account menu and selects `tab` when given. */
export async function openSettings(page: Page, tab?: string): Promise<void> {
  await page.getByTestId('nav-user').click()
  await page.getByRole('menuitem', { name: 'Settings' }).click()
  await page.getByRole('tablist').first().waitFor()
  if (tab) {
    await selectTab(page, tab)
  }
  await page.waitForTimeout(500)
}

export async function selectTab(page: Page, tab: string): Promise<void> {
  await page.getByRole('tab', { name: tab, exact: true }).click()
  await page.waitForTimeout(500)
}

export async function blurActive(page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
}

/**
 * Height in CSS pixels from the top of the Settings panel to the end of
 * whatever it shows (tab list or the active tab's rows), plus a margin, so a
 * shot of a short tab does not end in empty space.
 */
export async function settingsContentHeight(page: Page, margin = 28): Promise<number> {
  const panel = settingsPanel(page)
  return panel.evaluate((root, gap) => {
    const { top } = root.getBoundingClientRect()
    let bottom = 0
    for (const el of root.querySelectorAll('[role="tabpanel"] *, [role="tablist"] > *')) {
      const rect = el.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        bottom = Math.max(bottom, rect.bottom)
      }
    }
    return Math.ceil(bottom - top + gap)
  }, margin)
}
