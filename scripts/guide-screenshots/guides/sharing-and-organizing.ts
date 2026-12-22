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

const DEMO_SHARE_URL = 'https://chat.example.com/share/demo-launch-plan'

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

/** Replaces any localhost or private-IP origin in the visible share link field with a public demo URL. */
async function sanitizeShareUrlInput(dialog: Locator): Promise<void> {
  await dialog.evaluate((root, demoUrl) => {
    const inputs = root.querySelectorAll<HTMLInputElement>('input[type="text"], input:not([type])')
    for (const input of inputs) {
      if (/\/share\//.test(input.value)) {
        input.value = demoUrl
        input.setAttribute('value', demoUrl)
      }
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    let node: Node | null
    while ((node = walker.nextNode())) {
      if (node.textContent && /https?:\/\/[^/\s]+\/share\/\S+/.test(node.textContent)) {
        node.textContent = node.textContent.replaceAll(/https?:\/\/[^/\s]+\/share\/\S+/g, demoUrl)
      }
    }
  }, DEMO_SHARE_URL)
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
  const pinRow = page.getByRole('button', { name: /Summarize meeting notes/ }).first()
  await pinRow.hover()
  await page.waitForTimeout(250)
  await pinRow
    .locator('xpath=..')
    .getByRole('button', { name: 'Conversation Menu Options' })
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

  // --- 3. Add Bookmarks header menu -----------------------------------------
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
  const archivedRow = page.getByRole('button', { name: /Trip packing list/ }).first()
  await archivedRow.hover()
  await page.waitForTimeout(250)
  const archivedRowOptions = archivedRow
    .locator('xpath=..')
    .getByRole('button', { name: 'Conversation Menu Options' })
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
  if (await projectCombo.isVisible().catch(() => false)) {
    await projectCombo.click()
    await page.getByRole('option', { name: 'Product launch' }).click()
    await page.waitForTimeout(250)
  }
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
  await sanitizeShareUrlInput(shareDialog)
  await blurActive(page)
  await settle(page, 400)
  await shoot('share-link-dialog', { clip: shareDialog, padding: 24 })

  // --- 8. Manage Access dialog on the shared link ---------------------------
  await shareDialog.getByRole('button', { name: 'Manage Access' }).click()
  const accessDialog = page.getByRole('dialog').last()
  await accessDialog.waitFor({ timeout: 15_000 })
  const accessSearch = accessDialog.getByPlaceholder(/Search people/i)
  await accessSearch.waitFor({ timeout: 10_000 })
  await accessSearch.fill('Sam')
  const samAccessOption = page.getByRole('option', { name: /Sam Rivera/i }).first()
  await samAccessOption.waitFor({ timeout: 10_000 })
  await samAccessOption.click()
  await page.waitForTimeout(300)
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
  await shoot('shared-link-view')
}
