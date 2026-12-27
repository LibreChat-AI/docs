/**
 * Banner: an active announcement banner displayed above a conversation, with its dismiss
 * button visible.
 */
import { DEMO_USER, mongosh } from '../lib'
import { SEED_SCRIPT, blurActive } from './account'
import { signUp } from './chatting'
import type { GuideContext } from './types'

const DEMO_BANNER =
  'Scheduled maintenance is planned for Sunday, 2:00-6:00 AM UTC. Save your work beforehand.'

export default async function banner({ page, baseURL, mongoURI, shoot }: GuideContext) {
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

  mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'seed-banner',
    BANNER_MESSAGE: DEMO_BANNER,
  })

  try {
    await page.goto(`${baseURL}/c/${convoId}`)
    await page.getByText('Scheduled maintenance is planned for Sunday').waitFor({ timeout: 30_000 })
    await page.getByText('Here is a simple plan').waitFor({ timeout: 30_000 })
    await blurActive(page)
    await page.mouse.move(1, 1)
    await page.waitForTimeout(800)
    await shoot('announcement-banner')
  } finally {
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'clear-banner' })
  }
}
