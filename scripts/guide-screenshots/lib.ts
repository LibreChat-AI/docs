import { createHmac } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import type { IncomingMessage, Server as HttpServer, ServerResponse } from 'node:http'
import { createServer } from 'node:net'
import type { Server, Socket } from 'node:net'
import { resolve } from 'node:path'
import type { LaunchOptions, Locator, Page } from 'playwright'
import sharp from 'sharp'

export type Theme = 'light' | 'dark'
export const THEMES: Theme[] = ['light', 'dark']

export const DESKTOP = { width: 1280, height: 800 }
export const DEVICE_SCALE_FACTOR = 2
/**
 * Disables FreeType grid-fitting so Linux headless Chromium preserves subpixel
 * glyph positioning for Inter and other webfonts instead of snapping advances
 * to integer pixels.
 */
export const BROWSER_ARGS = ['--font-render-hinting=none'] as const

/** Merges guide-specific Chromium launch options with the default font rendering flags. */
export function browserLaunchOptions(options: LaunchOptions = {}): LaunchOptions {
  const args = Array.from(new Set([...BROWSER_ARGS, ...(options.args ?? [])]))
  return { ...options, args }
}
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
// Model stand-in: a minimal OpenAI-compatible chat completions server, so a
// guide can send messages and get streamed answers without a real API key
// ---------------------------------------------------------------------------

export interface ScriptedReply {
  /** Matched against the latest user message. */
  match: RegExp
  /** Answers in turn; regenerating moves to the next one. */
  answers: string[]
  /** The conversation title the server asks for after the first answer. */
  title: string
  /** Delay between streamed words, for a reply slow enough to stop. */
  wordDelayMs?: number
  /**
   * Calls a tool first, when the request offers one whose name contains `name`. The answer
   * after the tool's result comes from `answers` as usual.
   */
  toolCall?: {
    name: string
    args: Record<string, unknown> | ((allMessagesText: string) => Record<string, unknown>)
    preface?: string
  }
  /** Calls several tools in one turn, when each matching tool is offered by the request. */
  toolCalls?: {
    name: string
    args: Record<string, unknown> | ((allMessagesText: string) => Record<string, unknown>)
  }[]
  /** Refuses the request instead of answering, as a provider that rejects it does. */
  refuse?: boolean
  /** Returns a scripted HTTP error response (status + JSON body), optionally conditional on the request. */
  httpError?:
    | { status: number; body: Record<string, unknown> }
    | ((context: {
        all: string
        messages: ChatMessage[]
        authorization?: string
        attempt: number
      }) => { status: number; body: Record<string, unknown> } | null | undefined)
  /** Drops the streaming connection after sending this many words (to test partial-text retention). */
  dropAfterWords?: number | ((attempt: number) => number | undefined)
}

const FALLBACK_REPLY: ScriptedReply = {
  match: /[\s\S]*/,
  answers: ['Happy to help. Could you tell me a little more about what you need?'],
  title: 'New conversation',
}

type ChatMessage = { role: string; content: unknown }

function messageText(message: ChatMessage | undefined): string {
  const content = message?.content
  if (typeof content === 'string') {
    return content
  }
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('')
  }
  return ''
}

export interface ModelStandInOptions {
  /** Model IDs returned by GET /v1/models (for custom endpoints with fetch: true). */
  models?: string[]
  /** PNG image returned by POST /v1/images/generations (for image generation shots). */
  imagePng?: () => Promise<Buffer> | Buffer
  /** PNG image returned by POST /v1/images/edits (for area-edit shots). */
  imageEditPng?: () => Promise<Buffer> | Buffer
}

export class ModelStandIn {
  private server: HttpServer | undefined
  private served = new Map<ScriptedReply, number>()

  constructor(
    private readonly replies: ScriptedReply[],
    private readonly options: ModelStandInOptions = {},
  ) {}

  async start(port: number): Promise<void> {
    this.server = createHttpServer((req, res) => {
      this.handle(req, res).catch(() => res.destroy())
    })
    await new Promise<void>((done, fail) => {
      this.server!.once('error', fail)
      this.server!.listen(port, '127.0.0.1', done)
    })
  }

  async stop(): Promise<void> {
    this.server?.closeAllConnections()
    await new Promise<void>((done) => (this.server ? this.server.close(() => done()) : done()))
  }

  private find(text: string): ScriptedReply {
    return this.replies.find((reply) => reply.match.test(text)) ?? FALLBACK_REPLY
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method === 'POST' && req.url?.includes('/images/edits') && this.options.imageEditPng) {
      await new Promise<void>((resolve, reject) => {
        req.on('data', () => {})
        req.once('end', resolve)
        req.once('error', reject)
      })
      const png = await this.options.imageEditPng()
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          created: Math.floor(Date.now() / 1000),
          data: [{ b64_json: png.toString('base64') }],
        }),
      )
      return
    }
    let raw = ''
    for await (const chunk of req) {
      raw += chunk
    }
    if (
      req.method === 'POST' &&
      req.url?.endsWith('/images/generations') &&
      this.options.imagePng
    ) {
      const png = await this.options.imagePng()
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          created: Math.floor(Date.now() / 1000),
          data: [{ b64_json: png.toString('base64') }],
        }),
      )
      return
    }
    const isResponses = req.method === 'POST' && Boolean(req.url?.endsWith('/responses'))
    if (req.method !== 'POST' || (!req.url?.endsWith('/chat/completions') && !isResponses)) {
      const data = (this.options.models ?? []).map((id) => ({
        id,
        object: 'model',
        created: 1_700_000_000,
        owned_by: 'demo',
      }))
      res.writeHead(req.url?.endsWith('/models') ? 200 : 404, {
        'content-type': 'application/json',
      })
      res.end(JSON.stringify({ object: 'list', data }))
      return
    }
    const body = JSON.parse(raw || '{}')
    const inputItems: Array<Record<string, unknown>> = isResponses
      ? Array.isArray(body.input)
        ? body.input
        : typeof body.input === 'string'
          ? [{ role: 'user', content: body.input }]
          : []
      : []
    const messages: ChatMessage[] = isResponses
      ? inputItems
          .filter((item) => typeof item.role === 'string')
          .map((item) => ({ role: String(item.role), content: item.content }))
      : (body.messages ?? [])
    const model = String(body.model ?? 'gpt-6-luna')
    const all = [
      ...(typeof body.instructions === 'string' ? [body.instructions] : []),
      ...messages.map(messageText),
    ].join('\n')

    const sendResponse = (
      content: string,
      tools?: { name: string; args: string }[],
      wordDelayMs?: number,
      dropAfterWords?: number,
    ) =>
      isResponses
        ? this.completeResponses(
            res,
            body.stream,
            model,
            content,
            tools,
            wordDelayMs,
            dropAfterWords,
          )
        : this.complete(res, body.stream, model, content, tools, wordDelayMs, dropAfterWords)

    // Title requests carry the whole conversation in one prompt.
    if (/concise.*title|title.*5 words/i.test(all)) {
      const reply = this.find(all)
      if (body.tools?.length) {
        const name = body.tools[0].function?.name ?? body.tools[0].name ?? 'extract'
        const args = JSON.stringify({ language: 'English', title: reply.title })
        return sendResponse('', [{ name, args }])
      }
      const content =
        body.response_format || body.text?.format
          ? JSON.stringify({ language: 'English', title: reply.title })
          : reply.title
      return sendResponse(content)
    }

    const lastUser = [...messages].reverse().find((m) => m.role === 'user')
    const reply = this.find(messageText(lastUser))
    const attempt = this.served.get(reply) ?? 0
    if (reply.httpError) {
      const err =
        typeof reply.httpError === 'function'
          ? reply.httpError({
              all,
              messages,
              authorization: req.headers.authorization,
              attempt,
            })
          : reply.httpError
      if (err) {
        this.served.set(reply, attempt + 1)
        res.writeHead(err.status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(err.body))
        return
      }
    }
    if (reply.refuse) {
      res.writeHead(400, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'The model refused the request.' } }))
      return
    }
    const afterTool = isResponses
      ? inputItems[inputItems.length - 1]?.type === 'function_call_output'
      : messages[messages.length - 1]?.role === 'tool'
    const requestedTools = reply.toolCalls ?? (reply.toolCall ? [reply.toolCall] : [])
    if (requestedTools.length > 0 && !afterTool) {
      const offered: string[] = (body.tools ?? []).map(
        (tool: { name?: string; function?: { name?: string } }) =>
          tool.function?.name ?? tool.name ?? '',
      )
      const matched = requestedTools
        .map((requested) => {
          const name =
            offered.find((one) => one === requested.name) ??
            offered.find((one) => one.includes(requested.name))
          const resolvedArgs =
            typeof requested.args === 'function' ? requested.args(all) : requested.args
          return name ? { name, args: JSON.stringify(resolvedArgs) } : undefined
        })
        .filter((one): one is { name: string; args: string } => one != null)
      if (matched.length > 0) {
        return sendResponse(reply.toolCall?.preface ?? '', matched)
      }
    }
    this.served.set(reply, attempt + 1)
    const answer = reply.answers[attempt % reply.answers.length]
    const dropAfter =
      typeof reply.dropAfterWords === 'function'
        ? reply.dropAfterWords(attempt)
        : reply.dropAfterWords
    return sendResponse(answer, undefined, reply.wordDelayMs, dropAfter)
  }

  private async completeResponses(
    res: ServerResponse,
    stream: boolean | undefined,
    model: string,
    content: string,
    tools?: { name: string; args: string }[],
    wordDelayMs = 25,
    dropAfterWords?: number,
  ): Promise<void> {
    const now = Date.now()
    const respId = `resp_guide_${now}`
    const itemId = `msg_guide_${now}`
    const usage = { input_tokens: 20, output_tokens: 40, total_tokens: 60 }
    const includeMessage = Boolean(content) || !tools?.length
    const toolItems = (tools ?? []).map((tool, index) => ({
      id: `fc_guide_${now}_${index}`,
      call_id: `call_guide_${now}_${index}`,
      type: 'function_call' as const,
      status: 'completed' as const,
      name: tool.name,
      arguments: tool.args,
    }))
    const outputItems: Record<string, unknown>[] = []
    if (includeMessage) {
      outputItems.push({
        id: itemId,
        type: 'message',
        status: 'completed',
        role: 'assistant',
        content: [{ type: 'output_text', text: content, annotations: [] }],
      })
    }
    outputItems.push(...toolItems)
    if (!stream) {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          id: respId,
          object: 'response',
          status: 'completed',
          model,
          output: outputItems,
          usage,
        }),
      )
      return
    }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
    res.flushHeaders()
    const ev = (name: string, data: Record<string, unknown>) =>
      res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`)
    ev('response.created', {
      type: 'response.created',
      response: { id: respId, object: 'response', status: 'in_progress', model, output: [] },
    })
    let outputIndex = 0
    if (includeMessage) {
      ev('response.output_item.added', {
        type: 'response.output_item.added',
        output_index: outputIndex,
        item: {
          id: itemId,
          type: 'message',
          status: 'in_progress',
          role: 'assistant',
          content: [],
        },
      })
      ev('response.content_part.added', {
        type: 'response.content_part.added',
        item_id: itemId,
        output_index: outputIndex,
        content_index: 0,
        part: { type: 'output_text', text: '', annotations: [] },
      })
      let sentWords = 0
      for (const word of content.match(/\S+\s*/g) ?? []) {
        if (res.destroyed) return
        ev('response.output_text.delta', {
          type: 'response.output_text.delta',
          item_id: itemId,
          output_index: outputIndex,
          content_index: 0,
          delta: word,
        })
        sentWords += 1
        if (dropAfterWords != null && sentWords >= dropAfterWords) {
          await new Promise((r) => setTimeout(r, 800))
          res.destroy()
          return
        }
        await new Promise((r) => setTimeout(r, wordDelayMs))
      }
      ev('response.output_text.done', {
        type: 'response.output_text.done',
        item_id: itemId,
        output_index: outputIndex,
        content_index: 0,
        text: content,
      })
      ev('response.content_part.done', {
        type: 'response.content_part.done',
        item_id: itemId,
        output_index: outputIndex,
        content_index: 0,
        part: { type: 'output_text', text: content, annotations: [] },
      })
      ev('response.output_item.done', {
        type: 'response.output_item.done',
        output_index: outputIndex,
        item: {
          id: itemId,
          type: 'message',
          status: 'completed',
          role: 'assistant',
          content: [{ type: 'output_text', text: content, annotations: [] }],
        },
      })
      outputIndex += 1
    }
    for (const toolItem of toolItems) {
      ev('response.output_item.added', {
        type: 'response.output_item.added',
        output_index: outputIndex,
        item: {
          ...toolItem,
          status: 'in_progress',
          arguments: '',
        },
      })
      ev('response.function_call_arguments.delta', {
        type: 'response.function_call_arguments.delta',
        item_id: toolItem.id,
        output_index: outputIndex,
        delta: toolItem.arguments,
      })
      ev('response.function_call_arguments.done', {
        type: 'response.function_call_arguments.done',
        item_id: toolItem.id,
        output_index: outputIndex,
        arguments: toolItem.arguments,
      })
      ev('response.output_item.done', {
        type: 'response.output_item.done',
        output_index: outputIndex,
        item: toolItem,
      })
      outputIndex += 1
    }
    ev('response.completed', {
      type: 'response.completed',
      response: {
        id: respId,
        object: 'response',
        status: 'completed',
        model,
        output: outputItems,
        usage,
      },
    })
    res.end()
  }

  private async complete(
    res: ServerResponse,
    stream: boolean | undefined,
    model: string,
    content: string,
    tools?: { name: string; args: string }[],
    wordDelayMs = 25,
    dropAfterWords?: number,
  ): Promise<void> {
    const id = `chatcmpl-guide-${Date.now()}`
    const created = Math.floor(Date.now() / 1000)
    const finish = tools?.length ? 'tool_calls' : 'stop'
    const toolCalls = tools?.length
      ? tools.map((tool, index) => ({
          index,
          id: `call_guide_${created}_${index}`,
          type: 'function',
          function: { name: tool.name, arguments: tool.args },
        }))
      : undefined
    const usage = { prompt_tokens: 20, completion_tokens: 40, total_tokens: 60 }
    if (!stream) {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          id,
          object: 'chat.completion',
          created,
          model,
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: content || null, tool_calls: toolCalls },
              finish_reason: finish,
            },
          ],
          usage,
        }),
      )
      return
    }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
    res.flushHeaders()
    const send = (delta: object, finish_reason: string | null = null) =>
      res.write(
        `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta, finish_reason }] })}\n\n`,
      )
    send({ role: 'assistant', content: '' })
    let sentWords = 0
    for (const word of content.match(/\S+\s*/g) ?? []) {
      if (res.destroyed) {
        return
      }
      send({ content: word })
      sentWords += 1
      if (dropAfterWords != null && sentWords >= dropAfterWords) {
        await new Promise((r) => setTimeout(r, 800))
        res.destroy()
        return
      }
      await new Promise((r) => setTimeout(r, wordDelayMs))
    }
    if (toolCalls) {
      for (const toolCall of toolCalls) {
        send({ tool_calls: [toolCall] })
      }
    }
    send({}, finish)
    // Report usage after the final token so the composer can price a streamed reply.
    res.write(
      `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model, choices: [], usage })}\n\n`,
    )
    res.write('data: [DONE]\n\n')
    res.end()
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
  /** Optional bottom padding override (defaults to `padding`). */
  paddingBottom?: number
  /** Cuts the shot off this many CSS pixels below its top, to drop empty space. */
  maxHeight?: number
  /** Directory relative to repo root, overriding `public/images/user_guides/<guide>`. */
  outputDir?: string
}

/**
 * Applies a color scheme and waits for LibreChat to follow it. The guides keep
 * LibreChat on its default "system" theme, which tracks prefers-color-scheme,
 * so one page can be shot in both themes without replaying the flow.
 */
async function applyTheme(page: Page, theme: Theme): Promise<void> {
  await page.emulateMedia({ colorScheme: theme })
  await page.waitForFunction(
    (dark) =>
      (document.documentElement.classList.contains('dark') ||
        document.documentElement.getAttribute('data-cui-theme') === 'dark') === dark,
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
    await page.evaluate(() => document.fonts.ready).catch(() => {})
    // SplitText animates letter opacity with react-spring regardless of prefers-reduced-motion.
    await page
      .waitForFunction(
        () => {
          const letters = document.querySelectorAll<HTMLElement>('.split-parent span[style]')
          return (
            letters.length === 0 ||
            Array.from(letters).every((el) => Number(getComputedStyle(el).opacity) >= 0.99)
          )
        },
        undefined,
        { timeout: 3_500 },
      )
      .catch(() => {})
    const padding = options.padding ?? 40
    const paddingBottom = options.paddingBottom ?? padding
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
        const topPad = box.y - y
        png = await page.screenshot({
          clip: {
            x,
            y,
            width: Math.min(viewport.width - x, box.width + padding * 2),
            height: Math.min(
              viewport.height - y,
              topPad + box.height + paddingBottom,
              options.maxHeight ?? Number.POSITIVE_INFINITY,
            ),
          },
        })
      } else {
        png = await page.screenshot()
      }
      const targetDir = options.outputDir
        ? resolve(process.cwd(), options.outputDir)
        : imageDir(guide)
      mkdirSync(targetDir, { recursive: true })
      const file = resolve(targetDir, `${name}-${theme}.webp`)
      await sharp(png).webp({ quality: WEBP_QUALITY }).toFile(file)
      written.push(file)
      console.log(`  ${name}-${theme}.webp`)
    }
    await applyTheme(page, 'light')
  }

  return { shoot, written }
}
