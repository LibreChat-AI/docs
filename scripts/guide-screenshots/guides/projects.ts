/**
 * Projects: the full /workspace/projects page (New Project button, tabs, dated
 * flat rows), a selected project open in the Projects side panel beside a chat
 * (back button, New chat, Project settings, Instructions, Files with Preview
 * and Delete buttons), and the simplified file removal confirmation dialog.
 *
 * Uses a server with registration enabled, email unset, and RAG_API_URL pointed
 * at GUIDE_RAG_PORT (default 4011) so the sample PDF uploads for File Search.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DEMO_USER, mongosh } from '../lib'
import type { GuideContext } from './types'
import { signUp } from './chatting'
import { simplePdf, startRagStandIn } from './files'

const SEED_SCRIPT = resolve(process.cwd(), 'scripts/guide-screenshots/seed.js')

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
      'Q3 Product Roadmap',
      'Milestone 1: Public beta launch in July.',
      'Milestone 2: Onboarding checklist refresh in August.',
      'Milestone 3: Customer review and Q4 planning in September.',
    ]),
  )

  try {
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await signUp(page, baseURL)
    const seeded = mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed' })
    const conversationId = seeded.match(/FIRST_CONVERSATION=(\S+)/)?.[1]

    // Create two demo projects with instructions and assign one seeded chat.
    await page.evaluate(async (convoId) => {
      const refresh = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
      const { token } = (await refresh.json()) as { token: string }
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      }

      const secondRes = await fetch('/api/projects', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          name: 'Customer Onboarding',
          description: 'Welcome guides and launch checklists for new teams.',
        }),
      })
      if (!secondRes.ok) {
        throw new Error(`Project 2 failed: ${secondRes.status} ${await secondRes.text()}`)
      }

      const firstRes = await fetch('/api/projects', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          name: 'Q3 Launch',
          description: 'Launch plan, milestones, and release notes for Q3.',
        }),
      })
      if (!firstRes.ok) {
        throw new Error(`Project 1 failed: ${firstRes.status} ${await firstRes.text()}`)
      }
      const launch = (await firstRes.json()) as { _id: string }

      const updateRes = await fetch(`/api/projects/${launch._id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          instructions:
            'Keep answers concise and reference the Q3 Launch milestones and dates when drafting updates.',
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
            body: JSON.stringify({ projectId: launch._id }),
          },
        )
        if (!assignRes.ok) {
          throw new Error(`Assign chat failed: ${assignRes.status} ${await assignRes.text()}`)
        }
      }
    }, conversationId)

    // --- Full /workspace/projects page --------------------------------------
    await page.goto(`${baseURL}/workspace/projects`)
    await page.getByRole('button', { name: 'New Project' }).waitFor({ timeout: 20_000 })
    await page.getByText('Q3 Launch').first().waitFor({ timeout: 20_000 })
    await page.getByText('Customer Onboarding').first().waitFor({ timeout: 20_000 })
    await page.waitForTimeout(500)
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
    const launchRow = projectsPanel.getByRole('link', { name: 'Q3 Launch' })
    await launchRow.waitFor({ timeout: 20_000 })
    await launchRow.click()
    await page.getByRole('button', { name: 'All projects' }).first().waitFor({ timeout: 20_000 })
    await page.getByRole('heading', { name: 'Q3 Launch' }).first().waitFor({ timeout: 20_000 })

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
    await page.waitForTimeout(500)
    await shoot('projects-panel')

    // --- Simplified file removal confirmation dialog ------------------------
    await deleteFileBtn.click()
    const confirm = page.getByRole('alertdialog')
    await confirm.waitFor({ timeout: 10_000 })
    await page.waitForTimeout(300)
    await shoot('project-file-remove', { clip: confirm, padding: 24 })
    await page.keyboard.press('Escape')
  } finally {
    await new Promise<void>((done) => rag.close(() => done()))
    rmSync(dir, { recursive: true, force: true })
  }
}
