import { describe, it, expect } from 'vitest'
import {
  translate,
  buildSystemPrompt,
  buildTranslateRequest,
  stripWrappingFence,
  stripSourceMarkers,
  outputTokenBudget,
  assertNotTruncated,
  SOURCE_OPEN,
  SOURCE_CLOSE,
  CONTEXT_OPEN,
  CONTEXT_CLOSE,
  type TranslateModel,
} from './engine'

const extractSource = (prompt: string) =>
  prompt.match(/<translate_source>\n([\s\S]*?)\n<\/translate_source>/)?.[1] ?? ''

const echo: TranslateModel = { generate: async ({ prompt }) => extractSource(prompt) }

describe('engine', () => {
  it('buildSystemPrompt names the target language, markers, glossary, and product version rule', () => {
    const sys = buildSystemPrompt('German', 'block')
    expect(sys).toContain('German')
    expect(sys).toContain('LibreChat')
    expect(sys).toContain(SOURCE_OPEN)
    expect(sys).toContain(SOURCE_CLOSE)
    expect(sys).toMatch(/never a message/i)
    expect(sys).toMatch(/short/i)
    expect(sys).toMatch(/version numbers.*exactly as written/i)
    expect(sys).toMatch(/never replace or "correct"/i)
  })

  it('buildTranslateRequest wraps source and optional context in markers', () => {
    const req = buildTranslateRequest({
      text: '**Prompt**',
      locale: 'de',
      kind: 'block',
      context: 'Previous paragraph.',
    })
    expect(req.prompt).toContain(`${SOURCE_OPEN}\n**Prompt**\n${SOURCE_CLOSE}`)
    expect(req.prompt).toContain(`${CONTEXT_OPEN}\nPrevious paragraph.\n${CONTEXT_CLOSE}`)
  })

  it('stripWrappingFence removes a model-added wrapping fence', () => {
    expect(stripWrappingFence('```md\nhello\n```')).toBe('hello')
    expect(stripWrappingFence('hello')).toBe('hello')
  })

  it('stripWrappingFence leaves a body containing real interior fences intact', () => {
    // Two genuine code blocks: the regex would otherwise span them and drop the
    // middle fence/prose. Must be returned unchanged.
    const s = '```js\na\n```\n\nprose\n\n```js\nb\n```'
    expect(stripWrappingFence(s)).toBe(s)
  })

  it('stripSourceMarkers removes clean wrapping markers but leaves partial or mixed output intact', () => {
    expect(stripSourceMarkers(`${SOURCE_OPEN}\nHallo\n${SOURCE_CLOSE}`)).toBe('Hallo')
    expect(stripSourceMarkers(`${SOURCE_OPEN}Hallo${SOURCE_CLOSE}`)).toBe('Hallo')
    // Commentary outside markers or duplicated/unclosed markers must stay intact so
    // the validator rejects them instead of silently truncating.
    const mixed = `Here is the translation:\n${SOURCE_OPEN}\nHallo\n${SOURCE_CLOSE}`
    expect(stripSourceMarkers(mixed)).toBe(mixed)
    const partial = `${SOURCE_OPEN}\nHallo`
    expect(stripSourceMarkers(partial)).toBe(partial)
    const duplicated = `${SOURCE_OPEN}\na\n${SOURCE_CLOSE}\n${SOURCE_OPEN}\nb\n${SOURCE_CLOSE}`
    expect(stripSourceMarkers(duplicated)).toBe(duplicated)
  })

  it('translate strips wrapping markers and fences in either order', async () => {
    const fencedMarkers: TranslateModel = {
      generate: async () => `\`\`\`md\n${SOURCE_OPEN}\n# Hallo\n${SOURCE_CLOSE}\n\`\`\``,
    }
    const markedFence: TranslateModel = {
      generate: async () => `${SOURCE_OPEN}\n\`\`\`md\n# Hallo\n\`\`\`\n${SOURCE_CLOSE}`,
    }
    expect(
      await translate({ text: '# Hello', locale: 'de', kind: 'block', model: fencedMarkers }),
    ).toBe('# Hallo')
    expect(
      await translate({ text: '# Hello', locale: 'de', kind: 'block', model: markedFence }),
    ).toBe('# Hallo')
  })

  it('translate passes the block to the model and returns its cleaned output', async () => {
    const out = await translate({ text: '# Hello', locale: 'de', kind: 'block', model: echo })
    expect(out).toBe('# Hello')
  })

  it('translate passes a non-empty system prompt naming the target language', async () => {
    let captured: { system: string; prompt: string } | undefined
    const capturing: TranslateModel = {
      generate: async (input) => {
        captured = input
        return input.prompt
      },
    }
    await translate({ text: '# Hello', locale: 'de', kind: 'block', model: capturing })
    expect(captured?.system).toBeTruthy()
    expect(captured?.system).toContain(buildSystemPrompt('Deutsch', 'block'))
  })

  it('outputTokenBudget scales with the block and stays far below the context window', () => {
    // Unbounded, the provider reserves its whole 65536-token window per request,
    // which inflates the credit hold on every call regardless of block size.
    expect(outputTokenBudget('Hi')).toBe(512)
    expect(outputTokenBudget('x'.repeat(600))).toBe(1800)
    expect(outputTokenBudget('x'.repeat(100_000))).toBe(16384)
  })

  it('outputTokenBudget covers the largest segment in the real corpus', () => {
    // content/docs tops out around 15k characters in one translatable segment,
    // which needs roughly 6k output tokens in the worst-case target language. If
    // the ceiling ever drops below that, those blocks truncate on every attempt.
    expect(outputTokenBudget('x'.repeat(15_000))).toBeGreaterThanOrEqual(8000)
  })

  it('rejects a response cut off at the token budget', () => {
    // Truncated output frequently still passes the structural validator, so without
    // this it would be cached and published as a complete translation.
    expect(() => assertNotTruncated('length', 512)).toThrow(/truncated/i)
    expect(() => assertNotTruncated('stop', 512)).not.toThrow()
  })

  it('translate caps the output budget for the block it sends', async () => {
    let captured: { maxOutputTokens?: number } | undefined
    const capturing: TranslateModel = {
      generate: async (input) => {
        captured = input
        return input.prompt
      },
    }
    await translate({ text: '# Hello', locale: 'de', kind: 'block', model: capturing })
    expect(captured?.maxOutputTokens).toBe(outputTokenBudget('# Hello'))
  })
})
