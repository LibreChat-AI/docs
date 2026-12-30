/**
 * Running code and Artifacts: the Run code switch, a spreadsheet kept for Code Interpreter, the
 * notice when Run code is switched off again, code blocks and line wrapping, both tools on an
 * agent, and the Artifacts panel (preview, code, versions, shared link, diagram export).
 *
 * Uses the `chatting` server and model stand-in. No code runs, so no Code Interpreter service is
 * needed; a shot of a finished run would need one.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { Locator, Page } from 'playwright'
import {
  DEMO_USER,
  DESKTOP,
  DEVICE_SCALE_FACTOR,
  createShooter,
  hideDevOverlays,
  mongosh,
} from '../lib'
import type { ScriptedReply } from '../lib'
import type { GuideContext } from './types'
import { SEED_SCRIPT, blurActive, openSettings, selectTab } from './account'
import { send, signUp, waitForReply } from './chatting'

const SALES_FILE = 'market-sales.csv'
const SALES_PROMPT = 'Total the sales by product, draw a chart, and give me an Excel report.'
const SNIPPET_PROMPT = 'Show me a short Python script that splits a bill.'
const WRAP_PROMPT = 'How do I download the sample data and what does one record look like?'
const TIMER_PROMPT = 'Build a tea timer I can click.'
const TIMER_UPDATE_PROMPT = 'Add a button for herbal tea.'
const DIAGRAM_PROMPT = 'Draw how an order moves through our shop.'

const SALES_ROWS = [
  ['2026-11-07', 'Honey', 24, 9],
  ['2026-11-07', 'Apples', 60, 3],
  ['2026-11-07', 'Bread', 35, 5],
  ['2026-11-14', 'Honey', 31, 9],
  ['2026-11-14', 'Apples', 48, 3],
  ['2026-11-14', 'Bread', 42, 5],
  ['2026-11-21', 'Honey', 28, 9],
  ['2026-11-21', 'Apples', 72, 3],
  ['2026-11-21', 'Bread', 39, 5],
]

const TIMER_SOURCE = (teas: string) => `import { useEffect, useState } from 'react';

const TEAS = [${teas}];

export default function TeaTimer() {
  const [tea, setTea] = useState(TEAS[0]);
  const [left, setLeft] = useState(TEAS[0].minutes * 60);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running || left === 0) return;
    const id = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(id);
  }, [running, left]);

  const pick = (next) => {
    setTea(next);
    setLeft(next.minutes * 60);
    setRunning(false);
  };
  const clock = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-emerald-50 p-6 text-emerald-950">
      <h1 className="text-3xl font-semibold">Tea timer</h1>
      <div className="flex flex-wrap justify-center gap-2">
        {TEAS.map((one) => (
          <button
            key={one.name}
            onClick={() => pick(one)}
            className={'rounded-full px-4 py-2 ' + (one.name === tea.name ? 'bg-emerald-700 text-white' : 'bg-white')}
          >
            {one.name}
          </button>
        ))}
      </div>
      <p className="text-7xl font-bold tabular-nums">{clock}</p>
      <button onClick={() => setRunning(!running)} className="rounded-lg bg-emerald-700 px-8 py-3 text-lg text-white">
        {running ? 'Pause' : 'Start'}
      </button>
    </main>
  );
}`

const timerArtifact = (teas: string) =>
  `:::artifact{identifier="tea-timer" type="application/vnd.react" title="Tea Timer"}\n\`\`\`tsx\n${TIMER_SOURCE(teas)}\n\`\`\`\n:::`

const BASE_TEAS = "{ name: 'Green', minutes: 2 }, { name: 'Black', minutes: 4 }"

const REPLIES: ScriptedReply[] = [
  {
    match: /splits a bill/i,
    title: 'Bill splitting script',
    answers: [
      'This script adds a tip and splits the total:\n\n```python\nbill = 84.50\ntip = 0.15\npeople = 4\n\ntotal = bill * (1 + tip)\nprint(f"Total with tip: ${total:.2f}")\nprint(f"Each person pays: ${total / people:.2f}")\n```\n\nChange the three numbers at the top to match your bill.',
    ],
  },
  {
    match: /download the sample data/i,
    title: 'Sample data download',
    answers: [
      'Download the file with this command:\n\n```bash\ncurl --fail --location --output market-sales.csv "https://example.com/samples/market-sales.csv?from=2026-11-01&to=2026-11-30&format=csv&timezone=UTC"\n```\n\nEach record looks like this:\n\n```json\n{ "date": "2026-11-07", "product": "Honey", "units": 24, "price": 9, "currency": "USD", "stall": "North entrance", "weather": "sunny" }\n```',
    ],
  },
  {
    match: /button for herbal tea/i,
    title: 'Tea timer',
    answers: [
      `Added a herbal tea button that steeps for six minutes:\n\n${timerArtifact(`${BASE_TEAS}, { name: 'Herbal', minutes: 6 }`)}`,
    ],
  },
  {
    match: /tea timer/i,
    title: 'Tea timer',
    answers: [`Here is a timer for green and black tea:\n\n${timerArtifact(BASE_TEAS)}`],
  },
  {
    match: /order moves through/i,
    title: 'Order flow diagram',
    answers: [
      'This is the path of an order:\n\n```mermaid\nflowchart LR\n  A[Order placed] --> B{In stock?}\n  B -- Yes --> C[Pack order]\n  B -- No --> D[Restock]\n  D --> C\n  C --> E[Ship]\n```',
    ],
  },
]

const DIAGNOSTICS = resolve(process.cwd(), 'screenshot-diagnostics')

/** Saves the accessibility tree and a picture, to check labels after a UI change (`GUIDE_SNAPSHOTS=1`). */
async function snapshot(page: Page, name: string): Promise<void> {
  if (!process.env.GUIDE_SNAPSHOTS) {
    return
  }
  mkdirSync(DIAGNOSTICS, { recursive: true })
  const tree = await page
    .locator('body')
    .ariaSnapshot()
    .catch(() => '')
  writeFileSync(resolve(DIAGNOSTICS, `code-${name}.yml`), tree)
  await page.screenshot({ path: resolve(DIAGNOSTICS, `code-${name}.png`) })
}

async function settle(page: Page, ms = 500): Promise<void> {
  await page.mouse.move(1, 1)
  await page.waitForTimeout(ms)
}

async function newChat(page: Page, baseURL: string): Promise<void> {
  await page.goto(`${baseURL}/c/new`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1200)
}

/** The message box with its attachment row and buttons. */
const composer = (page: Page): Locator =>
  page
    .getByTestId('text-input')
    .locator('xpath=ancestor::*[.//button[@aria-label="Attach and tools"]][1]')

async function openPalette(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Attach and tools' }).click()
  const palette = page.getByRole('dialog', { name: 'Attach and tools' })
  await palette.waitFor()
  await page.waitForTimeout(400)
  return palette
}

async function toggleRunCode(page: Page): Promise<void> {
  const palette = await openPalette(page)
  await palette
    .getByRole('button', { name: /^Run code/ })
    .first()
    .click()
  await page.waitForTimeout(600)
  if (await palette.isVisible()) {
    await page.keyboard.press('Escape')
    await palette.waitFor({ state: 'hidden' })
  }
}

async function attachLocal(page: Page, file: string): Promise<void> {
  const palette = await openPalette(page)
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    palette.getByRole('button', { name: 'From local computer' }).click(),
  ])
  await chooser.setFiles(file)
  await page.waitForTimeout(2500)
}

const panel = (page: Page): Locator => page.locator('#artifact-viewer')

/** Sends a prompt and waits for its answer, which follows `earlier` answers in the same chat. */
async function ask(page: Page, prompt: string, earlier = 0): Promise<void> {
  await send(page, prompt)
  await page.getByText(prompt, { exact: true }).last().waitFor()
  await page.getByRole('button', { name: 'Regenerate' }).nth(earlier).waitFor({ timeout: 90_000 })
  await waitForReply(page)
}

/** The code block whose text contains `text`, with its header bar. */
const codeBlock = (page: Page, text: string): Locator =>
  page.locator('code.hljs').filter({ hasText: text }).locator('xpath=../..')

/** Run code in a chat: the switch, a routed spreadsheet, and the notice when it is off. */
async function runCodeInChat({ page, baseURL, shoot }: GuideContext, sales: string): Promise<void> {
  await newChat(page, baseURL)
  let palette = await openPalette(page)
  await palette.getByRole('button', { name: 'Run code', exact: true }).click()
  await settle(page, 600)
  if (!(await palette.isVisible())) {
    palette = await openPalette(page)
  }
  await snapshot(page, 'palette')
  await shoot('run-code-switch', { clip: [palette, composer(page)], padding: 16 })
  await page.keyboard.press('Escape')
  await palette.waitFor({ state: 'hidden' })

  await attachLocal(page, sales)
  await page.getByTestId('text-input').fill(SALES_PROMPT)
  await settle(page)
  await snapshot(page, 'attached')
  await shoot('spreadsheet-attached', { clip: composer(page), padding: 16 })

  // Switching Run code off now leaves a spreadsheet nothing can read.
  await toggleRunCode(page)
  await page.getByTestId('text-input').click()
  await page.keyboard.press('Enter')
  const refusal = page.getByText(/uploaded for Code Interpreter without extracted text/)
  await refusal.waitFor({ timeout: 60_000 })
  await settle(page, 1000)
  await snapshot(page, 'refused')
  await shoot('run-code-off-error', {
    clip: refusal.locator('xpath=ancestor-or-self::*[@role="alert"][1]'),
    padding: 8,
  })
}

/** Code blocks: the header buttons and wrapping long lines. */
async function codeBlocks({ page, baseURL, shoot }: GuideContext): Promise<void> {
  await newChat(page, baseURL)
  await ask(page, SNIPPET_PROMPT)
  const script = codeBlock(page, 'people = 4')
  await settle(page, 600)
  await snapshot(page, 'block')
  await shoot('code-block', { clip: script, padding: 20 })

  await newChat(page, baseURL)
  await ask(page, WRAP_PROMPT)
  const command = codeBlock(page, 'curl --fail')
  // The floating bar repeats the header buttons.
  await command.getByRole('button', { name: 'Wrap lines' }).first().click()
  await blurActive(page)
  await settle(page, 600)
  await snapshot(page, 'wrap')
  await shoot('wrap-lines', { clip: [command, codeBlock(page, 'North entrance')], padding: 20 })
}

/** Artifacts in a chat: the switch, preview, code, versions, a diagram and the shared view. */
async function artifactsInChat({ page, baseURL, shoot }: GuideContext): Promise<void> {
  await newChat(page, baseURL)
  let palette = await openPalette(page)
  await palette.getByRole('button', { name: 'Artifacts', exact: true }).click()
  await settle(page, 600)
  if (!(await palette.isVisible())) {
    palette = await openPalette(page)
  }
  await snapshot(page, 'artifacts-switch')
  await shoot('artifacts-switch', { clip: [palette, composer(page)], padding: 16 })
  await page.keyboard.press('Escape')
  await palette.waitFor({ state: 'hidden' })

  // Room for the chat and the panel side by side.
  await page.getByRole('button', { name: 'Close sidebar' }).click()
  await ask(page, TIMER_PROMPT)
  await panel(page).waitFor({ timeout: 30_000 })
  const preview = panel(page).frameLocator('iframe').first()
  await preview.getByRole('heading', { name: 'Tea timer' }).waitFor({ timeout: 60_000 })
  await settle(page, 2000)
  await snapshot(page, 'artifact-preview')
  await shoot('artifact-preview')

  await panel(page).getByRole('radio', { name: 'Code' }).click()
  await page.waitForTimeout(2500)
  await blurActive(page)
  await settle(page)
  await snapshot(page, 'artifact-code')
  await shoot('artifact-code')

  await ask(page, TIMER_UPDATE_PROMPT, 1)
  await page.waitForTimeout(1500)
  await preview.getByRole('button', { name: 'Herbal' }).waitFor({ timeout: 60_000 })
  await panel(page).getByRole('button', { name: 'Change version' }).click()
  await page.getByRole('menuitem', { name: 'Version 2' }).waitFor()
  await settle(page, 800)
  await snapshot(page, 'artifact-versions')
  await shoot('artifact-versions')
  await page.keyboard.press('Escape')

  // The link opens the read-only view, where the artifact works too.
  await page.getByRole('button', { name: 'Chat options' }).click()
  await page.getByTestId('share-conversation-menu-item').click()
  const share = page.getByRole('dialog', { name: /Share/ })
  await share.getByRole('button', { name: /Create.*link/i }).click()
  const input = share.getByTestId('shared-link-url')
  await input.waitFor({ timeout: 20_000 })
  const id = (await input.inputValue()).match(/\/share\/([^/?#]+)/)?.[1]
  await page.goto(`${baseURL}/share/${id}`)
  await page.getByTestId('authored-artifact-card').last().waitFor({ timeout: 30_000 })
  // The panel usually opens by itself shortly after the card renders.
  await panel(page)
    .waitFor({ timeout: 10_000 })
    .catch(() => {})
  if (!(await panel(page).isVisible())) {
    await page
      .getByTestId('authored-artifact-card')
      .last()
      .getByRole('button', { name: /Open artifact/ })
      .click()
  }
  await preview.getByRole('heading', { name: 'Tea timer' }).waitFor({ timeout: 60_000 })
  await settle(page, 2500)
  await snapshot(page, 'shared')
  await shoot('shared-artifact')

  await newChat(page, baseURL)
  await ask(page, DIAGRAM_PROMPT)
  await page.waitForTimeout(2500)
  await settle(page)
  await snapshot(page, 'diagram')
  await page.getByRole('button', { name: 'Open as artifact' }).first().click()
  await panel(page).waitFor()
  await page.waitForTimeout(2000)
  await panel(page).getByRole('button', { name: 'Export diagram' }).click()
  await page.getByRole('menuitem', { name: 'Export as PNG' }).waitFor()
  await settle(page, 600)
  await snapshot(page, 'diagram-export')
  await shoot('diagram-export')
  await page.keyboard.press('Escape')
}

/** The same two tools on an agent: the Run code settings and the Artifacts mode. */
async function toolsOnAnAgent({ page, baseURL, shoot }: GuideContext): Promise<void> {
  await newChat(page, baseURL)
  await page.getByRole('button', { name: 'Agent Builder' }).click()
  const form = page.getByRole('form', { name: 'Agent configuration form' })
  await form.getByRole('textbox', { name: 'Agent name' }).fill('Market Analyst')
  await form
    .getByRole('textbox', { name: 'Instructions' })
    .fill('Answer questions about our market stall. Run code for every total.')
  await form.getByRole('button', { name: /^Model/ }).click()
  await form.getByRole('button', { name: /^Model/ }).click()
  await page
    .getByRole('treeitem', { name: /^OpenAI/ })
    .first()
    .hover()
  await page
    .getByRole('option', { name: /^gpt-6-luna( |$)/ })
    .first()
    .click()
  await page.waitForTimeout(1000)
  await form.getByRole('button', { name: 'Back to builder' }).click()
  await page.waitForTimeout(800)

  await form.getByRole('button', { name: 'Add tools' }).click()
  const library = page.getByRole('dialog', { name: 'Tool library' })
  await library.waitFor()
  await library.getByRole('button', { name: /^Run code Native/ }).click()
  await page.waitForTimeout(600)
  await library.getByRole('button', { name: /^Artifacts Native/ }).click()
  await settle(page, 800)
  await snapshot(page, 'tool-library')
  await shoot('agent-tool-library')
  for (let i = 0; i < 3 && (await page.getByRole('dialog').count()) > 0; i++) {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
  }
  await form.getByRole('button', { name: 'Create', exact: true }).click()
  await page.getByRole('button', { name: 'Select agent' }).waitFor({ timeout: 30_000 })
  await page.waitForTimeout(2500)

  const tools = form.getByRole('region', { name: 'Tools' })
  const configure = async (name: string): Promise<Locator> => {
    await tools
      .getByRole('listitem')
      .filter({ hasText: name })
      .getByRole('button', { name: 'Configure' })
      .click()
    const dialog = page.getByRole('dialog', { name })
    await dialog.waitFor()
    await page.waitForTimeout(600)
    return dialog
  }
  const runCode = await configure('Run code')
  await blurActive(page)
  await settle(page)
  await snapshot(page, 'agent-run-code')
  await shoot('agent-run-code', { clip: runCode, padding: 24 })
  await page.keyboard.press('Escape')
  await runCode.waitFor({ state: 'hidden' })

  const artifacts = await configure('Artifacts')
  await blurActive(page)
  await settle(page)
  await snapshot(page, 'agent-artifacts')
  await shoot('agent-artifacts', { clip: artifacts, padding: 24 })
}

const PRICING_ARTIFACT_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Pricing Page</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f8fafc;
      color: #0f172a;
      padding: 28px 24px 40px;
    }
    header { text-align: center; margin-bottom: 24px; }
    header h1 { font-size: 26px; font-weight: 700; margin-bottom: 6px; }
    header p { font-size: 14px; color: #475569; }
    .grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 14px;
      max-width: 680px;
      margin: 0 auto;
    }
    .card {
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 12px;
      padding: 18px 16px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .card h2 { font-size: 16px; font-weight: 600; }
    .price { font-size: 26px; font-weight: 700; }
    .price span { font-size: 13px; font-weight: 400; color: #64748b; }
    ul { list-style: none; font-size: 13px; color: #334155; display: flex; flex-direction: column; gap: 6px; margin-bottom: 8px; }
    button {
      margin-top: auto;
      padding: 9px 12px;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #0f172a;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    #pro button {
      background: #0f766e;
      border-color: #0f766e;
      color: #ffffff;
    }
  </style>
</head>
<body>
  <header>
    <h1>Simple pricing</h1>
    <p>Pick the plan that fits your team.</p>
  </header>
  <main class="grid">
    <section id="starter" class="card">
      <h2>Starter</h2>
      <p class="price">$9<span>/mo</span></p>
      <ul>
        <li>3 projects</li>
        <li>Email support</li>
        <li>Weekly exports</li>
      </ul>
      <button type="button">Get started</button>
    </section>
    <section id="pro" class="card">
      <h2>Pro</h2>
      <p class="price">$29<span>/mo</span></p>
      <ul>
        <li>Unlimited projects</li>
        <li>Priority support</li>
        <li>Daily exports</li>
      </ul>
      <button id="pro-cta" type="button">Buy now</button>
    </section>
    <section id="team" class="card">
      <h2>Team</h2>
      <p class="price">$79<span>/mo</span></p>
      <ul>
        <li>Shared workspaces</li>
        <li>Role permissions</li>
        <li>Audit logs</li>
      </ul>
      <button type="button">Contact sales</button>
    </section>
  </main>
</body>
</html>`

const DEMO_FINGERPRINT = 'a7f3c91e4b2d8056f1c4e9a2b7d30854c6e1f2a9d4b8c3e7f0152a6b9c8d4e1f'
const DEMO_PUBLIC_ARTIFACT_URL = 'https://chat.example.com/share/artifact/demo-pricing-page'

async function apiPost<T>(page: Page, path: string, body: unknown): Promise<T> {
  return page.evaluate(
    async ([url, payload]) => {
      const refresh = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
      const { token } = (await refresh.json()) as { token: string }
      const res = await fetch(url, {
        method: 'POST',
        credentials: 'include',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      })
      if (!res.ok) {
        throw new Error(`POST ${url} failed: ${res.status} ${await res.text()}`)
      }
      return (await res.json()) as T
    },
    [path, body] as const,
  )
}

async function dragOnSketch(
  page: Page,
  sketch: Locator,
  from: [number, number],
  to: [number, number],
): Promise<void> {
  const box = await sketch.boundingBox()
  if (!box) {
    throw new Error('Exhibit sketch canvas is not visible')
  }
  await page.mouse.move(box.x + from[0], box.y + from[1])
  await page.mouse.down()
  await page.mouse.move(box.x + (from[0] + to[0]) / 2, box.y + (from[1] + to[1]) / 2, { steps: 6 })
  await page.mouse.move(box.x + to[0], box.y + to[1], { steps: 6 })
  await page.mouse.up()
}

/**
 * Artifact Library markup toolbar and kept notes beside a chat.
 * Requires `exhibits.enabled: true`, `exhibits.origin.url`, `exhibits.markup.enabled: true`,
 * and `exhibits.markup.keep: true`.
 */
async function artifactMarkupAndNotes({
  page,
  baseURL,
  mongoURI,
  shoot,
}: GuideContext): Promise<void> {
  await newChat(page, baseURL)
  const createdAgent = await apiPost<{ id: string }>(page, '/api/agents', {
    name: 'Design Assistant',
    description: 'Builds and refines web pages in the Artifact Library',
    provider: 'openAI',
    model: 'gpt-6-luna',
    instructions: 'Build clean, responsive HTML pages.',
    tools: ['artifact_tools'],
  })
  const created = await apiPost<{ artifact: { artifactId: string; title: string } }>(
    page,
    '/api/artifacts',
    {
      title: 'Pricing Page',
      kind: 'html',
      entry: 'index.html',
      files: [{ path: 'index.html', content: PRICING_ARTIFACT_HTML, encoding: 'utf8' }],
    },
  )
  const { artifactId } = created.artifact
  const seeded = mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'artifact-chat',
    ARTIFACT_ID: artifactId,
    ARTIFACT_TITLE: 'Pricing Page',
    ARTIFACT_KIND: 'html',
    AGENT_ID: createdAgent.id,
    AGENT_NAME: 'Design Assistant',
  })
  const conversationId = /ARTIFACT_CONVERSATION=(\S+)/.exec(seeded)?.[1]
  if (!conversationId) {
    throw new Error(`Expected ARTIFACT_CONVERSATION in seed output, got: ${seeded}`)
  }

  await page.goto(`${baseURL}/c/${conversationId}`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1200)
  // Collapse sidebar so the chat and artifact panel share the full desktop width cleanly.
  const closeSidebar = page.getByRole('button', { name: 'Close sidebar' })
  if (await closeSidebar.isVisible().catch(() => false)) {
    await closeSidebar.click()
    await page.waitForTimeout(400)
  }

  await page
    .getByRole('button', { name: /Pricing Page.*Version 1/ })
    .first()
    .click()
  const markBtn = page.getByRole('button', { name: 'Mark for the agent' })
  await markBtn.waitFor({ timeout: 30_000 })
  const previewFrame = page.frameLocator('iframe').frameLocator('iframe')
  await previewFrame.getByRole('heading', { name: 'Simple pricing' }).waitFor({ timeout: 30_000 })
  await page.waitForTimeout(800)

  await markBtn.click()
  const sketch = page.getByTestId('exhibit-sketch')
  await sketch.waitFor({ timeout: 15_000 })
  await page.waitForTimeout(600)

  const sketchBox = await sketch.boundingBox()
  const proBox = await previewFrame.locator('#pro').boundingBox()
  const ctaBox = await previewFrame.locator('#pro-cta').boundingBox()
  if (!sketchBox || !proBox || !ctaBox) {
    throw new Error('Could not locate preview elements for artifact markup')
  }

  // Mark 1: Box around the Pro card.
  await page.getByRole('button', { name: 'Box', exact: true }).click()
  await dragOnSketch(
    page,
    sketch,
    [proBox.x - sketchBox.x - 4, proBox.y - sketchBox.y - 4],
    [proBox.x - sketchBox.x + proBox.width + 4, proBox.y - sketchBox.y + proBox.height + 4],
  )
  const noteInputs = page.getByRole('textbox', { name: /^Note for mark/ })
  await noteInputs.nth(0).waitFor({ timeout: 10_000 })
  await noteInputs.nth(0).fill('Highlight the Pro card')

  // Mark 2: Arrow pointing to the Pro button.
  await page.getByRole('button', { name: 'Arrow', exact: true }).click()
  const ctaTargetX = ctaBox.x - sketchBox.x + ctaBox.width / 2
  const ctaTargetY = ctaBox.y - sketchBox.y + ctaBox.height + 4
  await dragOnSketch(
    page,
    sketch,
    [ctaTargetX + 55, Math.min(sketchBox.height - 20, ctaTargetY + 46)],
    [ctaTargetX + 6, ctaTargetY],
  )
  await noteInputs.nth(1).waitFor({ timeout: 10_000 })
  await noteInputs.nth(1).fill('Rename button to Start trial')

  await page.getByRole('button', { name: 'Keep on artifact', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Add to message', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Note on a place', exact: true }).waitFor()
  await blurActive(page)
  await settle(page, 800)
  await snapshot(page, 'artifact-markup')
  await shoot('artifact-markup')

  // Keep the notes on the artifact so the Notes panel opens with both kept notes.
  await page.getByRole('button', { name: 'Keep on artifact', exact: true }).click()
  const notesRegion = page.getByRole('region', { name: 'Notes' })
  await notesRegion.waitFor({ timeout: 20_000 })
  await notesRegion.getByText('Highlight the Pro card').waitFor({ timeout: 15_000 })
  await notesRegion.getByText('Rename button to Start trial').waitFor({ timeout: 15_000 })
  await notesRegion.getByRole('button', { name: 'Add a note', exact: true }).waitFor()
  await notesRegion.getByRole('button', { name: 'Add to message', exact: true }).waitFor()
  await blurActive(page)
  await settle(page, 800)
  await snapshot(page, 'artifact-notes')
  await shoot('artifact-notes')
}

/**
 * Connect your own computer: Settings > Data controls > Code environments dialog, and the
 * /code/setup/:attemptId approval page. Uses mocked /api/code-environments* responses matching
 * the real response schemas because no live Code API worker bridge runs during docs capture.
 */
async function connectYourComputer({ page, baseURL, shoot }: GuideContext): Promise<void> {
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString()
  await page.route('**/api/code-environments', async (route) => {
    if (route.request().method() !== 'GET') {
      await route.continue()
      return
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        controlPlanes: [{ id: 'personal-computers', name: 'Personal computers' }],
        environments: [
          {
            resourceId: 'resource-demo-laptop',
            id: 'work-laptop',
            name: 'Work laptop',
            type: 'attached',
            canEdit: true,
            canDelete: true,
          },
        ],
        setupInstance: 'https://chat.example.com',
      }),
    })
  })
  await page.route('**/api/code-environments/work-laptop/status', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        environmentId: 'work-laptop',
        status: 'ready',
        sandboxProfile: 'native-srt',
        runtimes: ['bash'],
      }),
    })
  })
  await page.route('**/api/code-environments/setup/demo-setup-attempt', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        version: 1,
        attemptId: 'demo-setup-attempt',
        status: 'pending',
        expiresAt,
        verificationCode: '482917',
        machineName: 'Work laptop',
        workspace: { type: 'directory' },
        allowWorkspaceWrites: true,
        allowWorkspaceCommands: true,
        keyFingerprint: DEMO_FINGERPRINT,
        controlPlanes: [{ id: 'personal-computers', name: 'Personal computers' }],
      }),
    })
  })

  try {
    await newChat(page, baseURL)
    await openSettings(page)
    await selectTab(page, 'Data controls')
    const manageBtn = page.getByRole('button', { name: 'Code environments' })
    await manageBtn.waitFor({ timeout: 15_000 })
    await manageBtn.click()
    const dialog = page.locator('[role="dialog"][data-state="open"]').last()
    await dialog.getByText('Connect a computer', { exact: true }).waitFor({ timeout: 15_000 })
    await dialog.getByText('Work laptop', { exact: true }).waitFor({ timeout: 15_000 })
    await dialog.getByText('Ready', { exact: true }).waitFor({ timeout: 15_000 })
    await blurActive(page)
    await settle(page, 600)
    await snapshot(page, 'connect-computer-settings')
    await shoot('connect-computer-settings', { clip: dialog, padding: 24 })
    await page.keyboard.press('Escape')

    await page.goto(`${baseURL}/code/setup/demo-setup-attempt`)
    await page.getByRole('heading', { name: 'Approve machine setup' }).waitFor({ timeout: 30_000 })
    await page.getByText('Work laptop', { exact: true }).waitFor()
    await page.getByText('482917', { exact: true }).waitFor()
    await page.getByText(DEMO_FINGERPRINT, { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Approve setup' }).waitFor()
    await page.getByRole('button', { name: 'Deny setup' }).waitFor()
    await blurActive(page)
    await settle(page, 600)
    await snapshot(page, 'connect-computer-approve')
    await shoot('connect-computer-approve')
  } finally {
    await page.unroute('**/api/code-environments')
    await page.unroute('**/api/code-environments/work-laptop/status')
    await page.unroute('**/api/code-environments/setup/demo-setup-attempt')
  }
}

/**
 * Artifact Library public links: the Share dialog with Anyone with the link and the When the link
 * ends menu open (`maxDays: 90`, `defaultDays: 30`), the Share dialog after creating the link
 * (with the public address rewritten to a demo host and the live-data notice visible), the
 * Public link button and Artifact Library Public link tag, and the visitor page without sign-in.
 * Requires `exhibits.enabled: true`, `exhibits.origin.url`, `exhibits.live.enabled: true`,
 * `exhibits.publicLinks` (`enabled: true`, `defaultDays: 30`, `maxDays: 90`),
 * `ALLOW_SHARED_LINKS=true`, and `interface.artifacts` (`use`, `create`, `share`, `public`).
 */
async function artifactPublicLinks({
  page,
  baseURL,
  mongoURI,
  shoot,
}: GuideContext): Promise<void> {
  await newChat(page, baseURL)
  const created = await apiPost<{ artifact: { artifactId: string; title: string } }>(
    page,
    '/api/artifacts',
    {
      title: 'Pricing Page',
      kind: 'html',
      entry: 'index.html',
      files: [{ path: 'index.html', content: PRICING_ARTIFACT_HTML, encoding: 'utf8' }],
    },
  )
  const { artifactId } = created.artifact
  await apiPost<{ artifact: { artifactId: string; title: string } }>(page, '/api/artifacts', {
    title: 'Release Checklist',
    kind: 'document',
    entry: 'index.md',
    files: [
      {
        path: 'index.md',
        content: '# Release Checklist\n\n- Confirm changelog notes\n- Verify demo screenshots\n',
        encoding: 'utf8',
      },
    ],
  })

  await page.goto(`${baseURL}/a/${artifactId}`)
  const previewFrame = page.frameLocator('iframe').frameLocator('iframe')
  await previewFrame.getByRole('heading', { name: 'Simple pricing' }).waitFor({ timeout: 30_000 })
  await page.waitForTimeout(800)

  const shareBtn = page.getByRole('button', { name: /^(Only you|Shared|All users|Share)/ }).first()
  await shareBtn.waitFor({ timeout: 15_000 })
  await shareBtn.click()

  const dialog = page.locator('[role="dialog"][data-state="open"]').last()
  const publicHeading = dialog.getByRole('heading', { name: 'Anyone with the link' })
  await publicHeading.waitFor({ timeout: 15_000 })
  const makeBtn = dialog.getByRole('button', { name: 'Make public link', exact: true })
  await makeBtn.waitFor({ timeout: 15_000 })
  await makeBtn.scrollIntoViewIfNeeded()
  await page.waitForTimeout(400)

  // Open the "When the link ends" menu before creating the link so Default end (30 days) and the
  // maxDays: 90 ceiling are visible together.
  const endMenu = dialog.getByRole('combobox', { name: 'When the link ends' })
  await endMenu.click()
  const listbox = page.getByRole('listbox').last()
  await listbox.waitFor({ timeout: 10_000 })
  await listbox.getByRole('option', { name: 'Default end (30 days)', exact: true }).waitFor()
  await listbox.getByRole('option', { name: '90 days', exact: true }).waitFor()
  const offered = await listbox.getByRole('option').allTextContents()
  if (offered.some((text) => text.includes('365 days') || text.includes('No end'))) {
    throw new Error(`Expected maxDays: 90 to hide 365 days and No end, got: ${offered.join(', ')}`)
  }
  await settle(page, 500)
  await snapshot(page, 'artifact-public-link-menu')
  await shoot('artifact-public-link-menu', { clip: [dialog, listbox], padding: 24 })

  // Close the dropdown and create the real public link.
  await page.keyboard.press('Escape')
  await listbox.waitFor({ state: 'hidden' })
  await makeBtn.click()

  const addressInput = dialog.getByRole('textbox', { name: 'Public address' })
  await addressInput.waitFor({ timeout: 15_000 })
  const realPublicUrl = await addressInput.inputValue()
  if (!/\/share\/artifact\/[A-Za-z0-9_-]{32}$/.test(realPublicUrl)) {
    throw new Error(`Unexpected public artifact URL: ${realPublicUrl}`)
  }

  // Close the Share dialog to capture the clean Public link button on the artifact page
  // (before marking the artifact as live-data).
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden', timeout: 10_000 })
  const publicLinkBtn = page.locator('button', { hasText: 'Public link' }).first()
  await publicLinkBtn.waitFor({ timeout: 15_000 })
  await page.waitForTimeout(300)
  await blurActive(page)
  await page.mouse.move(1, 1)
  await page.mouse.click(400, 120)
  await settle(page, 600)
  await snapshot(page, 'artifact-public-link-page')
  await shoot('artifact-public-link-page')

  // Mark the artifact as reading live data so the reopened Share dialog shows the live-data note
  // under Anyone with the link alongside the active public link.
  mongosh(mongoURI, SEED_SCRIPT, {
    GUIDE_EMAIL: DEMO_USER.email,
    ACTION: 'mark-artifact-live',
    ARTIFACT_ID: artifactId,
  })
  await page.setViewportSize({ width: 1280, height: 920 })
  await page.goto(`${baseURL}/a/${artifactId}`)
  const livePreview = page.frameLocator('iframe').frameLocator('iframe')
  await livePreview.getByRole('heading', { name: 'Simple pricing' }).waitFor({ timeout: 30_000 })
  await page.waitForTimeout(500)
  await page.locator('button', { hasText: 'Public link' }).first().click()
  const activeDialog = page.locator('[role="dialog"][data-state="open"]').last()
  const activeAddress = activeDialog.getByRole('textbox', { name: 'Public address' })
  await activeAddress.waitFor({ timeout: 15_000 })
  await activeDialog.getByText(/Shows version 1/).waitFor({ timeout: 10_000 })
  await activeDialog.getByText(/Visitors do not get its live data\./).waitFor({ timeout: 10_000 })
  await activeDialog.getByRole('button', { name: 'Withdraw link', exact: true }).waitFor()
  await activeDialog
    .getByRole('button', { name: 'Withdraw link', exact: true })
    .scrollIntoViewIfNeeded()
  await page.waitForTimeout(400)
  // Replace the local host and real link ID in the input so no real host name appears in the shot.
  await activeAddress.evaluate((node, demoUrl) => {
    const input = node as HTMLInputElement
    input.value = demoUrl
    input.setAttribute('value', demoUrl)
    input.setSelectionRange(0, 0)
    input.blur()
  }, DEMO_PUBLIC_ARTIFACT_URL)
  await activeDialog.getByRole('heading', { name: /Share Pricing Page/ }).click()
  await blurActive(page)
  await page.evaluate(() => window.getSelection()?.removeAllRanges())
  await settle(page, 500)
  await snapshot(page, 'artifact-public-link-active')
  await shoot('artifact-public-link-active', { clip: activeDialog, padding: 24 })
  await page.setViewportSize(DESKTOP)

  // Open the real public link in a clean unauthenticated browser context to capture the visitor page.
  const browser = page.context().browser()
  if (!browser) {
    throw new Error('Browser instance unavailable for visitor page screenshot')
  }
  const visitorContext = await browser.newContext({
    viewport: DESKTOP,
    deviceScaleFactor: DEVICE_SCALE_FACTOR,
    colorScheme: 'light',
    locale: 'en-US',
    timezoneId: 'UTC',
  })
  try {
    await visitorContext.addInitScript(hideDevOverlays)
    const visitorPage = await visitorContext.newPage()
    const { shoot: shootVisitor } = createShooter(visitorPage, 'code-and-artifacts')
    await visitorPage.goto(realPublicUrl)
    await visitorPage.getByRole('heading', { name: 'Pricing Page', exact: true }).waitFor({
      timeout: 30_000,
    })
    await visitorPage
      .getByText(/Made by a user of LibreChat\. Not checked by LibreChat\./)
      .waitFor({
        timeout: 15_000,
      })
    const visitorFrame = visitorPage.frameLocator('iframe').frameLocator('iframe')
    await visitorFrame.getByRole('heading', { name: 'Simple pricing' }).waitFor({ timeout: 30_000 })
    await settle(visitorPage, 800)
    await snapshot(visitorPage, 'artifact-public-link-visitor')
    await shootVisitor('artifact-public-link-visitor')
  } finally {
    await visitorContext.close()
  }
}

export default async function codeAndArtifacts(ctx: GuideContext) {
  const { page, baseURL, mongoURI, startModel } = ctx
  const allSteps = [
    'agent',
    'run-code',
    'code-blocks',
    'artifacts',
    'markup',
    'public-links',
    'connect-computer',
  ]
  const requested = process.env.GUIDE_STEPS?.trim()
  const steps = requested ? requested.split(',').map((s) => s.trim()) : allSteps
  const unknown = steps.filter((s) => !allSteps.includes(s))
  if (unknown.length > 0) {
    throw new Error(`Unknown GUIDE_STEPS: ${unknown.join(', ')}. Use ${allSteps.join(', ')}.`)
  }
  const needsModel = steps.some((s) => ['run-code', 'code-blocks', 'artifacts'].includes(s))
  if (needsModel) {
    await startModel(REPLIES)
  }
  const dir = mkdtempSync(join(tmpdir(), 'guide-code-'))
  const sales = join(dir, SALES_FILE)
  writeFileSync(
    sales,
    ['date,product,units,price', ...SALES_ROWS.map((row) => row.join(','))].join('\n') + '\n',
  )
  try {
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await signUp(page, baseURL)
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })
    await page.reload()
    if (steps.includes('agent')) await toolsOnAnAgent(ctx)
    if (steps.includes('run-code')) await runCodeInChat(ctx, sales)
    if (steps.includes('code-blocks')) await codeBlocks(ctx)
    if (steps.includes('artifacts')) await artifactsInChat(ctx)
    if (steps.includes('markup')) await artifactMarkupAndNotes(ctx)
    if (steps.includes('public-links')) await artifactPublicLinks(ctx)
    if (steps.includes('connect-computer')) await connectYourComputer(ctx)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
