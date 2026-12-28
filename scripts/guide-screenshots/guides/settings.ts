/**
 * Settings: every tab of the Settings dialog, Settings search, the dialogs
 * that Data controls opens, turning on two-factor authentication and adding a
 * passkey from Account, and the tab list on a phone.
 *
 * Needs a server with memories configured and passkeys on (see the README).
 * The demo account is made a regular user, so no admin-only controls show.
 */
import type { Page } from 'playwright'
import { DEMO_USER, base32Decode, mongosh, totp } from '../lib'
import type { GuideContext } from './types'
import {
  SEED_SCRIPT,
  blurActive,
  freshDemoAccount,
  openSettings,
  selectTab,
  settingsContentHeight,
  settingsPanel,
} from './account'
import { signUp } from './chatting'

/** Tall enough that every tab fits in the panel without scrolling. */
const TALL = { width: 1280, height: 2000 }
const PHONE = { width: 390, height: 844 }

/** The innermost open dialog, such as one a Settings row opens. */
const topDialog = (page: Page) => page.locator('[role="dialog"][data-state="open"]').last()

async function shootTab(ctx: GuideContext, tab: string, name: string): Promise<void> {
  const { page, shoot } = ctx
  await selectTab(page, tab)
  await settle(page)
  await shoot(name, {
    clip: settingsPanel(page),
    padding: 0,
    maxHeight: await settingsContentHeight(page),
  })
}

/** Drops the focus ring and hover state a click leaves behind. */
async function settle(page: Page): Promise<void> {
  await blurActive(page)
  await page.mouse.move(1, 1)
  await page.waitForTimeout(400)
}

/** Stores a placeholder OpenAI key with no expiry; no provider is contacted. */
async function saveDemoKey(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const auth = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    const { token } = (await auth.json()) as { token: string }
    const saved = await fetch('/api/keys', {
      method: 'PUT',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'openAI',
        value: JSON.stringify({ apiKey: 'sk-demo-not-a-real-key' }),
      }),
    })
    if (!saved.ok) throw new Error(`Saving the demo key failed: ${saved.status}`)
  })
}

async function closeTopDialog(page: Page): Promise<void> {
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
}

export default async function settings(ctx: GuideContext) {
  const { page, baseURL, mongoURI, shoot } = ctx
  if (process.env.GUIDE_STEPS?.trim() === 'delete-account-files') {
    try {
      mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
      await signUp(page, baseURL)
      mongosh(mongoURI, SEED_SCRIPT, {
        GUIDE_EMAIL: DEMO_USER.email,
        ACTION: 'seed',
        ROLE: 'USER',
      })
      mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'lock-demo-files' })
      await page.reload()
      await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
      await openSettings(page, 'Account')
      const panel = settingsPanel(page)
      await panel.getByRole('button', { name: 'Delete account' }).click()
      const dialog = topDialog(page)
      const emailInput = dialog.locator('#email-confirm-input')
      await emailInput.waitFor({ timeout: 15_000 })
      await emailInput.fill(DEMO_USER.email)
      await dialog.getByRole('button', { name: /Permanently delete my account/i }).click()
      const alert = dialog.getByRole('alert')
      await alert.waitFor({ timeout: 15_000 })
      await alert.getByText(/quarterly-report\.pdf/).waitFor({ timeout: 10_000 })
      await alert.getByText(/budget-2026\.csv/).waitFor({ timeout: 10_000 })
      await settle(page)
      await shoot('account-delete-files', { clip: dialog, padding: 0 })
    } finally {
      // Always clean up the throwaway demo account and its seeded file records.
      mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    }
    return
  }
  if (process.env.GUIDE_STEPS?.trim() === 'two-factor') {
    try {
      mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
      await signUp(page, baseURL)
      mongosh(mongoURI, SEED_SCRIPT, {
        GUIDE_EMAIL: DEMO_USER.email,
        ACTION: 'seed',
        ROLE: 'USER',
        EXTRAS: '1',
      })
      await page.reload()
      await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
      await page.setViewportSize(TALL)
      await openSettings(page, 'Account')
      const panel = settingsPanel(page)
      await panel.getByRole('button', { name: 'Enable 2FA' }).click()
      await topDialog(page).getByRole('button', { name: 'Generate QR code' }).waitFor()
      await settle(page)
      await shoot('account-2fa-setup-start', { clip: topDialog(page), padding: 0 })
      await topDialog(page).getByRole('button', { name: 'Generate QR code' }).click()
      const secretInput = topDialog(page).getByRole('textbox', { name: 'Secret key' })
      await secretInput.waitFor()
      await settle(page)
      await shoot('account-2fa-setup-qr', { clip: topDialog(page), padding: 0 })
      const secret = base32Decode((await secretInput.inputValue()).replaceAll(/\s+/g, ''))
      await topDialog(page).getByRole('button', { name: 'Continue' }).click()
      const otp = topDialog(page).locator('input[data-input-otp]').first()
      await otp.waitFor()
      const remaining = 30 - (Math.floor(Date.now() / 1000) % 30)
      if (remaining < 8) {
        await page.waitForTimeout((remaining + 1) * 1000)
      }
      await otp.click()
      await page.keyboard.type(totp(secret))
      await settle(page)
      await shoot('account-2fa-setup-verify', { clip: topDialog(page), padding: 0 })
      await topDialog(page).getByRole('button', { name: 'Verify' }).click()
      await topDialog(page)
        .getByRole('button', { name: /Download/ })
        .waitFor()
      await page.waitForTimeout(6000)
      await settle(page)
      await shoot('account-2fa-setup-backup', { clip: topDialog(page), padding: 0 })
    } finally {
      // Delete the throwaway demo account so its 2FA secret and backup codes do not linger.
      mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    }
    return
  }

  await freshDemoAccount(ctx, { ROLE: 'USER', EXTRAS: '1' })

  // --- Overview and search --------------------------------------------------
  await openSettings(page)
  await page.waitForTimeout(400)
  await shoot('settings-overview')

  await page.setViewportSize(TALL)
  await page.waitForTimeout(400)
  const search = page.getByRole('textbox', { name: 'Search settings' })
  await search.fill('send')
  await page.waitForTimeout(500)
  await shoot('settings-search', {
    clip: settingsPanel(page),
    padding: 0,
    maxHeight: await settingsContentHeight(page, 120),
  })
  await search.fill('')
  await blurActive(page)

  // --- One shot per tab -----------------------------------------------------
  await shootTab(ctx, 'General', 'settings-general')
  await shootTab(ctx, 'Chat', 'settings-chat')
  await shootTab(ctx, 'Speech', 'settings-speech')
  await shootTab(ctx, 'Data controls', 'settings-data-controls')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Choose file', exact: true }).click()
  await (await chooser).setFiles('scripts/guide-screenshots/fixtures/imports/conversations.json')
  const confirmImport = page.getByRole('button', { name: 'Import', exact: true })
  await confirmImport.waitFor()
  await settle(page)
  await shoot('data-import-preview', {
    clip: settingsPanel(page).locator('[data-row]').filter({ has: confirmImport }),
    padding: 0,
  })
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByRole('button', { name: 'Done', exact: true }).click()

  await shootTab(ctx, 'Memories', 'settings-memories')

  // --- Data controls dialogs ------------------------------------------------
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.waitForTimeout(400)
  await selectTab(page, 'Data controls')
  const panel = settingsPanel(page)

  await panel.getByRole('button', { name: 'Archived chats', exact: true }).click()
  await topDialog(page).getByText('Trip packing list').waitFor()
  await page.waitForTimeout(500)
  await shoot('data-archived-chats', { clip: topDialog(page), padding: 0 })
  await closeTopDialog(page)

  // One saved key, so the list shows both a stored key and providers without one.
  await saveDemoKey(page)
  // Reload so the list reads the stored key rather than the cached status.
  await page.reload()
  await openSettings(page, 'Data controls')
  await panel.getByRole('button', { name: 'Provider API keys', exact: true }).click()
  await topDialog(page).getByText('Anthropic').first().waitFor()
  await page.waitForTimeout(500)
  await shoot('data-provider-keys', { clip: topDialog(page), padding: 0 })
  await closeTopDialog(page)

  await panel.getByRole('button', { name: /Agent API keys/i }).click()
  await topDialog(page).getByRole('button', { name: 'Create API key' }).first().waitFor()
  await page.waitForTimeout(500)
  await shoot('data-agent-keys', { clip: topDialog(page), padding: 0 })
  await topDialog(page).getByRole('button', { name: 'Create API key' }).first().click()
  await page.waitForTimeout(400)
  await topDialog(page).getByRole('textbox').first().fill('Reporting script')
  await blurActive(page)
  await shoot('data-agent-key-create', { clip: topDialog(page), padding: 0 })
  await topDialog(page).getByRole('button', { name: 'Create', exact: true }).click()
  await topDialog(page).getByText('Your API key').first().waitFor()
  // Swap the real key of this throwaway account for an obvious placeholder.
  await topDialog(page).evaluate((root) => {
    const fake = 'sk-demo-0000-this-is-not-a-real-key'
    for (const input of root.querySelectorAll('input')) {
      input.value = fake
      input.setAttribute('value', fake)
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (/^\s*sk-[A-Za-z0-9_-]{16,}\s*$/.test(node.textContent ?? '')) {
        node.textContent = fake
      }
    }
  })
  await page.waitForTimeout(300)
  await shoot('data-agent-key-reveal', { clip: topDialog(page), padding: 0 })
  await topDialog(page).getByRole('button', { name: 'Done' }).click()
  await topDialog(page).getByText('Reporting script').waitFor()
  // The list shows the start of each key; show a placeholder there too.
  await topDialog(page).evaluate((root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (/^\s*sk-[A-Za-z0-9_-]+…?\s*$/.test(node.textContent ?? '')) {
        node.textContent = 'sk-demo'
      }
    }
  })
  await settle(page)
  await shoot('data-agent-keys-list', { clip: topDialog(page), padding: 0 })
  await closeTopDialog(page)

  // --- Account: two-factor and passkeys ---------------------------------------
  await page.setViewportSize(TALL)
  await page.waitForTimeout(400)
  await shootTab(ctx, 'Account', 'settings-account')

  await panel.getByRole('button', { name: 'Enable 2FA' }).click()
  await topDialog(page).getByRole('button', { name: 'Generate QR code' }).waitFor()
  await page.waitForTimeout(400)
  await shoot('account-2fa-start', { clip: topDialog(page), padding: 0 })
  await topDialog(page).getByRole('button', { name: 'Generate QR code' }).click()
  const secretInput = topDialog(page).getByRole('textbox', { name: 'Secret key' })
  await secretInput.waitFor()
  await page.waitForTimeout(400)
  await shoot('account-2fa-qr', { clip: topDialog(page), padding: 0 })
  const secret = base32Decode((await secretInput.inputValue()).replaceAll(/\s+/g, ''))
  await topDialog(page).getByRole('button', { name: 'Continue' }).click()
  const otp = topDialog(page).locator('input[data-input-otp]').first()
  await otp.waitFor()
  const remaining = 30 - (Math.floor(Date.now() / 1000) % 30)
  if (remaining < 8) {
    await page.waitForTimeout((remaining + 1) * 1000)
  }
  await otp.click()
  await page.keyboard.type(totp(secret))
  await blurActive(page)
  await shoot('account-2fa-verify', { clip: topDialog(page), padding: 0 })
  await topDialog(page).getByRole('button', { name: 'Verify' }).click()
  await topDialog(page)
    .getByRole('button', { name: /Download/ })
    .waitFor()
  // Wait for the success toast to leave the top of the screen.
  await page.waitForTimeout(6000)
  await shoot('account-2fa-backup', { clip: topDialog(page), padding: 0 })
  const download = page.waitForEvent('download')
  await topDialog(page)
    .getByRole('button', { name: /Download/ })
    .click()
  await download
  await topDialog(page)
    .getByRole('button', { name: /Complete setup|Continue/ })
    .click()
  await page.waitForTimeout(800)

  // A virtual authenticator answers the browser's passkey prompt.
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })
  await panel.getByRole('button', { name: 'Passkeys', exact: true }).click()
  await topDialog(page).getByRole('button', { name: 'Add passkey' }).click()
  await page.waitForTimeout(400)
  const password = topDialog(page).locator('input[type="password"]').first()
  await password.fill(DEMO_USER.password)
  await blurActive(page)
  await shoot('account-passkey-password', { clip: topDialog(page), padding: 0 })
  await topDialog(page).getByRole('button', { name: 'Confirm' }).click()
  // A new passkey opens in rename mode with a suggested name.
  const rename = topDialog(page).getByRole('textbox').first()
  await rename.waitFor({ timeout: 20_000 })
  await page.waitForTimeout(400)
  await shoot('account-passkey-name', { clip: topDialog(page), padding: 0 })
  await rename.fill('Work laptop')
  await rename.press('Enter')
  await topDialog(page)
    .getByText(/Added /)
    .first()
    .waitFor({ timeout: 20_000 })
  await blurActive(page)
  await page.mouse.move(0, 0)
  await page.waitForTimeout(800)
  await shoot('account-passkeys', { clip: topDialog(page), padding: 0 })
  await topDialog(page).getByRole('button', { name: 'Close' }).first().click()
  await page.waitForTimeout(600)

  await page.setViewportSize(TALL)
  await page.waitForTimeout(400)
  await shootTab(ctx, 'Account', 'settings-account-secured')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(600)

  // --- Phone ----------------------------------------------------------------
  await page.setViewportSize(PHONE)
  await page.waitForTimeout(600)
  // The account button is inside the closed drawer on a phone; the Settings shortcut skips it.
  await page.keyboard.press('Control+Shift+Comma')
  await page.getByRole('tablist').first().waitFor()
  await settle(page)
  await shoot('settings-mobile-tabs')
  await page.getByRole('tab', { name: 'Chat', exact: true }).click()
  await settle(page)
  await shoot('settings-mobile-chat')
}
