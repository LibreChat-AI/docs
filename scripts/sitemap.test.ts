import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { isPageAddress, lastModifiedByPage } from './sitemap.cjs'

describe('isPageAddress', () => {
  it.each(['/', '/ja', '/docs', '/docs/api', '/docs/toolkit', '/blog', '/subscribe'])(
    'keeps the page %s',
    (path) => {
      expect(isPageAddress(path)).toBe(true)
    },
  )

  it.each([
    '/llms.mdx/docs',
    '/llms.mdx/docs/local/docker',
    '/api/github-stats',
    '/api/search/en',
    '/.well-known/api-catalog',
    '/openapi.json',
    '/auth.md',
    '/llms.txt',
    '/llms-full.txt',
    '/unsubscribe',
    '/toolkit',
    '/toolkit/yaml-checker',
  ])('drops %s, which is not a page', (path) => {
    expect(isPageAddress(path)).toBe(false)
  })
})

describe('lastModifiedByPage', () => {
  let root: string
  let origin: string

  function commit(date: string, files: string[]) {
    for (const file of files) {
      mkdirSync(dirname(join(origin, file)), { recursive: true })
      writeFileSync(join(origin, file), date)
    }
    const env = { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        [
          '-C',
          origin,
          '-c',
          'user.name=t',
          '-c',
          'user.email=t@t',
          '-c',
          'commit.gpgsign=false',
          ...args,
        ],
        { env, stdio: 'ignore' },
      )
    git('add', '.')
    git('commit', '--no-verify', '-m', date)
  }

  function shallowClone(name: string) {
    const clone = join(root, name)
    execFileSync('git', ['clone', '--quiet', '--depth=1', pathToFileURL(origin).href, clone], {
      stdio: 'ignore',
    })
    return clone
  }

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'sitemap-'))
    origin = join(root, 'origin')
    execFileSync('git', ['init', '--quiet', origin])
    commit('2026-01-05T10:00:00Z', [
      'content/docs/index.mdx',
      'content/docs/features/agents.mdx',
      'content/docs/features/agents.pt-BR.mdx',
      'content/blog/2026-01-05_post.mdx',
      'content/changelog/v1.mdx',
      'content/docs/features/meta.json',
    ])
    commit('2026-03-09T12:30:00+02:00', ['content/docs/features/agents.mdx'])
  })

  afterAll(() => rmSync(root, { recursive: true, force: true }))

  const expected = {
    '/docs': '2026-01-05T10:00:00.000Z',
    '/docs/features/agents': '2026-03-09T10:30:00.000Z',
    '/pt-BR/docs/features/agents': '2026-01-05T10:00:00.000Z',
    '/blog/2026-01-05_post': '2026-01-05T10:00:00.000Z',
    '/changelog/v1': '2026-01-05T10:00:00.000Z',
  }

  it('dates each page by the last commit that changed its file', () => {
    expect(Object.fromEntries(lastModifiedByPage(origin))).toEqual(expected)
  })

  it('gives no dates for a shallow clone it cannot deepen', () => {
    expect(lastModifiedByPage(shallowClone('offline')).size).toBe(0)
    expect(
      lastModifiedByPage(shallowClone('unreachable'), { remote: join(root, 'missing') }).size,
    ).toBe(0)
  })

  it('fetches the missing history of a shallow clone before dating pages', () => {
    const clone = shallowClone('deepened')
    const remote = pathToFileURL(origin).href

    expect(Object.fromEntries(lastModifiedByPage(clone, { remote }))).toEqual(expected)
  })
})
