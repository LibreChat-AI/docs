/**
 * Conversation Playground: entering Playground mode from Chat options and opening the inline
 * Add message card between turns.
 *
 * Uses seeded conversations and sends no messages, so no model stand-in is needed.
 */
import { DEMO_USER, mongosh } from '../lib'
import { SEED_SCRIPT, blurActive } from './account'
import { signUp } from './chatting'
import type { GuideContext } from './types'

export default async function playground({ page, baseURL, mongoURI, shoot }: GuideContext) {
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  const seeded = mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'seed',
    ROLE: 'USER',
  })
  const convoId = /FIRST_CONVERSATION=(\S+)/.exec(seeded)?.[1]
  if (!convoId) {
    throw new Error(`Expected FIRST_CONVERSATION in seed output, got: ${seeded}`)
  }

  await page.goto(`${baseURL}/c/${convoId}`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1200)

  await page.getByRole('button', { name: 'Chat options' }).click()
  await page.getByText('Playground mode', { exact: true }).click()
  await page
    .getByPlaceholder('Edit or add messages above. Exit playground to chat.')
    .waitFor({ timeout: 15_000 })
  await blurActive(page)
  await page.mouse.move(1, 1)
  await page.waitForTimeout(600)
  await shoot('playground-mode')

  const addButton = page.getByRole('button', { name: 'Add message' }).first()
  await addButton.focus()
  await addButton.click()
  await page.getByRole('button', { name: 'Save', exact: true }).waitFor({ timeout: 10_000 })
  const editorBox = page.getByRole('textbox').first()
  await editorBox.fill(
    'Before I draft the schedule, should we include team demos or keep the afternoon focused on next quarter goals?',
  )
  await blurActive(page)
  await page.mouse.move(1, 1)
  await page.waitForTimeout(600)
  await shoot('playground-add-message')
}
