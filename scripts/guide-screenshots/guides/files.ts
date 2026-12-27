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
import { DEMO_USER, mongosh } from '../lib'
import type { ScriptedReply } from '../lib'
import type { GuideContext } from './types'
import { signUp, waitForReply } from './chatting'

const SEED_SCRIPT = join(process.cwd(), 'scripts/guide-screenshots/seed.js')

const PHOTO_PROMPT = 'What is in this picture?'

const REPLIES: ScriptedReply[] = [
  {
    match: /in this picture/i,
    title: 'Mountain lake photo',
    answers: [
      'The picture shows a **mountain lake at sunset**:\n\n- Three mountains, the middle one with a snowy peak.\n- A pale sun low in a warm orange sky.\n- Pine trees on both shores and calm blue water in front.',
    ],
  },
]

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
  big: string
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
  // Just over the 5 MB limit the guide's server sets for OpenAI.
  const big = join(dir, 'survey-results.csv')
  writeFileSync(big, 'plot,crop,yield\n'.repeat(360_000))
  return { dir, pdf, photo, big }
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

export default async function files({ page, baseURL, mongoURI, shoot, startModel }: GuideContext) {
  await startModel(REPLIES)
  const rag = await startRagStandIn(Number(process.env.GUIDE_RAG_PORT?.trim() || '4011'))
  const fixtures = await writeFixtures()
  try {
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await signUp(page, baseURL)
    await page.goto(`${baseURL}/c/new`)
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await page.waitForTimeout(1500)

    if (process.env.GUIDE_STEPS?.trim() === 'drag-and-drop') {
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
  } finally {
    rag.close()
    rmSync(fixtures.dir, { recursive: true, force: true })
  }
}
