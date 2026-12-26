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

  it('does not redirect active AI endpoint pages or unknown locale prefixes', async () => {
    for (const path of [
      '/docs/configuration/librechat_yaml/ai_endpoints/openrouter',
      '/xx/docs/configuration/librechat_yaml/ai_endpoints/apipie',
    ]) {
      const response = await configResponse(path)
      expect(response.headers.get('location')).toBeNull()
    }
  })
})
