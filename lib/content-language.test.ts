import { describe, expect, it } from 'vitest'
import { contentLanguage } from './i18n'

describe('contentLanguage', () => {
  it('uses the locale of a translated route', () => {
    expect(contentLanguage('ja')).toBe('ja')
    expect(contentLanguage('pt-BR')).toBe('pt-BR')
  })

  it('is English for unprefixed routes, archived versions and unknown segments', () => {
    expect(contentLanguage(undefined)).toBe('en')
    expect(contentLanguage('v0.8.9')).toBe('en')
    expect(contentLanguage('xx')).toBe('en')
  })
})
