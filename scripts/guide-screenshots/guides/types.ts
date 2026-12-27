import type { Page } from 'playwright'
import type { MailSink, ModelStandInOptions, ScriptedReply, ShotOptions } from '../lib'

export interface GuideContext {
  page: Page
  /** Origin of the LibreChat client, without a trailing slash. */
  baseURL: string
  /** Connection string for the same database the server uses. */
  mongoURI: string
  mail: MailSink
  /** Saves `<name>-light.webp` and `<name>-dark.webp` for the guide. */
  shoot: (name: string, options?: ShotOptions) => Promise<void>
  /**
   * Starts the model stand-in on `GUIDE_MODEL_PORT`, answering with these replies. The server
   * reaches it through `OPENAI_REVERSE_PROXY` (see the README).
   */
  startModel: (replies: ScriptedReply[], options?: ModelStandInOptions) => Promise<void>
}

export type GuideRunner = (ctx: GuideContext) => Promise<void>
