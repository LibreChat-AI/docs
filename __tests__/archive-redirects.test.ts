import { unstable_getResponseFromNextConfig } from 'next/experimental/testing/server'
import { describe, expect, it } from 'vitest'
import { candidateRedirects, readArchivedVersions } from '../lib/archive-redirects.mjs'
import nextConfig from '../next.config.mjs'

const versions = readArchivedVersions('content/docs-archive')

async function location(path: string) {
  const response = await unstable_getResponseFromNextConfig({
    url: `https://www.librechat.ai${path}`,
    nextConfig,
  })
  return response.headers.get('location')
}

describe('links into removed release candidate archives', () => {
  it.each(['-rc1', '-rc2', '-rc10', '-rc'])('sends v0.8.9%s to the release', async (suffix) => {
    expect(await location(`/v0.8.9${suffix}/docs`)).toBe('https://www.librechat.ai/v0.8.9/docs')
    expect(await location(`/v0.8.9${suffix}/docs/configuration/dotenv?a=1`)).toBe(
      'https://www.librechat.ai/v0.8.9/docs/configuration/dotenv?a=1',
    )
  })

  it('leaves every archived version and the live docs alone', async () => {
    expect(versions.length).toBeGreaterThan(0)
    for (const path of ['/docs', ...versions.map((id) => `/${id}/docs`)]) {
      expect(await location(path)).toBeNull()
    }
  })

  it('leaves candidates of a release that is not archived alone', async () => {
    expect(await location('/v99.0.0-rc1/docs')).toBeNull()
  })

  it('makes no redirect while a candidate snapshot is still archived', () => {
    expect(candidateRedirects(['v0.9.0', 'v0.9.0-rc1', 'v0.8.9', 'v0.7.x'])).toEqual([
      ['/v0.8.9-rc(\\d*)/docs/:path*', '/v0.8.9/docs/:path*'],
    ])
  })
})
