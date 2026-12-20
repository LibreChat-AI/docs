import { createHmac } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:net'
import type { Server, Socket } from 'node:net'
import { resolve } from 'node:path'
import type { Locator, Page } from 'playwright'
import sharp from 'sharp'

export type Theme = 'light' | 'dark'
export const THEMES: Theme[] = ['light', 'dark']

export const DESKTOP = { width: 1280, height: 800 }
export const DEVICE_SCALE_FACTOR = 2
/** WebP keeps UI text crisp at this quality while staying well under 100 KB per shot. */
const WEBP_QUALITY = 82

/** The neutral account every guide signs in as. Never use a real address here. */
export const DEMO_USER = {
  name: 'Alex Demo',
  username: 'alexdemo',
  email: 'alex@example.com',
  password: 'Demo-guide-1',
  newPassword: 'Demo-guide-2',
}

export function imageDir(guide: string): string {
  return resolve(process.cwd(), 'public/images/user_guides', guide)
}

export function imagePath(guide: string, name: string, theme: Theme): string {
  return resolve(imageDir(guide), `${name}-${theme}.webp`)
}

// ---------------------------------------------------------------------------
// TOTP (RFC 6238), so two-factor steps run without an authenticator app
// ---------------------------------------------------------------------------

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function base32Decode(input: string): Buffer {
  const clean = input.replace(/=+$/, '').replaceAll(/\s+/g, '').toUpperCase()
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const char of clean) {
    const index = BASE32.indexOf(char)
    if (index === -1) {
      throw new Error(`Invalid base32 character "${char}"`)
    }
    value = (value << 5) | index
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

export function totp(secret: Buffer, timeMs = Date.now(), step = 30, digits = 6): string {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(timeMs / 1000 / step)))
  const hmac = createHmac('sha1', secret).update(counter).digest()
  const offset = hmac[hmac.length - 1] & 0x0f
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits
  return String(code).padStart(digits, '0')
}

// ---------------------------------------------------------------------------
// Mail sink: a minimal SMTP server, so verification and reset links can be
// followed without a real mail provider
// ---------------------------------------------------------------------------

/** Undoes quoted-printable soft breaks and escapes, which nodemailer uses for HTML bodies. */
export function decodeQuotedPrintable(body: string): string {
  return body
    .replaceAll(/=\r?\n/g, '')
    .replaceAll(/=([0-9A-F]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
}

/** Returns the decoded body of a raw single-part message. */
export function mailBody(raw: string): string {
  const split = raw.indexOf('\r\n\r\n')
  const headers = split === -1 ? '' : raw.slice(0, split)
  const body = split === -1 ? raw : raw.slice(split + 4)
  const encoding = headers.match(/^content-transfer-encoding:\s*(\S+)/im)?.[1]?.toLowerCase()
  if (encoding === 'quoted-printable') {
    return decodeQuotedPrintable(body)
  }
  if (encoding === 'base64') {
    return Buffer.from(body.replaceAll(/\s+/g, ''), 'base64').toString('utf8')
  }
  return body
}

/**
 * Finds the first link to `path` in a raw message and returns it with the
 * origin swapped for `baseURL`, so the link opens on the instance being shot
 * even when the server's DOMAIN_CLIENT differs.
 */
export function extractLink(raw: string, path: string, baseURL: string): string {
  const html = mailBody(raw)
    .replaceAll(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replaceAll(/&#(\d+);/g, (_, dec: string) => String.fromCharCode(Number(dec)))
    .replaceAll('&amp;', '&')
  const match = html.match(new RegExp(`https?://[^"'\\s<>]+${path}\\?[^"'\\s<>]+`))
  if (!match) {
    throw new Error(`No ${path} link found in the email`)
  }
  const found = new URL(match[0])
  return `${baseURL}${found.pathname}${found.search}`
}

export interface Mail {
  to: string[]
  data: string
}

export class MailSink {
  private server: Server | undefined
  private mails: Mail[] = []

  async start(port: number): Promise<void> {
    this.server = createServer((socket) => this.handle(socket))
    await new Promise<void>((done, fail) => {
      this.server!.once('error', fail)
      this.server!.listen(port, '127.0.0.1', done)
    })
  }

  async stop(): Promise<void> {
    await new Promise<void>((done) => (this.server ? this.server.close(() => done()) : done()))
  }

  /** Resolves with the next mail to `to` received after `since` mails were already seen. */
  async waitFor(to: string, since: number, timeoutMs = 20_000): Promise<Mail> {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const mail = this.mails.slice(since).find((m) => m.to.some((r) => r.includes(to)))
      if (mail) {
        return mail
      }
      await new Promise((r) => setTimeout(r, 250))
    }
    throw new Error(
      `No email to ${to} within ${timeoutMs} ms. Is the server's EMAIL_HOST/EMAIL_PORT pointed at this sink?`,
    )
  }

  get count(): number {
    return this.mails.length
  }

  get all(): readonly Mail[] {
    return this.mails
  }

  private handle(socket: Socket): void {
    let buffer = ''
    let inData = false
    let current: Mail = { to: [], data: '' }
    const reply = (line: string) => socket.write(`${line}\r\n`)
    reply('220 guide-screenshots ESMTP')
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8')
      let index: number
      while ((index = buffer.indexOf('\r\n')) !== -1) {
        const line = buffer.slice(0, index)
        buffer = buffer.slice(index + 2)
        if (inData) {
          if (line === '.') {
            inData = false
            this.mails.push(current)
            current = { to: [], data: '' }
            reply('250 OK')
          } else {
            current.data += `${line.startsWith('..') ? line.slice(1) : line}\r\n`
          }
          continue
        }
        const verb = line.slice(0, 4).toUpperCase()
        if (verb === 'EHLO' || verb === 'HELO') {
          reply('250 guide-screenshots')
        } else if (verb === 'RCPT') {
          current.to.push(line.slice(8).trim())
          reply('250 OK')
        } else if (verb === 'DATA') {
          inData = true
          reply('354 End data with <CR><LF>.<CR><LF>')
        } else if (verb === 'QUIT') {
          reply('221 Bye')
          socket.end()
        } else {
          reply('250 OK')
        }
      }
    })
    socket.on('error', () => socket.destroy())
  }
}

// ---------------------------------------------------------------------------
// Database: seeding runs under mongosh, so this repo needs no Mongo driver
// ---------------------------------------------------------------------------

export function mongosh(uri: string, script: string, vars: Record<string, string>): string {
  const evalVars = Object.entries(vars)
    .map(([key, value]) => `${key}=${JSON.stringify(value)};`)
    .join(' ')
  return execFileSync('mongosh', [uri, '--quiet', '--eval', evalVars, script], {
    encoding: 'utf8',
  })
}

// ---------------------------------------------------------------------------
// Shooting
// ---------------------------------------------------------------------------

/**
 * Hides overlays that only a development build renders, so shots taken against
 * a dev server match what users see.
 */
export const DEV_OVERLAY_CSS =
  'button[aria-label="Open React Query Devtools"]{display:none!important}'

export const hideDevOverlays = `document.addEventListener('DOMContentLoaded', () => {
  const style = document.createElement('style')
  style.textContent = ${JSON.stringify(DEV_OVERLAY_CSS)}
  document.head.appendChild(style)
})`

export interface ShotOptions {
  /** Crop to this element, or the box around all of them (plus padding), not the whole viewport. */
  clip?: Locator | Locator[]
  /** CSS pixels of page around `clip`. */
  padding?: number
  /** Cuts the shot off this many CSS pixels below its top, to drop empty space. */
  maxHeight?: number
}

/**
 * Applies a color scheme and waits for LibreChat to follow it. The guides keep
 * LibreChat on its default "system" theme, which tracks prefers-color-scheme,
 * so one page can be shot in both themes without replaying the flow.
 */
async function applyTheme(page: Page, theme: Theme): Promise<void> {
  await page.emulateMedia({ colorScheme: theme })
  await page.waitForFunction(
    (dark) => document.documentElement.classList.contains('dark') === dark,
    theme === 'dark',
    { timeout: 5_000 },
  )
  // Let color transitions finish.
  await page.waitForTimeout(400)
}

type Box = { x: number; y: number; width: number; height: number }

function unionBox(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((one) => one.x))
  const y = Math.min(...boxes.map((one) => one.y))
  const right = Math.max(...boxes.map((one) => one.x + one.width))
  const bottom = Math.max(...boxes.map((one) => one.y + one.height))
  return { x, y, width: right - x, height: bottom - y }
}

export function createShooter(page: Page, guide: string) {
  mkdirSync(imageDir(guide), { recursive: true })
  const written: string[] = []

  async function shoot(name: string, options: ShotOptions = {}): Promise<void> {
    const padding = options.padding ?? 40
    for (const theme of THEMES) {
      await applyTheme(page, theme)
      let png: Buffer
      if (options.clip) {
        const targets = Array.isArray(options.clip) ? options.clip : [options.clip]
        const boxes = await Promise.all(targets.map((target) => target.boundingBox()))
        if (boxes.length === 0 || boxes.some((one) => !one)) {
          throw new Error(`${name}: element to crop to is not visible`)
        }
        const box = unionBox(boxes as NonNullable<(typeof boxes)[number]>[])
        const viewport = page.viewportSize() ?? DESKTOP
        const x = Math.max(0, box.x - padding)
        const y = Math.max(0, box.y - padding)
        png = await page.screenshot({
          clip: {
            x,
            y,
            width: Math.min(viewport.width - x, box.width + padding * 2),
            height: Math.min(
              viewport.height - y,
              box.height + padding * 2,
              options.maxHeight ?? Number.POSITIVE_INFINITY,
            ),
          },
        })
      } else {
        png = await page.screenshot()
      }
      const file = imagePath(guide, name, theme)
      await sharp(png).webp({ quality: WEBP_QUALITY }).toFile(file)
      written.push(file)
      console.log(`  ${name}-${theme}.webp`)
    }
    await applyTheme(page, 'light')
  }

  return { shoot, written }
}
