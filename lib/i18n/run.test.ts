import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import matter from 'gray-matter'
import { runTranslation } from './run'
import { TruncatedOutputError, type TranslateModel } from './engine'
import { TM } from './tm'
import { hashText } from './segment'

const extractSource = (prompt: string) =>
  prompt.match(/<translate_source>\n([\s\S]*?)\n<\/translate_source>/)?.[1] ?? ''

// Stub model: echoes the source block back unchanged (valid MDX), no network call.
const stub: TranslateModel = {
  generate: async ({ prompt }) => extractSource(prompt),
}

let content: string
let cache: string
beforeEach(async () => {
  const base = await mkdtemp(join(tmpdir(), 'run-'))
  content = join(base, 'docs')
  cache = join(base, 'cache')
  await mkdir(content, { recursive: true })
  await writeFile(join(content, 'index.mdx'), `---\ntitle: Hello\n---\n\n# Hello\n\nA paragraph.\n`)
  await writeFile(join(content, 'meta.json'), JSON.stringify({ title: 'Docs', pages: ['index'] }))
})

describe('runTranslation', () => {
  it('writes a translated file and meta per locale and populates the cache', async () => {
    const stats = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model: stub,
    })
    expect(stats.translatedBlocks).toBeGreaterThan(0)

    const files = await readdir(content)
    expect(files).toContain('index.de.mdx')
    expect(files).toContain('meta.de.json')

    const cacheFiles = await readdir(cache)
    expect(cacheFiles).toContain('de.json')
  })

  it('translates every prose front matter value and copies the rest', async () => {
    await writeFile(
      join(content, 'index.mdx'),
      `---\ntitle: Overview\nseoTitle: Set up single sign-on\ndescription: How to sign in.\nicon: Lock\n---\n\nBody.\n`,
    )
    const upper: TranslateModel = {
      generate: async (input) => (await stub.generate(input)).toUpperCase(),
    }
    await runTranslation({ contentDir: content, cacheDir: cache, locales: ['de'], model: upper })

    const { data } = matter(await readFile(join(content, 'index.de.mdx'), 'utf8'))
    expect(data).toEqual({
      title: 'OVERVIEW',
      seoTitle: 'SET UP SINGLE SIGN-ON',
      description: 'HOW TO SIGN IN.',
      icon: 'Lock',
    })
  })

  it('on a second run reuses the cache and translates zero blocks', async () => {
    await runTranslation({ contentDir: content, cacheDir: cache, locales: ['de'], model: stub })
    const second = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model: stub,
    })
    expect(second.translatedBlocks).toBe(0)
    expect(second.cachedBlocks).toBeGreaterThan(0)
  })

  it('re-translates only the changed block after an edit', async () => {
    await runTranslation({ contentDir: content, cacheDir: cache, locales: ['de'], model: stub })
    await writeFile(
      join(content, 'index.mdx'),
      `---\ntitle: Hello\n---\n\n# Hello\n\nA changed paragraph.\n`,
    )
    const after = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model: stub,
    })
    expect(after.translatedBlocks).toBe(1)
  })

  it('removes an orphaned locale file in a subdirectory', async () => {
    await mkdir(join(content, 'sub'), { recursive: true })
    await writeFile(join(content, 'sub', 'page.mdx'), `---\ntitle: Page\n---\n\n# Page\n\nText.\n`)
    await runTranslation({ contentDir: content, cacheDir: cache, locales: ['de'], model: stub })
    expect(await readdir(join(content, 'sub'))).toContain('page.de.mdx')

    await rm(join(content, 'sub', 'page.mdx'))
    await runTranslation({ contentDir: content, cacheDir: cache, locales: ['de'], model: stub })
    expect(await readdir(join(content, 'sub'))).not.toContain('page.de.mdx')
  })

  // Guards the first-occurrence `f.replace` bug: a directory name containing the
  // locale token would corrupt baseRel and wrongly delete a live (non-orphan) file.
  it('keeps a live locale file when a parent dir name contains the locale token', async () => {
    const dir = join(content, 'a.de.mdx-dir')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'page.mdx'), `---\ntitle: Page\n---\n\n# Page\n\nText.\n`)
    await runTranslation({ contentDir: content, cacheDir: cache, locales: ['de'], model: stub })
    expect(await readdir(dir)).toContain('page.de.mdx')

    // Second full run: the source still exists, so the locale file must survive.
    await runTranslation({ contentDir: content, cacheDir: cache, locales: ['de'], model: stub })
    expect(await readdir(dir)).toContain('page.de.mdx')
  })

  it('pins translated heading ids to the English slug so same-page anchors resolve', async () => {
    await writeFile(
      join(content, 'index.mdx'),
      `---\ntitle: Hello\n---\n\n## What is RAG\n\nSee [below](#what-is-rag).\n`,
    )
    await runTranslation({ contentDir: content, cacheDir: cache, locales: ['de'], model: stub })
    const out = await readFile(join(content, 'index.de.mdx'), 'utf8')
    expect(out).toContain('## What is RAG [#what-is-rag]')
    expect(out).toContain('(#what-is-rag)')
  })

  it('attaches the heading id even when the model appends a trailing newline', async () => {
    // Real models can emit a trailing newline after a heading block. The id must
    // still terminate the heading line, not land on the next line where Fumadocs
    // would ignore it and the same-page anchor would break.
    const trailingNewline: TranslateModel = {
      generate: async ({ prompt }) => {
        const text = extractSource(prompt)
        return text.startsWith('#') ? `${text}\n` : text
      },
    }
    await writeFile(
      join(content, 'index.mdx'),
      `---\ntitle: Hello\n---\n\n## What is RAG\n\nSee [below](#what-is-rag).\n`,
    )
    await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model: trailingNewline,
    })
    const out = await readFile(join(content, 'index.de.mdx'), 'utf8')
    expect(out).toContain('## What is RAG [#what-is-rag]')
    expect(out).not.toMatch(/## What is RAG\n\s*\[#what-is-rag\]/)
  })

  it('derives a linked heading id from the rendered text, not the URL', async () => {
    await writeFile(
      join(content, 'index.mdx'),
      `---\ntitle: Hello\n---\n\n## See [the readme](https://github.com/x/y)\n\nBody.\n`,
    )
    await runTranslation({ contentDir: content, cacheDir: cache, locales: ['de'], model: stub })
    const out = await readFile(join(content, 'index.de.mdx'), 'utf8')
    // Slug from the visible text "See the readme", with no pieces of the URL.
    expect(out).toContain('## See [the readme](https://github.com/x/y) [#see-the-readme]')
  })

  it('escapes an apostrophe a translation adds inside a single-quoted JSX string', async () => {
    // Simulates a French-style translation that introduces an apostrophe into a
    // single-quoted OptionTable description. Without escaping the generated MDX is
    // unparseable and the page would be skipped/deleted.
    const apostrophe: TranslateModel = {
      generate: async ({ prompt }) => {
        const text = extractSource(prompt)
        return text.includes('Detect') ? "Detecte l'utilisateur." : text
      },
    }
    await writeFile(
      join(content, 'index.mdx'),
      `---\ntitle: Hello\n---\n\n<OptionTable options={[['k', 'string', 'Detect the user.', 'auto']]} />\n`,
    )
    const stats = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model: apostrophe,
    })
    expect(stats.skipped).toEqual([])
    const out = await readFile(join(content, 'index.de.mdx'), 'utf8')
    expect(out).toContain("l\\'utilisateur")
  })

  /** Translates quoted values with `answers`, echoing every other string. */
  const answering = (answers: Record<string, string>): TranslateModel => ({
    generate: async (input) => {
      const text = await stub.generate(input)
      return answers[text] ?? text
    },
  })

  /** Runs one page for `de` and returns the written body and the run's skips. */
  const translatePage = async (body: string, answers: Record<string, string>) => {
    await writeFile(join(content, 'index.mdx'), `---\ntitle: Hello\n---\n\n${body}\n`)
    const stats = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model: answering(answers),
    })
    const out = await readFile(join(content, 'index.de.mdx'), 'utf8').catch(() => '')
    return { skipped: stats.skipped, body: matter(out).content.trim() }
  }

  it('writes quotation marks in a plain attribute as character references', async () => {
    const { skipped, body } = await translatePage('<Frame alt="The &quot;Save&quot; button" />', {
      'The "Save" button': 'Der „Speichern"-Knopf',
    })
    expect(skipped).toEqual([])
    expect(body).toBe('<Frame alt="Der „Speichern&quot;-Knopf" />')
  })

  it('keeps the other quote as it is in an expression string', async () => {
    const { skipped, body } = await translatePage(`<Tabs items={['Welcome', "Alerts"]} />`, {
      Welcome: 'Dire "Hallo"',
      Alerts: "L'alerte",
    })
    expect(skipped).toEqual([])
    expect(body).toBe(`<Tabs items={['Dire "Hallo"', "L'alerte"]} />`)
  })

  it('keeps a string in English when the answer runs over several lines', async () => {
    const { skipped, body } = await translatePage(`<Tabs items={['Welcome', 'Alerts']} />`, {
      Welcome: 'Willkommen\n\nNote: this is a tab label.',
      Alerts: 'Warnungen\n',
    })
    expect(skipped).toEqual([])
    expect(body).toBe(`<Tabs items={['Welcome', 'Warnungen']} />`)
  })

  it('keeps one string in English instead of the page when it breaks the syntax', async () => {
    const { skipped, body } = await translatePage(`<Tabs items={['Welcome', 'Alerts']} />`, {
      Welcome: 'Willkommen \\',
      Alerts: 'Warnungen',
    })
    expect(skipped).toEqual([])
    expect(body).toBe(`<Tabs items={['Welcome', 'Warnungen']} />`)
  })

  it('leaves the values inside an example cell alone', async () => {
    const example = `'kinds: ["prompt", "skill", "agent"]'`
    const { skipped, body } = await translatePage(
      `<OptionTable options={[['kinds', 'Array', 'Which kinds.', ${example}]]} />`,
      { 'Which kinds.': 'Welche Arten.', agent: "l'agent" },
    )
    expect(skipped).toEqual([])
    expect(body).toBe(`<OptionTable options={[['kinds', 'Array', 'Welche Arten.', ${example}]]} />`)
  })

  it('preserves a backslash escape inside a single-quoted OptionTable description', async () => {
    // The description carries a single-backslash \n (a documented template
    // separator). It must survive the unescape/translate/re-escape round-trip
    // rather than collapsing to a bare "n".
    await writeFile(
      join(content, 'index.mdx'),
      `---\ntitle: Hello\n---\n\n<OptionTable options={[['k', 'string', 'Use the User: {input}\\nAI: {output} format.', 'x']]} />\n`,
    )
    const stats = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model: stub,
    })
    expect(stats.skipped).toEqual([])
    const out = await readFile(join(content, 'index.de.mdx'), 'utf8')
    expect(out).toContain('User: {input}\\nAI: {output}')
    expect(out).not.toContain('{input}nAI')
  })

  it('translates OptionTable descriptions that start with angle-bracket prose', async () => {
    const source =
      '<Optional>: The attribute in the SAML assertion containing the user email. (default: email)'
    const translated =
      '<Optional>: Das Attribut in der SAML-Assertion, das die Benutzer-E-Mail enthält. (default: email)'
    const optional: TranslateModel = {
      generate: async ({ prompt }) => {
        const text = extractSource(prompt)
        return text === source ? translated : text
      },
    }
    await writeFile(
      join(content, 'index.mdx'),
      `---\ntitle: Hello\n---\n\n<OptionTable options={[['SAML_EMAIL_CLAIM', 'string', '${source}', 'SAML_EMAIL_CLAIM=']]} />\n`,
    )
    const stats = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model: optional,
    })
    expect(stats.skipped).toEqual([])
    const out = await readFile(join(content, 'index.de.mdx'), 'utf8')
    expect(out).toContain(translated)

    const tm = await TM.load('de', cache)
    expect(tm.get(hashText(source))).toBe(translated)
  })

  it('retries a block that changes protected tokens before accepting it', async () => {
    let attempts = 0
    const fixesOnRetry: TranslateModel = {
      generate: async ({ prompt }) => {
        const text = extractSource(prompt)
        if (text === 'Use `PORT` now.') {
          attempts++
          return attempts === 1 ? 'Nutze `ANSCHLUSS` jetzt.' : 'Nutze `PORT` jetzt.'
        }
        return text
      },
    }
    await writeFile(
      join(content, 'index.mdx'),
      `---\ntitle: Hello\n---\n\n<OptionTable options={[['k', 'string', 'Use \`PORT\` now.', 'x']]} />\n`,
    )
    const stats = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model: fixesOnRetry,
    })
    expect(stats.skipped).toEqual([])
    expect(attempts).toBe(2)
    const out = await readFile(join(content, 'index.de.mdx'), 'utf8')
    expect(out).toContain('Nutze `PORT` jetzt.')
  })

  it('falls back to the source block instead of skipping a whole file', async () => {
    const corruptsOneBlock: TranslateModel = {
      generate: async ({ prompt }) => {
        const text = extractSource(prompt)
        if (text === 'Good text.') return 'Guter Text.'
        if (text === 'Use `PORT` now.') return 'Nutze `ANSCHLUSS` jetzt.'
        return text
      },
    }
    await writeFile(
      join(content, 'index.mdx'),
      `---\ntitle: Hello\n---\n\nGood text.\n\n<OptionTable options={[['k', 'string', 'Use \`PORT\` now.', 'x']]} />\n`,
    )
    const stats = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model: corruptsOneBlock,
    })
    expect(stats.skipped).toEqual([])
    const out = await readFile(join(content, 'index.de.mdx'), 'utf8')
    expect(out).toContain('Guter Text.')
    expect(out).toContain('Use `PORT` now.')

    const tm = await TM.load('de', cache)
    expect(tm.get(hashText('Good text.'))).toBe('Guter Text.')
    expect(tm.get(hashText('Use `PORT` now.'))).toBeUndefined()
  })

  it('skips a file on empty model output without aborting the run or caching it', async () => {
    const emptyStub: TranslateModel = {
      generate: async ({ prompt }) => {
        const text = extractSource(prompt)
        return text.includes('A paragraph') ? '' : text
      },
    }
    // index.mdx (from beforeEach) contains "A paragraph." and will fail; ok.mdx must
    // still translate, proving one bad file does not abort the whole locale run.
    await writeFile(join(content, 'ok.mdx'), `---\ntitle: Ok\n---\n\n# Ok\n\nFine text.\n`)
    const stats = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model: emptyStub,
    })
    expect(stats.skipped.some((s) => s.includes('index.mdx'))).toBe(true)
    const files = await readdir(content)
    expect(files).toContain('ok.de.mdx')
    expect(files).not.toContain('index.de.mdx')
    const tm = await TM.load('de', cache)
    expect(tm.get(hashText('A paragraph.'))).toBeUndefined()
  })

  it('pins a colliding verbatim identifier heading to the English suffixed slug', async () => {
    await writeFile(
      join(content, 'index.mdx'),
      `---\ntitle: Hello\n---\n\n## Endpoints\n\nProse.\n\n### endpoints\n\nMore.\n`,
    )
    await runTranslation({ contentDir: content, cacheDir: cache, locales: ['de'], model: stub })
    const out = await readFile(join(content, 'index.de.mdx'), 'utf8')
    expect(out).toContain('## Endpoints [#endpoints]')
    expect(out).toContain('### endpoints [#endpoints-1]')
  })

  it('keeps the existing translation when a re-translation throws (transient failure)', async () => {
    // First run succeeds and writes index.de.mdx.
    await runTranslation({ contentDir: content, cacheDir: cache, locales: ['de'], model: stub })
    const before = await readFile(join(content, 'index.de.mdx'), 'utf8')

    // Source changes and the model now throws (provider/network error). The
    // existing translation must survive — deleting it would commit a provider blip
    // as data loss. (A successful-but-broken translation is handled separately.)
    const throwing: TranslateModel = {
      generate: async () => {
        throw new Error('simulated provider error')
      },
    }
    await writeFile(
      join(content, 'index.mdx'),
      `---\ntitle: Hello\n---\n\n# Hello\n\nChanged text.\n`,
    )
    const stats = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model: throwing,
    })
    expect(stats.skipped.length).toBeGreaterThan(0)
    expect(await readdir(content)).toContain('index.de.mdx')
    expect(await readFile(join(content, 'index.de.mdx'), 'utf8')).toBe(before)
  })

  it('retries a transiently-failing file within one run until it succeeds', async () => {
    // A rate-limit/provider error throws on the first attempt for the paragraph
    // block, then succeeds. A single run must converge (translate the file) rather
    // than skipping it and requiring the whole workflow to be re-run.
    let thrown = false
    const flaky: TranslateModel = {
      generate: async ({ prompt }) => {
        const text = extractSource(prompt)
        if (text.includes('A paragraph') && !thrown) {
          thrown = true
          throw Object.assign(new Error('429 Too Many Requests'), { statusCode: 429 })
        }
        return text
      },
    }
    const stats = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model: flaky,
    })
    expect(stats.skipped).toEqual([])
    expect(await readdir(content)).toContain('index.de.mdx')
  })

  it('caches blocks that succeeded before a later block failed transiently', async () => {
    // index.mdx (beforeEach) has two blocks: the heading "# Hello" translates
    // fine, but "A paragraph." is rate-limited on every attempt, so the file is
    // skipped this run. The heading's translation must still be cached: otherwise
    // a long file re-translates every block on each rate-limited run and can never
    // converge (it only succeeds if ALL blocks survive one uninterrupted pass).
    const rateLimited: TranslateModel = {
      generate: async ({ prompt }) => {
        const text = extractSource(prompt)
        if (text.includes('A paragraph')) {
          throw Object.assign(new Error('429 Too Many Requests'), { statusCode: 429 })
        }
        return text
      },
    }
    const stats = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model: rateLimited,
    })
    expect(stats.skipped.some((s) => s.includes('index.mdx'))).toBe(true)
    expect(await readdir(content)).not.toContain('index.de.mdx')

    const tm = await TM.load('de', cache)
    expect(tm.get(hashText('# Hello'))).toBe('# Hello') // succeeded → cached
    expect(tm.get(hashText('A paragraph.'))).toBeUndefined() // failed → not cached
  })

  it('does not prune existing cache entries when a file is still transiently incomplete', async () => {
    await runTranslation({ contentDir: content, cacheDir: cache, locales: ['de'], model: stub })
    let tm = await TM.load('de', cache)
    expect(tm.get(hashText('A paragraph.'))).toBe('A paragraph.')

    const failsBeforeParagraph: TranslateModel = {
      generate: async ({ prompt }) => {
        const text = extractSource(prompt)
        if (text.startsWith('# Hello')) {
          throw Object.assign(new Error('429 Too Many Requests'), { statusCode: 429 })
        }
        return text
      },
    }
    const stats = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model: failsBeforeParagraph,
      force: true,
    })
    expect(stats.skipped.some((s) => s.includes('index.mdx'))).toBe(true)

    tm = await TM.load('de', cache)
    expect(tm.get(hashText('A paragraph.'))).toBe('A paragraph.')
  })

  it('keeps an invalid block out of the cache across transient retries', async () => {
    // The partial-cache hazard under load: a structurally bad block (a heading
    // that gains a stray code fence) is followed by a rate-limited block. The bad
    // heading must not be cached by the transient path; otherwise the next round
    // would read it back and the page could never converge.
    let paragraphThrown = false
    const model: TranslateModel = {
      generate: async ({ prompt }) => {
        const text = extractSource(prompt)
        if (text.includes('A paragraph') && !paragraphThrown) {
          paragraphThrown = true
          throw Object.assign(new Error('429 Too Many Requests'), { statusCode: 429 })
        }
        return text.startsWith('#') ? `${text}\n\n\`\`\`\nx\n\`\`\`` : text
      },
    }
    await writeFile(
      join(content, 'index.mdx'),
      `---\ntitle: Hello\n---\n\n# Head\n\nA paragraph.\n`,
    )
    const stats = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model,
    })
    expect(stats.skipped).toEqual([])
    const out = await readFile(join(content, 'index.de.mdx'), 'utf8')
    expect(out).toContain('# Head [#head]')
    expect(out).not.toContain('```')
    const tm = await TM.load('de', cache)
    expect(tm.get(hashText('# Head'))).toBeUndefined()
  })

  it('updates a stale locale file when a re-translated block falls back to source', async () => {
    await runTranslation({ contentDir: content, cacheDir: cache, locales: ['de'], model: stub })
    expect(await readdir(content)).toContain('index.de.mdx')

    // Source changes and the model keeps corrupting the heading with a code fence.
    // The runner should keep the valid source heading for that block and still
    // update the locale file rather than deleting it.
    const breaking: TranslateModel = {
      generate: async ({ prompt }) => {
        const text = extractSource(prompt)
        return text.startsWith('#') ? `${text}\n\n\`\`\`\nx\n\`\`\`` : text
      },
    }
    await writeFile(join(content, 'index.mdx'), `---\ntitle: Hello\n---\n\n# Changed Heading\n`)
    const stats = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model: breaking,
    })
    expect(stats.skipped).toEqual([])
    expect(await readdir(content)).toContain('index.de.mdx')
    const out = await readFile(join(content, 'index.de.mdx'), 'utf8')
    expect(out).toContain('# Changed Heading [#changed-heading]')
    expect(out).not.toContain('```')
    const tm = await TM.load('de', cache)
    expect(tm.get(hashText('# Changed Heading'))).toBeUndefined()
  })

  it('records a give-up so a block that never validates is not re-attempted next run', async () => {
    // The pipeline's dominant cost before this: the source-fallback returned English
    // but cached nothing, so every unfixable block burned BLOCK_VALIDATION_ATTEMPTS
    // model calls on every run of every locale, forever, while reporting translated=0.
    let calls = 0
    const breaking: TranslateModel = {
      generate: async ({ prompt }) => {
        calls++
        const text = extractSource(prompt)
        return text.startsWith('#') ? `${text}\n\n\`\`\`\nx\n\`\`\`` : text
      },
    }
    await writeFile(join(content, 'index.mdx'), `---\ntitle: Hello\n---\n\n# Head\n\nBody.\n`)
    const first = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model: breaking,
    })
    expect(first.skipped).toEqual([])
    expect(calls).toBeGreaterThanOrEqual(3)

    calls = 0
    const second = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model: breaking,
    })
    expect(calls).toBe(0)
    expect(second.skipped).toEqual([])
    // Still published, still English for that one block.
    expect(await readFile(join(content, 'index.de.mdx'), 'utf8')).toContain('# Head [#head]')

    // A forced retranslation must give the block a fresh chance.
    calls = 0
    await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model: breaking,
      force: true,
    })
    expect(calls).toBeGreaterThanOrEqual(3)
  })

  // The `skip` path: validateTranslation failing after every individual block
  // passed. Now that inline output is held to the same structure a block is, model
  // output can no longer slip a structural change past the per-block checks and
  // fail only at the whole-file stage. What still reaches it is a source whose own
  // corpus does not parse — here a frontmatter title carrying an unclosed JSX tag.
  // Every block round-trips through the stub untouched and the assembled file is
  // still rejected, which is exactly the production shape: broken input, not a
  // misbehaving model.
  const UNPARSEABLE_SOURCE = `---\ntitle: "<Foo"\n---\n\n# Hello\n\nA paragraph.\n`

  it('keeps reusable cache entries when a file fails whole-file validation', async () => {
    // Block hashes are content-global, so evicting a failed file's cache hits also
    // makes every other page sharing those blocks pay to re-translate them.
    await runTranslation({ contentDir: content, cacheDir: cache, locales: ['de'], model: stub })
    expect(await readdir(content)).toContain('index.de.mdx')

    // Only the title changes, so the body blocks are pure cache hits this run.
    await writeFile(join(content, 'index.mdx'), UNPARSEABLE_SOURCE)
    const stats = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model: stub,
    })
    expect(stats.skipped.some((s) => s.includes('index.mdx'))).toBe(true)
    expect(await readdir(content)).not.toContain('index.de.mdx')

    const tm = await TM.load('de', cache)
    // Evicted: produced by this run's model call, and structurally suspect.
    expect(tm.get(hashText('<Foo'))).toBeUndefined()
    // Kept: cache hits written by the earlier run, which did validate.
    expect(tm.get(hashText('A paragraph.'))).toBe('A paragraph.')
    expect(tm.get(hashText('# Hello'))).toBe('# Hello')
  })

  it('keeps a give-up marker when the file fails whole-file validation', async () => {
    // A give-up block is byte-identical to the source, so it can never be the
    // structural culprit. Dropping its marker would re-burn the attempts on every
    // future run of a page that never converges.
    const model: TranslateModel = {
      generate: async ({ prompt }) => {
        const text = extractSource(prompt)
        return text.startsWith('#') ? `${text}\n\n\`\`\`\nx\n\`\`\`` : text
      },
    }
    await writeFile(join(content, 'index.mdx'), UNPARSEABLE_SOURCE)
    const stats = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model,
    })
    expect(stats.skipped.some((s) => s.includes('index.mdx'))).toBe(true)

    const raw = JSON.parse(await readFile(join(cache, 'de.json'), 'utf8'))
    expect(Object.keys(raw).some((k) => k.startsWith('giveup:'))).toBe(true)
  })

  it('stops re-translating a file that keeps failing whole-file validation', async () => {
    // Without a bound this is an unbounded per-run charge: the file's blocks are
    // evicted on every failure, re-translated on the next run, and the page serves
    // English either way.
    let calls = 0
    const model: TranslateModel = {
      generate: async ({ prompt }) => {
        calls++
        return extractSource(prompt)
      },
    }
    await writeFile(join(content, 'index.mdx'), UNPARSEABLE_SOURCE)
    const opts = { contentDir: content, cacheDir: cache, locales: ['de'], model }

    for (let run = 1; run <= 3; run++) {
      calls = 0
      const stats = await runTranslation(opts)
      expect(stats.skipped.some((s) => s.includes('index.mdx'))).toBe(true)
      expect(stats.quarantined).toEqual([])
      expect(calls).toBeGreaterThan(0)
    }

    calls = 0
    const after = await runTranslation(opts)
    expect(calls).toBe(0)
    expect(after.skipped).toEqual([])
    expect(after.quarantined.some((q) => q.includes('index.mdx'))).toBe(true)
    expect(await readdir(content)).not.toContain('index.de.mdx')
  })

  it('retries a quarantined file once its source changes', async () => {
    await writeFile(join(content, 'index.mdx'), UNPARSEABLE_SOURCE)
    const opts = { contentDir: content, cacheDir: cache, locales: ['de'], model: stub }
    for (let run = 1; run <= 4; run++) await runTranslation(opts)
    expect((await runTranslation(opts)).quarantined.length).toBeGreaterThan(0)

    // The counter is keyed by source content, so an edit earns a fresh budget.
    await writeFile(join(content, 'index.mdx'), `---\ntitle: Howdy\n---\n\n# Hi\n\nText.\n`)
    const stats = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model: stub,
    })
    expect(stats.quarantined).toEqual([])
    expect(stats.skipped).toEqual([])
    expect(await readdir(content)).toContain('index.de.mdx')
  })

  it('does not cache an inline translation that would break MDX for a reusing page', async () => {
    // meta.json validates inline strings with regexes only, so an unparseable
    // result used to be cached there and then break every .mdx page whose title
    // reuses that source string — a poisoned entry no eviction path could reach,
    // because the reusing page sees it as an ordinary cache hit.
    await writeFile(
      join(content, 'meta.json'),
      JSON.stringify({ title: 'Hello', pages: ['index'] }),
    )
    await writeFile(join(content, 'index.mdx'), `---\ntitle: Hello\n---\n\nBody.\n`)
    const model: TranslateModel = {
      generate: async ({ prompt }) => {
        const text = extractSource(prompt)
        return text === 'Hello' ? '<Foo' : text
      },
    }
    const stats = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model,
    })
    expect(stats.skipped).toEqual([])
    expect(stats.quarantined).toEqual([])

    const tm = await TM.load('de', cache)
    expect(tm.get(hashText('Hello'))).toBeUndefined()
    // The page publishes with the title left in English rather than being poisoned.
    const out = await readFile(join(content, 'index.de.mdx'), 'utf8')
    expect(out).toContain('title: Hello')
    expect(out).not.toContain('<Foo')
  })

  it('removes a stale locale file when a file enters quarantine', async () => {
    // The failing runs that unlink the locale file may never have been pushed, so a
    // later checkout can still carry a translation predating the current source.
    // Quarantine is not pending work, so nothing else would clean it up.
    await writeFile(join(content, 'index.mdx'), UNPARSEABLE_SOURCE)
    const opts = { contentDir: content, cacheDir: cache, locales: ['de'], model: stub }
    for (let run = 1; run <= 3; run++) await runTranslation(opts)
    // Simulate the unpushed deletion: the stale locale file is back in the checkout.
    await writeFile(join(content, 'index.de.mdx'), `---\ntitle: Veraltet\n---\n\nAlt.\n`)

    const stats = await runTranslation(opts)
    expect(stats.quarantined.some((q) => q.includes('index.mdx'))).toBe(true)
    expect(await readdir(content)).not.toContain('index.de.mdx')
  })

  it('does not let a block give-up suppress the inline translation of the same text', async () => {
    // Block and inline use different prompts and different validators, so a string
    // the model mangles as a block may translate perfectly as a title or label.
    // A give-up shared across both would strand the inline use in English forever.
    const shared = 'Shared.'
    const model: TranslateModel = {
      generate: async ({ system, prompt }) => {
        const text = extractSource(prompt)
        if (text !== shared) return text
        // Valid as an inline string, structurally broken as a block.
        return system.includes('short inline string') ? 'Geteilt.' : 'Geteilt.\n\n```\nx\n```'
      },
    }
    await writeFile(join(content, 'index.mdx'), `---\ntitle: Page\n---\n\n${shared}\n`)
    await writeFile(join(content, 'meta.json'), JSON.stringify({ title: shared, pages: ['index'] }))

    // Drive the block to a give-up on its own first, so the ordering is fixed.
    await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model,
      only: 'index.mdx',
    })
    const blocked = await readFile(join(content, 'index.de.mdx'), 'utf8')
    expect(blocked).toContain(shared)

    const stats = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model,
    })
    expect(stats.skipped).toEqual([])
    // The inline occurrence must still have been attempted, and it succeeds.
    const meta = JSON.parse(await readFile(join(content, 'meta.de.json'), 'utf8'))
    expect(meta.title).toBe('Geteilt.')
  })

  it('never deletes a locale file during a dry run', async () => {
    // Dry runs suppress every other write, orphan cleanup, and cache save, so
    // previewing a quarantined page must not remove generated docs.
    await writeFile(join(content, 'index.mdx'), UNPARSEABLE_SOURCE)
    const opts = { contentDir: content, cacheDir: cache, locales: ['de'], model: stub }
    for (let run = 1; run <= 3; run++) await runTranslation(opts)
    // The deletion from those failing runs may never have been pushed.
    await writeFile(join(content, 'index.de.mdx'), `---\ntitle: Veraltet\n---\n\nAlt.\n`)

    const dry = await runTranslation({ ...opts, dryRun: true })
    // Still reported — a preview should say the page is quarantined — but the
    // generated file must survive untouched.
    expect(dry.quarantined.some((q) => q.includes('index.mdx'))).toBe(true)
    expect(await readdir(content)).toContain('index.de.mdx')
    expect(await readFile(join(content, 'index.de.mdx'), 'utf8')).toContain('Veraltet')
  })

  it('separates raw provider errors from content failures', async () => {
    // The entrypoint fails the workflow on credits/quota/auth wording. Matching that
    // against a formatted skip line would misfire on documentation: a validation
    // error quotes the tokens it saw, and these docs are full of billing and 401s.
    await writeFile(join(content, 'index.mdx'), UNPARSEABLE_SOURCE)
    const contentOnly = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      model: stub,
    })
    expect(contentOnly.skipped.some((s) => s.includes('index.mdx'))).toBe(true)
    expect(contentOnly.providerErrors).toEqual([])

    const outage: TranslateModel = {
      generate: async () => {
        throw new Error('This request requires more credits, or fewer max_tokens')
      },
    }
    const provider = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['fr'],
      model: outage,
    })
    expect(provider.providerErrors.some((e) => /more credits/.test(e))).toBe(true)
    // Raw message only — no file path or locale mixed in.
    expect(provider.providerErrors.every((e) => !e.includes('index.mdx'))).toBe(true)
  })

  it('keeps a quarantined file cached instead of pruning it', async () => {
    // The page is still in the docs; its translations become useful again as soon as
    // the source is edited or VALIDATOR_VERSION moves. Pruning them means the retry
    // re-pays for every block that never changed.
    const opts = { contentDir: content, cacheDir: cache, locales: ['de'], model: stub }
    // Translate the page successfully first, so its blocks are genuinely cached.
    await runTranslation(opts)
    // Then break the source. The body blocks are unchanged, so they stay cache hits
    // through the failures and survive eviction; only quarantine's prune threatens them.
    await writeFile(join(content, 'index.mdx'), UNPARSEABLE_SOURCE)
    for (let run = 1; run <= 3; run++) await runTranslation(opts)

    const quarantining = await runTranslation(opts)
    expect(quarantining.quarantined.some((q) => q.includes('index.mdx'))).toBe(true)

    const tm = await TM.load('de', cache)
    expect(tm.get(hashText('A paragraph.'))).toBe('A paragraph.')
    expect(tm.get(hashText('# Hello'))).toBe('# Hello')
  })

  it('bounds a block that keeps truncating instead of retrying it forever', async () => {
    // Truncation is deterministic per block, so it must consume the block's
    // validation budget and fall back to English. Treated as a provider blip it
    // would be re-paid on every round and every scheduled run, and the page would
    // never publish at all.
    let calls = 0
    const truncating: TranslateModel = {
      generate: async ({ prompt }) => {
        const text = extractSource(prompt)
        if (!text.startsWith('#')) return text
        calls++
        throw new TruncatedOutputError(512)
      },
    }
    const opts = { contentDir: content, cacheDir: cache, locales: ['de'], model: truncating }
    const first = await runTranslation(opts)
    // Bounded by BLOCK_VALIDATION_ATTEMPTS, not retried per file round.
    expect(calls).toBe(3)
    expect(first.skipped).toEqual([])
    // The page publishes, with that one block left in English.
    expect(await readFile(join(content, 'index.de.mdx'), 'utf8')).toContain('# Hello')

    calls = 0
    const second = await runTranslation(opts)
    expect(calls).toBe(0)
    expect(second.skipped).toEqual([])
  })

  it('reports how many file translations were attempted', async () => {
    const stats = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de', 'fr'],
      model: stub,
    })
    // index.mdx + meta.json, per locale.
    expect(stats.attempted).toBe(4)
  })

  it('evicts a stored model reply from memory and re-translates it while reusing good entries', async () => {
    await writeFile(
      join(content, 'index.mdx'),
      `---\ntitle: Input\n---\n\n# Hello\n\n**Prompt**\n\nA good paragraph.\n`,
    )
    const tm = await TM.load('de', cache)
    tm.set(
      hashText('Input'),
      'I need the text you\'d like translated. Your message ends with "Input" and no content follows it.',
    )
    tm.set(
      hashText('**Prompt**'),
      'I notice your message contains only "**Prompt**". Please paste the Markdown/MDX block you want translated into German.',
    )
    tm.set(hashText('# Hello'), '# Hallo')
    tm.set(hashText('A good paragraph.'), 'Ein guter Absatz.')
    await tm.save()

    const translated: string[] = []
    const model: TranslateModel = {
      generate: async ({ prompt }) => {
        const src = extractSource(prompt)
        translated.push(src)
        if (src === 'Input') return 'Eingabe'
        if (src === '**Prompt**') return '**Eingabeaufforderung**'
        return src
      },
    }

    const stats = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      only: 'index.mdx',
      model,
    })
    expect(stats.skipped).toEqual([])
    expect(translated).toEqual(['**Prompt**', 'Input'])

    const out = await readFile(join(content, 'index.de.mdx'), 'utf8')
    expect(out).toContain('title: Eingabe')
    expect(out).toContain('# Hallo [#hello]')
    expect(out).toContain('**Eingabeaufforderung**')
    expect(out).toContain('Ein guter Absatz.')
    expect(out).not.toContain('Please paste')

    const reloaded = await TM.load('de', cache)
    expect(reloaded.get(hashText('Input'))).toBe('Eingabe')
    expect(reloaded.get(hashText('**Prompt**'))).toBe('**Eingabeaufforderung**')
    expect(reloaded.get(hashText('# Hello'))).toBe('# Hallo')
  })

  it('falls back to English instead of publishing a model reply or leaked markers', async () => {
    await writeFile(
      join(content, 'index.mdx'),
      `---\ntitle: Voice\n---\n\n# Hello\n\n**Prompt**\n\nThen go on with step 3.\n`,
    )
    const misbehaving: TranslateModel = {
      generate: async ({ prompt }) => {
        const src = extractSource(prompt)
        if (src === 'Voice') {
          return 'The text to translate is missing. Please share the string you would like translated into German.'
        }
        if (src === '**Prompt**') {
          return 'I need the text you\'d like translated. Your message only contains "**Prompt**".'
        }
        if (src === 'Then go on with step 3.') {
          return 'Here is the translation:\n<translate_source>\nWeiter mit Schritt 3.\n</translate_source>'
        }
        return src === '# Hello' ? '# Hallo' : src
      },
    }

    const stats = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      only: 'index.mdx',
      model: misbehaving,
    })
    expect(stats.skipped).toEqual([])
    const out = await readFile(join(content, 'index.de.mdx'), 'utf8')
    expect(out).toContain('title: Voice')
    expect(out).toContain('# Hallo [#hello]')
    expect(out).toContain('**Prompt**')
    expect(out).toContain('Then go on with step 3.')
    expect(out).not.toContain('Please share')
    expect(out).not.toContain('<translate_source>')

    const reloaded = await TM.load('de', cache)
    expect(reloaded.get(hashText('Voice'))).toBeUndefined()
    expect(reloaded.get(hashText('**Prompt**'))).toBeUndefined()
    expect(reloaded.get(hashText('Then go on with step 3.'))).toBeUndefined()
  })

  it('evicts a stored entry with a changed product version and re-translates it while keeping good entries', async () => {
    const sonnetBlock = 'Claude Sonnet 5 is available through direct Anthropic.'
    const goodBlock = 'Configure the API key in `.env`.'
    await writeFile(
      join(content, 'index.mdx'),
      `---\ntitle: Anthropic\n---\n\n${sonnetBlock}\n\n${goodBlock}\n`,
    )
    const tm = await TM.load('de', cache)
    tm.set(hashText('Anthropic'), 'Anthropic')
    tm.set(hashText(sonnetBlock), 'Claude Sonnet 3.5 ist über direktes Anthropic verfügbar.')
    tm.set(hashText(goodBlock), 'Konfiguriere den API-Schlüssel in `.env`.')
    await tm.save()

    const translated: string[] = []
    const model: TranslateModel = {
      generate: async ({ prompt }) => {
        const src = extractSource(prompt)
        translated.push(src)
        if (src === sonnetBlock) return 'Claude Sonnet 5 ist über direktes Anthropic verfügbar.'
        return src
      },
    }

    const stats = await runTranslation({
      contentDir: content,
      cacheDir: cache,
      locales: ['de'],
      only: 'index.mdx',
      model,
    })
    expect(stats.skipped).toEqual([])
    expect(translated).toEqual([sonnetBlock])

    const out = await readFile(join(content, 'index.de.mdx'), 'utf8')
    expect(out).toContain('Claude Sonnet 5 ist über direktes Anthropic verfügbar.')
    expect(out).toContain('Konfiguriere den API-Schlüssel in `.env`.')
    expect(out).not.toContain('Sonnet 3.5')

    const reloaded = await TM.load('de', cache)
    expect(reloaded.get(hashText(sonnetBlock))).toBe(
      'Claude Sonnet 5 ist über direktes Anthropic verfügbar.',
    )
    expect(reloaded.get(hashText(goodBlock))).toBe('Konfiguriere den API-Schlüssel in `.env`.')
  })
})
