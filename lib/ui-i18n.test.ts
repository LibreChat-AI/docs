import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { i18n } from '@/lib/i18n'
import { getUI } from '@/lib/ui-i18n'
import { RECOMMENDED_NODE_LABEL } from '@/lib/versions'

describe('localized Node.js installation prerequisites', () => {
  const expected = getUI('en').quickStartHub.methods.npm.prereqs[0]

  it('matches the Node.js version pinned on the npm install page', () => {
    const npmDoc = readFileSync(path.join(process.cwd(), 'content/docs/local/npm.mdx'), 'utf8')
    const match = npmDoc.match(/^- Node\.js `(v\d+\.\d+\.\d+)`:/m)
    expect(match).not.toBeNull()
    expect(RECOMMENDED_NODE_LABEL).toBe(`Node.js ${match![1]}`)
    expect(expected).toBe(RECOMMENDED_NODE_LABEL)
  })

  for (const locale of i18n.languages) {
    it(`${locale} uses the current English runtime recommendation`, () => {
      expect(getUI(locale).quickStartHub.methods.npm.prereqs[0]).toBe(expected)
    })
  }
})
