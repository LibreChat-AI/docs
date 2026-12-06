import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkMdx from 'remark-mdx'
import { remarkStructure, remarkHeading } from 'fumadocs-core/mdx-plugins'
import { describe, expect, it } from 'vitest'
import { remarkOptionTableStructure } from '@/lib/option-table-structure'

type Structure = {
  headings: { id: string; content: string }[]
  contents: { heading?: string; content: string }[]
}

function structure(source: string): Structure {
  let captured: Structure | undefined
  const processor = unified()
    .use(remarkParse)
    .use(remarkMdx)
    .use(remarkHeading)
    .use(remarkOptionTableStructure)
    .use(remarkStructure)
    .use(() => (_tree, file) => {
      captured = file.data.structuredData as Structure
    })
    .freeze()
  processor.runSync(processor.parse(source), { value: source })
  return captured!
}

describe('remarkOptionTableStructure', () => {
  it('indexes key, type and description under the nearest heading', () => {
    const data = structure(`## Server

Intro text.

<OptionTable
  options={[
    ['HOST', 'string', 'Specifies the host.', 'HOST=localhost'],
    ['REFRESH_TOKEN_GRACE_MS', 'integer', \`Grace window
      in milliseconds.\`, 'REFRESH_TOKEN_GRACE_MS=5000'],
  ]}
/>
`)
    const { id } = data.headings[0]
    expect(data.contents).toEqual([
      { heading: id, content: 'Intro text.' },
      { heading: id, content: 'HOST string Specifies the host.' },
      { heading: id, content: 'REFRESH_TOKEN_GRACE_MS integer Grace window in milliseconds.' },
    ])
  })

  it('reads JSX descriptions and ignores the example column', () => {
    const data = structure(`## Keys

<OptionTable options={[['a', 'string', <>See <code>b</code> now</>, 'EXAMPLE=1']]} />
`)
    expect(data.contents.map((c) => c.content)).toEqual(['a string See b now'])
  })

  it('leaves tables with no parseable rows alone', () => {
    const data = structure(`## Keys

<OptionTable options={rows} />
`)
    expect(data.contents).toEqual([])
  })
})
