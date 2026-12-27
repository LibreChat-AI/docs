/**
 * Adaptive Skills: a skill's Self-improve setting (Apply automatically), queued Suggestions
 * with an inline diff (Approve / Dismiss), and recorded History with Undo last change.
 *
 * Requires `endpoints.agents.skills.learning` enabled with `maxMode: automatic` in librechat.yaml.
 */
import { DEMO_USER, DESKTOP, mongosh } from '../lib'
import { SEED_SCRIPT, blurActive } from './account'
import { signUp } from './chatting'
import type { GuideContext } from './types'

async function apiToken(page: GuideContext['page']): Promise<string> {
  return page.evaluate(async () => {
    const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    return ((await res.json()) as { token: string }).token
  })
}

async function createSkill(page: GuideContext['page']): Promise<string> {
  const token = await apiToken(page)
  const skill = await page.evaluate(async (authToken) => {
    const res = await fetch('/api/skills', {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'release-notes',
        description: 'Use when summarizing product changes for a release announcement.',
        body: '# Release notes\n\nGroup changes into New, Improved, and Fixed.\nLead each item with the user-visible outcome.\n',
      }),
    })
    if (!res.ok) {
      throw new Error(`creating skill failed with ${res.status}: ${await res.text()}`)
    }
    return (await res.json()) as { _id: string }
  }, token)
  return skill._id
}

export default async function adaptiveSkills({ page, baseURL, mongoURI, shoot }: GuideContext) {
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })

  const skillId = await createSkill(page)
  mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'seed-adaptive-skills',
    SKILL_NAME: 'release-notes',
  })

  await page.setViewportSize({ width: DESKTOP.width, height: 980 })
  await page.evaluate(() => localStorage.setItem('sidebarPresentation', '"workspace"'))
  await page.goto(`${baseURL}/workspace/skills?skill=${skillId}`)
  await page.getByTestId('skill-learning').waitFor({ timeout: 30_000 })
  await page.getByText('Suggestions', { exact: true }).first().waitFor({ timeout: 15_000 })
  await blurActive(page)
  await page.mouse.move(1, 1)
  await page.waitForTimeout(800)
  await shoot('adaptive-skills-settings')

  // Open the Suggestions disclosure, expand the queued suggestion to show its diff and
  // Approve/Dismiss buttons, and open History to show the recorded edit.
  const suggestionsDisclosure = page.getByRole('button', { name: /^Suggestions/ }).first()
  await suggestionsDisclosure.click()
  const suggestionToggle = page
    .getByRole('button', { name: /Add a changelog link at the end/i })
    .first()
  await suggestionToggle.waitFor({ timeout: 10_000 })
  await suggestionToggle.click()
  await page
    .getByRole('button', { name: 'Approve', exact: true })
    .first()
    .waitFor({ timeout: 10_000 })

  const historyToggle = page.getByRole('button', { name: /^History/ }).first()
  await historyToggle.click()
  await page.getByText('Put breaking changes first').first().waitFor({ timeout: 10_000 })
  const historySection = historyToggle.locator('xpath=ancestor::section[1]')
  const suggestionsSection = suggestionsDisclosure.locator('xpath=ancestor::section[1]')

  // Scroll the right column so both Suggestions and History sit completely inside the viewport.
  await page.setViewportSize({ width: DESKTOP.width, height: 1200 })
  await historySection.scrollIntoViewIfNeeded()
  await page.waitForTimeout(300)
  await suggestionsSection.scrollIntoViewIfNeeded()
  await blurActive(page)
  await page.mouse.move(1, 1)
  await page.waitForTimeout(800)

  await shoot('adaptive-skills-review', {
    clip: [suggestionsSection, historySection],
    padding: 24,
  })
  await page.evaluate(() => localStorage.removeItem('sidebarPresentation'))
  await page.setViewportSize(DESKTOP)
}
