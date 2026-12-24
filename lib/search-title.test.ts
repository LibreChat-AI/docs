import { describe, expect, it } from 'vitest'
import { changelogSearchPage, searchTitle, searchTitleText } from './search-title'

describe('searchTitle', () => {
  it('falls back to the visible title when there is no search title', () => {
    expect(searchTitle({ title: 'Docker' })).toBe('Docker')
  })

  it('leaves a title without the brand to the "| LibreChat" template', () => {
    expect(searchTitle({ title: 'Overview', seoTitle: 'SAML Single Sign-On (SSO)' })).toBe(
      'SAML Single Sign-On (SSO)',
    )
    // The config file name is not the brand.
    expect(searchTitle({ title: 'Theme', seoTitle: 'librechat.yaml Theme Settings' })).toBe(
      'librechat.yaml Theme Settings',
    )
  })

  it('does not append the brand to a title that already names it', () => {
    expect(searchTitle({ title: 'Anthropic', seoTitle: 'Use Claude in LibreChat' })).toEqual({
      absolute: 'Use Claude in LibreChat',
    })
  })
})

describe('changelogSearchPage', () => {
  const text = (page: { title: string; seoTitle?: string }) =>
    searchTitleText(changelogSearchPage(page))

  it('says what a release or config entry is', () => {
    expect(text({ title: '🚀 LibreChat v0.8.9-rc1' })).toBe('LibreChat v0.8.9-rc1 Release Notes')
    expect(text({ title: '⚙️ Config v1.3.19' })).toBe('librechat.yaml Config v1.3.19 Changes')
  })

  it('only drops the emoji from any other entry, and keeps an explicit search title', () => {
    expect(text({ title: '⚠️ Breaking Changes v0.7.0+' })).toBe('Breaking Changes v0.7.0+')
    expect(text({ title: '🚀 LibreChat v0.8.9', seoTitle: 'Custom' })).toBe('Custom')
  })
})
