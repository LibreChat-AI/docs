import type { Page } from 'playwright'
import type { MailSink, ShotOptions } from '../lib'

export interface GuideContext {
  page: Page
  /** Origin of the LibreChat client, without a trailing slash. */
  baseURL: string
  /** Connection string for the same database the server uses. */
  mongoURI: string
  mail: MailSink
  /** Saves `<name>-light.webp` and `<name>-dark.webp` for the guide. */
  shoot: (name: string, options?: ShotOptions) => Promise<void>
}

export type GuideRunner = (ctx: GuideContext) => Promise<void>
