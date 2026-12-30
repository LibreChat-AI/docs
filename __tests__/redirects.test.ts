import { unstable_getResponseFromNextConfig } from 'next/experimental/testing/server'
import { describe, expect, it } from 'vitest'
import { TARGET_LOCALES } from '@/lib/i18n/config'
import nextConfig from '../next.config.mjs'

async function configResponse(path: string) {
  return unstable_getResponseFromNextConfig({
    url: `https://www.librechat.ai${path}`,
    nextConfig,
  })
}

describe('next.config.mjs permanent redirects', () => {
  it('redirects old MongoDB links directly to the configuration guide', async () => {
    for (const prefix of ['', '/en', ...TARGET_LOCALES.map((locale) => `/${locale}`)]) {
      for (const suffix of ['', '.md', '.mdx']) {
        const response = await configResponse(`${prefix}/docs/user_guides/mongodb${suffix}`)
        expect(response.status).toBe(308)
        expect(response.headers.get('location')).toBe(
          `https://www.librechat.ai/docs/configuration/mongodb${suffix}`,
        )
      }
    }
    const raw = await configResponse('/llms.mdx/docs/user_guides/mongodb')
    expect(raw.status).toBe(308)
    expect(raw.headers.get('location')).toBe(
      'https://www.librechat.ai/llms.mdx/docs/configuration/mongodb',
    )
  })

  it('leaves MongoDB destinations and archived guides in place', async () => {
    for (const path of [
      '/docs/configuration/mongodb',
      '/docs/configuration/mongodb.md',
      '/docs/configuration/mongodb.mdx',
      '/llms.mdx/docs/configuration/mongodb',
      '/docs/configuration/mongodb/mongodb_atlas',
      '/v0.9.0/docs/user_guides/mongodb',
      '/xx/docs/user_guides/mongodb',
    ]) {
      expect((await configResponse(path)).headers.get('location')).toBeNull()
    }
  })

  it('permanently redirects the removed APIpie page to the AI Endpoints index in English', async () => {
    for (const source of [
      '/docs/configuration/librechat_yaml/ai_endpoints/apipie',
      '/en/docs/configuration/librechat_yaml/ai_endpoints/apipie',
    ]) {
      const response = await configResponse(source)
      expect(response.status).toBe(308)
      expect(response.headers.get('location')).toBe(
        'https://www.librechat.ai/docs/configuration/librechat_yaml/ai_endpoints',
      )
    }
  })

  it.each(TARGET_LOCALES)(
    'permanently redirects the removed APIpie page in locale %s to its localized AI Endpoints index',
    async (locale) => {
      const response = await configResponse(
        `/${locale}/docs/configuration/librechat_yaml/ai_endpoints/apipie`,
      )
      expect(response.status).toBe(308)
      expect(response.headers.get('location')).toBe(
        `https://www.librechat.ai/${locale}/docs/configuration/librechat_yaml/ai_endpoints`,
      )
    },
  )

  it('permanently redirects moved password_reset and mod_system feature pages in English without chaining', async () => {
    for (const [sources, destination] of [
      [
        ['/docs/features/password_reset', '/en/docs/features/password_reset'],
        'https://www.librechat.ai/docs/configuration/authentication/email',
      ],
      [
        ['/docs/features/mod_system', '/en/docs/features/mod_system'],
        'https://www.librechat.ai/docs/configuration/mod_system',
      ],
    ] as const) {
      for (const source of sources) {
        const response = await configResponse(source)
        expect(response.status).toBe(308)
        expect(response.headers.get('location')).toBe(destination)
      }
      const targetPath = new URL(destination).pathname
      expect((await configResponse(targetPath)).headers.get('location')).toBeNull()
    }
  })

  it.each(TARGET_LOCALES)(
    'permanently redirects moved password_reset and mod_system feature pages in locale %s without looping',
    async (locale) => {
      for (const [slug, destinationPath] of [
        ['password_reset', `/${locale}/docs/configuration/authentication/email`],
        ['mod_system', `/${locale}/docs/configuration/mod_system`],
      ] as const) {
        const response = await configResponse(`/${locale}/docs/features/${slug}`)
        expect(response.status).toBe(308)
        expect(response.headers.get('location')).toBe(`https://www.librechat.ai${destinationPath}`)
        expect((await configResponse(destinationPath)).headers.get('location')).toBeNull()
      }
    },
  )

  it('redirects legacy user_guides/mod_system and user_guides/password_reset directly to Configuration', async () => {
    for (const [source, destination] of [
      ['/docs/user_guides/mod_system', 'https://www.librechat.ai/docs/configuration/mod_system'],
      [
        '/docs/user_guides/password_reset',
        'https://www.librechat.ai/docs/configuration/authentication/email',
      ],
    ] as const) {
      const response = await configResponse(source)
      expect(response.status).toBe(307)
      expect(response.headers.get('location')).toBe(destination)
    }
  })

  it('does not redirect active AI endpoint pages or unknown locale prefixes', async () => {
    for (const path of [
      '/docs/configuration/librechat_yaml/ai_endpoints/openrouter',
      '/xx/docs/configuration/librechat_yaml/ai_endpoints/apipie',
      '/xx/docs/features/password_reset',
      '/xx/docs/features/mod_system',
    ]) {
      const response = await configResponse(path)
      expect(response.headers.get('location')).toBeNull()
    }
  })
})
