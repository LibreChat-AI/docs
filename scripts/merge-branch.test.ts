import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const SCRIPT = resolve(__dirname, 'merge-branch.sh')
const tempDirs: string[] = []

function makeRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'merge-branch-test-'))
  tempDirs.push(dir)
  git(dir, ['init', '-b', 'main'])
  git(dir, ['config', 'user.name', 'Test Bot'])
  git(dir, ['config', 'user.email', 'test@example.com'])
  return dir
}

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function writeDoc(repo: string, rel: string, content: string): void {
  const full = join(repo, rel)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, content, 'utf8')
}

function runMerge(repo: string, side: 'ours' | 'theirs', ref: string): void {
  execFileSync('bash', [SCRIPT, side, ref], {
    cwd: repo,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

function publishMainRef(repo: string): void {
  const sha = git(repo, ['rev-parse', 'main']).trim()
  git(repo, ['update-ref', 'refs/remotes/origin/main', sha])
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('scripts/merge-branch.sh', () => {
  it('resolves modify/delete when HEAD deleted a file modified on origin/main (theirs)', () => {
    const repo = makeRepo()
    writeDoc(repo, 'content/docs/features/memory.it.mdx', 'version: 1.3.18\n')
    writeDoc(repo, 'content/docs/features/keep.it.mdx', 'keep-base\n')
    git(repo, ['add', '.'])
    git(repo, ['commit', '-m', 'base'])

    git(repo, ['checkout', '-b', 'automation/docs-translations'])
    git(repo, ['rm', 'content/docs/features/memory.it.mdx'])
    writeDoc(repo, 'content/docs/features/keep.it.mdx', 'keep-translated\n')
    git(repo, ['commit', '-am', 'quarantine memory.it and update keep.it'])

    git(repo, ['checkout', 'main'])
    writeDoc(repo, 'content/docs/features/memory.it.mdx', 'version: 1.3.19\n')
    git(repo, ['commit', '-am', 'sync config version on main'])
    publishMainRef(repo)

    git(repo, ['checkout', 'automation/docs-translations'])
    runMerge(repo, 'theirs', 'origin/main')

    expect(git(repo, ['status', '--porcelain'])).toBe('')
    expect(readFileSync(join(repo, 'content/docs/features/memory.it.mdx'), 'utf8')).toBe(
      'version: 1.3.19\n',
    )
    expect(readFileSync(join(repo, 'content/docs/features/keep.it.mdx'), 'utf8')).toBe(
      'keep-translated\n',
    )
  })

  it('resolves modify/delete when HEAD modified a file deleted on origin/main (theirs)', () => {
    const repo = makeRepo()
    writeDoc(repo, 'content/docs/configuration/channel_gateway.es.mdx', 'v1\n')
    git(repo, ['add', '.'])
    git(repo, ['commit', '-m', 'base'])

    git(repo, ['checkout', '-b', 'automation/docs-translations'])
    writeDoc(repo, 'content/docs/configuration/channel_gateway.es.mdx', 'v2-translated\n')
    git(repo, ['commit', '-am', 'translate page'])

    git(repo, ['checkout', 'main'])
    git(repo, ['rm', 'content/docs/configuration/channel_gateway.es.mdx'])
    git(repo, ['commit', '-m', 'remove restructured page on main'])
    publishMainRef(repo)

    git(repo, ['checkout', 'automation/docs-translations'])
    runMerge(repo, 'theirs', 'origin/main')

    expect(git(repo, ['status', '--porcelain'])).toBe('')
    expect(existsSync(join(repo, 'content/docs/configuration/channel_gateway.es.mdx'))).toBe(false)
  })

  it('resolves modify/delete in favor of HEAD when preference is ours', () => {
    const repo = makeRepo()
    writeDoc(repo, 'content/docs/a.es.mdx', 'v1\n')
    writeDoc(repo, 'content/docs/b.es.mdx', 'v1\n')
    git(repo, ['add', '.'])
    git(repo, ['commit', '-m', 'base'])

    git(repo, ['checkout', '-b', 'local'])
    git(repo, ['rm', 'content/docs/a.es.mdx'])
    writeDoc(repo, 'content/docs/b.es.mdx', 'b-local\n')
    git(repo, ['commit', '-am', 'local changes'])

    git(repo, ['checkout', 'main'])
    writeDoc(repo, 'content/docs/a.es.mdx', 'a-main\n')
    git(repo, ['rm', 'content/docs/b.es.mdx'])
    git(repo, ['commit', '-am', 'main changes'])
    publishMainRef(repo)

    git(repo, ['checkout', 'local'])
    runMerge(repo, 'ours', 'origin/main')

    expect(git(repo, ['status', '--porcelain'])).toBe('')
    expect(existsSync(join(repo, 'content/docs/a.es.mdx'))).toBe(false)
    expect(readFileSync(join(repo, 'content/docs/b.es.mdx'), 'utf8')).toBe('b-local\n')
  })

  it('resolves rename/delete and rename/rename conflicts in favor of origin/main', () => {
    const repo = makeRepo()
    const body = 'line 1\nline 2\nline 3\nline 4\n'
    writeDoc(repo, 'content/docs/a.es.mdx', body)
    writeDoc(repo, 'content/docs/r.es.mdx', body)
    git(repo, ['add', '.'])
    git(repo, ['commit', '-m', 'base'])

    git(repo, ['checkout', '-b', 'automation/docs-translations'])
    git(repo, ['rm', 'content/docs/a.es.mdx'])
    git(repo, ['mv', 'content/docs/r.es.mdx', 'content/docs/r-trans.es.mdx'])
    git(repo, ['commit', '-m', 'trans changes'])

    git(repo, ['checkout', 'main'])
    git(repo, ['mv', 'content/docs/a.es.mdx', 'content/docs/b.es.mdx'])
    git(repo, ['mv', 'content/docs/r.es.mdx', 'content/docs/r-main.es.mdx'])
    git(repo, ['commit', '-m', 'main renames'])
    publishMainRef(repo)

    git(repo, ['checkout', 'automation/docs-translations'])
    runMerge(repo, 'theirs', 'origin/main')

    expect(git(repo, ['status', '--porcelain'])).toBe('')
    expect(existsSync(join(repo, 'content/docs/a.es.mdx'))).toBe(false)
    expect(existsSync(join(repo, 'content/docs/b.es.mdx'))).toBe(true)
    expect(existsSync(join(repo, 'content/docs/r-trans.es.mdx'))).toBe(false)
    expect(existsSync(join(repo, 'content/docs/r-main.es.mdx'))).toBe(true)
  })

  it('resolves file/directory conflicts in both directions for theirs and ours', () => {
    // File in HEAD, directory in origin/main -> theirs keeps directory and cleans ~HEAD
    const repo1 = makeRepo()
    writeDoc(repo1, 'content/docs/keep.mdx', 'keep\n')
    git(repo1, ['add', '.'])
    git(repo1, ['commit', '-m', 'base'])

    git(repo1, ['checkout', '-b', 'trans'])
    writeDoc(repo1, 'content/docs/section', 'file-in-trans\n')
    git(repo1, ['add', '.'])
    git(repo1, ['commit', '-m', 'file in trans'])

    git(repo1, ['checkout', 'main'])
    writeDoc(repo1, 'content/docs/section/index.mdx', 'dir-in-main\n')
    git(repo1, ['add', '.'])
    git(repo1, ['commit', '-m', 'dir in main'])
    publishMainRef(repo1)

    git(repo1, ['checkout', 'trans'])
    runMerge(repo1, 'theirs', 'origin/main')

    expect(git(repo1, ['status', '--porcelain'])).toBe('')
    expect(readFileSync(join(repo1, 'content/docs/section/index.mdx'), 'utf8')).toBe(
      'dir-in-main\n',
    )
    expect(existsSync(join(repo1, 'content/docs/section~HEAD'))).toBe(false)

    // Directory in HEAD, file in origin/main -> theirs replaces directory with file
    const repo2 = makeRepo()
    writeDoc(repo2, 'content/docs/keep.mdx', 'keep\n')
    git(repo2, ['add', '.'])
    git(repo2, ['commit', '-m', 'base'])

    git(repo2, ['checkout', '-b', 'trans'])
    writeDoc(repo2, 'content/docs/section/index.mdx', 'dir-in-trans\n')
    git(repo2, ['add', '.'])
    git(repo2, ['commit', '-m', 'dir in trans'])

    git(repo2, ['checkout', 'main'])
    writeDoc(repo2, 'content/docs/section', 'file-in-main\n')
    git(repo2, ['add', '.'])
    git(repo2, ['commit', '-m', 'file in main'])
    publishMainRef(repo2)

    git(repo2, ['checkout', 'trans'])
    runMerge(repo2, 'theirs', 'origin/main')

    expect(git(repo2, ['status', '--porcelain'])).toBe('')
    expect(readFileSync(join(repo2, 'content/docs/section'), 'utf8')).toBe('file-in-main\n')

    // File in HEAD, directory in origin/main -> ours keeps file and removes directory
    const repo3 = makeRepo()
    writeDoc(repo3, 'content/docs/keep.mdx', 'keep\n')
    git(repo3, ['add', '.'])
    git(repo3, ['commit', '-m', 'base'])

    git(repo3, ['checkout', '-b', 'trans'])
    writeDoc(repo3, 'content/docs/section', 'file-in-trans\n')
    git(repo3, ['add', '.'])
    git(repo3, ['commit', '-m', 'file in trans'])

    git(repo3, ['checkout', 'main'])
    writeDoc(repo3, 'content/docs/section/index.mdx', 'dir-in-main\n')
    git(repo3, ['add', '.'])
    git(repo3, ['commit', '-m', 'dir in main'])
    publishMainRef(repo3)

    git(repo3, ['checkout', 'trans'])
    runMerge(repo3, 'ours', 'origin/main')

    expect(git(repo3, ['status', '--porcelain'])).toBe('')
    expect(readFileSync(join(repo3, 'content/docs/section'), 'utf8')).toBe('file-in-trans\n')
  })

  it('exits nonzero on non-conflict merge errors and invalid arguments', () => {
    const repo = makeRepo()
    writeDoc(repo, 'content/docs/a.mdx', 'base\n')
    git(repo, ['add', '.'])
    git(repo, ['commit', '-m', 'base'])

    expect(() => runMerge(repo, 'theirs', 'refs/does-not-exist')).toThrow()
    expect(() =>
      execFileSync('bash', [SCRIPT, 'invalid', 'main'], {
        cwd: repo,
        stdio: ['ignore', 'pipe', 'pipe'],
      }),
    ).toThrow()
  })
})
