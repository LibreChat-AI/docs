/**
 * Image generation: chatting with an agent that has OpenAI Image Tools enabled, backed by
 * the local model stand-in (chat completions + /v1/images/generations).
 *
 * Start LibreChat with:
 *   OPENAI_API_KEY=sk-demo
 *   OPENAI_REVERSE_PROXY=http://127.0.0.1:4010/v1
 *   IMAGE_GEN_OAI_API_KEY=sk-demo
 *   IMAGE_GEN_OAI_BASEURL=http://127.0.0.1:4010/v1
 */
import sharp from 'sharp'
import { DEMO_USER, mongosh } from '../lib'
import type { ScriptedReply } from '../lib'
import { SEED_SCRIPT, blurActive } from './account'
import { send, signUp, waitForReply } from './chatting'
import type { GuideContext } from './types'

const PROMPT = 'Create a poster for a neighborhood bake sale, wide format, pastel colors.'

const REPLIES: ScriptedReply[] = [
  {
    match: /bake sale/i,
    title: 'Neighborhood bake sale poster',
    toolCall: {
      name: 'image_gen_oai',
      args: {
        prompt:
          'A cheerful wide-format pastel illustration poster for a neighborhood bake sale in Oak Street Park with bunting flags, cupcakes, and coffee.',
        size: '1536x1024',
        quality: 'medium',
      },
    },
    answers: [
      'Here is your wide-format pastel poster for the neighborhood bake sale. Let me know if you want to adjust the colors, lettering, or layout.',
    ],
  },
  {
    // After image generation, LibreChat passes the generated image back in a vision turn.
    match: /[\s\S]*/,
    title: 'Neighborhood bake sale poster',
    answers: [
      'Here is your wide-format pastel poster for the neighborhood bake sale. Let me know if you want to adjust the colors, lettering, or layout.',
    ],
  },
]

async function renderDemoPosterPng(): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="640" viewBox="0 0 1024 640">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#fff4ec"/>
        <stop offset="50%" stop-color="#fdebf3"/>
        <stop offset="100%" stop-color="#e8f6f3"/>
      </linearGradient>
    </defs>
    <rect width="1024" height="640" fill="url(#bg)"/>
    <circle cx="130" cy="120" r="88" fill="#ffe0b2" opacity="0.55"/>
    <circle cx="910" cy="520" r="110" fill="#c8e6df" opacity="0.65"/>
    <circle cx="885" cy="120" r="64" fill="#f8bbd0" opacity="0.45"/>

    <!-- Bunting string and pastel flags -->
    <path d="M 40 40 Q 512 115 984 40" stroke="#c49a84" stroke-width="4" fill="none"/>
    <polygon points="110,55 158,64 128,112" fill="#f6a8b8"/>
    <polygon points="210,70 258,76 232,126" fill="#ffd699"/>
    <polygon points="310,80 358,84 334,134" fill="#a8dfd1"/>
    <polygon points="410,86 458,88 434,138" fill="#cdb4db"/>
    <polygon points="566,88 614,86 590,138" fill="#ffd699"/>
    <polygon points="666,84 714,80 690,134" fill="#f6a8b8"/>
    <polygon points="766,76 814,70 792,126" fill="#a8dfd1"/>
    <polygon points="866,64 914,55 896,112" fill="#cdb4db"/>

    <!-- Center card -->
    <rect x="92" y="155" width="840" height="400" rx="28" fill="#ffffff" fill-opacity="0.92" stroke="#f0d5c8" stroke-width="3"/>

    <!-- Cupcake left -->
    <g transform="translate(175, 455) scale(0.85)">
      <path d="M -36 10 L -26 68 L 26 68 L 36 10 Z" fill="#f4b6c2"/>
      <path d="M -42 12 C -45 -18 -20 -36 0 -36 C 20 -36 45 -18 42 12 Z" fill="#fff0c9" stroke="#e9c89b" stroke-width="3"/>
      <circle cx="0" cy="-42" r="10" fill="#e57373"/>
    </g>

    <!-- Pastry right -->
    <g transform="translate(849, 465) scale(0.85)">
      <ellipse cx="0" cy="40" rx="46" ry="20" fill="#e8b88a"/>
      <path d="M -44 38 C -38 -12 38 -12 44 38 Z" fill="#f6d198" stroke="#d9a26b" stroke-width="3"/>
      <path d="M -20 12 L 0 36 M 0 6 L 18 36 M -26 26 L 26 16" stroke="#d9a26b" stroke-width="3" stroke-linecap="round"/>
    </g>

    <text x="512" y="232" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="700" letter-spacing="4" fill="#b56576">COMMUNITY FUNDRAISER</text>
    <text x="512" y="310" text-anchor="middle" font-family="sans-serif" font-size="52" font-weight="800" fill="#4a3b47">Neighborhood Bake Sale</text>
    <text x="512" y="366" text-anchor="middle" font-family="sans-serif" font-size="24" fill="#6d597a">Fresh pastries, homemade pies &amp; pour-over coffee</text>

    <rect x="242" y="422" width="540" height="66" rx="33" fill="#a8dfd1"/>
    <text x="512" y="463" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="700" fill="#2d4f49">Saturday, 10 AM - 2 PM  •  Oak Street Park</text>
  </svg>`
  return sharp(Buffer.from(svg)).png().toBuffer()
}

async function apiToken(page: GuideContext['page']): Promise<string> {
  return page.evaluate(async () => {
    const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    return ((await res.json()) as { token: string }).token
  })
}

async function createImageAgent(page: GuideContext['page']): Promise<string> {
  const token = await apiToken(page)
  const agent = await page.evaluate(async (authToken) => {
    const res = await fetch('/api/agents', {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Design Assistant',
        description: 'Creates and edits illustrations and posters',
        instructions: 'Help the user create posters and images using your image generation tool.',
        provider: 'openAI',
        model: 'gpt-6-luna',
        tools: ['image_gen_oai'],
      }),
    })
    if (!res.ok) {
      throw new Error(`creating image agent failed with ${res.status}: ${await res.text()}`)
    }
    return (await res.json()) as { id: string }
  }, token)
  return agent.id
}

export default async function imageGen({
  page,
  baseURL,
  mongoURI,
  shoot,
  startModel,
}: GuideContext) {
  await startModel(REPLIES, { imagePng: renderDemoPosterPng })
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
  await signUp(page, baseURL)
  mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })

  const agentId = await createImageAgent(page)
  await page.goto(`${baseURL}/c/new?agent_id=${encodeURIComponent(agentId)}`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1000)

  await send(page, PROMPT)
  await page.getByText('Here is your wide-format pastel poster').waitFor({ timeout: 60_000 })
  await waitForReply(page)

  // Ensure the generated image has fully decoded before taking the screenshot.
  await page.waitForFunction(
    () => {
      const imgs = [...document.querySelectorAll('main img')]
      return imgs.some((img) => {
        const el = img as HTMLImageElement
        return el.complete && el.naturalWidth >= 200
      })
    },
    undefined,
    { timeout: 30_000 },
  )

  // Scroll the conversation to the top so the user prompt sits clear of the header buttons.
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('main *')) {
      const node = el as HTMLElement
      if (node.scrollTop > 0 && node.scrollHeight > node.clientHeight) {
        node.scrollTop = 0
      }
    }
  })

  await blurActive(page)
  await page.mouse.move(1, 1)
  await page.waitForTimeout(800)
  await shoot('generated-image-chat')
}
