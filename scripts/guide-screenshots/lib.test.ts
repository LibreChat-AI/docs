import { describe, expect, it } from 'vitest'
import { base32Decode, extractLink, totp } from './lib'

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
