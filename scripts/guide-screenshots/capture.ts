/**
 * Captures the screenshots for one user guide against a running LibreChat.
 *
 *   pnpm guide-shots getting-started
 *
 * See scripts/guide-screenshots/README.md for the server setup this expects.
 */
import { chromium } from 'playwright'
import type { LaunchOptions } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  DESKTOP,
  DEVICE_SCALE_FACTOR,
  MailSink,
  ModelStandIn,
  browserLaunchOptions,
  createShooter,
  hideDevOverlays,
} from './lib'
import type { ModelStandInOptions, ScriptedReply } from './lib'
import type { GuideContext, GuideRunner } from './guides/types'
import a2aAgents from './guides/a2a-agents'
import adaptiveSkills from './guides/adaptive-skills'
import adminPanel from './guides/admin-panel'
import agentPlugins from './guides/agent-plugins'
import agents from './guides/agents'
import automations from './guides/automations'
import azureAiSearch from './guides/azure-ai-search'
import banner from './guides/banner'
import chatting from './guides/chatting'
import codeAndArtifacts from './guides/code-and-artifacts'
import conversationSummary from './guides/conversation-summary'
import discord from './guides/discord'
import files from './guides/files'
import gettingStarted from './guides/getting-started'
import imageGen from './guides/image-gen'
import insights from './guides/insights'
import playground from './guides/playground'
import projects from './guides/projects'
import prompts from './guides/prompts'
import pullRequests from './guides/pull-requests'
import quickStart from './guides/quick-start'
import settings from './guides/settings'
import sharingAndOrganizing from './guides/sharing-and-organizing'
import skills from './guides/skills'
import slackManual from './guides/slack-manual'
import subagents from './guides/subagents'
import integrations from './guides/integrations'
import marketplace, { agentCategories, agentMarketplace } from './guides/marketplace'
import mcp from './guides/mcp'
import memories from './guides/memories'
import modelProviders from './guides/model-providers'
import models from './guides/models'
import tokenUsage from './guides/token-usage'
import toolApproval from './guides/tool-approval'
import voice, { VOICE_BROWSER_ARGS } from './guides/voice'

const GUIDES: Record<string, GuideRunner> = {
  'getting-started': gettingStarted,
  prompts,
  settings,
  integrations,
  'tool-approval': toolApproval,
  chatting,
  'conversation-summary': conversationSummary,
  discord,
  marketplace,
  'agent-marketplace': agentMarketplace,
  'agent-categories': agentCategories,
  mcp,
  memories,
  'model-providers': modelProviders,
  models,
  files,
  'code-and-artifacts': codeAndArtifacts,
  agents,
  'a2a-agents': a2aAgents,
  'adaptive-skills': adaptiveSkills,
  'admin-panel': adminPanel,
  'agent-plugins': agentPlugins,
  automations,
  'azure-ai-search': azureAiSearch,
  banner,
  'image-gen': imageGen,
  insights,
  playground,
  projects,
  'pull-requests': pullRequests,
  'quick-start': quickStart,
  'sharing-and-organizing': sharingAndOrganizing,
  skills,
  'slack-manual': slackManual,
  subagents,
  'token-usage': tokenUsage,
  voice,
}

/** Launch options for guides that need more than the default headless shell. */
const LAUNCH_OPTIONS: Record<string, LaunchOptions> = {
  // The local identity provider for background sign-in has a self-signed certificate.
  automations: { args: ['--ignore-certificate-errors'] },
  // The headless shell has no microphone support, so this one runs the full Chromium.
  voice: { channel: 'chromium', args: VOICE_BROWSER_ARGS },
}

function env(name: string, fallback?: string): string {
  const value = process.env[name]?.trim() || fallback
  if (!value) {
    throw new Error(`${name} is required. See scripts/guide-screenshots/README.md.`)
  }
  return value
}

async function main() {
  const guide = process.argv[2]
  const runner = guide ? GUIDES[guide] : undefined
  if (!runner) {
    console.error(`Usage: pnpm guide-shots <${Object.keys(GUIDES).join('|')}>`)
    process.exit(1)
  }

  const baseURL = env('GUIDE_BASE_URL', 'http://localhost:3080').replace(/\/+$/, '')
  const mongoURI = env('GUIDE_MONGO_URI')
  const smtpPort = Number(env('GUIDE_SMTP_PORT', '2525'))
  const modelPort = Number(env('GUIDE_MODEL_PORT', '4010'))

  const mail = new MailSink()
  await mail.start(smtpPort)

  const executablePath = process.env.GUIDE_BROWSER_PATH?.trim() || undefined
  const browser = await chromium.launch(
    browserLaunchOptions({ ...LAUNCH_OPTIONS[guide], executablePath }),
  )
  const context = await browser.newContext({
    viewport: DESKTOP,
    deviceScaleFactor: DEVICE_SCALE_FACTOR,
    colorScheme: 'light',
    reducedMotion: 'reduce',
    locale: 'en-US',
    timezoneId: 'UTC',
    acceptDownloads: true,
  })
  await context.addInitScript(hideDevOverlays)
  const page = await context.newPage()
  const { shoot, written } = createShooter(page, guide)
  let model: ModelStandIn | undefined
  const startModel = async (replies: ScriptedReply[], options?: ModelStandInOptions) => {
    model = new ModelStandIn(replies, options)
    await model.start(modelPort)
  }
  const ctx: GuideContext = { page, baseURL, mongoURI, mail, shoot, startModel }

  console.log(`Capturing "${guide}" from ${baseURL}`)
  try {
    await runner(ctx)
  } catch (error) {
    const dir = resolve(process.cwd(), 'screenshot-diagnostics')
    mkdirSync(dir, { recursive: true })
    await page.screenshot({ path: resolve(dir, `${guide}-failure.png`) }).catch(() => {})
    writeFileSync(resolve(dir, `${guide}-failure.html`), await page.content().catch(() => ''))
    writeFileSync(
      resolve(dir, `${guide}-mail.txt`),
      mail.all.map((m) => `To: ${m.to.join(', ')}\r\n${m.data}`).join('\r\n-----\r\n'),
    )
    console.error(`Failed on ${page.url()}. Diagnostics are in screenshot-diagnostics/.`)
    throw error
  } finally {
    await browser.close()
    await mail.stop()
    await model?.stop()
  }
  console.log(`Wrote ${written.length} images.`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
