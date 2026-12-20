/**
 * Prompts: the Prompts side panel with a few demo prompts, its filter and the Auto-send switch.
 */
import type { GuideContext } from './types'
import { blurActive, freshDemoAccount } from './account'

const PROMPTS = [
  {
    name: 'Summarize meeting notes',
    command: 'notes',
    text: 'Summarize these notes in 3 bullets: {{notes}}',
  },
  {
    name: 'Write a release note',
    command: 'release',
    text: 'Write a short release note for: {{change}}',
  },
  {
    name: 'Draft a polite reply',
    command: 'reply',
    text: 'Draft a polite reply to this message: {{message}}',
  },
  {
    name: 'Explain like I am new',
    command: 'explain',
    text: 'Explain {{topic}} to someone new to it.',
  },
  {
    name: 'Weekly status update',
    command: 'status',
    text: 'Turn these items into a weekly status update: {{items}}',
  },
]

export default async function prompts(ctx: GuideContext) {
  const { page, shoot } = ctx
  await freshDemoAccount(ctx)
  await page.setViewportSize({ width: 1280, height: 800 })

  const token = await page.evaluate(async () => {
    const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    return ((await res.json()) as { token: string }).token
  })
  for (const prompt of PROMPTS) {
    const status = await page.evaluate(
      async ({ token, prompt }) => {
        const res = await fetch('/api/prompts', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: { prompt: prompt.text, type: 'text' },
            group: { name: prompt.name, command: prompt.command },
          }),
        })
        return res.status
      },
      { token, prompt },
    )
    if (status >= 300) throw new Error(`creating prompt "${prompt.name}" failed with ${status}`)
  }

  await page.goto(`${ctx.baseURL}/c/new`)
  await page.getByRole('button', { name: 'Prompts', exact: true }).first().click()
  await page.getByText('Auto-send', { exact: true }).waitFor()
  await page.getByText(PROMPTS[0].name).first().waitFor()
  await page.waitForTimeout(800)
  await blurActive(page)
  await page.mouse.move(640, 700)
  await page.waitForTimeout(400)
  const last = page.getByText(PROMPTS[0].name, { exact: true }).first()
  const panel = last.locator('xpath=ancestor::div[.//*[normalize-space(text())="Auto-send"]][1]')
  const panelBox = await panel.boundingBox()
  const lastBox = await last.boundingBox()
  if (!panelBox || !lastBox) throw new Error('Prompts panel is not visible')
  /** Down to the last prompt's preview line, without the empty space below the list. */
  const maxHeight = Math.ceil(lastBox.y + lastBox.height - panelBox.y + 64)
  await shoot('prompts-panel', { clip: panel, padding: 0, maxHeight })
}
