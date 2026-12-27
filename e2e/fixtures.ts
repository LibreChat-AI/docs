import { test as base, expect, type BrowserContext } from '@playwright/test'

/** 1x1 transparent PNG used to answer external image requests without hitting third-party hosts. */
const STUB_IMAGE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
)

const DEFAULT_ORIGIN = 'http://localhost:3333'

/**
 * Answers requests to any origin other than the site under test so slow or down
 * third-party hosts (such as img.shields.io) cannot stall `load` or flake E2E
 * specs. External images receive a 1x1 transparent PNG; all other external
 * requests are aborted. Same-origin and non-HTTP(S) requests pass through.
 */
export async function blockExternalHosts(context: BrowserContext, baseURL?: string): Promise<void> {
  const allowedOrigin = new URL(baseURL ?? DEFAULT_ORIGIN).origin

  await context.route(
    (url) =>
      (url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== allowedOrigin,
    async (route) => {
      if (route.request().resourceType() === 'image') {
        await route.fulfill({
          status: 200,
          contentType: 'image/png',
          body: STUB_IMAGE_PNG,
        })
        return
      }
      await route.abort('blockedbyclient')
    },
  )
}

export const test = base.extend({
  context: async ({ context, baseURL }, use) => {
    await blockExternalHosts(context, baseURL)
    await use(context)
    await context.unrouteAll({ behavior: 'ignoreErrors' })
  },
})

export { expect }
export type { APIRequestContext, Browser, BrowserContext, Page } from '@playwright/test'
