/**
 * Getting started: sign-up, email verification, password reset, two-factor
 * setup and sign-in, then a tour of the interface.
 *
 * Needs a server with email pointed at the mail sink and
 * ENFORCE_TWO_FACTOR_AUTHENTICATION=true (see the README), so the two-factor
 * setup screens appear during the first sign-in.
 */
import { resolve } from 'node:path'
import type { Page } from 'playwright'
import { DEMO_USER, base32Decode, extractLink, mongosh, totp } from '../lib'
import type { GuideContext } from './types'

const SEED_SCRIPT = resolve(process.cwd(), 'scripts/guide-screenshots/seed.js')

/** The centered column every auth screen renders in. */
const authCard = (page: Page) => page.locator('main > div').first()

async function waitForAuthHeading(page: Page, text: string | RegExp): Promise<void> {
  await page.getByRole('heading', { name: text }).first().waitFor({ timeout: 30_000 })
  // Let the card settle into its final position.
  await page.waitForTimeout(500)
}

async function blurActive(page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
}

async function signIn(page: Page, baseURL: string, password: string): Promise<void> {
  await page.goto(`${baseURL}/login`)
  await page.locator('#email').fill(DEMO_USER.email)
  await page.locator('#password').fill(password)
  await page.getByTestId('login-button').click()
}

/** Waits until the current 30 s TOTP window has at least 8 s left, then returns its code. */
async function freshCode(page: Page, secret: Buffer): Promise<string> {
  const remaining = 30 - (Math.floor(Date.now() / 1000) % 30)
  if (remaining < 8) {
    await page.waitForTimeout((remaining + 1) * 1000)
  }
  return totp(secret)
}

async function typeCode(page: Page, code: string): Promise<void> {
  const input = page.locator('input[data-input-otp]').first()
  await input.click()
  await page.keyboard.type(code)
}

export default async function gettingStarted({
  page,
  baseURL,
  mongoURI,
  mail,
  shoot,
}: GuideContext) {
  const card = authCard(page)
  const steps = new Set(
    (process.env.GUIDE_STEPS ?? '')
      .split(',')
      .map((one) => one.trim())
      .filter(Boolean),
  )

  if (steps.has('auth-screens')) {
    await page.goto(`${baseURL}/login`)
    await waitForAuthHeading(page, /welcome|sign in/i)
    await page.getByRole('link', { name: /Continue with Google/i }).waitFor({ timeout: 15_000 })
    await blurActive(page)
    await page.mouse.move(1, 1)
    await page.waitForTimeout(400)
    await shoot('sign-in-providers', {
      clip: card,
      outputDir: 'public/images/features/authentication',
    })

    await page.goto(`${baseURL}/forgot-password`)
    await waitForAuthHeading(page, 'Reset your password')
    await page.locator('#email').waitFor({ timeout: 15_000 })
    await blurActive(page)
    await page.mouse.move(1, 1)
    await page.waitForTimeout(400)
    await shoot('password-reset-request', {
      clip: card,
      outputDir: 'public/images/features/password_reset',
    })
    return
  }

  if (steps.has('sign-ups-closed')) {
    await page.goto(`${baseURL}/register`)
    await waitForAuthHeading(page, 'Sign-ups are closed')
    await blurActive(page)
    await shoot('sign-ups-closed', { clip: card })
    return
  }

  if (steps.has('interface-new-chat')) {
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await page.goto(`${baseURL}/register`)
    await waitForAuthHeading(page, 'Create your account')
    await page.getByTestId('name').fill(DEMO_USER.name)
    await page.getByTestId('username').fill(DEMO_USER.username)
    await page.getByTestId('email').fill(DEMO_USER.email)
    await page.getByTestId('password').fill(DEMO_USER.password)
    await page.getByTestId('confirm_password').fill(DEMO_USER.password)
    const seen = mail.count
    await page.locator('button[type="submit"]').click()

    // Support both the documented getting-started server (email verification + enforced 2FA)
    // and servers with email/2FA disabled.
    const checkEmail = page.getByRole('heading', { name: 'Check your email' }).first()
    const chatComposer = page.getByTestId('text-input')
    const signInHeading = page.getByRole('heading', { name: /welcome|sign in/i }).first()
    const twoFactorHeading = page.getByRole('heading', { name: 'Set up two-factor' }).first()
    await checkEmail.or(chatComposer).or(signInHeading).or(twoFactorHeading).waitFor({
      timeout: 30_000,
    })

    if (await checkEmail.isVisible().catch(() => false)) {
      const verifyMail = await mail.waitFor(DEMO_USER.email, seen)
      await page.goto(extractLink(verifyMail.data, '/verify', baseURL))
      await waitForAuthHeading(page, 'Confirm your email')
      await page.getByRole('button', { name: 'Confirm email' }).click()
      await waitForAuthHeading(page, 'Email verified')
      await signIn(page, baseURL, DEMO_USER.password)
      await chatComposer.or(twoFactorHeading).waitFor({ timeout: 30_000 })
    } else if (await signInHeading.isVisible().catch(() => false)) {
      await signIn(page, baseURL, DEMO_USER.password)
      await chatComposer.or(twoFactorHeading).waitFor({ timeout: 30_000 })
    }

    if (await twoFactorHeading.isVisible().catch(() => false)) {
      await page.getByRole('button', { name: 'Generate QR code' }).click()
      await page.locator('[data-testid="two-factor-setup-phase"] svg').first().waitFor()
      const secretText = (
        await page.getByTestId('two-factor-setup-phase').locator('.font-mono').first().innerText()
      ).replaceAll(/\s+/g, '')
      if (!secretText) {
        throw new Error('Could not read the two-factor secret from the setup screen')
      }
      const secret = base32Decode(secretText)
      await page.getByRole('button', { name: 'Next' }).click()
      await waitForAuthHeading(page, 'Enter the 6-digit code')
      await typeCode(page, await freshCode(page, secret))
      await page.getByRole('button', { name: 'Verify' }).click()
      await waitForAuthHeading(page, 'Save your backup codes')
      const download = page.waitForEvent('download')
      await page.getByRole('button', { name: 'Download' }).click()
      await download
      await page.getByRole('button', { name: 'Continue' }).click()
    }

    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed' })
    await page.goto(`${baseURL}/c/new`)
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await page.waitForTimeout(1500)
    await blurActive(page)
    await page.mouse.move(1, 1)
    await page.waitForTimeout(400)
    await shoot('interface-new-chat-screen')
    return
  }

  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })

  // --- Sign in screen -------------------------------------------------------
  await page.goto(`${baseURL}/login`)
  await waitForAuthHeading(page, /welcome|sign in/i)
  await shoot('sign-in', { clip: card })

  await page.locator('#email').fill(DEMO_USER.email)
  await page.locator('#password').fill('not-the-password')
  await page.getByTestId('login-button').click()
  await page.getByRole('alert').first().waitFor()
  await blurActive(page)
  await shoot('sign-in-error', { clip: card })

  // --- Sign up --------------------------------------------------------------
  await page.goto(`${baseURL}/register`)
  await waitForAuthHeading(page, 'Create your account')
  await page.getByTestId('name').fill(DEMO_USER.name)
  await page.getByTestId('username').fill(DEMO_USER.username)
  await page.getByTestId('email').fill(DEMO_USER.email)
  await page.getByTestId('password').fill(DEMO_USER.password)
  await page.getByTestId('confirm_password').fill(DEMO_USER.password)
  await blurActive(page)
  await shoot('sign-up', { clip: card })

  let seen = mail.count
  await page.locator('button[type="submit"]').click()
  await waitForAuthHeading(page, 'Check your email')
  await shoot('sign-up-check-email', { clip: card })

  // --- Email verification ---------------------------------------------------
  const verifyMail = await mail.waitFor(DEMO_USER.email, seen)
  await page.goto(extractLink(verifyMail.data, '/verify', baseURL))
  await waitForAuthHeading(page, 'Confirm your email')
  await shoot('verify-email', { clip: card })
  await page.getByRole('button', { name: 'Confirm email' }).click()
  await waitForAuthHeading(page, 'Email verified')
  await shoot('verify-email-success', { clip: card })

  // --- Password reset -------------------------------------------------------
  await page.goto(`${baseURL}/forgot-password`)
  await waitForAuthHeading(page, 'Reset your password')
  await page.locator('#email').fill(DEMO_USER.email)
  await blurActive(page)
  await shoot('forgot-password', { clip: card })
  seen = mail.count
  await page.locator('button[type="submit"]').click()
  await waitForAuthHeading(page, 'Check your email')
  await shoot('forgot-password-sent', { clip: card })

  const resetMail = await mail.waitFor(DEMO_USER.email, seen)
  await page.goto(extractLink(resetMail.data, '/reset-password', baseURL))
  await waitForAuthHeading(page, 'Set a new password')
  await page.locator('#password').fill(DEMO_USER.newPassword)
  await page.locator('#confirm_password').fill(DEMO_USER.newPassword)
  await blurActive(page)
  await shoot('reset-password', { clip: card })
  await page.locator('button[type="submit"]').click()
  await waitForAuthHeading(page, 'Password updated')
  await shoot('reset-password-success', { clip: card })

  // --- Two-factor setup (required by the server for this run) ---------------
  const seeded = mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed' })
  const conversationId = seeded.match(/FIRST_CONVERSATION=(\S+)/)?.[1]

  await signIn(page, baseURL, DEMO_USER.newPassword)
  await waitForAuthHeading(page, 'Set up two-factor')
  await shoot('two-factor-setup-start', { clip: card })
  await page.getByRole('button', { name: 'Generate QR code' }).click()
  await page.locator('[data-testid="two-factor-setup-phase"] svg').first().waitFor()
  await page.waitForTimeout(300)
  await shoot('two-factor-setup-qr', { clip: card })

  // The secret is shown in groups of four under the QR code.
  const secretText = (
    await page.getByTestId('two-factor-setup-phase').locator('.font-mono').first().innerText()
  ).replaceAll(/\s+/g, '')
  if (!secretText) {
    throw new Error('Could not read the two-factor secret from the setup screen')
  }
  const secret = base32Decode(secretText)

  await page.getByRole('button', { name: 'Next' }).click()
  await waitForAuthHeading(page, 'Enter the 6-digit code')
  await typeCode(page, await freshCode(page, secret))
  await blurActive(page)
  await shoot('two-factor-setup-verify', { clip: card })
  await page.getByRole('button', { name: 'Verify' }).click()
  await waitForAuthHeading(page, 'Save your backup codes')
  await shoot('two-factor-setup-backup', { clip: card })

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download' }).click()
  await download
  await page.getByRole('button', { name: 'Continue' }).click()

  // --- Interface tour -------------------------------------------------------
  await page.waitForURL(/\/c\//, { timeout: 30_000 })
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1500)
  await shoot('interface-new-chat-screen')

  if (conversationId) {
    await page.goto(`${baseURL}/c/${conversationId}`)
    await page.getByText('Here is a simple plan').waitFor({ timeout: 30_000 })
    await page.waitForTimeout(2500)
    await shoot('interface-conversation')
  }

  const picker = page.getByRole('button', { name: 'Select a model' }).first()
  await picker.click()
  const popover = page.locator(`[id="${await picker.getAttribute('aria-controls')}"]`)
  await popover.getByText('OpenAI', { exact: true }).first().hover()
  await page.waitForTimeout(800)
  await shoot('interface-model-picker')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')

  await page.getByTestId('nav-user').click()
  await page.getByRole('menuitem', { name: 'Settings' }).waitFor()
  await page.waitForTimeout(400)
  await shoot('interface-account-menu')

  await page.getByRole('menuitem', { name: 'Settings' }).click()
  await page.getByRole('tablist').first().waitFor()
  await page.waitForTimeout(600)
  await shoot('interface-settings')
  await page.keyboard.press('Escape')

  // --- Two-factor sign-in ---------------------------------------------------
  await page.getByTestId('nav-user').click()
  await page.getByRole('menuitem', { name: 'Log out' }).click()
  await page.waitForURL(/\/login/, { timeout: 30_000 })

  await signIn(page, baseURL, DEMO_USER.newPassword)
  await waitForAuthHeading(page, 'Enter your code')
  await typeCode(page, await freshCode(page, secret))
  await blurActive(page)
  await shoot('two-factor-sign-in', { clip: card })

  await page.getByRole('button', { name: 'Use a backup code' }).click()
  await waitForAuthHeading(page, 'Enter a backup code')
  // The field keeps the digits typed for the app code; show it empty.
  await page.getByRole('textbox').first().fill('')
  await blurActive(page)
  await shoot('two-factor-backup-code', { clip: card })
}
