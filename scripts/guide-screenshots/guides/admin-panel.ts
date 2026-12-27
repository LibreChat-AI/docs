/**
 * Admin Panel: the Access page (roles, groups, permissions) and the Configuration page
 * (Base profile and per-principal configuration overrides).
 *
 * Needs a running LibreChat backend (`GUIDE_BASE_URL`) and the LibreChat Admin Panel
 * (`GUIDE_ADMIN_URL`, default http://127.0.0.1:4025) pointed at that backend with
 * email/password sign-in enabled (`ADMIN_SSO_ENABLED=false`).
 */
import { DEMO_USER, mongosh } from '../lib'
import { SEED_SCRIPT, blurActive } from './account'
import { signUp } from './chatting'
import type { GuideContext } from './types'

const HIDE_ADMIN_DEVTOOLS_CSS =
  [
    '[data-testid="tanstack_devtools"]',
    '#tanstack_devtools',
    'button[aria-label*="TanStack" i]',
    'button[aria-label*="Devtools" i]',
    '.tsqd-parent-container',
  ].join(', ') + ' { display: none !important; }'

async function hideDevtools(page: GuideContext['page']): Promise<void> {
  await page.addStyleTag({ content: HIDE_ADMIN_DEVTOOLS_CSS })
  await page.evaluate(() => {
    for (const el of document.querySelectorAll(
      '[data-testid="tanstack_devtools"], #tanstack_devtools, [data-tsd-surface], .tsqd-parent-container',
    )) {
      ;(el as HTMLElement).style.setProperty('display', 'none', 'important')
    }
    for (const btn of document.querySelectorAll('button')) {
      const label = (
        btn.getAttribute('aria-label') ||
        btn.getAttribute('title') ||
        ''
      ).toLowerCase()
      if (label.includes('tanstack') || label.includes('devtools')) {
        btn.style.setProperty('display', 'none', 'important')
      }
    }
  })
}

async function expandSidebar(page: GuideContext['page']): Promise<void> {
  const expand = page.getByRole('button', { name: /expand sidebar/i }).first()
  if ((await expand.count()) > 0 && (await expand.isVisible())) {
    await expand.click()
    await page.waitForTimeout(400)
  }
}

export default async function adminPanel({ page, baseURL, mongoURI, shoot }: GuideContext) {
  const adminURL = (process.env.GUIDE_ADMIN_URL?.trim() || 'http://127.0.0.1:4025').replace(
    /\/+$/,
    '',
  )

  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'seed',
    ROLE: 'ADMIN',
    SHARE_PERMS: '1',
  })

  await page.goto(`${adminURL}/login`)
  await hideDevtools(page)
  await page.getByLabel('Email').waitFor({ timeout: 30_000 })
  await page.getByLabel('Email').fill(DEMO_USER.email)
  await page.getByLabel('Password').fill(DEMO_USER.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 30_000 })
  await page.waitForTimeout(1000)

  // --- Access page (Edit role -> Permissions) -------------------------------
  await page.goto(`${adminURL}/access`)
  await hideDevtools(page)
  await page.getByText('USER', { exact: true }).first().waitFor({ timeout: 20_000 })
  await expandSidebar(page)
  await page.getByText('USER', { exact: true }).first().click()
  await page.getByRole('tab', { name: 'Permissions' }).waitFor({ timeout: 10_000 })
  await page.getByRole('tab', { name: 'Permissions' }).click()
  await page.waitForTimeout(800)
  await blurActive(page)
  await page.mouse.move(1, 1)
  await page.waitForTimeout(600)
  await shoot('admin-panel-access')

  // --- Configuration page (Base profile & overrides) ------------------------
  await page.goto(`${adminURL}/configuration`)
  await hideDevtools(page)
  await page.getByText(/Base/i).first().waitFor({ timeout: 20_000 })
  await expandSidebar(page)
  await page.waitForTimeout(1000)
  await blurActive(page)
  await page.mouse.move(1, 1)
  await page.waitForTimeout(600)
  await shoot('admin-panel-configuration')
}
