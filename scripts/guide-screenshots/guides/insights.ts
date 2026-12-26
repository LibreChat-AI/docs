/**
 * Admin Insights: the full-page `/workspace/insights` dashboard with multi-day demo activity
 * across active users, conversations, messages, recorded spend, models and latest conversations.
 *
 * Keeps the demo account as ADMIN (the first account on the server) and seeds demo teammates,
 * conversations, messages and token transactions directly in MongoDB. Needs no model stand-in.
 */
import { DEMO_USER, mongosh } from '../lib'
import { SEED_SCRIPT, blurActive } from './account'
import { signUp } from './chatting'
import type { GuideContext } from './types'

export default async function insights({ page, baseURL, mongoURI, shoot }: GuideContext) {
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'set-role',
    ROLE: 'ADMIN',
  })
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'insights-demo' })

  // Re-sign in so the session JWT reflects the ADMIN role, and open sidebar sections as pages.
  await page.context().clearCookies()
  await page.goto(`${baseURL}/login`)
  await page.locator('#email').fill(DEMO_USER.email)
  await page.locator('#password').fill(DEMO_USER.password)
  await page.getByTestId('login-button').click()
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.evaluate(() => localStorage.setItem('sidebarPresentation', '"workspace"'))

  await page.goto(`${baseURL}/workspace/insights`)
  await page.getByText('Active users', { exact: true }).waitFor({ timeout: 30_000 })
  await page.getByText('Activity', { exact: true }).waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1500)
  await blurActive(page)
  await page.mouse.move(1, 1)
  await page.waitForTimeout(600)
  await shoot('insights-dashboard')
}
