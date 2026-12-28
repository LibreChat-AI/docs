/**
 * Sharing and Organizing: organizing chats (Chat options menu, pinning,
 * filter and sort menu with Filter submenu, bookmarks in the header and
 * Bookmarks side panel, archived chats in the sidebar), sharing a chat with
 * a project, creating a shared link, managing link access, what viewers see
 * on a shared link page (including branch arrows and Continue this chat), and
 * managing all shared links under Settings > Data controls > Shared chats.
 *
 * Uses the `chatting` server and model stand-in (see the README).
 */
import { resolve } from 'node:path'
import type { Locator, Page } from 'playwright'
import { DEMO_USER, mongosh } from '../lib'
import type { ScriptedReply } from '../lib'
import type { GuideContext } from './types'
import { blurActive, openSettings, settingsPanel } from './account'
import { send, signUp, waitForReply } from './chatting'

const SEED_SCRIPT = resolve(process.cwd(), 'scripts/guide-screenshots/seed.js')

const LAUNCH_PROMPT = 'Draft a three-step launch checklist for our Q3 release.'
const REPLIES: ScriptedReply[] = [
  {
    match: /three-step launch checklist/i,
    title: 'Product launch checklist',
    answers: [
      'Here is a concise three-step launch checklist:\n\n1. **Freeze scope** one week before launch and confirm release notes.\n2. **Run staging checks** across sign-in, billing, and key workflows.\n3. **Publish and monitor** errors and customer feedback for the first 24 hours.',
      'Try this three-step launch plan:\n\n1. **Finalize documentation** and share the rollout timeline with support.\n2. **Verify staging** with a smoke test on desktop and mobile.\n3. **Announce the release** and watch key metrics during the first day.',
    ],
  },
]

const DEMO_SHARE_ID = 'demo-launch-plan'
const DEMO_SHARE_URL = `https://chat.example.com/share/${DEMO_SHARE_ID}`
/** Exact QRCodeSVG (marginSize=1) paths for DEMO_SHARE_URL so the captured QR code never leaks a local origin or real share ID. */
const DEMO_QR_VIEWBOX = '0 0 31 31'
const DEMO_QR_BG_PATH = 'M0,0 h31v31H0z'
const DEMO_QR_FG_PATH =
  'M1 1h7v1H1zM9 1h4v1H9zM15 1h1v1H15zM19 1h1v1H19zM23,1 h7v1H23zM1 2h1v1H1zM7 2h1v1H7zM12 2h3v1H12zM17 2h2v1H17zM20 2h1v1H20zM23 2h1v1H23zM29,2 h1v1H29zM1 3h1v1H1zM3 3h3v1H3zM7 3h1v1H7zM10 3h1v1H10zM12 3h1v1H12zM14 3h1v1H14zM16 3h1v1H16zM23 3h1v1H23zM25 3h3v1H25zM29,3 h1v1H29zM1 4h1v1H1zM3 4h3v1H3zM7 4h1v1H7zM11 4h2v1H11zM14 4h1v1H14zM16 4h3v1H16zM21 4h1v1H21zM23 4h1v1H23zM25 4h3v1H25zM29,4 h1v1H29zM1 5h1v1H1zM3 5h3v1H3zM7 5h1v1H7zM11 5h3v1H11zM15 5h1v1H15zM19 5h2v1H19zM23 5h1v1H23zM25 5h3v1H25zM29,5 h1v1H29zM1 6h1v1H1zM7 6h1v1H7zM10 6h1v1H10zM12 6h1v1H12zM18 6h1v1H18zM23 6h1v1H23zM29,6 h1v1H29zM1 7h7v1H1zM9 7h1v1H9zM11 7h1v1H11zM13 7h1v1H13zM15 7h1v1H15zM17 7h1v1H17zM19 7h1v1H19zM21 7h1v1H21zM23,7 h7v1H23zM9 8h2v1H9zM13 8h2v1H13zM16 8h2v1H16zM1 9h2v1H1zM4 9h2v1H4zM7 9h1v1H7zM10 9h1v1H10zM13 9h1v1H13zM15 9h1v1H15zM17 9h3v1H17zM23 9h1v1H23zM29,9 h1v1H29zM2 10h3v1H2zM6 10h1v1H6zM11 10h1v1H11zM16 10h1v1H16zM18 10h4v1H18zM25 10h1v1H25zM27 10h2v1H27zM3 11h1v1H3zM5 11h3v1H5zM9 11h2v1H9zM13 11h1v1H13zM16 11h2v1H16zM23 11h3v1H23zM27 11h1v1H27zM1 12h5v1H1zM8 12h2v1H8zM15 12h1v1H15zM18 12h1v1H18zM21 12h1v1H21zM25 12h2v1H25zM29,12 h1v1H29zM1 13h2v1H1zM4 13h1v1H4zM7 13h1v1H7zM9 13h3v1H9zM13 13h1v1H13zM17 13h1v1H17zM20 13h2v1H20zM23 13h1v1H23zM29,13 h1v1H29zM1 14h1v1H1zM4 14h1v1H4zM6 14h1v1H6zM9 14h1v1H9zM11 14h1v1H11zM13 14h1v1H13zM15 14h3v1H15zM23,14 h7v1H23zM3 15h2v1H3zM6 15h2v1H6zM13 15h1v1H13zM15 15h2v1H15zM18 15h3v1H18zM23 15h3v1H23zM27 15h1v1H27zM29,15 h1v1H29zM1 16h2v1H1zM4 16h1v1H4zM6 16h1v1H6zM8 16h1v1H8zM10 16h1v1H10zM12 16h1v1H12zM15 16h1v1H15zM22 16h2v1H22zM25 16h1v1H25zM27 16h1v1H27zM29,16 h1v1H29zM1 17h2v1H1zM4 17h1v1H4zM6 17h3v1H6zM10 17h1v1H10zM13 17h2v1H13zM16 17h1v1H16zM20 17h2v1H20zM24 17h1v1H24zM26 17h1v1H26zM1 18h1v1H1zM4 18h2v1H4zM8 18h2v1H8zM11 18h1v1H11zM16 18h1v1H16zM19 18h4v1H19zM25 18h1v1H25zM27 18h2v1H27zM1 19h4v1H1zM6 19h2v1H6zM9 19h1v1H9zM12 19h1v1H12zM15 19h8v1H15zM24 19h3v1H24zM29,19 h1v1H29zM1 20h2v1H1zM4 20h3v1H4zM8 20h1v1H8zM13 20h2v1H13zM17 20h1v1H17zM19 20h3v1H19zM26 20h2v1H26zM1 21h2v1H1zM7 21h2v1H7zM10 21h1v1H10zM13 21h1v1H13zM15 21h4v1H15zM20 21h9v1H20zM9 22h1v1H9zM11 22h2v1H11zM14 22h3v1H14zM19 22h3v1H19zM25 22h2v1H25zM1 23h7v1H1zM10 23h1v1H10zM12 23h2v1H12zM15 23h7v1H15zM23 23h1v1H23zM25 23h2v1H25zM1 24h1v1H1zM7 24h1v1H7zM10 24h3v1H10zM16 24h1v1H16zM18 24h1v1H18zM20 24h2v1H20zM25 24h1v1H25zM28 24h1v1H28zM1 25h1v1H1zM3 25h3v1H3zM7 25h1v1H7zM9 25h1v1H9zM11 25h1v1H11zM13 25h1v1H13zM15 25h1v1H15zM17 25h1v1H17zM20 25h7v1H20zM1 26h1v1H1zM3 26h3v1H3zM7 26h1v1H7zM9 26h1v1H9zM12 26h1v1H12zM15 26h2v1H15zM21 26h2v1H21zM29,26 h1v1H29zM1 27h1v1H1zM3 27h3v1H3zM7 27h1v1H7zM11 27h1v1H11zM13 27h4v1H13zM18 27h2v1H18zM21 27h2v1H21zM24 27h2v1H24zM27,27 h3v1H27zM1 28h1v1H1zM7 28h1v1H7zM9 28h1v1H9zM13 28h1v1H13zM19 28h1v1H19zM23 28h2v1H23zM26 28h2v1H26zM29,28 h1v1H29zM1 29h7v1H1zM9 29h4v1H9zM14 29h1v1H14zM16 29h1v1H16zM20 29h2v1H20zM24 29h2v1H24z'

async function settle(page: Page, ms = 400): Promise<void> {
  await page.mouse.move(1, 1)
  await page.waitForTimeout(ms)
}

async function closeMenus(page: Page): Promise<void> {
  for (let i = 0; i < 3 && (await page.getByRole('menu').count()) > 0; i++) {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(200)
  }
}

async function closeDialogs(page: Page): Promise<void> {
  for (let i = 0; i < 3 && (await page.getByRole('dialog').count()) > 0; i++) {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(250)
  }
}

/** Replaces any localhost or private-IP origin, real share ID, and QR code payload with the public demo URL. */
async function sanitizeShareUrlInput(dialog: Locator, realShareId?: string): Promise<void> {
  await dialog.evaluate(
    (root, { demoUrl, demoId, shareId, qrViewBox, qrBg, qrFg }) => {
      const inputs = root.querySelectorAll<HTMLInputElement>(
        'input[type="text"], input:not([type])',
      )
      for (const input of inputs) {
        if (/\/share\//.test(input.value)) {
          input.value = demoUrl
          input.setAttribute('value', demoUrl)
        }
      }
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      let node: Node | null
      while ((node = walker.nextNode())) {
        if (!node.textContent) continue
        if (/https?:\/\/[^/\s]+\/share\/\S+/.test(node.textContent)) {
          node.textContent = node.textContent.replaceAll(/https?:\/\/[^/\s]+\/share\/\S+/g, demoUrl)
        }
        if (shareId && node.textContent.includes(shareId)) {
          node.textContent = node.textContent.replaceAll(shareId, demoId)
        }
      }
      const qrSvg = root.querySelector<SVGSVGElement>('svg[role="img"]')
      if (qrSvg) {
        const paths = qrSvg.querySelectorAll('path')
        if (paths.length >= 2) {
          qrSvg.setAttribute('viewBox', qrViewBox)
          paths[0].setAttribute('d', qrBg)
          paths[1].setAttribute('d', qrFg)
        }
      }
    },
    {
      demoUrl: DEMO_SHARE_URL,
      demoId: DEMO_SHARE_ID,
      shareId: realShareId,
      qrViewBox: DEMO_QR_VIEWBOX,
      qrBg: DEMO_QR_BG_PATH,
      qrFg: DEMO_QR_FG_PATH,
    },
  )
}

export default async function sharingAndOrganizing({
  page,
  baseURL,
  mongoURI,
  shoot,
  startModel,
}: GuideContext): Promise<void> {
  await startModel(REPLIES)
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)

  // Seed chats, archived chats, USER role, and demo Design Team group.
  const seeded = mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'seed',
    ROLE: 'USER',
    EXTRAS: '1',
    SHARE_PERMS: '1',
  })

  if (process.env.GUIDE_STEPS?.trim() === 'archive-undo') {
    await page.goto(`${baseURL}/c/new`)
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    const row = page.getByRole('link', { name: /Plan a team offsite/ }).first()
    await row.waitFor({ timeout: 15_000 })
    await row.hover()
    await page.waitForTimeout(250)
    await row
      .locator('xpath=..')
      .getByRole('button', { name: 'Conversation menu options' })
      .first()
      .click()
    await page.getByRole('menuitem', { name: 'Archive', exact: true }).click()
    const notice = page
      .locator('[data-toast=message]', { hasText: 'Conversation archived' })
      .first()
    await notice.waitFor({ timeout: 15_000 })
    await page
      .getByRole('button', { name: 'Undo', exact: true })
      .first()
      .waitFor({ timeout: 10_000 })
    await settle(page, 400)
    await shoot('archive-undo')
    return
  }

  if (process.env.GUIDE_STEPS?.trim() === 'content-filter') {
    const cfSeed = mongosh(mongoURI, SEED_SCRIPT, {
      GUIDE_EMAIL: DEMO_USER.email,
      ACTION: 'content-filter',
    })
    const convoId = /CONTENT_FILTER_CONVO=(\S+)/.exec(cfSeed)?.[1]
    if (!convoId) throw new Error(`Expected CONTENT_FILTER_CONVO in seed output, got: ${cfSeed}`)
    await page.goto(`${baseURL}/c/${convoId}`)
    await page
      .getByText('This response was stopped by a content filter.')
      .waitFor({ timeout: 30_000 })
    const shareId = await page.evaluate(async (id) => {
      const refresh = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
      const { token } = (await refresh.json()) as { token: string }
      const res = await fetch(`/api/share/${encodeURIComponent(id)}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ snapshotFiles: false }),
      })
      if (!res.ok) throw new Error(`Share failed: ${res.status} ${await res.text()}`)
      return ((await res.json()) as { shareId: string }).shareId
    }, convoId)
    await page.goto(`${baseURL}/share/${shareId}`)
    await page.getByRole('button', { name: 'Continue this chat' }).waitFor({ timeout: 30_000 })
    await page
      .getByText('This response was stopped by a content filter.')
      .waitFor({ timeout: 30_000 })
    await settle(page, 600)
    await shoot('shared-link-content-filter-notice')
    return
  }

  if (process.env.GUIDE_STEPS?.trim() === 'shared-link-view') {
    await page.goto(`${baseURL}/c/new`)
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await send(page, LAUNCH_PROMPT)
    await waitForReply(page)
    await page.getByText('Product launch checklist').first().waitFor({ timeout: 30_000 })
    await page
      .getByTestId('copy-response-button')
      .last()
      .locator('xpath=..')
      .getByRole('button', { name: 'Regenerate' })
      .click()
    await page.getByText('Finalize documentation').waitFor({ timeout: 60_000 })
    await waitForReply(page)
    const convoId = page.url().match(/\/c\/([^/?#]+)/)?.[1]
    if (!convoId) throw new Error(`Could not parse conversationId from ${page.url()}`)
    const shareId = await page.evaluate(async (id) => {
      const refresh = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
      const { token } = (await refresh.json()) as { token: string }
      const res = await fetch(`/api/share/${encodeURIComponent(id)}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ snapshotFiles: true }),
      })
      if (!res.ok) throw new Error(`Share failed: ${res.status} ${await res.text()}`)
      return ((await res.json()) as { shareId: string }).shareId
    }, convoId)
    await page.goto(`${baseURL}/share/${shareId}`)
    await page.getByRole('button', { name: 'Continue this chat' }).waitFor({ timeout: 30_000 })
    await page.getByText('Finalize documentation').waitFor({ timeout: 30_000 })
    await page.getByText('2 / 2').waitFor({ timeout: 15_000 })
    await settle(page, 600)
    await shoot('shared-link-view-page')
    return
  }
  const firstConvoId = seeded.match(/FIRST_CONVERSATION=(\S+)/)?.[1]
  const secondConvoId = seeded.match(/SECOND_CONVERSATION=(\S+)/)?.[1]

  // Create demo projects, bookmarks, and pin one conversation via API.
  await page.evaluate(
    async ({ convo1, convo2 }) => {
      const refresh = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
      const { token } = (await refresh.json()) as { token: string }
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      }

      const projectRes = await fetch('/api/projects', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          name: 'Product launch',
          description: 'Launch plan, milestones, and release notes for the release.',
        }),
      })
      if (!projectRes.ok) {
        throw new Error(`Project creation failed: ${projectRes.status}`)
      }

      // Create two bookmarks and tag conversations.
      const tag1 = await fetch('/api/tags', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          tag: 'Launch notes',
          description: 'Checklists, timelines, and rollout drafts',
          conversationId: convo1,
          addToConversation: true,
        }),
      })
      if (!tag1.ok) {
        throw new Error(`Bookmark 1 creation failed: ${tag1.status}`)
      }
      const tag2 = await fetch('/api/tags', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          tag: 'Follow up',
          description: 'Threads to revisit before the next sync',
          conversationId: convo2,
          addToConversation: true,
        }),
      })
      if (!tag2.ok) {
        throw new Error(`Bookmark 2 creation failed: ${tag2.status}`)
      }

      // Pin the second seeded conversation so the Pinned section shows in the sidebar.
      if (convo2) {
        await fetch('/api/convos/update', {
          method: 'POST',
          credentials: 'include',
          headers,
          body: JSON.stringify({ arg: { conversationId: convo2, pinned: true } }),
        })
      }
    },
    { convo1: firstConvoId, convo2: secondConvoId },
  )

  // Send a real message and regenerate once so the shared link page has a 2 / 2 branch switcher.
  await page.goto(`${baseURL}/c/new`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await send(page, LAUNCH_PROMPT)
  await page.getByText('Freeze scope').waitFor({ timeout: 60_000 })
  await waitForReply(page)
  const launchConvoId = page.url().match(/\/c\/([^/?#]+)/)?.[1]
  if (!launchConvoId) {
    throw new Error(`Expected conversation URL after sending message, got ${page.url()}`)
  }

  await page.getByRole('button', { name: 'Regenerate' }).last().click()
  await page.getByText('Finalize documentation').waitFor({ timeout: 60_000 })
  await waitForReply(page)

  // Tag this chat with "Launch notes" too.
  await page.evaluate(async (convoId) => {
    const refresh = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    const { token } = (await refresh.json()) as { token: string }
    await fetch(`/api/tags/convo/${encodeURIComponent(convoId)}`, {
      method: 'PUT',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ tags: ['Launch notes'] }),
    })
  }, launchConvoId)

  await page.goto(`${baseURL}/c/${launchConvoId}`)
  await page.getByText('Finalize documentation').waitFor({ timeout: 30_000 })
  await settle(page, 600)

  // Pin Summarize meeting notes through the sidebar menu so the Pinned section is visible.
  const pinRow = page.getByRole('link', { name: /Summarize meeting notes/ }).first()
  await pinRow.hover()
  await page.waitForTimeout(250)
  await pinRow
    .locator('xpath=..')
    .getByRole('button', { name: 'Conversation menu options' })
    .first()
    .click()
  await page.getByRole('menuitem', { name: 'Pin' }).click()
  await page.getByText('Pinned', { exact: true }).first().waitFor({ timeout: 10_000 })
  await closeMenus(page)
  await settle(page, 400)

  // --- 1. Chat options menu (header `...`) with Pinned section in sidebar ---
  const chatOptionsBtn = page.getByRole('button', { name: 'Chat options' })
  await chatOptionsBtn.waitFor({ timeout: 15_000 })
  await chatOptionsBtn.click()
  await page.getByRole('menuitem', { name: 'Share' }).waitFor({ timeout: 10_000 })
  await settle(page, 400)
  await shoot('chat-options-menu')

  // --- The delete dialog with the files option ticked ------------------------
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  const deleteDialog = page.getByRole('dialog', { name: 'Delete chat?' })
  await deleteDialog.getByRole('checkbox', { name: 'Also move its files to Trash' }).click()
  await blurActive(page)
  await settle(page, 400)
  await shoot('delete-chat', { clip: deleteDialog, padding: 24 })
  await deleteDialog.getByRole('button', { name: 'Cancel' }).click()
  await deleteDialog.waitFor({ state: 'hidden' })
  await closeMenus(page)

  // --- 2. Filter and sort chats menu with Filter submenu open ---------------
  const filterBtn = page.getByRole('button', { name: 'Filter and sort chats' })
  await filterBtn.waitFor({ timeout: 15_000 })
  await filterBtn.click()
  const filterRow = page.getByRole('menuitem', { name: /^Filter/ }).first()
  await filterRow.waitFor({ timeout: 10_000 })
  await filterRow.hover()
  await page.waitForTimeout(300)
  const sharedOnlyItem = page.getByRole('menuitemcheckbox', { name: 'Shared only' })
  if (!(await sharedOnlyItem.isVisible().catch(() => false))) {
    await filterRow.click()
  }
  await sharedOnlyItem.waitFor({ timeout: 10_000 })
  // Do not move the pointer away; keep the Filter submenu open beside Chat list.
  await page.waitForTimeout(400)
  const chatMenus = page.getByRole('menu')
  const sidebarSearch = page.getByPlaceholder('Search messages').or(page.getByText('Chats').first())
  const clipTargets: Locator[] = [filterBtn]
  const menuCount = await chatMenus.count()
  for (let i = 0; i < menuCount; i++) {
    clipTargets.push(chatMenus.nth(i))
  }
  if (
    await sidebarSearch
      .first()
      .isVisible()
      .catch(() => false)
  ) {
    clipTargets.push(sidebarSearch.first())
  }
  await shoot('chat-filter-menu', { clip: clipTargets, padding: 24 })
  await closeMenus(page)

  // --- 3. Add bookmarks header menu -----------------------------------------
  const bookmarkHeaderBtn = page.getByTestId('bookmark-menu')
  await bookmarkHeaderBtn.waitFor({ timeout: 15_000 })
  await bookmarkHeaderBtn.click()
  const bookmarkMenu = page.getByRole('menu').first()
  await bookmarkMenu.waitFor({ timeout: 10_000 })
  await bookmarkMenu.getByText('Launch notes').waitFor({ timeout: 10_000 })
  await settle(page, 400)
  await shoot('bookmarks-menu', { clip: [bookmarkHeaderBtn, bookmarkMenu], padding: 24 })
  await closeMenus(page)

  // --- 4. Bookmarks side panel ----------------------------------------------
  await page.getByRole('button', { name: 'Bookmarks' }).first().click()
  await page.getByRole('heading', { name: 'Bookmarks' }).waitFor({ timeout: 15_000 })
  await page.getByText('Launch notes').first().waitFor({ timeout: 10_000 })
  await page.getByText('Follow up').first().waitFor({ timeout: 10_000 })
  await settle(page, 500)
  await shoot('bookmarks-panel')

  // Return to Chats sidebar.
  await page.getByRole('button', { name: 'Chats' }).first().click()
  await page.getByRole('button', { name: 'Filter and sort chats' }).waitFor({ timeout: 15_000 })

  // --- 5. Archived chats in sidebar (Show: Archived chats) ------------------
  await page.getByRole('button', { name: 'Filter and sort chats' }).click()
  const showRow = page.getByRole('menuitem', { name: /^Show/ }).first()
  await showRow.waitFor({ timeout: 10_000 })
  await showRow.hover()
  await page.waitForTimeout(250)
  const archivedOption = page.getByRole('menuitemradio', { name: 'Archived chats' })
  if (!(await archivedOption.isVisible().catch(() => false))) {
    await showRow.click()
  }
  await archivedOption.waitFor({ timeout: 10_000 })
  await archivedOption.click()
  await closeMenus(page)
  await page.getByText('Trip packing list').first().waitFor({ timeout: 15_000 })
  await page.getByText('Book club questions').first().waitFor({ timeout: 15_000 })
  // Open the row menu on Trip packing list to show Unarchive & Delete.
  const archivedRow = page.getByRole('link', { name: /Trip packing list/ }).first()
  await archivedRow.hover()
  await page.waitForTimeout(250)
  const archivedRowOptions = archivedRow
    .locator('xpath=..')
    .getByRole('button', { name: 'Conversation menu options' })
    .first()
  await archivedRowOptions.click()
  await page.getByRole('menuitem', { name: 'Unarchive' }).waitFor({ timeout: 10_000 })
  await settle(page, 400)
  await shoot('archived-chats-sidebar')
  await closeMenus(page)

  // Reset sidebar filter back to Active chats.
  await page.getByRole('button', { name: /Filter and sort chats|Filters active/ }).click()
  await page.getByRole('button', { name: 'Reset' }).click()
  await closeMenus(page)

  // --- 6. Share chat dialog (before creating a link, showing Share with project) ---
  await chatOptionsBtn.click()
  await page.getByTestId('share-conversation-menu-item').click()
  const shareDialog = page.getByRole('dialog', { name: /Share chat|Share link to chat/i })
  await shareDialog.waitFor({ timeout: 15_000 })
  const projectCombo = shareDialog.getByRole('combobox', { name: 'Project' })
  // The picker appears once the project list has loaded.
  await projectCombo.click()
  await page.getByRole('option', { name: 'Product launch' }).click()
  await page.waitForTimeout(250)
  await blurActive(page)
  await settle(page, 400)
  await shoot('share-chat-with-project', { clip: shareDialog, padding: 24 })

  // --- 7. Create a shared link and capture the link + QR code controls ------
  await shareDialog.getByRole('button', { name: /Create.*link/i }).click()
  const shareInput = shareDialog.getByTestId('shared-link-url')
  await shareInput.waitFor({ timeout: 20_000 })
  const realShareUrl = await shareInput.inputValue()
  const shareId = realShareUrl.match(/\/share\/([^/?#]+)/)?.[1]
  if (!shareId) {
    throw new Error(`Could not parse shareId from "${realShareUrl}"`)
  }
  // Scroll the Share dialog body to the bottom so the link, QR code, and action buttons are in view.
  await shareDialog.evaluate((root) => {
    const scroller = root.querySelector('#share-conversation-dialog')
    if (scroller) {
      scroller.scrollTop = scroller.scrollHeight
    }
  })
  await sanitizeShareUrlInput(shareDialog, shareId)
  await blurActive(page)
  await settle(page, 400)
  await shoot('share-link-dialog', { clip: shareDialog, padding: 24 })

  // --- 8. Manage access dialog on the shared link ---------------------------
  await shareDialog.getByRole('button', { name: 'Manage access' }).click()
  const accessDialog = page.getByRole('dialog').last()
  await accessDialog.waitFor({ timeout: 15_000 })
  const accessSearch = accessDialog.getByPlaceholder(/Search people/i)
  await accessSearch.waitFor({ timeout: 10_000 })
  await accessSearch.fill('Sam')
  const samAccessOption = page.getByRole('option', { name: /Sam Rivera/i }).first()
  await samAccessOption.waitFor({ timeout: 10_000 })
  await samAccessOption.click()
  await page.waitForTimeout(300)
  await sanitizeShareUrlInput(accessDialog, shareId)
  await blurActive(page)
  await settle(page, 400)
  await shoot('share-manage-access', { clip: accessDialog, padding: 24 })
  await accessDialog.getByRole('button', { name: 'Save', exact: true }).click()
  await page.waitForTimeout(500)
  await closeDialogs(page)

  // Also create a second shared link so Settings > Data controls > Shared chats shows multiple rows.
  if (firstConvoId) {
    await page.evaluate(async (convoId) => {
      const refresh = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
      const { token } = (await refresh.json()) as { token: string }
      await fetch(`/api/share/${encodeURIComponent(convoId)}`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ snapshotFiles: true }),
      })
    }, firstConvoId)
  }

  // --- 9. Settings > Data controls > Shared chats dialog --------------------
  await openSettings(page, 'Data controls')
  const sharedChatsManage = settingsPanel(page).getByRole('button', {
    name: 'Shared chats',
    exact: true,
  })
  await sharedChatsManage.waitFor({ timeout: 10_000 })
  await sharedChatsManage.click()
  const sharedChatsDialog = page.getByRole('dialog', { name: 'Shared chats' })
  await sharedChatsDialog.waitFor({ timeout: 15_000 })
  await sharedChatsDialog.getByText('Product launch checklist').first().waitFor({ timeout: 15_000 })
  await sharedChatsDialog.getByText('Plan a team offsite').first().waitFor({ timeout: 15_000 })
  await blurActive(page)
  await settle(page, 400)
  await shoot('shared-chats-settings', { clip: sharedChatsDialog, padding: 24 })
  await closeDialogs(page)

  // --- 10. Read-only shared link view (/share/<shareId>) --------------------
  await page.goto(`${baseURL}/share/${shareId}`)
  await page.getByRole('button', { name: 'Continue this chat' }).waitFor({ timeout: 30_000 })
  await page.getByText('Finalize documentation').waitFor({ timeout: 30_000 })
  await page.getByText('2 / 2').waitFor({ timeout: 15_000 })
  await settle(page, 600)
  await shoot('shared-link-view-page')
}
