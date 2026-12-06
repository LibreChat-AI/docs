import { describe, expect, it } from 'vitest'
import { buildSectionRecords, pageIdFromUrl, recordId } from '@/lib/search-records'

const source = `Intro paragraph.

## Server Configuration

Server text.

### Port

The server listens on a port.

<OptionTable
  options={[
    ['HOST', 'string', 'Specifies the host.', 'HOST=localhost'],
    ['PORT', 'number', 'Specifies the port.', 'PORT=3080'],
  ]}
/>

## Other [#custom-id]

Other text.
`

describe('buildSectionRecords', () => {
  const records = buildSectionRecords({
    url: '/docs/configuration/dotenv',
    title: 'Environment Variables',
    description: 'Configure the app.',
    breadcrumbs: ['Configuration'],
    source,
  })

  it('emits an intro record and one record per heading', () => {
    expect(records.map((r) => [r.id, r.url, r.heading_path, r.section_rank])).toEqual([
      ['configuration__dotenv', '/docs/configuration/dotenv', '', 0],
      [
        'configuration__dotenv--server-configuration',
        '/docs/configuration/dotenv#server-configuration',
        'Server Configuration',
        1,
      ],
      [
        'configuration__dotenv--port',
        '/docs/configuration/dotenv#port',
        'Server Configuration > Port',
        2,
      ],
      ['configuration__dotenv--custom-id', '/docs/configuration/dotenv#custom-id', 'Other', 3],
    ])
    expect(records.every((r) => r.page_id === 'configuration/dotenv')).toBe(true)
  })

  it('keeps the intro text, description and OptionTable rows in the right section', () => {
    expect(records[0].content).toBe('Configure the app.\nIntro paragraph.')
    expect(records[2].content).toContain('The server listens on a port.')
    expect(records[2].content).toContain('PORT number Specifies the port.')
    expect(records[2].options).toBe('HOST PORT')
    expect(records[1].options).toBe('')
  })
})

describe('ids', () => {
  it('maps urls to page ids and sanitizes record ids', () => {
    expect(pageIdFromUrl('/docs')).toBe('index')
    expect(pageIdFromUrl('/docs/a/b/')).toBe('a/b')
    expect(recordId('a/b.c', 'x y')).toBe('a__b_c--x_y')
  })
})
