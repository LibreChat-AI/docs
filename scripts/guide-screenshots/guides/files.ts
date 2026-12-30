/**
 * Files and images: the attach menu, drag and drop, pasted text, attachment
 * previews, sending an image to a vision model, the Session panel, the file
 * size limit, file search uploads, and the File library with its Trash.
 *
 * Uses the `chatting` server and model stand-in, plus a stand-in RAG API on
 * GUIDE_RAG_PORT and a 5 MB file size limit for OpenAI (see the README).
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Locator, Page } from 'playwright'
import sharp from 'sharp'
import { DEMO_USER, DESKTOP, mongosh } from '../lib'
import type { ScriptedReply } from '../lib'
import type { GuideContext } from './types'
import { signUp, waitForReply } from './chatting'

const SEED_SCRIPT = join(process.cwd(), 'scripts/guide-screenshots/seed.js')
const PHONE = { width: 390, height: 844 }

const PHOTO_PROMPT = 'What is in this picture?'
const COVE_INTRO_PROMPT = 'Keep this coastal cove illustration handy for an edit.'
const AREA_EDIT_PROMPT = 'Add a wooden sailboat with cream sails on the water'

const REPLIES: ScriptedReply[] = [
  {
    match: /in this picture/i,
    title: 'Mountain lake photo',
    answers: [
      'The picture shows a **mountain lake at sunset**:\n\n- Three mountains, the middle one with a snowy peak.\n- A pale sun low in a warm orange sky.\n- Pine trees on both shores and calm blue water in front.',
    ],
  },
  {
    match: /coastal cove illustration/i,
    title: 'Coastal cove edit',
    answers: [
      'Got it. Open the image whenever you are ready to mark an area and describe the change.',
    ],
  },
  {
    match: /wooden sailboat/i,
    title: 'Coastal cove edit',
    toolCall: {
      name: 'image_edit_oai',
      args: (all) => {
        const match = all.match(/selected an area of image (\S+)/)
        return {
          prompt:
            'Add a wooden sailboat with cream sails floating on the calm turquoise bay water.',
          image_ids: match ? [match[1]] : [],
        }
      },
    },
    answers: ['I added a wooden sailboat with cream sails on the bay in the marked area.'],
  },
]

/** A sunlit coastal cove drawn here, so the area-edit shots ship no third-party image. */
const COASTAL_COVE_BASE = `<defs>
  <linearGradient id="cove-sky" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#87c5e8"/>
    <stop offset="62%" stop-color="#cce8f4"/>
    <stop offset="100%" stop-color="#f7ecd4"/>
  </linearGradient>
  <linearGradient id="cove-sea" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#3c91a8"/>
    <stop offset="55%" stop-color="#28738b"/>
    <stop offset="100%" stop-color="#1d566d"/>
  </linearGradient>
  <linearGradient id="cove-sand" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#f2ddb4"/>
    <stop offset="100%" stop-color="#dfc08b"/>
  </linearGradient>
</defs>
<rect width="1200" height="800" fill="url(#cove-sky)"/>
<circle cx="940" cy="155" r="54" fill="#fff7db"/>
<g fill="#ffffff" opacity="0.82">
  <ellipse cx="265" cy="145" rx="95" ry="28"/>
  <ellipse cx="325" cy="135" rx="68" ry="26"/>
  <ellipse cx="670" cy="185" rx="80" ry="22"/>
  <ellipse cx="725" cy="178" rx="54" ry="20"/>
</g>
<!-- Distant headland and lighthouse -->
<path d="M 0 430 Q 170 330 370 375 Q 500 405 640 430 Z" fill="#6b9482"/>
<path d="M 730 430 Q 910 315 1200 345 L 1200 430 Z" fill="#527c6c"/>
<g transform="translate(975, 248)">
  <polygon points="-13,92 -9,26 9,26 13,92" fill="#f7f7f5"/>
  <polygon points="-11,64 -10,48 10,48 11,64" fill="#d9534f"/>
  <rect x="-12" y="18" width="24" height="10" rx="2" fill="#3a4a54"/>
  <rect x="-8" y="4" width="16" height="14" fill="#ffe799"/>
  <polygon points="-11,4 0,-12 11,4" fill="#d9534f"/>
</g>
<!-- Turquoise bay water -->
<rect y="430" width="1200" height="370" fill="url(#cove-sea)"/>
<g fill="#a9dce8" opacity="0.35">
  <rect x="855" y="455" width="140" height="6" rx="3"/>
  <rect x="885" y="476" width="95" height="5" rx="2.5"/>
  <rect x="210" y="510" width="110" height="5" rx="2.5"/>
  <rect x="780" y="610" width="130" height="6" rx="3"/>
</g>
<!-- Curved sandy shore and foreground pines -->
<path d="M 0 650 Q 220 620 430 715 Q 570 775 760 800 L 0 800 Z" fill="url(#cove-sand)"/>
<path d="M 0 650 Q 220 620 430 715 Q 490 742 560 764" fill="none" stroke="#eef7f9" stroke-width="7" stroke-linecap="round" opacity="0.8"/>
<path d="M 0 565 Q 110 555 210 645 L 0 695 Z" fill="#3d6b4f"/>
<g fill="#2b523b">
  <polygon points="48,625 78,510 108,625"/>
  <polygon points="104,640 132,535 160,640"/>
  <polygon points="154,660 176,578 198,660"/>
</g>`

const COASTAL_COVE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800">${COASTAL_COVE_BASE}</svg>`

const COASTAL_COVE_EDITED_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800">${COASTAL_COVE_BASE}
<!-- Wooden sailboat with cream sails in the marked bay area -->
<g transform="translate(565, 575)">
  <ellipse cx="0" cy="30" rx="84" ry="11" fill="#174457" opacity="0.55"/>
  <ellipse cx="-6" cy="39" rx="58" ry="5" fill="#7dc1d3" opacity="0.35"/>
  <rect x="-3" y="-158" width="6" height="162" rx="2" fill="#5c3a21"/>
  <polygon points="3,-156 3,-142 32,-149" fill="#d9534f"/>
  <path d="M 4,-146 Q 62,-85 68,-14 L 4,-14 Z" fill="#fbf3df" stroke="#e4d2ad" stroke-width="2"/>
  <path d="M -5,-138 Q -48,-76 -62,-16 L -5,-16 Z" fill="#f3e5c6" stroke="#dfc99d" stroke-width="2"/>
  <path d="M -78,-4 L 82,-4 L 62,24 Q 0,30 -60,24 Z" fill="#8b4a2b"/>
  <path d="M -74,-4 L 78,-4 L 74,4 L -70,4 Z" fill="#b5673f"/>
  <line x1="-64" y1="12" x2="66" y2="12" stroke="#f7ebd2" stroke-width="2.5" opacity="0.85"/>
</g>
</svg>`

/** A small illustration drawn here, so the guide ships no third-party image. */
const LANDSCAPE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800">
<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6c27a"/><stop offset="1" stop-color="#f3e3c3"/></linearGradient>
<linearGradient id="lake" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5b8fb0"/><stop offset="1" stop-color="#2f5d7c"/></linearGradient></defs>
<rect width="1200" height="800" fill="url(#sky)"/>
<circle cx="860" cy="250" r="70" fill="#fff3d6"/>
<polygon points="0,520 220,260 420,520" fill="#7a8fa6"/>
<polygon points="260,520 560,180 860,520" fill="#5e738c"/>
<polygon points="480,210 560,180 640,215 600,250 520,250" fill="#f4f6f8"/>
<polygon points="700,520 950,300 1200,520" fill="#8ba0b5"/>
<rect y="520" width="1200" height="280" fill="url(#lake)"/>
<polygon points="0,520 1200,520 1200,560 0,560" fill="#3d6b4f"/>
<g fill="#2e5a3e"><polygon points="90,560 120,440 150,560"/><polygon points="150,560 185,420 220,560"/><polygon points="1010,560 1045,430 1080,560"/><polygon points="1080,560 1110,450 1140,560"/></g>
</svg>`

/** A one-page PDF with plain Helvetica text, written by hand so no PDF library is needed. */
export function simplePdf(lines: string[]): Buffer {
  const content = ['BT', '/F1 22 Tf', '72 740 Td', `(${lines[0]}) Tj`, '/F1 12 Tf', '0 -32 Td']
  for (const line of lines.slice(1)) {
    content.push(`(${line}) Tj`, '0 -18 Td')
  }
  content.push('ET')
  const stream = content.join('\n')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ]
  let body = '%PDF-1.4\n'
  const offsets: number[] = []
  for (const [i, object] of objects.entries()) {
    offsets.push(body.length)
    body += `${i + 1} 0 obj\n${object}\nendobj\n`
  }
  const xref = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  body += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(body, 'latin1')
}

interface Fixtures {
  dir: string
  pdf: string
  photo: string
  cove: string
  big: string
}

async function renderEditedCovePng(): Promise<Buffer> {
  return sharp(Buffer.from(COASTAL_COVE_EDITED_SVG)).png().toBuffer()
}

async function writeFixtures(): Promise<Fixtures> {
  const dir = mkdtempSync(join(tmpdir(), 'guide-files-'))
  const pdf = join(dir, 'garden-handbook.pdf')
  writeFileSync(
    pdf,
    simplePdf([
      'Community Garden Handbook',
      'Welcome to the community garden.',
      'Plots are assigned each spring.',
      'Water in the early morning or evening.',
      'Return shared tools to the shed.',
    ]),
  )
  const photo = join(dir, 'mountain-lake.png')
  await sharp(Buffer.from(LANDSCAPE_SVG)).png().toFile(photo)
  const cove = join(dir, 'coastal-cove.png')
  await sharp(Buffer.from(COASTAL_COVE_SVG)).png().toFile(cove)
  // Just over the 5 MB limit the guide's server sets for OpenAI.
  const big = join(dir, 'survey-results.csv')
  writeFileSync(big, 'plot,crop,yield\n'.repeat(360_000))
  return { dir, pdf, photo, cove, big }
}

/**
 * Answers LibreChat's RAG API calls, so "Upload for file search" completes
 * without a vector database. `/embed` confirms the file it was sent.
 */
export async function startRagStandIn(port: number): Promise<Server> {
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (chunk) => (raw += chunk.toString('latin1')))
    req.on('end', () => {
      const fileId = raw.match(/name="file_id"\r\n\r\n([^\r]+)/)?.[1]
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify(
          req.url?.startsWith('/embed')
            ? { status: true, known_type: true, file_id: fileId }
            : { status: true },
        ),
      )
    })
  })
  await new Promise<void>((done, fail) => {
    server.once('error', fail)
    server.listen(port, '127.0.0.1', done)
  })
  return server
}

async function settle(page: Page, ms = 500): Promise<void> {
  await page.mouse.move(1, 1)
  await page.waitForTimeout(ms)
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

/** Opens the attach menu and picks `row`, answering the file chooser with `files`. */
async function attach(page: Page, row: string, files: string[]): Promise<void> {
  const palette = await openPalette(page)
  const more = palette.getByRole('button', { name: 'More upload options' })
  if (!(await palette.getByRole('button', { name: row }).isVisible()) && (await more.count())) {
    await more.click()
  }
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    palette.getByRole('button', { name: row }).click(),
  ])
  await chooser.setFiles(files)
}

/** Waits until every attachment in the message box has finished uploading. */
async function waitForUploads(page: Page): Promise<void> {
  await page.waitForTimeout(800)
  await page
    .getByText(/Uploading \d+ files?/)
    .waitFor({ state: 'hidden', timeout: 30_000 })
    .catch(() => {})
  await page.waitForTimeout(1200)
}

/** Fires the drag events a file dragged from the desktop would, holding `file` in the transfer. */
async function dragOver(page: Page, file: { name: string; type: string; path: string }) {
  const transfer = await page.evaluateHandle(
    ({ name, type, base64 }) => {
      const data = new DataTransfer()
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
      data.items.add(new File([bytes], name, { type }))
      return data
    },
    { name: file.name, type: file.type, base64: readFileSync(file.path).toString('base64') },
  )
  const target = page.getByTestId('text-input')
  await target.dispatchEvent('dragenter', { dataTransfer: transfer })
  await target.dispatchEvent('dragover', { dataTransfer: transfer })
  return async () => target.dispatchEvent('drop', { dataTransfer: transfer })
}

async function openLibrary(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Account settings' }).click()
  await page.getByTestId('nav-files').click()
  const library = page.getByRole('dialog', { name: 'File library' })
  await library.waitFor()
  await page.waitForTimeout(1500)
  return library
}

async function createAreaEditAgent(page: Page): Promise<string> {
  const token = await page.evaluate(async () => {
    const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    return ((await res.json()) as { token: string }).token
  })
  const agent = await page.evaluate(async (authToken) => {
    const res = await fetch('/api/agents', {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Design Assistant',
        description: 'Creates and edits illustrations and photos',
        instructions: 'Help the user edit images with OpenAI Image Tools.',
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

async function captureEditArea(
  page: Page,
  baseURL: string,
  shoot: GuideContext['shoot'],
  covePath: string,
): Promise<void> {
  const agentId = await createAreaEditAgent(page)
  await page.goto(`${baseURL}/c/new?agent_id=${encodeURIComponent(agentId)}`)
  await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1000)

  await attach(page, 'From local computer', [covePath])
  await waitForUploads(page)
  await page.getByTestId('text-input').fill(COVE_INTRO_PROMPT)
  await page.getByTestId('text-input').press('Enter')
  await waitForReply(page)
  await page.getByText('mark an area').first().waitFor({ timeout: 30_000 })
  await page.waitForTimeout(800)

  // --- Viewer with Edit area button -------------------------------------------
  await page
    .getByRole('button', { name: /^View .* in dialog$/ })
    .first()
    .click()
  const dialog = page.getByRole('dialog')
  const editAreaButton = dialog.getByRole('button', { name: 'Edit area' })
  await editAreaButton.waitFor({ timeout: 15_000 })
  await page.waitForFunction(
    () => {
      const img = document.querySelector<HTMLImageElement>('[role="dialog"] img')
      return Boolean(img && img.complete && img.naturalWidth >= 200)
    },
    undefined,
    { timeout: 15_000 },
  )
  await settle(page, 600)
  await shoot('edit-area-viewer')

  // --- Desktop editor with rectangle and described change ---------------------
  await editAreaButton.click()
  await dialog.getByRole('radio', { name: 'Rectangle' }).click()
  const picture = dialog.getByTestId('area-picture')
  await picture.waitFor({ timeout: 15_000 })
  const box = await picture.boundingBox()
  if (!box) {
    throw new Error('edit-area-editor: area picture is not visible')
  }
  await page.mouse.move(box.x + box.width * 0.37, box.y + box.height * 0.5)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.57, box.y + box.height * 0.79, { steps: 10 })
  await page.mouse.up()

  const promptBox = dialog.getByRole('textbox', { name: 'Describe the change' })
  await promptBox.fill(AREA_EDIT_PROMPT)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await settle(page, 600)
  await shoot('edit-area-editor')

  // --- Result with Original and New -------------------------------------------
  await dialog.getByRole('button', { name: 'Send message' }).click()
  await dialog.getByRole('radio', { name: 'Original' }).waitFor({ timeout: 60_000 })
  await dialog.getByRole('radio', { name: 'New' }).waitFor({ timeout: 15_000 })
  await page.waitForFunction(
    () => {
      const img = document.querySelector<HTMLImageElement>('[role="dialog"] img')
      return Boolean(img && img.complete && img.naturalWidth >= 200)
    },
    undefined,
    { timeout: 15_000 },
  )
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await settle(page, 800)
  await shoot('edit-area-result')

  // --- Phone editor layout (brush mark + bottom controls) ---------------------
  await dialog.getByRole('button', { name: 'Close' }).click()
  await dialog.waitFor({ state: 'hidden', timeout: 15_000 })
  await page.setViewportSize(PHONE)
  await page.waitForTimeout(500)
  await page
    .getByRole('button', { name: /^View .* in dialog$/ })
    .first()
    .click()
  await editAreaButton.waitFor({ timeout: 15_000 })
  await editAreaButton.click()
  await dialog.getByRole('radio', { name: 'Brush' }).waitFor({ timeout: 15_000 })
  await dialog.getByRole('radio', { name: 'Brush' }).click()
  await dialog.getByTestId('area-picture').waitFor({ timeout: 15_000 })
  await page.waitForTimeout(400)
  const phoneBox = await dialog.getByTestId('area-picture').boundingBox()
  if (!phoneBox) {
    throw new Error('edit-area-phone: area picture is not visible')
  }
  await page.mouse.move(phoneBox.x + phoneBox.width * 0.41, phoneBox.y + phoneBox.height * 0.65)
  await page.mouse.down()
  await page.mouse.move(phoneBox.x + phoneBox.width * 0.53, phoneBox.y + phoneBox.height * 0.62, {
    steps: 8,
  })
  await page.mouse.move(phoneBox.x + phoneBox.width * 0.47, phoneBox.y + phoneBox.height * 0.72, {
    steps: 8,
  })
  await page.mouse.up()
  await promptBox.fill(AREA_EDIT_PROMPT)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await settle(page, 600)
  await shoot('edit-area-phone')

  await dialog.getByRole('button', { name: 'Back' }).click()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await dialog.waitFor({ state: 'hidden', timeout: 15_000 })
  await page.setViewportSize(DESKTOP)
  await page.waitForTimeout(400)
}

export default async function files({ page, baseURL, mongoURI, shoot, startModel }: GuideContext) {
  await startModel(REPLIES, { imageEditPng: renderEditedCovePng })
  const rag = await startRagStandIn(Number(process.env.GUIDE_RAG_PORT?.trim() || '4011'))
  const fixtures = await writeFixtures()
  try {
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await signUp(page, baseURL)
    await page.goto(`${baseURL}/c/new`)
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await page.waitForTimeout(1500)

    const step = process.env.GUIDE_STEPS?.trim()
    if (step === 'drag-and-drop') {
      const drop = await dragOver(page, {
        name: 'garden-handbook.pdf',
        type: 'application/pdf',
        path: fixtures.pdf,
      })
      await page.getByText('Drop any file here to add it to the conversation').waitFor()
      await page.waitForTimeout(500)
      await shoot('drag-and-drop-upload')
      await drop()
      return
    }
    if (step === 'edit-area') {
      await captureEditArea(page, baseURL, shoot, fixtures.cove)
      return
    }
    if (step === 'notices') {
      await attach(page, 'From local computer', [fixtures.big])
      const toast = page.getByText(/^File\(s\) over the 5 MB size limit/)
      await toast.waitFor({ timeout: 15_000 })
      await settle(page, 400)
      await shoot('size-limit', { clip: toast.locator('xpath=ancestor::li[1]'), padding: 24 })
      // Reload so the persistent size-limit notice is cleared before shooting the File library.
      await page.reload()
      await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
      await page.waitForTimeout(800)

      await attach(page, 'Upload for file search', [fixtures.pdf])
      await waitForUploads(page)
      const library = await openLibrary(page)
      await library.getByText('garden-handbook.pdf').first().waitFor({ timeout: 15_000 })
      await library.getByRole('button', { name: 'Actions: garden-handbook.pdf' }).click()
      const actionsMenu = page.getByRole('menu').last()
      await actionsMenu.waitFor()
      await actionsMenu.getByRole('menuitem', { name: 'Delete' }).click()
      const confirm = page.getByRole('alertdialog')
      await confirm.waitFor()
      await confirm.getByRole('button', { name: 'Move to Trash' }).click()
      await confirm.waitFor({ state: 'hidden' })
      await page.waitForTimeout(800)

      await library.getByRole('radio', { name: 'Trash' }).click()
      await page.waitForTimeout(1200)
      await library
        .getByRole('button', { name: /^Actions: / })
        .first()
        .click()
      const trashMenu = page.getByRole('menu').last()
      await trashMenu.getByRole('menuitem', { name: 'Restore' }).waitFor()
      await page.waitForTimeout(400)
      await shoot('trash', { clip: [library, trashMenu], padding: 0 })
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
      await library.waitFor({ state: 'hidden' })
      return
    }

    // --- Empty library --------------------------------------------------------
    let library = await openLibrary(page)
    await library.getByText('You have no files yet').waitFor()
    await settle(page)
    await shoot('file-library-empty', { clip: library, padding: 0 })
    await page.keyboard.press('Escape')
    await library.waitFor({ state: 'hidden' })

    // --- Attach menu ----------------------------------------------------------
    const palette = await openPalette(page)
    await palette.getByRole('button', { name: 'More upload options' }).click()
    await palette.getByRole('button', { name: 'Upload for file search' }).waitFor()
    await settle(page, 400)
    await shoot('attach-menu', {
      clip: [palette.getByRole('row').nth(3), composer(page)],
      padding: 16,
    })
    await page.keyboard.press('Escape')
    await palette.waitFor({ state: 'hidden' })

    // --- Drag and drop ----------------------------------------------------------
    const drop = await dragOver(page, {
      name: 'garden-handbook.pdf',
      type: 'application/pdf',
      path: fixtures.pdf,
    })
    await page.getByText('Drop any file here to add it to the conversation').waitFor()
    await page.waitForTimeout(500)
    await shoot('drag-and-drop-upload')
    await drop()
    await waitForUploads(page)

    // --- Attachments before sending ----------------------------------------------
    await attach(page, 'From local computer', [fixtures.photo])
    await waitForUploads(page)
    await page.getByTestId('text-input').fill(PHOTO_PROMPT)
    await settle(page)
    await shoot('attachments', { clip: composer(page), padding: 16 })

    // Leave the handbook out of this message.
    await composer(page).getByRole('button', { name: 'Remove file' }).first().click()
    await page.getByText('garden-handbook.pdf').waitFor({ state: 'hidden' })

    // --- Image input ---------------------------------------------------------------
    await page.getByTestId('text-input').click()
    await page.keyboard.press('Enter')
    await waitForReply(page)
    await page.getByText('Mountain lake photo').first().waitFor({ timeout: 30_000 })
    // Scroll up so the whole image shows above the answer.
    await page.mouse.move(1200, 500)
    await page.mouse.wheel(0, -260)
    await settle(page, 1000)
    await shoot('image-question')

    await page.locator('main img').first().click()
    await page.waitForTimeout(1000)
    await settle(page)
    await shoot('image-viewer')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(500)

    // --- Session panel ---------------------------------------------------------------
    await page.getByRole('button', { name: 'Session', exact: true }).click()
    await page.getByText('Sent to the model').first().waitFor()
    await settle(page, 800)
    await shoot('session-files')
    await page.getByRole('button', { name: 'Session', exact: true }).click()
    await page.waitForTimeout(500)

    // --- Pasted text -----------------------------------------------------------------
    await page.goto(`${baseURL}/c/new`)
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await page.getByTestId('text-input').click()
    await page.evaluate((text) => {
      const data = new DataTransfer()
      data.setData('text/plain', text)
      document.activeElement?.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      )
    }, 'The community garden is open from April to October. Each plot holder waters their own beds and helps with one shared task a month. '.repeat(25))
    await page.getByText('Move back into message').waitFor({ timeout: 30_000 })
    await waitForUploads(page)
    await page.getByTestId('text-input').fill('Turn this into a short welcome email.')
    await settle(page)
    await shoot('pasted-text', { clip: composer(page), padding: 16 })
    await composer(page).getByRole('button', { name: 'Remove file' }).first().click()
    await page.getByTestId('text-input').fill('')

    // --- Size limit ------------------------------------------------------------------
    // Earlier notifications stack behind a new one, so start from a page without any.
    await page.reload()
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await page.waitForTimeout(1000)
    await attach(page, 'From local computer', [fixtures.big])
    const toast = page.getByText(/^File\(s\) over the 5 MB size limit/)
    await toast.waitFor({ timeout: 15_000 })
    await settle(page, 300)
    await shoot('size-limit', { clip: toast.locator('xpath=ancestor::li[1]'), padding: 24 })
    await toast.waitFor({ state: 'hidden', timeout: 20_000 }).catch(() => {})

    // --- File search -----------------------------------------------------------------
    await attach(page, 'Upload for file search', [fixtures.pdf])
    await waitForUploads(page)
    await settle(page)
    await shoot('file-search-upload', { clip: composer(page), padding: 16 })

    // --- Your files in the attach menu ---------------------------------------------
    await page.goto(`${baseURL}/c/new`)
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await page.waitForTimeout(1000)
    const recent = await openPalette(page)
    // Searching the menu narrows it to matching upload options and files.
    await recent.getByRole('combobox').fill('garden')
    await recent.getByText('Your files').waitFor({ timeout: 15_000 })
    await page.waitForTimeout(800)
    await settle(page, 300)
    await shoot('your-files', { clip: [recent, composer(page)], padding: 16 })
    await page.keyboard.press('Escape')
    await recent.waitFor({ state: 'hidden' })

    // --- File library ----------------------------------------------------------------
    library = await openLibrary(page)
    await library.getByText('mountain-lake.png').first().waitFor()
    await settle(page)
    await shoot('file-library', { clip: library, padding: 0 })

    await library.getByRole('button', { name: 'Sort' }).click()
    const sortMenu = page.getByRole('menu').last()
    await sortMenu.waitFor()
    await page.waitForTimeout(400)
    await shoot('file-library-sort', {
      clip: [library.getByRole('button', { name: 'Sort' }), sortMenu],
      padding: 16,
    })
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)

    const rowActions = library.getByRole('button', { name: 'Actions: survey-results.csv' })
    const target = (await rowActions.count())
      ? rowActions
      : library.getByRole('button', { name: /^Actions: / }).first()
    await target.click()
    const actionsMenu = page.getByRole('menu').last()
    await actionsMenu.waitFor()
    await page.waitForTimeout(400)
    await shoot('file-library-actions', {
      clip: [library.getByRole('row').first(), actionsMenu],
      padding: 16,
    })

    await actionsMenu.getByRole('menuitem', { name: 'Delete' }).click()
    const confirm = page.getByRole('alertdialog')
    await confirm.waitFor()
    await page.waitForTimeout(400)
    await shoot('move-to-trash', { clip: confirm, padding: 24 })
    await confirm.getByRole('button', { name: 'Move to Trash' }).click()
    await confirm.waitFor({ state: 'hidden' })
    await page.waitForTimeout(800)

    await library.getByRole('radio', { name: 'Trash' }).click()
    await page.waitForTimeout(1500)
    await library
      .getByRole('button', { name: /^Actions: / })
      .first()
      .click()
    const trashMenu = page.getByRole('menu').last()
    await trashMenu.getByRole('menuitem', { name: 'Restore' }).waitFor()
    await page.waitForTimeout(400)
    await shoot('trash', { clip: [library, trashMenu], padding: 0 })
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await library.waitFor({ state: 'hidden' })

    // --- Edit a selected area -------------------------------------------------
    await captureEditArea(page, baseURL, shoot, fixtures.cove)
  } finally {
    rag.close()
    rmSync(fixtures.dir, { recursive: true, force: true })
  }
}
