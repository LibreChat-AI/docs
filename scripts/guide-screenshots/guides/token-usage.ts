/**
 * Token Usage: Account billing section and insufficient token credits notice
 * for the Token Usage configuration page.
 */
import { execFileSync } from 'node:child_process'
import { DEMO_USER, mongosh } from '../lib'
import { SEED_SCRIPT, blurActive } from './account'
import { signUp } from './chatting'
import type { GuideContext } from './types'

export default async function tokenUsage({
  page,
  baseURL,
  mongoURI,
  shoot,
  startModel,
}: GuideContext) {
  await startModel([
    {
      match: /.*/,
      answers: ['Here is a short demo reply.'],
      title: 'Quarterly Notes',
    },
  ])

  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'seed',
    ROLE: 'USER',
  })

  // Ensure a clean, predictable balance for the demo account only
  execFileSync(
    'mongosh',
    [
      mongoURI,
      '--quiet',
      '--eval',
      `const u = db.users.findOne({ email: ${JSON.stringify(DEMO_USER.email)} });
       if (u) {
         db.balances.updateOne(
           { user: u._id },
           {
             $set: {
               tokenCredits: 18500,
               autoRefillEnabled: true,
               refillIntervalValue: 30,
               refillIntervalUnit: 'days',
               refillAmount: 10000,
               refillMode: 'add',
               lastRefill: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
             },
           },
           { upsert: true },
         );
       }`,
    ],
    { encoding: 'utf8' },
  )

  try {
    // 1. Settings > Account > Billing
    await page.goto(`${baseURL}/c/new`, { waitUntil: 'networkidle' })
    await page.locator('[data-testid="nav-user"]').click()
    await page
      .getByText(/^Settings$/)
      .first()
      .click()
    await page.getByRole('tab', { name: /Account/i }).click()
    await page.getByText(/Auto-refill settings/i).waitFor({ timeout: 20_000 })
    await blurActive(page)
    await page.mouse.move(1, 1)
    await page.waitForTimeout(500)
    await shoot('account-billing')
    await page.keyboard.press('Escape')

    // 2. Insufficient token credits error in chat (balance = 0, fresh lastRefill so global auto-refill is not due)
    execFileSync(
      'mongosh',
      [
        mongoURI,
        '--quiet',
        '--eval',
        `const u = db.users.findOne({ email: ${JSON.stringify(DEMO_USER.email)} });
         if (u) {
           db.balances.updateOne(
             { user: u._id },
             { $set: { tokenCredits: 0, autoRefillEnabled: false, lastRefill: new Date() } },
           );
         }`,
      ],
      { encoding: 'utf8' },
    )

    await page.goto(`${baseURL}/c/new`, { waitUntil: 'networkidle' })
    const composer = page.locator('form textarea, form [contenteditable="true"]').first()
    await composer.waitFor({ state: 'visible', timeout: 15_000 })
    await composer.click()
    await composer.fill('Summarize the quarterly notes in three bullet points.')
    await page.keyboard.press('Enter')
    await page.getByText(/You do not have enough token credits/i).waitFor({ timeout: 20_000 })
    await blurActive(page)
    await page.mouse.move(1, 1)
    await page.waitForTimeout(500)
    await shoot('balance-insufficient')
  } finally {
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  }
}
