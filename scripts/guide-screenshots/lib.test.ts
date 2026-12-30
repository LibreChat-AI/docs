import { describe, expect, it } from 'vitest'
import {
  BROWSER_ARGS,
  ModelStandIn,
  base32Decode,
  browserLaunchOptions,
  extractLink,
  totp,
} from './lib'

describe('browserLaunchOptions', () => {
  it('always includes font hinting flags and deduplicates custom args', () => {
    const opts = browserLaunchOptions({
      executablePath: '/usr/bin/chromium',
      args: ['--font-render-hinting=none', '--ignore-certificate-errors'],
    })
    expect(opts.executablePath).toBe('/usr/bin/chromium')
    expect(opts.args).toEqual([...BROWSER_ARGS, '--ignore-certificate-errors'])
  })
})

describe('totp', () => {
  // RFC 6238 appendix B, SHA-1 secret "12345678901234567890".
  const secret = Buffer.from('12345678901234567890')

  it('matches the RFC 6238 test vectors', () => {
    expect(totp(secret, 59_000, 30, 8)).toBe('94287082')
    expect(totp(secret, 1_111_111_109_000, 30, 8)).toBe('07081804')
    expect(totp(secret, 20_000_000_000_000, 30, 8)).toBe('65353130')
  })

  it('reads the base32 secret LibreChat shows', () => {
    expect(base32Decode('GEZD GNBV GY3T QOJQ GEZD GNBV GY3T QOJQ')).toEqual(secret)
    expect(() => base32Decode('NOT-BASE32')).toThrow()
  })
})

describe('extractLink', () => {
  const base = 'http://docs-capture.test'

  it('decodes quoted-printable bodies and HTML entities, and swaps the origin', () => {
    const raw = [
      'Subject: Verify your email',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      '<a href=3D"https://chat.example.com/verify?=',
      'token&#x3D;ab3d&amp;email&#x3D;alex%40example.com">Verify</a>',
    ].join('\r\n')
    expect(extractLink(raw, '/verify', base)).toBe(
      `${base}/verify?token=ab3d&email=alex%40example.com`,
    )
  })

  it('does not decode a plain body, where "=ab" is part of a token', () => {
    const raw =
      'Subject: Reset\r\n\r\n<a href="https://chat.example.com/reset-password?token=ab12&userId=1">'
    expect(extractLink(raw, '/reset-password', base)).toBe(
      `${base}/reset-password?token=ab12&userId=1`,
    )
  })

  it('fails loudly when the mail has no such link', () => {
    expect(() => extractLink('Subject: Hi\r\n\r\nNo links here', '/verify', base)).toThrow(
      'No /verify link',
    )
  })
})

describe('ModelStandIn /v1/responses', () => {
  it('defaults to non-streaming JSON when stream is omitted and reuses tool call IDs when streaming', async () => {
    const port = 4591 + Math.floor(Math.random() * 300)
    const standIn = new ModelStandIn([
      {
        match: /handbook/i,
        title: 'Handbook',
        toolCall: {
          name: 'search_handbook',
          args: { query: 'remote' },
          preface: 'Let me check the handbook right now.',
        },
        answers: ['Done.'],
      },
    ])
    await standIn.start(port)
    try {
      const jsonRes = await fetch(`http://127.0.0.1:${port}/v1/responses`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'gpt-6-luna', input: 'Hello' }),
      })
      expect(jsonRes.headers.get('content-type')).toContain('application/json')
      const jsonBody = (await jsonRes.json()) as { object: string; output: unknown[] }
      expect(jsonBody.object).toBe('response')
      expect(jsonBody.output.length).toBeGreaterThan(0)

      const sseRes = await fetch(`http://127.0.0.1:${port}/v1/responses`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'gpt-6-luna',
          stream: true,
          input: 'Check the handbook',
          tools: [{ type: 'function', name: 'search_handbook' }],
        }),
      })
      expect(sseRes.headers.get('content-type')).toContain('text/event-stream')
      const events = (await sseRes.text())
        .trim()
        .split('\n\n')
        .map((chunk) => {
          const dataLine = chunk.split('\n').find((line) => line.startsWith('data: '))
          return dataLine ? (JSON.parse(dataLine.slice(6)) as Record<string, unknown>) : null
        })
        .filter((ev): ev is Record<string, unknown> => ev !== null)

      const toolDone = events.find(
        (ev) =>
          ev.type === 'response.output_item.done' &&
          (ev.item as { type?: string } | undefined)?.type === 'function_call',
      )?.item as { id: string; call_id: string } | undefined
      const completed = events.find((ev) => ev.type === 'response.completed')?.response as
        | { output: Array<{ type: string; id: string; call_id?: string }> }
        | undefined
      const completedTool = completed?.output.find((item) => item.type === 'function_call')

      expect(toolDone).toBeDefined()
      expect(completedTool).toBeDefined()
      expect(toolDone?.id).toBe(completedTool?.id)
      expect(toolDone?.call_id).toBe(completedTool?.call_id)
    } finally {
      await standIn.stop()
    }
  })
})
