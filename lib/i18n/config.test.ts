import { describe, it, expect, vi } from 'vitest'
import {
  TARGET_LOCALES,
  DEFAULT_LOCALE,
  TRANSLATE_MODEL,
  GLOSSARY,
  PROMPT_VERSION,
  VALIDATOR_VERSION,
  VERSIONED_PRODUCT_FAMILIES,
} from './config'
import { MT_BANNER } from '../i18n'

describe('i18n config', () => {
  it('targets the configured non-default locales', () => {
    expect([...TARGET_LOCALES]).toEqual([
      'zh',
      'es',
      'fr',
      'de',
      'ja',
      'pt-BR',
      'it',
      'nl',
      'pl',
      'vi',
      'ko',
      'id',
      'tr',
    ])
    expect(DEFAULT_LOCALE).toBe('en')
  })

  it('defaults the model and keeps LibreChat in the glossary', () => {
    expect(TRANSLATE_MODEL.length).toBeGreaterThan(0)
    expect(GLOSSARY).toContain('LibreChat')
  })

  it('falls back to the default model when the env var is set but empty (CI unset-variable case)', async () => {
    const prev = process.env.OPENROUTER_TRANSLATE_MODEL
    process.env.OPENROUTER_TRANSLATE_MODEL = ''
    vi.resetModules()
    try {
      const { TRANSLATE_MODEL: model } = await import('./config')
      expect(model).toBe('anthropic/claude-haiku-5.5')
    } finally {
      if (prev === undefined) delete process.env.OPENROUTER_TRANSLATE_MODEL
      else process.env.OPENROUTER_TRANSLATE_MODEL = prev
      vi.resetModules()
    }
  })

  it('has a banner string for every target locale', () => {
    for (const locale of TARGET_LOCALES) {
      expect(MT_BANNER[locale]?.notice).toBeTruthy()
    }
  })

  it('keeps PROMPT_VERSION at 2, bumps VALIDATOR_VERSION to 4, and lists unique product spellings', () => {
    expect(PROMPT_VERSION).toBe('2')
    expect(VALIDATOR_VERSION).toBe('4')
    const seen = new Set<string>()
    for (const { family, names } of VERSIONED_PRODUCT_FAMILIES) {
      expect(family.length).toBeGreaterThan(0)
      expect(names.length).toBeGreaterThan(0)
      for (const name of names) {
        const key = name.toLowerCase()
        expect(seen.has(key)).toBe(false)
        seen.add(key)
      }
    }
    expect(seen.has('sonnet')).toBe(true)
    expect(seen.has('gpt')).toBe(true)
    expect(seen.has('node.js')).toBe(true)
  })
})
