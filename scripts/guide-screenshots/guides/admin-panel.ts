/**
 * Admin Panel: the Access page (roles, groups, permissions) and the Configuration page
 * (Base profile and per-principal configuration overrides).
 *
 * Needs a running LibreChat backend (`GUIDE_BASE_URL`) and the LibreChat Admin Panel
 * (`GUIDE_ADMIN_URL`, default http://127.0.0.1:4025) pointed at that backend with
 * email/password sign-in enabled (`ADMIN_SSO_ENABLED=false`).
 */
import { execFileSync } from 'node:child_process'
import { DEMO_USER, mongosh } from '../lib'
import { SEED_SCRIPT, blurActive } from './account'
import { signUp } from './chatting'
import type { GuideContext } from './types'

const HIDE_ADMIN_DEVTOOLS_CSS =
  [
    '[data-testid="tanstack_devtools"]',
    '#tanstack_devtools',
    '[data-tsd-surface]',
    'button[aria-label*="TanStack" i]',
    'button[aria-label*="Devtools" i]',
    '.tsqd-parent-container',
    'div:has(> button svg [id^="tsd-trigger"])',
    'button:has(svg [id^="tsd-trigger"])',
  ].join(', ') + ' { display: none !important; pointer-events: none !important; }'

const ALL_STEPS = ['access', 'configuration', 'agent-categories'] as const
type Step = (typeof ALL_STEPS)[number]

function selectedSteps(): Set<Step> {
  const raw = process.env.GUIDE_STEPS?.trim()
  if (!raw) {
    return new Set(ALL_STEPS)
  }
  const steps = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const unknown = steps.filter((s) => !ALL_STEPS.includes(s as Step))
  if (unknown.length > 0) {
    throw new Error(`Unknown GUIDE_STEPS: ${unknown.join(', ')}. Use ${ALL_STEPS.join(', ')}.`)
  }
  return new Set(steps as Step[])
}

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

async function openAgentCategories(page: GuideContext['page']) {
  await page.getByRole('tab', { name: /Features/ }).waitFor({ timeout: 20_000 })
  await page.getByRole('tab', { name: /Features/ }).click()
  await page.waitForTimeout(400)

  const iface = page.getByText('Interface', { exact: true }).first()
  await iface.waitFor({ timeout: 10_000 })
  const agentCat = page.getByText('Agent categories', { exact: true }).first()
  if (!(await agentCat.isVisible().catch(() => false))) {
    await iface.click()
    await page.waitForTimeout(500)
  }
  const section = page.locator('[id="section-interface.marketplace.categories"]')
  const addBtn = section.getByRole('button', { name: 'Add entry' })
  if (!(await addBtn.isVisible().catch(() => false))) {
    await agentCat.scrollIntoViewIfNeeded()
    await agentCat.click()
    await page.waitForTimeout(400)
  }
  return section
}

async function scrollAgentCategoriesIntoFrame(page: GuideContext['page']): Promise<void> {
  await page.evaluate(() => {
    const target =
      document.getElementById('section-interface.marketplace') ??
      document.getElementById('section-interface.marketplace.categories')
    if (!target) {
      return
    }
    let scroller: HTMLElement | null = target.parentElement
    while (scroller && scroller !== document.documentElement) {
      const style = getComputedStyle(scroller)
      if (
        (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
        scroller.scrollHeight > scroller.clientHeight
      ) {
        break
      }
      scroller = scroller.parentElement
    }
    // Measure the sticky section header ("Interface / Appearance and behavior")
    // so the target heading lands cleanly below it with no clipped row peeking out.
    let stickyBottom = 0
    for (const el of document.querySelectorAll('*')) {
      const style = getComputedStyle(el)
      if (style.position === 'sticky') {
        const rect = el.getBoundingClientRect()
        if (rect.height > 0 && rect.top >= 0 && rect.bottom < 420) {
          stickyBottom = Math.max(stickyBottom, rect.bottom)
        }
      }
    }
    const targetTop = target.getBoundingClientRect().top
    // The MARKETPLACE heading carries its own top padding (`pt-3`), so aligning its
    // border box slightly above `stickyBottom` hides the previous field's last line cleanly.
    const desiredTop = stickyBottom > 0 ? stickyBottom - 4 : 230
    if (scroller && scroller !== document.documentElement) {
      scroller.scrollTop += targetTop - desiredTop
    } else {
      window.scrollBy(0, targetTop - desiredTop)
    }
  })
  await page.waitForTimeout(400)
}

async function saveAdminChanges(page: GuideContext['page']): Promise<void> {
  await page.getByRole('button', { name: 'Review & save' }).click()
  await page.waitForTimeout(400)
  const dialog = page.getByRole('dialog').last()
  await dialog.getByRole('button', { name: /^Save$/ }).click()
  await page.waitForTimeout(1500)
}

export default async function adminPanel({ page, baseURL, mongoURI, shoot }: GuideContext) {
  const steps = selectedSteps()
  const adminURL = (process.env.GUIDE_ADMIN_URL?.trim() || 'http://127.0.0.1:4025').replace(
    /\/+$/,
    '',
  )

  if (steps.has('agent-categories')) {
    execFileSync('mongosh', [
      mongoURI,
      '--quiet',
      '--eval',
      [
        'const base = db.configs.findOne({ principalType: "role", principalId: "__base__" });',
        'if (base) {',
        '  if (base.overrides?.interface?.marketplace) {',
        '    delete base.overrides.interface.marketplace.categories;',
        '    if (Object.keys(base.overrides.interface.marketplace).length === 0) delete base.overrides.interface.marketplace;',
        '    if (Object.keys(base.overrides.interface).length === 0) delete base.overrides.interface;',
        '  }',
        '  const tombstones = (base.tombstones || []).filter((t) => !/^interface\\.marketplace\\.categories(?:\\.|$)/.test(t));',
        '  if (Object.keys(base.overrides || {}).length === 0 && tombstones.length === 0) {',
        '    db.configs.deleteOne({ _id: base._id });',
        '  } else {',
        '    db.configs.updateOne({ _id: base._id }, { $set: { overrides: base.overrides || {}, tombstones } });',
        '  }',
        '}',
        'db.configs.deleteOne({ principalType: "role", principalId: "Teachers" });',
        'db.roles.deleteOne({ name: "Teachers" });',
      ].join(' '),
    ])
  }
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

  // --- Access page (Edit role -> Permissions with Share with groups and roles expanded) ---
  if (steps.has('access')) {
    await page.goto(`${adminURL}/access`)
    await hideDevtools(page)
    await page.getByText('USER', { exact: true }).first().waitFor({ timeout: 20_000 })
    await expandSidebar(page)
    await page.getByText('USER', { exact: true }).first().click()
    await page.getByRole('tab', { name: 'Permissions' }).waitFor({ timeout: 10_000 })
    await page.getByRole('tab', { name: 'Permissions' }).click()
    const agentsToggle = page.getByRole('button', { name: /Agents/i }).first()
    await agentsToggle.waitFor({ timeout: 10_000 })
    await agentsToggle.click()
    await page
      .getByText('Share with groups and roles', { exact: true })
      .first()
      .waitFor({ timeout: 10_000 })
    await page.waitForTimeout(800)
    await blurActive(page)
    await page.mouse.move(1, 1)
    await page.waitForTimeout(600)
    await shoot('admin-panel-access-share-groups')
  }

  // --- Configuration page (Base profile & overrides) ------------------------
  if (steps.has('configuration')) {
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

  // --- Agent categories (Base and role profile) -----------------------------
  if (steps.has('agent-categories')) {
    const loginRes = await page.request.post(`${baseURL}/api/auth/login`, {
      data: { email: DEMO_USER.email, password: DEMO_USER.password },
    })
    const { token } = (await loginRes.json()) as { token: string }
    await page.request.post(`${baseURL}/api/admin/roles`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { name: 'Teachers' },
    })

    await page.goto(`${adminURL}/configuration`)
    await hideDevtools(page)
    const section = await openAgentCategories(page)
    await expandSidebar(page)
    const addBtn = section.getByRole('button', { name: 'Add entry' })

    // Add two categories in Base: a new one and a renamed built-in one.
    await addBtn.click()
    await page.waitForTimeout(250)
    await section
      .getByLabel(/^Value/)
      .nth(0)
      .fill('education')
    await section
      .getByLabel(/^Label/)
      .nth(0)
      .fill('Education')

    await addBtn.click()
    await page.waitForTimeout(250)
    await section
      .getByLabel(/^Value/)
      .nth(1)
      .fill('aftersales')
    await section
      .getByLabel(/^Label/)
      .nth(1)
      .fill('Customer Success')
    await page.waitForTimeout(300)

    await saveAdminChanges(page)
    // Reload cleanly so Base shows both saved categories and the override notice without clipping.
    await page.goto(`${adminURL}/configuration`)
    await hideDevtools(page)
    const savedBase = await openAgentCategories(page)
    await expandSidebar(page)
    await savedBase.getByRole('note').first().waitFor({ timeout: 10_000 })
    await scrollAgentCategoriesIntoFrame(page)
    await blurActive(page)
    await page.mouse.move(1, 1)
    await page.waitForTimeout(600)
    await shoot('admin-panel-agent-categories')

    // Switch to the Teachers role profile and edit the list so the replace-Base notice shows.
    await page
      .getByRole('button', { name: /Base configuration/i })
      .first()
      .click()
    await page.waitForTimeout(400)
    const scopeDlg = page.getByRole('dialog').last()
    await scopeDlg.getByRole('button', { name: 'Create' }).click()
    await page.waitForTimeout(400)
    await scopeDlg
      .getByRole('option', { name: /Teachers/i })
      .first()
      .click()
    await page.waitForTimeout(1000)

    const roleSection = await openAgentCategories(page)
    await roleSection.getByRole('button', { name: 'Add entry' }).click()
    await page.waitForTimeout(250)
    await roleSection
      .getByLabel(/^Value/)
      .last()
      .fill('science')
    await roleSection
      .getByLabel(/^Label/)
      .last()
      .fill('Science')
    await roleSection.getByRole('button', { name: /Delete Customer Success/i }).click()
    await page.waitForTimeout(300)

    await saveAdminChanges(page)
    // Re-open the saved Teachers profile cleanly so the post-save ownership notice and Revert button show.
    await page.goto(`${adminURL}/configuration`)
    await hideDevtools(page)
    await page
      .getByRole('button', { name: /Base configuration/i })
      .first()
      .waitFor({ timeout: 20_000 })
    await expandSidebar(page)
    await page
      .getByRole('button', { name: /Base configuration/i })
      .first()
      .click()
    await page.waitForTimeout(400)
    await page
      .getByRole('dialog')
      .last()
      .getByRole('option', { name: /Teachers/i })
      .first()
      .click()
    await page.waitForTimeout(1000)

    const savedRole = await openAgentCategories(page)
    await savedRole.getByRole('note').first().waitFor({ timeout: 10_000 })
    await scrollAgentCategoriesIntoFrame(page)
    await blurActive(page)
    await page.mouse.move(1, 1)
    await page.waitForTimeout(600)
    await shoot('admin-panel-agent-categories-role')
  }
}
