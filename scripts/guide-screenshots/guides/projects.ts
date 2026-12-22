/**
 * Projects: the New Project dialog, the full /workspace/projects page, a
 * selected project open in the Projects side panel beside a chat (with
 * Instructions and Files), the simplified file removal confirmation dialog,
 * the Share project dialog, and the full /workspace/projects/<id> workspace
 * with shared chats.
 *
 * Uses a server with registration enabled, email unset, and RAG_API_URL pointed
 * at GUIDE_RAG_PORT (default 4011) so the sample PDF uploads for File Search.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'
import { DEMO_USER, mongosh } from '../lib'
import type { GuideContext } from './types'
import { blurActive } from './account'
import { signUp } from './chatting'
import { simplePdf, startRagStandIn } from './files'

const SEED_SCRIPT = resolve(process.cwd(), 'scripts/guide-screenshots/seed.js')

async function settle(page: Page, ms = 400): Promise<void> {
  await page.mouse.move(1, 1)
  await page.waitForTimeout(ms)
}

export default async function projects({
  page,
  baseURL,
  mongoURI,
  shoot,
}: GuideContext): Promise<void> {
  const ragPort = Number(process.env.GUIDE_RAG_PORT?.trim() || '4011')
  const rag = await startRagStandIn(ragPort)
  const dir = mkdtempSync(join(tmpdir(), 'guide-projects-'))
  const pdfPath = join(dir, 'quarterly-roadmap.pdf')
  writeFileSync(
    pdfPath,
    simplePdf([
      'Quarterly Product Roadmap',
      'Milestone 1: Public beta launch in July.',
      'Milestone 2: Onboarding checklist refresh in August.',
      'Milestone 3: Customer review and Q4 planning in September.',
    ]),
  )

  try {
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await signUp(page, baseURL)
    const seeded = mongosh(mongoURI, SEED_SCRIPT, {
      GUIDE_EMAIL: DEMO_USER.email,
      ACTION: 'seed',
      ROLE: 'USER',
      SHARE_PERMS: '1',
    })
    const conversationId = seeded.match(/FIRST_CONVERSATION=(\S+)/)?.[1]

    // Create the first demo project via API so the list already has an item.
    await page.evaluate(async () => {
      const refresh = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
      const { token } = (await refresh.json()) as { token: string }
      const res = await fetch('/api/projects', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: 'Quarterly roadmap',
          description: 'Goals, priorities, and customer review notes for the quarter.',
        }),
      })
      if (!res.ok) {
        throw new Error(`Quarterly roadmap project failed: ${res.status} ${await res.text()}`)
      }
    })

    // --- New Project dialog -------------------------------------------------
    await page.goto(`${baseURL}/workspace/projects`)
    const newProjectBtn = page.getByRole('button', { name: 'New Project' })
    await newProjectBtn.waitFor({ timeout: 20_000 })
    await newProjectBtn.click()
    const createDialog = page.getByRole('dialog', { name: 'New Project' })
    await createDialog.waitFor({ timeout: 10_000 })
    await createDialog.getByLabel('Name').fill('Product launch')
    await createDialog
      .getByLabel('Description')
      .fill('Launch plan, milestones, and release notes for the release.')
    await blurActive(page)
    await settle(page)
    await shoot('new-project-dialog', { clip: createDialog, padding: 24 })

    await createDialog.getByRole('button', { name: 'Save', exact: true }).click()
    await page.waitForURL(/\/workspace\/projects\/[a-f0-9]+/i, { timeout: 20_000 })
    const launchProjectId = page.url().match(/\/workspace\/projects\/([^/?#]+)/)?.[1]
    if (!launchProjectId) {
      throw new Error(`Could not parse created project ID from ${page.url()}`)
    }

    // Add project instructions and assign one seeded chat to Product launch.
    await page.evaluate(
      async ({ projectId, convoId }) => {
        const refresh = await fetch('/api/auth/refresh', {
          method: 'POST',
          credentials: 'include',
        })
        const { token } = (await refresh.json()) as { token: string }
        const headers = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        }
        const updateRes = await fetch(`/api/projects/${projectId}`, {
          method: 'PATCH',
          credentials: 'include',
          headers,
          body: JSON.stringify({
            instructions:
              'Keep answers concise and reference the Product launch milestones and dates when drafting updates.',
          }),
        })
        if (!updateRes.ok) {
          throw new Error(`Project instructions failed: ${updateRes.status}`)
        }
        if (convoId) {
          const assignRes = await fetch(
            `/api/projects/conversations/${encodeURIComponent(convoId)}`,
            {
              method: 'PUT',
              credentials: 'include',
              headers,
              body: JSON.stringify({ projectId }),
            },
          )
          if (!assignRes.ok) {
            throw new Error(`Assign chat failed: ${assignRes.status} ${await assignRes.text()}`)
          }
        }
      },
      { projectId: launchProjectId, convoId: conversationId },
    )

    // --- Full /workspace/projects page --------------------------------------
    await page.goto(`${baseURL}/workspace/projects`)
    await page.getByRole('button', { name: 'New Project' }).waitFor({ timeout: 20_000 })
    await page.getByText('Product launch').first().waitFor({ timeout: 20_000 })
    await page.getByText('Quarterly roadmap').first().waitFor({ timeout: 20_000 })
    await settle(page, 500)
    await shoot('projects-page')

    // --- Open project in the Projects side panel beside a chat --------------
    if (conversationId) {
      await page.goto(`${baseURL}/c/${conversationId}`)
      await page.getByText('Here is a simple plan').waitFor({ timeout: 30_000 })
    } else {
      await page.goto(`${baseURL}/c/new`)
      await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    }
    await page.waitForTimeout(600)

    await page.getByRole('button', { name: 'Projects' }).first().click()
    const projectsPanel = page
      .getByRole('heading', { name: 'Projects' })
      .locator('xpath=ancestor::section[1]')
    const launchRow = projectsPanel.getByRole('link', { name: 'Product launch' })
    await launchRow.waitFor({ timeout: 20_000 })
    await launchRow.click()
    await page.getByRole('button', { name: 'All projects' }).first().waitFor({ timeout: 20_000 })
    await page.getByRole('heading', { name: 'Product launch' }).first().waitFor({ timeout: 20_000 })

    // Upload the sample PDF into Files so Preview and Delete buttons appear.
    const filesSection = page
      .getByRole('heading', { name: 'Files' })
      .locator('xpath=ancestor::section[1]')
    await filesSection.getByRole('button', { name: 'Add' }).click()
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('menuitem', { name: 'Upload from device' }).click(),
    ])
    await chooser.setFiles(pdfPath)

    const deleteFileBtn = page.getByRole('button', { name: 'Delete quarterly-roadmap.pdf' })
    await deleteFileBtn.waitFor({ timeout: 30_000 })
    await settle(page, 500)
    await shoot('projects-panel')

    // --- Simplified file removal confirmation dialog ------------------------
    await deleteFileBtn.click()
    const confirm = page.getByRole('alertdialog')
    await confirm.waitFor({ timeout: 10_000 })
    await settle(page, 300)
    await shoot('project-file-remove', { clip: confirm, padding: 24 })
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)

    // --- Share project dialog (people & groups) -----------------------------
    const shareProjectBtn = page.getByRole('button', { name: /Share/ }).first()
    await shareProjectBtn.waitFor({ timeout: 10_000 })
    await shareProjectBtn.click()
    const shareDialog = page.getByRole('dialog', { name: /Share Product launch/i })
    await shareDialog.waitFor({ timeout: 10_000 })
    const searchBox = shareDialog.getByPlaceholder(/Search people/i)
    await searchBox.fill('Sam')
    const samOption = page.getByRole('option', { name: /Sam Rivera/i }).first()
    await samOption.waitFor({ timeout: 10_000 })
    await samOption.click()
    await page.waitForTimeout(300)

    await searchBox.fill('Design')
    const groupOption = page.getByRole('option', { name: /Design Team/i }).first()
    await groupOption.waitFor({ timeout: 10_000 })
    await groupOption.click()
    await page.waitForTimeout(300)

    await blurActive(page)
    await settle(page, 400)
    await shoot('project-share-dialog', { clip: shareDialog, padding: 24 })

    await shareDialog.getByRole('button', { name: 'Save', exact: true }).click()
    await page.waitForTimeout(600)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)

    // Share the assigned chat with the project via API so Shared chats shows on the workspace page.
    if (conversationId) {
      await page.evaluate(
        async ({ projectId, convoId }) => {
          const refresh = await fetch('/api/auth/refresh', {
            method: 'POST',
            credentials: 'include',
          })
          const { token } = (await refresh.json()) as { token: string }
          const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/chats`, {
            method: 'PUT',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ conversationId: convoId, snapshotFiles: true }),
          })
          if (!res.ok) {
            throw new Error(`Share chat with project failed: ${res.status} ${await res.text()}`)
          }
        },
        { projectId: launchProjectId, convoId: conversationId },
      )
    }

    // --- Full /workspace/projects/<id> two-column workspace -----------------
    await page.goto(`${baseURL}/workspace/projects/${launchProjectId}`)
    await page.getByRole('heading', { name: 'Product launch' }).first().waitFor({ timeout: 20_000 })
    await page.getByText('quarterly-roadmap.pdf').first().waitFor({ timeout: 20_000 })
    await page.getByRole('heading', { name: 'Shared chats' }).waitFor({ timeout: 20_000 })
    await settle(page, 500)
    await shoot('project-workspace-page')
  } finally {
    await new Promise<void>((done) => rag.close(() => done()))
    rmSync(dir, { recursive: true, force: true })
  }
}
