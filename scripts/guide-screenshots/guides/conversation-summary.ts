/**
 * Conversation summary: the card a compacted chat keeps, opened under
 * "You compacted the context", for the Usage and Context page.
 *
 * The conversation and its stored summary are seeded, so no model is called.
 * Needs a server with sign-up open and no email or two-factor requirement.
 */
import { DEMO_USER, mongosh } from '../lib'
import { SEED_SCRIPT } from './account'
import { signUp } from './chatting'
import type { GuideContext } from './types'

export default async function conversationSummary({
  page,
  baseURL,
  mongoURI,
  shoot,
}: GuideContext) {
  const seed = (action: string) =>
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: action })

  seed('reset')
  await signUp(page, baseURL)
  seed('seed')
  const seeded = seed('compacted-chat')
  const conversationId = /COMPACTED_CONVERSATION=(\S+)/.exec(seeded)?.[1]
  if (!conversationId) {
    throw new Error(`Expected COMPACTED_CONVERSATION in seed output, got: ${seeded}`)
  }

  await page.goto(`${baseURL}/c/${conversationId}`)
  const toggle = page.getByRole('button', { name: 'You compacted the context' })
  await toggle.click({ timeout: 30_000 })
  const card = page.getByRole('region', { name: 'You compacted the context' })
  await card.getByRole('table').waitFor()
  const heading = card.getByRole('heading', { name: 'Launch plan so far' })
  // Scroll to the end of the chat, so the whole card is above the composer.
  await heading.hover()
  await page.mouse.wheel(0, 2000)
  await page.waitForTimeout(800)
  // Pointing at the open card brings up its Copy and collapse buttons.
  await heading.hover()
  await page.waitForTimeout(800)
  await shoot('summary-card')
}
