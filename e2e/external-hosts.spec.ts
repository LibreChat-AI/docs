import { expect, test } from './fixtures'

test.describe('E2E external host isolation', () => {
  test('fulfills external images locally and aborts other external requests', async ({ page }) => {
    await page.goto('/docs/quick_start')

    const imageResult = await page.evaluate(
      () =>
        new Promise<{ loaded: boolean; width: number; height: number }>((resolve) => {
          const img = document.createElement('img')
          img.onload = () =>
            resolve({ loaded: true, width: img.naturalWidth, height: img.naturalHeight })
          img.onerror = () => resolve({ loaded: false, width: 0, height: 0 })
          img.src = 'https://example.invalid/badge.svg'
          document.body.append(img)
        }),
    )
    expect(imageResult).toEqual({ loaded: true, width: 1, height: 1 })

    const fetchRejected = await page.evaluate(async () => {
      try {
        await fetch('https://example.invalid/status.json')
        return false
      } catch {
        return true
      }
    })
    expect(fetchRejected).toBe(true)
  })
})
