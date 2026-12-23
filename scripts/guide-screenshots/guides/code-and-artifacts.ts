/**
 * Running code and Artifacts: the Run Code switch, a spreadsheet kept for Code Interpreter, the
 * notice when Run Code is switched off again, code blocks and line wrapping, both tools on an
 * agent, and the Artifacts panel (preview, code, versions, shared link, diagram export).
 *
 * Uses the `chatting` server and model stand-in. No code runs, so no Code Interpreter service is
 * needed; a shot of a finished run would need one.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { Locator, Page } from 'playwright'
import { DEMO_USER, mongosh } from '../lib'
import type { ScriptedReply } from '../lib'
import type { GuideContext } from './types'
import { SEED_SCRIPT, blurActive } from './account'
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
    .getByRole('button', { name: /^Run Code/ })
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
    palette.getByRole('button', { name: 'From Local Computer' }).click(),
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

/** Run Code in a chat: the switch, a routed spreadsheet, and the notice when it is off. */
async function runCodeInChat({ page, baseURL, shoot }: GuideContext, sales: string): Promise<void> {
  await newChat(page, baseURL)
  let palette = await openPalette(page)
  await palette.getByRole('button', { name: 'Run Code', exact: true }).click()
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

  // Switching Run Code off now leaves a spreadsheet nothing can read.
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
  // After the Code tab was open, the preview keeps the old version until the tabs are switched.
  await panel(page).getByRole('radio', { name: 'Code' }).click()
  await page.waitForTimeout(1500)
  await panel(page).getByRole('radio', { name: 'Preview' }).click()
  await preview.getByRole('button', { name: 'Herbal' }).waitFor({ timeout: 60_000 })
  await panel(page).getByRole('button', { name: 'Change Version' }).click()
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

/** The same two tools on an agent: the Run Code settings and the Artifacts mode. */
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
    .getByRole('option', { name: /^gpt-4o( |$)/ })
    .first()
    .click()
  await page.waitForTimeout(1000)
  await form.getByRole('button', { name: 'Back to builder' }).click()
  await page.waitForTimeout(800)

  await form.getByRole('button', { name: 'Add tools' }).click()
  const library = page.getByRole('dialog', { name: 'Tool Library' })
  await library.waitFor()
  await library.getByRole('button', { name: /^Run Code Native/ }).click()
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
  const runCode = await configure('Run Code')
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

export default async function codeAndArtifacts(ctx: GuideContext) {
  const { page, baseURL, mongoURI, startModel } = ctx
  await startModel(REPLIES)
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
    await toolsOnAnAgent(ctx)
    await runCodeInChat(ctx, sales)
    await codeBlocks(ctx)
    await artifactsInChat(ctx)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
