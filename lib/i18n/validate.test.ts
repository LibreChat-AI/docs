import { describe, it, expect } from 'vitest'
import { collectProductVersions, validatePreservedText, validateTranslation } from './validate'

const SOURCE = `---
title: Hello
description: A page
---

# Hello

\`\`\`bash
echo hi
\`\`\`
`

describe('validateTranslation', () => {
  it('accepts a structurally identical translation', () => {
    const out = SOURCE.replace('# Hello', '# Hallo').replace('title: Hello', 'title: Hallo')
    expect(validateTranslation(SOURCE, out).ok).toBe(true)
  })

  it('rejects a missing frontmatter key', () => {
    const out = `---\ntitle: Hallo\n---\n\n# Hallo\n\n\`\`\`bash\necho hi\n\`\`\`\n`
    const result = validateTranslation(SOURCE, out)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/frontmatter/i)
  })

  it('rejects a dropped code block', () => {
    const out = `---\ntitle: Hallo\ndescription: Eine Seite\n---\n\n# Hallo\n`
    const result = validateTranslation(SOURCE, out)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/code/i)
  })

  it('rejects output that is not parseable MDX', () => {
    const out = `---\ntitle: Hallo\ndescription: Eine Seite\n---\n\n<<not valid mdx<<\n`
    const result = validateTranslation(SOURCE, out)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/parseable|parse/i)
  })

  it('accepts translated prose that preserves inline code, rejects a changed identifier', () => {
    const src = `---\ntitle: T\ndescription: D\n---\n\nSet the \`PORT\` variable before start.\n`
    const good = `---\ntitle: T\ndescription: D\n---\n\nSetze die Variable \`PORT\` vor dem Start.\n`
    const bad = `---\ntitle: T\ndescription: D\n---\n\nSetze die Variable \`ANSCHLUSS\` vor dem Start.\n`
    expect(validateTranslation(src, good).ok).toBe(true)
    const result = validateTranslation(src, bad)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/inline code/i)
  })

  it('rejects a changed inline code identifier inside a frontmatter description', () => {
    const src = `---\ntitle: T\ndescription: Guide for the \`.env\` file\n---\n\nBody.\n`
    const bad = `---\ntitle: T\ndescription: Anleitung für die \`.umgebung\` Datei\n---\n\nKörper.\n`
    const result = validateTranslation(src, bad)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/inline code/i)
  })

  it('validates inline fragments without parsing angle-bracket prose as JSX', () => {
    const source =
      '<Optional>: The attribute in the SAML assertion containing the user email. (default: email)'
    const output =
      '<Optional>: Das Attribut in der SAML-Assertion, das die Benutzer-E-Mail enthält. (default: email)'
    expect(validatePreservedText(source, output, 'inline').ok).toBe(true)
  })

  it('still protects inline tokens when validating raw inline fragments', () => {
    const source = '<Optional>: Set `SAML_EMAIL_CLAIM` from https://example.com/docs.'
    const bad = '<Optional>: Set `SAML_EMAIL` from https://example.com/anleitung.'
    const result = validatePreservedText(source, bad, 'inline')
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/inline code|link target/i)
  })

  it('rejects a rewritten link target, accepts translated link text', () => {
    const src = `---\ntitle: T\ndescription: D\n---\n\nSee the [setup guide](/docs/setup).\n`
    const good = `---\ntitle: T\ndescription: D\n---\n\nSiehe die [Einrichtungsanleitung](/docs/setup).\n`
    const bad = `---\ntitle: T\ndescription: D\n---\n\nSiehe die [Einrichtungsanleitung](/de/docs/einrichtung).\n`
    expect(validateTranslation(src, good).ok).toBe(true)
    const result = validateTranslation(src, bad)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/link target/i)
  })

  it('rejects a rewritten Markdown link target inside a JSX expression string', () => {
    const src = `---\ntitle: T\ndescription: D\n---\n\n<OptionTable options={[['k', 'string', 'See [params](#default-parameters).', 'x']]} />\n`
    const bad = `---\ntitle: T\ndescription: D\n---\n\n<OptionTable options={[['k', 'string', 'Siehe [Parameter](#geanderte-parameter).', 'x']]} />\n`
    const result = validateTranslation(src, bad)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/link target/i)
  })

  it('rejects a changed code identifier inside a JSX expression string', () => {
    const src = `---\ntitle: T\ndescription: D\n---\n\n<OptionTable options={[['K', 'string', 'Set in \`docker-compose.override.yml\`', 'ex']]} />\n`
    const bad = `---\ntitle: T\ndescription: D\n---\n\n<OptionTable options={[['K', 'string', 'Setze in \`docker-compose.umgebung.yml\`', 'ex']]} />\n`
    const result = validateTranslation(src, bad)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/inline code/i)
  })

  // One fixture exercising every token class the guard must protect, with a
  // clean translation that passes and one corruption per class that must fail.
  describe('comprehensive token preservation', () => {
    const SOURCE = [
      '---',
      'title: Config',
      'description: The `.env` file guide',
      '---',
      '',
      '# Setting up',
      '',
      'Set the `PORT` var and read the [setup guide](/docs/setup).',
      '',
      '```bash',
      'echo hi',
      '```',
      '',
      '<img src="https://img.test/a.png" alt="diagram" />',
      '',
      "<OptionTable options={[['HOST', 'string', 'Host, see `docker-compose.yml`.', 'x']]} />",
      '',
    ].join('\n')

    const GOOD = [
      '---',
      'title: Konfiguration',
      'description: Die `.env` Datei-Anleitung',
      '---',
      '',
      '# Einrichtung',
      '',
      'Setze die `PORT` Variable und lies die [Einrichtungsanleitung](/docs/setup).',
      '',
      '```bash',
      'echo hi',
      '```',
      '',
      '<img src="https://img.test/a.png" alt="Diagramm" />',
      '',
      "<OptionTable options={[['HOST', 'string', 'Host, siehe `docker-compose.yml`.', 'x']]} />",
      '',
    ].join('\n')

    it('accepts a translation that preserves every token class', () => {
      expect(validateTranslation(SOURCE, GOOD).ok).toBe(true)
    })

    const cases: Array<[string, string, RegExp]> = [
      ['inline code in frontmatter', GOOD.replace('`.env`', '`.umgebung`'), /inline code/i],
      ['inline code in prose', GOOD.replace('`PORT`', '`ANSCHLUSS`'), /inline code/i],
      ['markdown link target', GOOD.replace('/docs/setup', '/de/docs/x'), /link target/i],
      ['img src url', GOOD.replace('img.test/a.png', 'img.test/b.png'), /link target/i],
      [
        'code inside an OptionTable description',
        GOOD.replace('docker-compose.yml', 'docker-compose.umgebung.yml'),
        /inline code/i,
      ],
      ['dropped fenced block', GOOD.replace('```bash\necho hi\n```\n', ''), /code block/i],
      [
        'dropped frontmatter key',
        GOOD.replace('description: Die `.env` Datei-Anleitung\n', ''),
        /frontmatter/i,
      ],
    ]

    for (const [name, bad, pattern] of cases) {
      it(`rejects: ${name}`, () => {
        const result = validateTranslation(SOURCE, bad)
        expect(result.ok).toBe(false)
        expect(result.error).toMatch(pattern)
      })
    }
  })

  it('rejects a localized template placeholder, accepts a translation that keeps it', () => {
    const src = `---\ntitle: T\ndescription: D\n---\n\n<OptionTable options={[['titlePromptTemplate', 'string', 'Must include {input} and {output} placeholders.', 'x']]} />\n`
    const good = `---\ntitle: T\ndescription: D\n---\n\n<OptionTable options={[['titlePromptTemplate', 'string', 'Muss die Platzhalter {input} und {output} enthalten.', 'x']]} />\n`
    const bad = `---\ntitle: T\ndescription: D\n---\n\n<OptionTable options={[['titlePromptTemplate', 'string', 'Muss die Platzhalter {Eingabe} und {Ausgabe} enthalten.', 'x']]} />\n`
    expect(validateTranslation(src, good).ok).toBe(true)
    const result = validateTranslation(src, bad)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/template placeholder/i)
  })

  it('rejects a translation that swaps two placeholder positions', () => {
    const src = `---\ntitle: T\ndescription: D\n---\n\n<OptionTable options={[['k', 'string', 'Format User: {input} AI: {output}', 'x']]} />\n`
    // Same placeholder multiset { {input}, {output} } but their positions swapped,
    // which documents an invalid prompt template.
    const bad = `---\ntitle: T\ndescription: D\n---\n\n<OptionTable options={[['k', 'string', 'Format User: {output} AI: {input}', 'x']]} />\n`
    const result = validateTranslation(src, bad)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/template placeholder/i)
  })

  it('rejects a localized ${env} interpolation in prose', () => {
    const src = `---\ntitle: T\ndescription: D\n---\n\nSet the value to \${OPENROUTER_KEY} before start.\n`
    const bad = `---\ntitle: T\ndescription: D\n---\n\nSetze den Wert auf \${OPENROUTER_SCHLUESSEL} vor dem Start.\n`
    const result = validateTranslation(src, bad)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/template placeholder/i)
  })

  it('rejects a localized {{handlebars}} user variable', () => {
    const src = `---\ntitle: T\ndescription: D\n---\n\nThe value of {{LIBRECHAT_USER_ID}} is injected.\n`
    const bad = `---\ntitle: T\ndescription: D\n---\n\nDer Wert von {{LIBRECHAT_BENUTZER_ID}} wird eingefügt.\n`
    const result = validateTranslation(src, bad)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/template placeholder/i)
  })

  it('does not flag a JSX style object as a placeholder change when prose is reworded', () => {
    // The {{...}} style object is verbatim, so it must stay identical and the
    // translation of surrounding prose must still validate.
    const src = `---\ntitle: T\ndescription: D\n---\n\n<div style={{ borderRadius: '10px' }}>\n\nSome text here.\n\n</div>\n`
    const good = `---\ntitle: T\ndescription: D\n---\n\n<div style={{ borderRadius: '10px' }}>\n\nEtwas Text hier.\n\n</div>\n`
    expect(validateTranslation(src, good).ok).toBe(true)
  })

  it('accepts a translated heading but rejects one that loses its ATX marker', () => {
    const src = `---\ntitle: T\ndescription: D\n---\n\n## What is RAG\n\nBody.\n`
    const good = `---\ntitle: T\ndescription: D\n---\n\n## Was ist RAG\n\nKörper.\n`
    const bad = `---\ntitle: T\ndescription: D\n---\n\nWas ist RAG\n\nKörper.\n`
    expect(validateTranslation(src, good).ok).toBe(true)
    const result = validateTranslation(src, bad)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/heading level/i)
  })

  it('rejects a heading whose level changed', () => {
    const src = `---\ntitle: T\ndescription: D\n---\n\n## Section\n\nBody.\n`
    const bad = `---\ntitle: T\ndescription: D\n---\n\n### Abschnitt\n\nKörper.\n`
    const result = validateTranslation(src, bad)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/heading level/i)
  })

  it('accepts a translation that reorders links but keeps every destination', () => {
    const src = `---\ntitle: T\ndescription: D\n---\n\nUse [Nginx](/docs/nginx) or [Traefik](/docs/traefik).\n`
    // Clause order flipped, both destinations intact. Target languages reorder
    // clauses routinely; rejecting this stranded whole blocks in English.
    const good = `---\ntitle: T\ndescription: D\n---\n\n[Traefik](/docs/traefik) oder [Nginx](/docs/nginx) verwenden.\n`
    expect(validateTranslation(src, good).ok).toBe(true)
  })

  it('rejects a translation that localizes a link destination', () => {
    const src = `---\ntitle: T\ndescription: D\n---\n\nUse [Nginx](/docs/nginx) or [Traefik](/docs/traefik).\n`
    const bad = `---\ntitle: T\ndescription: D\n---\n\nVerwende [Nginx](/de/docs/nginx) oder [Traefik](/docs/traefik).\n`
    const result = validateTranslation(src, bad)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/link target/i)
  })

  it('rejects a translation that drops a link destination', () => {
    const src = `---\ntitle: T\ndescription: D\n---\n\nUse [Nginx](/docs/nginx) or [Traefik](/docs/traefik).\n`
    const bad = `---\ntitle: T\ndescription: D\n---\n\nVerwende [Nginx](/docs/nginx) oder Traefik.\n`
    const result = validateTranslation(src, bad)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/link target/i)
  })

  it('accepts a translation that keeps each link destination with its label', () => {
    const src = `---\ntitle: T\ndescription: D\n---\n\nUse [Nginx](/docs/nginx) or [Traefik](/docs/traefik).\n`
    const good = `---\ntitle: T\ndescription: D\n---\n\nVerwende [Nginx](/docs/nginx) oder [Traefik](/docs/traefik).\n`
    expect(validateTranslation(src, good).ok).toBe(true)
  })

  it('rejects a rewritten bare URL inside a JSX expression string', () => {
    const src = `---\ntitle: T\ndescription: D\n---\n\n<OptionTable options={[['KEY', 'string', 'Get your key from https://serper.dev/api-key', '# KEY=']]} />\n`
    const bad = `---\ntitle: T\ndescription: D\n---\n\n<OptionTable options={[['KEY', 'string', 'Hol deinen Schlüssel von https://serper.de/api-schluessel', '# KEY=']]} />\n`
    const result = validateTranslation(src, bad)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/link target/i)
  })

  it('accepts a translated JSX description that preserves a bare URL', () => {
    const src = `---\ntitle: T\ndescription: D\n---\n\n<OptionTable options={[['KEY', 'string', 'Get your key from https://serper.dev/api-key', '# KEY=']]} />\n`
    const good = `---\ntitle: T\ndescription: D\n---\n\n<OptionTable options={[['KEY', 'string', 'Hol deinen Schlüssel von https://serper.dev/api-key', '# KEY=']]} />\n`
    expect(validateTranslation(src, good).ok).toBe(true)
  })

  it('ignores trailing sentence punctuation when prose around a bare URL is reworded', () => {
    const src = `---\ntitle: T\ndescription: D\n---\n\nGet your key from https://serper.dev/api-key.\n`
    const good = `---\ntitle: T\ndescription: D\n---\n\nHol deinen Schlüssel von https://serper.dev/api-key!\n`
    expect(validateTranslation(src, good).ok).toBe(true)
  })

  it('accepts a faithfully translated table but rejects a dropped delimiter row', () => {
    const src = `---\ntitle: T\ndescription: D\n---\n\n| Name | Description |\n|------|-------------|\n| host | The server host |\n`
    const good = `---\ntitle: T\ndescription: D\n---\n\n| Name | Beschreibung |\n|------|-------------|\n| host | Der Server-Host |\n`
    const bad = `---\ntitle: T\ndescription: D\n---\n\nName: Beschreibung\nhost: Der Server-Host\n`
    expect(validateTranslation(src, good).ok).toBe(true)
    const result = validateTranslation(src, bad)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/table structure/i)
  })

  it('rejects a table whose body row loses a pipe even if the delimiter is intact', () => {
    const src = `---\ntitle: T\ndescription: D\n---\n\n| A | B |\n|---|---|\n| x | y |\n`
    // Delimiter row unchanged, but the body row merged its two cells into one.
    const bad = `---\ntitle: T\ndescription: D\n---\n\n| A | B |\n|---|---|\n| xy |\n`
    const result = validateTranslation(src, bad)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/table structure/i)
  })

  it('rejects a translation that swaps two heading depths', () => {
    const src = `---\ntitle: T\ndescription: D\n---\n\n## Section\n\nText.\n\n### Subsection\n\nMore.\n`
    // Same level multiset { ##, ### } but the depths are swapped.
    const bad = `---\ntitle: T\ndescription: D\n---\n\n### Abschnitt\n\nText.\n\n## Unterabschnitt\n\nMore.\n`
    const result = validateTranslation(src, bad)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/heading level/i)
  })

  it('accepts a faithfully translated blockquote but rejects dropped > markers', () => {
    const src = `---\ntitle: T\ndescription: D\n---\n\n> **Note:** first line\n> second line\n> third line\n`
    const good = `---\ntitle: T\ndescription: D\n---\n\n> **Hinweis:** erste Zeile\n> zweite Zeile\n> dritte Zeile\n`
    const bad = `---\ntitle: T\ndescription: D\n---\n\n> **Hinweis:** erste Zeile\nzweite Zeile\ndritte Zeile\n`
    expect(validateTranslation(src, good).ok).toBe(true)
    const result = validateTranslation(src, bad)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/blockquote marker/i)
  })

  it('rejects a rewritten src attribute URL on an HTML/JSX tag', () => {
    const src = `---\ntitle: T\ndescription: D\n---\n\n<img src="https://img.example.com/a.png?q=$.x%5B'en'%5D" alt="EN" />\n`
    const bad = `---\ntitle: T\ndescription: D\n---\n\n<img src="https://img.example.com/b.png?q=$.x%5B'de'%5D" alt="DE" />\n`
    const result = validateTranslation(src, bad)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/link target/i)
  })
})

describe('model reply and structure guards', () => {
  it('rejects chat replies returned instead of a translation', () => {
    const cases: Array<[string, string, 'block' | 'inline']> = [
      [
        '**Prompt**',
        'I notice your message contains only "**Prompt**" with no content following it. Could you please share the LibreChat documentation text you\'d like me to translate into French?',
        'block',
      ],
      [
        'Input',
        'Input is empty. Please provide the text you want translated into 日本語.',
        'inline',
      ],
      [
        'Voice',
        'The text to translate is missing. Please share the string you would like translated into Italian.',
        'inline',
      ],
      [
        "Monthly boundaries follow the anchor's own calendar, and an anchor day a month lacks falls back to that month's last day. The offset is fixed, so a local-time anchor moves by an hour when daylight saving time changes.",
        "The text you wanted translated was not included in your message; only the instruction appeared. Please paste the Markdown/MDX content you'd like translated into 简体中文, and I'll return the translation.",
        'block',
      ],
      [
        'Be nonempty after trimming.',
        'The text you\'ve provided, "Be nonempty after trimming.", appears to be a fragment rather than a complete documentation passage. Could you paste the full LibreChat documentation text you\'d like translated into Polish?',
        'block',
      ],
    ]
    for (const [src, out, kind] of cases) {
      expect(validatePreservedText(src, out, kind).ok).toBe(false)
    }
  })

  it('rejects commentary or notes added after a good translation', () => {
    const src =
      '**Removing an assignment:** Select a bound channel, select **Remove assignment**, and confirm **Remove assignment?**.'
    const out = [
      '**移除分配:** 选择一个已绑定的频道,点击 **Remove assignment**(移除分配),然后确认 **Remove assignment?**。',
      '',
      'Note: Per the terminology rules, I kept the UI labels "Remove assignment" and "Remove assignment?" untranslated.',
    ].join('\n')
    expect(validatePreservedText(src, out, 'block').ok).toBe(false)

    const inlineSrc = 'Wolfram|Alpha Tool for LibreChat Agents'
    const inlineEcho =
      'Wolfram|Alpha Tool for LibreChat Agents → LibreChat Agents 向け Wolfram|Alpha ツール'
    expect(validatePreservedText(inlineSrc, inlineEcho, 'inline').ok).toBe(false)
    expect(validatePreservedText('**Prompt**', '**Prompt** → **プロンプト**', 'block').ok).toBe(
      false,
    )
  })

  it('rejects self-corrections that include a draft and a correction', () => {
    const cases: Array<[string, string]> = [
      [
        '**A form:** Fill in the fields and select **Send**.',
        '**A 表单:** 填写字段并选择 **Send**。\n\nWait, I need to correct this. Here is the corrected translation:\n\n**表单:** 填写字段并选择 **Send**。',
      ],
      [
        'Dictate messages, send them automatically, have replies read aloud, and choose the engine, language, voice and speed',
        'Detta mensaggi, inviali automaticamente.\n\nWait, I must correct that: the requested language is Italian, not Swedish. Here is the correct translation:\n\nDetta i messaggi, inviali automaticamente, fai leggere ad alta voce le risposte e scegli il motore, la lingua, la voce e la velocità',
      ],
      [
        'With Redis enabled, pending SAML sign-ins are shared across replicas.',
        'Dengan Redis diaktifkan, proses登录 SAML yang tertunda dibagikan.\n\nWait, I made an error above: I should not have used the Chinese word "登录". Corrected translation:\n\nDengan Redis diaktifkan, proses masuk SAML yang tertunda dibagikan di antara replika.',
      ],
    ]
    for (const [src, out] of cases) {
      expect(validatePreservedText(src, out, 'block').ok).toBe(false)
    }
  })

  it('rejects replies written in the target language', () => {
    const cases: Array<[string, string, 'block' | 'inline']> = [
      [
        'Example:',
        'Ich sehe, dass der Inhalt, den Sie übersetzen möchten, nur das Wort „Example:" ist. Bitte fügen Sie den vollständigen Markdown- oder MDX-Text ein.',
        'block',
      ],
      [
        '**Context, not instructions:** Thread messages are marked as content from other participants. The agent follows your request.',
        'Se han eliminado las instrucciones de la solicitud original. Por favor, envía el texto que deseas traducir al español para que pueda ayudarte.',
        'block',
      ],
      [
        'Input',
        "Vous n'avez pas encore fourni le texte à traduire. Merci de coller le titre ou le libellé à traduire en français.",
        'inline',
      ],
      [
        'Then go on with step 3.',
        '죄송하지만 번역할 문서 내용이 포함되어 있지 않습니다. 번역을 원하시는 Markdown 또는 MDX 내용을 붙여 주시면 한국어로 번역해 드리겠습니다.',
        'block',
      ],
      [
        'Consider the translation key `com_ui_completed_action`. The original English text is:',
        'Bạn chưa cung cấp nội dung cần dịch. Vui lòng gửi giá trị chuỗi gốc tiếng Anh của khóa `com_ui_completed_action` để tôi dịch sang tiếng Việt.',
        'block',
      ],
      [
        'Select **Insert field** next to **Prompt** to add a value.',
        '次の文章を日本語に翻訳します。\n\n**Prompt** の横にある **Insert field** を選択して値を追加します。',
        'block',
      ],
      [
        'Input',
        'Input metni verilmedi. Lütfen çevrilecek kısa metni (başlık veya etiket) paylaşın.',
        'inline',
      ],
      [
        'In `handleTools.js`, find `loadTools` and add your tool.',
        'No loadTools ou handleTools.js são termos listados como proibidos de tradução, então mantenho inalterados. Em `handleTools.js`, localize `loadTools` e adicione sua ferramenta.',
        'block',
      ],
    ]
    for (const [src, out, kind] of cases) {
      expect(validatePreservedText(src, out, kind).ok).toBe(false)
    }
  })

  it('rejects leaked prompt markers', () => {
    expect(validatePreservedText('Hello', '<translate_source>\nHallo', 'block').ok).toBe(false)
    expect(validatePreservedText('Hello', 'Hallo\n</translate_source>', 'block').ok).toBe(false)
    expect(
      validatePreservedText('Hello', '<translate_context>ctx</translate_context>\nHallo', 'block')
        .ok,
    ).toBe(false)
    expect(validatePreservedText('Input', '<translate_source>Eingabe', 'inline').ok).toBe(false)
  })

  it('rejects whole-file translations carrying a reply even inside a long page', () => {
    const src = [
      '---',
      'title: Kubernetes',
      '---',
      '',
      '# Deployment',
      '',
      'Configure the agent pod settings carefully before starting the workload in production.',
      '',
      '- Be nonempty after trimming.',
      '',
    ].join('\n')
    const bad = src.replace(
      '- Be nonempty after trimming.',
      '- The text you\'ve provided, "Be nonempty after trimming.", appears to be a fragment rather than a complete documentation passage. Could you paste the full LibreChat documentation text you\'d like translated into Polish?',
    )
    expect(validateTranslation(src, bad).ok).toBe(false)

    // A legitimate translation instruction in one paragraph must not exempt a
    // model reply replacing an unrelated paragraph on the same page.
    const mixedSrc = [
      '---',
      'title: Guide',
      '---',
      '',
      'Paste the text you want to translate into Spanish.',
      '',
      'Configure Redis.',
      '',
    ].join('\n')
    const mixedBad = [
      '---',
      'title: Guía',
      '---',
      '',
      'Pega el texto que deseas traducir al español.',
      '',
      'Pega el texto que deseas traducir al español.',
      '',
    ].join('\n')
    expect(validateTranslation(mixedSrc, mixedBad).ok).toBe(false)
  })

  it('accepts short labels and naturally verbose translations across target languages', () => {
    const validCases: Array<[string, string, 'block' | 'inline']> = [
      ['Tip', 'Suggerimento', 'inline'],
      ['Pin', 'Vastzetten', 'inline'],
      ['Voice', 'Sprachausgabe', 'inline'],
      ['Input', 'Eingabe', 'inline'],
      ['Email setup', 'Configuración de correo electrónico', 'inline'],
      ['Agentic AI', 'Agentowa sztuczna inteligencja', 'inline'],
      ['Use the + menu', '+ 메뉴 사용하기', 'inline'],
      ['**Prompt**', '**Eingabeaufforderung**', 'block'],
      ['### Preview a prompt', '### Eine Eingabeaufforderung in der Vorschau anzeigen', 'block'],
      [
        'Implement proper query invalidation on mutations.',
        'Triển khai cơ chế vô hiệu hóa truy vấn (query invalidation) phù hợp cho các thao tác thay đổi dữ liệu (mutations).',
        'block',
      ],
      [
        'Always provide meaningful fallback text for new localization keys.',
        '新しいローカライゼーションキーには、常に意味のあるフォールバックテキストを提供してください。',
        'block',
      ],
      [
        'Select **+** (**New prompt**), give the new prompt a name, and paste the text into **Text**.',
        'Wybierz **+** (**Nowy prompt**), nadaj nowemu promptowi nazwę i wklej tekst do pola **Tekst**.',
        'block',
      ],
      [
        'If you sent only files and none could be read, upload them directly or paste the text into your message.',
        'Se você enviou apenas arquivos e nenhum pôde ser lido, envie-os diretamente ou cole o texto na sua mensagem.',
        'block',
      ],
      [
        '**Enter Your Translation:**\nType your translated text into the input field provided next to the original text.',
        '**翻訳を入力してください:**\n提供された入力フィールドに、元のテキストの横で翻訳したテキストを入力してください。',
        'block',
      ],
      [
        'Paste the text you want to translate into Spanish.',
        'Pega el texto que deseas traducir al español.',
        'block',
      ],
      ['Paste your text and select Translate.', 'Pega el texto y selecciona Traducir.', 'block'],
      [
        'Translate text by pasting it below.',
        'Pega el texto a continuación para traducirlo.',
        'block',
      ],
      ['Please send the French text.', 'Veuillez envoyer le texte français.', 'block'],
      [
        'Please provide the Markdown text to translate into German.',
        'Bitte geben Sie den Markdown-Text ein, den Sie ins Deutsche übersetzen möchten.',
        'block',
      ],
      ['Here is the translation: Hello.', 'Aquí está la traducción: Hola.', 'block'],
      [
        'It is not clear which model is selected.',
        'Het is niet duidelijk welk model is geselecteerd.',
        'block',
      ],
      ['Your message only contains files.', 'Votre message ne contient que des fichiers.', 'block'],
      ['Your message only contains files.', 'Il tuo messaggio contiene solo file.', 'block'],
    ]
    for (const [src, out, kind] of validCases) {
      expect(validatePreservedText(src, out, kind)).toEqual({ ok: true })
    }
    // A refusal on a source about pasting text to translate is still rejected.
    expect(
      validatePreservedText(
        'Paste the text you want to translate into Spanish.',
        'No hay ningún texto para traducir.',
        'block',
      ).ok,
    ).toBe(false)
  })
})

describe('product and version number preservation', () => {
  it('rejects changed, added, or missing product and release versions in blocks and inline strings', () => {
    const badCases: Array<[string, string, 'block' | 'inline', RegExp]> = [
      [
        'Claude Sonnet 5 is available through direct Anthropic, Anthropic on Vertex AI, and AWS Bedrock.',
        'Claude Sonnet 3.5 可通过直接使用 Anthropic、Vertex AI 上的 Anthropic 以及 AWS Bedrock 进行访问。',
        'block',
        /product version changed \(sonnet\)/i,
      ],
      [
        'Switch to `global`, `us`, or `eu` for models newer than Sonnet 4.6',
        'Chuyển sang `global`, `us`, hoặc `eu` cho các model mới hơn Sonnet 3.5',
        'block',
        /product version changed \(sonnet\)/i,
      ],
      [
        'GPT-5.6 is faster than GPT-5.5.',
        'GPT-5.5 ist schneller als GPT-5.5.',
        'block',
        /product version changed \(gpt\)/i,
      ],
      [
        'Requires v0.9.0 or later.',
        'Erfordert v0.8.9 oder neuer.',
        'block',
        /product version changed \(v\)/i,
      ],
      [
        'Available since v0.9.0.',
        'Verfügbar seit v0.9.0-rc1.',
        'block',
        /product version changed \(v\)/i,
      ],
      [
        'Use GPT-4o for voice.',
        'Verwende GPT-4 für Sprache.',
        'block',
        /product version changed \(gpt\)/i,
      ],
      [
        'Use Opus 4.6 and 4.7 in global regions.',
        'Verwende Opus 4.6 und 3.5 in globalen Regionen.',
        'block',
        /product version changed \(opus\)/i,
      ],
      [
        'Claude Sonnet supports prompt caching.',
        'Claude Sonnet 3.5 unterstützt Prompt-Caching.',
        'block',
        /product version added \(sonnet\)/i,
      ],
      [
        'Available in newer releases.',
        'Verfügbar in v0.8.0.',
        'block',
        /product version added \(v\)/i,
      ],
      [
        'Use Claude Sonnet 5 for fast tasks.',
        'Verwende Claude Sonnet für schnelle Aufgaben.',
        'block',
        /product version missing \(sonnet\)/i,
      ],
      [
        'Claude Sonnet 5 setup',
        'Einrichtung von Claude Sonnet 3.5',
        'inline',
        /product version changed \(sonnet\)/i,
      ],
      [
        '<Optional>: Enable Claude Sonnet 5 routing.',
        '<Optional>: Aktiviere Claude Sonnet 3.5 Routing.',
        'inline',
        /product version changed \(sonnet\)/i,
      ],
      [
        'Claude Sonnet 5 is available through Anthropic.',
        'Claude 3.5 Sonnet ist über Anthropic verfügbar.',
        'block',
        /product version changed \(sonnet\)/i,
      ],
      [
        'Use Claude 3.5 Haiku and Claude 3.7 Sonnet.',
        'Use Claude 3.7 Haiku and Claude 3.5 Sonnet.',
        'block',
        /product version changed \(haiku\)/i,
      ],
      [
        'DocumentDB versions before 8.0.2 do not support retryable writes.',
        'DocumentDB versions before 7.0.2 do not support retryable writes.',
        'block',
        /product version changed \(v\)/i,
      ],
      [
        'Use Opus 4.6 and Sonnet 4.6.',
        'Use Opus and Sonnet 4.6.',
        'block',
        /product version missing \(opus\)/i,
      ],
      [
        'Use Node.js 24.',
        'Utilisez Node.js version 20.',
        'block',
        /product version changed \(node\)/i,
      ],
      [
        'Use Node.js 24.',
        'Utilisez Node.js version 24 ou Node.js version 20.',
        'block',
        /product version added \(node\)/i,
      ],
      [
        'Use Node.js version 24.',
        'Use Node.js version 20.',
        'block',
        /product version changed \(node\)/i,
      ],
      [
        'Use Node.js 24.',
        'Utilisez Node.js version 24 hours.',
        'block',
        /product version missing \(node\)/i,
      ],
      [
        'Compatible Sonnet and Opus IDs at version 4.6 or later.',
        'Kompatybilne identyfikatory Sonnet i Opus w wersji 3.5 lub nowszej.',
        'block',
        /product version (?:added|missing)/i,
      ],
      [
        'Compatible Sonnet and Opus IDs at version 4.6 or later.',
        'Compatible Sonnet and Opus IDs at version 3.5 or later.',
        'block',
        /product version changed \(v\)/i,
      ],
      [
        'Use Opus 4.6 (requires version 3.5).',
        'Use Opus 4.6 (requires version 4.6).',
        'block',
        /product version changed \(v\)/i,
      ],
      ['Use Node.js 24.', '使用 20 版本的 Node.js。', 'block', /product version changed \(node\)/i],
      [
        'Use Node.js 20 and 22.',
        '使用 20 和 18 版本的 Node.js。',
        'block',
        /product version changed \(node\)/i,
      ],
      [
        'Use Node.js 20 and 22.',
        'Verwende die Versionen 20 und 18 von Node.js.',
        'block',
        /product version changed \(node\)/i,
      ],
      [
        'Use Node.js 24.',
        'Utilisez la version 20 de Node.js.',
        'block',
        /product version changed \(node\)/i,
      ],
      [
        'Use MongoDB 5.0.',
        '4.0 버전의 MongoDB를 사용합니다.',
        'block',
        /product version changed \(mongodb\)/i,
      ],
      [
        'Users need [Node.js](https://nodejs.org) 22.21+.',
        'Users need [Node.js](https://nodejs.org) 18.0+.',
        'block',
        /product version changed \(node\)/i,
      ],
      [
        'Use **Claude Sonnet** 5 for fast replies.',
        'Use **Claude Sonnet** 3.5 for fast replies.',
        'block',
        /product version changed \(sonnet\)/i,
      ],
      [
        'Supports Node.js 20, 22, and 24.',
        'Supports Node.js 20, 18, and 24.',
        'block',
        /product version changed \(node\)/i,
      ],
      [
        'Supports Node.js 20 and 22 for local builds.',
        'Supports Node.js 20 and 18 for local builds.',
        'block',
        /product version changed \(node\)/i,
      ],
      [
        'Use Node.js 20 and 22 versions.',
        'Use Node.js 20 and 18 versions.',
        'block',
        /product version changed \(node\)/i,
      ],
      ['Use Node.js 24.', 'Use Node.js\n20.', 'block', /product version changed \(node\)/i],
      [
        'If the model is GPT-5, enable this setting.',
        '모델이 GPT-4일 경우 이 설정을 활성화하세요.',
        'block',
        /product version changed \(gpt\)/i,
      ],
      [
        'With Gemini 4 you can adjust the token limit.',
        'W Gemini 3 można ustawić limit tokenów.',
        'block',
        /product version changed \(gemini\)/i,
      ],
      [
        'Pull the Node 24 tag.',
        'Pull the Node 20 tag.',
        'block',
        /product version changed \(node\)/i,
      ],
      // Non-numbered prerelease labels must not silently collapse to the stable prefix
      ['Requires v0.9.0-rc.', 'Erfordert v0.9.0.', 'block', /product version changed \(v\)/i],
      [
        'Requires Python 3.14.0-beta.',
        'Erfordert Python 3.14.0.',
        'block',
        /product version changed \(python\)/i,
      ],
      // Coordinated shared-version expansion still catches a corrupted version on one family
      [
        'Compatible Sonnet and Opus IDs at version 4.6 or later.',
        'Kompatibel mit Sonnet 4.6 und Opus 3.5 oder neuer.',
        'block',
        /product version added \(opus\)/i,
      ],
      // Already-versioned products cannot absorb another product's standalone version
      [
        'Requires DocumentDB versions before 8.0.2 and Docker Compose 2.24.4.',
        'Requires DocumentDB 8.0.2 and Docker Compose 8.0.2 and Docker Compose 2.24.4.',
        'block',
        /product version added \(docker-compose\)/i,
      ],
      // Unrelated unversioned family mentions in another clause must not mask a swap
      [
        'Use MongoDB 5.0 and SDK v8.0; see the MongoDB documentation.',
        'Use MongoDB 8.0 and SDK v5.0; see the MongoDB documentation.',
        'block',
        /product version changed \(mongodb\)/i,
      ],
      [
        'Use MongoDB 5.0 and SDK v8.0 with the MongoDB driver.',
        'Use MongoDB 8.0 and SDK v5.0 with the MongoDB driver.',
        'block',
        /product version changed \(mongodb\)/i,
      ],
      [
        'See the MongoDB documentation and use MongoDB 5.0 with SDK v8.0.',
        'See the MongoDB documentation and use MongoDB 8.0 with SDK v5.0.',
        'block',
        /product version changed \(mongodb\)/i,
      ],
      [
        'Use Sonnet 4.6 and Opus 4.6.',
        'Use Sonnet and Opus version 3.5.',
        'block',
        /product version changed \(opus\)/i,
      ],
      [
        'GPT-5 tokens are cheaper.',
        'GPT-4 tokens are cheaper.',
        'block',
        /product version changed \(gpt\)/i,
      ],
      ['Use `Node.js` 24.', 'Verwende `Node.js` 20.', 'block', /product version changed \(node\)/i],
    ]

    for (const [src, out, kind, pattern] of badCases) {
      const result = validatePreservedText(src, out, kind)
      expect(result.ok, `${src} -> ${out}`).toBe(false)
      expect(result.error).toMatch(pattern)
    }
  })

  it('accepts CJK particles, Turkish suffixes, typographic variants, lists, quantities, and repetitions', () => {
    const goodCases: Array<[string, string, 'block' | 'inline']> = [
      // CJK particles directly after product names and release tags
      ['Claude Sonnet 5 is available in v0.9.0.', 'Claude Sonnet 5可通过v0.9.0使用。', 'block'],
      [
        'Claude Sonnet 5 is available in v0.9.0.',
        'Claude Sonnet 5はv0.9.0以降で利用可能です。',
        'block',
      ],
      [
        'Claude Sonnet 5 is available in v0.9.0.',
        'Claude Sonnet 5은 v0.9.0에서 사용할 수 있습니다.',
        'block',
      ],
      // Turkish and compound suffixes
      [
        'Available in releases after v0.9.0 for Claude Sonnet 5.',
        "Claude Sonnet 5'i destekleyen v0.9.0'dan sonraki sürümlerde kullanılabilir.",
        'block',
      ],
      ['Available since v0.9.0.', 'v0.9.0’dan beri kullanılabilir.', 'block'],
      // Non-breaking spaces, non-breaking hyphens, and separator variants
      [
        'GPT-5.6 refuses tools on Chat Completions.',
        'GPT\u20115.6 lehnt Tools bei Chat Completions ab.',
        'block',
      ],
      [
        'GPT-5.6 refuses tools on Chat Completions.',
        'GPT\u00a05.6 lehnt Tools bei Chat Completions ab.',
        'block',
      ],
      [
        'GPT-5.6 refuses tools on Chat Completions.',
        'GPT 5.6 lehnt Tools bei Chat Completions ab.',
        'block',
      ],
      ['GPT-5.6 refuses tools on Chat Completions.', 'GPT5.6-Modelle lehnen Tools ab.', 'block'],
      // Lists expanded or kept compact
      [
        'Use Opus 4.6 and 4.7 for long tasks.',
        'Verwende Opus 4.6 und Opus 4.7 für lange Aufgaben.',
        'block',
      ],
      [
        'Use Opus 4.6 and Opus 4.7 for long tasks.',
        'Opus 4.6 と 4.7 を長いタスクに使用します。',
        'block',
      ],
      [
        'Use Gemini 3.6/3.7/3.8 Flash and Fable/Mythos 5 or 5.1.',
        'Verwende Gemini 3.6, 3.7 und 3.8 Flash sowie Fable 5, Fable 5.1, Mythos 5 und Mythos 5.1.',
        'block',
      ],
      // Alias families normalized together
      ['Requires Node.js 24 and PostgreSQL 16.', 'Erfordert Node 24 und Postgres 16.', 'block'],
      // Legitimate repetition instead of a pronoun, and pronoun drop of a repeat
      [
        'Older than v0.8.9 stopped. Wait until you no longer roll back below v0.8.9. If you roll back that far, move the time forward.',
        "v0.8.9'dan eski sunucu durdu. v0.8.9'dan eski sürüme dönmeyi planlamayana kadar bekleyin. v0.8.9'dan eski sürüme dönerseniz zamanı ileri alın.",
        'block',
      ],
      [
        'Blank `REDIS_URI=` stops startup on v0.9.0; ignored in releases after v0.9.0.',
        'Una riga `REDIS_URI=` vuota interrompe nella v0.9.0; viene ignorata nelle release successive.',
        'block',
      ],
      // Quantities adjacent to a product name are not version numbers
      [
        '**MongoDB 16 MB limit:** Each answer fits in one MongoDB document.',
        '**Límite de 16 MB de MongoDB:** Cada respuesta cabe en un documento de MongoDB.',
        'block',
      ],
      [
        '**MongoDB 16 MB limit:** Each answer fits in one MongoDB document.',
        '**MongoDB 16 MB制限:** 各回答は1つのMongoDBドキュメントに収まります。',
        'block',
      ],
      [
        'Retained receipts whose 90-day MongoDB TTL has elapsed.',
        'Các biên nhận có TTL MongoDB 90 ngày đã hết hạn.',
        'block',
      ],
      // Localized "version" phrasing between product name and dotted version
      [
        'On x86-64, MongoDB 5.0 and later require AVX.',
        'Auf x86-64 setzt MongoDB ab Version 5.0 AVX voraus.',
        'block',
      ],
      [
        'Requires Docker Compose v2.15.0 or newer.',
        'Wymaga Docker Compose w wersji v2.15.0 lub nowszej.',
        'block',
      ],
      [
        'Requires `@librechat/agents` v3.6.9 or later.',
        'Nécessite `@librechat/agents` version 3.6.9 ou ultérieure.',
        'block',
      ],
      [
        'DocumentDB versions before 8.0.2 do not support retryable writes.',
        'DocumentDB 8.0.2 之前的版本不支持可重试写入。',
        'block',
      ],
      ['Use Node.js 24.', 'Utilisez Node.js version 24.', 'block'],
      ['Use Node.js 24.', 'Node.js のバージョン 24 を使用します。', 'block'],
      [
        'Requires Docker Compose 2.24.4 or later.',
        'Wymaga Docker Compose w wersji 2.24.4 lub nowszej.',
        'block',
      ],
      // Two independent phrasing moves in the same block reconcile before replacement checks
      [
        'Requires DocumentDB versions before 8.0.2 and Docker Compose 2.24.4.',
        '需要 DocumentDB 8.0.2 之前的版本和 Docker Compose 版本 2.24.4。',
        'block',
      ],
      [
        'Requires DocumentDB versions before 8.0.2 and Docker Compose 2.24.4.',
        '需要 DocumentDB 8.0.2 之前的版本和 Docker Compose（2.24.4）。',
        'block',
      ],
      [
        'Compatible Sonnet and Opus IDs at version 4.6 or later.',
        'Kompatybilne identyfikatory Sonnet i Opus w wersji 4.6 lub nowszej.',
        'block',
      ],
      [
        'Compatible Sonnet and Opus IDs at version 4.6 or later.',
        '4.6 veya sonraki sürümlerdeki uyumlu Sonnet ve Opus kimlikleri.',
        'block',
      ],
      [
        'Compatible Sonnet and Opus IDs at version 4.6 or later.',
        'Kompatibel mit Sonnet 4.6 und Opus 4.6 oder neuer.',
        'block',
      ],
      [
        'Compatible with Sonnet 4.6 and Opus 4.6 or later.',
        'Kompatible Sonnet- und Opus-IDs ab Version 4.6 oder neuer.',
        'block',
      ],
      ['Use Sonnet 4.6 and Opus 4.6.', 'Use Sonnet and Opus version 4.6.', 'block'],
      [
        'Use Claude Sonnet 4.6 and Claude Opus 4.6.',
        'Use Claude Sonnet and Claude Opus version 4.6.',
        'block',
      ],
      ['Use Sonnet and Opus version 4.6.', 'Use Sonnet 4.6 and Opus 4.6.', 'block'],
      ['Use Node.js and Python version 3.12.', 'Verwende Node.js und Python 3.12.', 'block'],
      [
        'Requires v0.9.0-rc and Python 3.14.0-beta.',
        'Erfordert v0.9.0-rc und Python 3.14.0-beta.',
        'block',
      ],
      [
        'Back up MongoDB (4.4 or later required).',
        'Haz una copia de seguridad de MongoDB (versión 4.4 o posterior requerida).',
        'block',
      ],
      // Pre-product version phrasing (CJK, Turkish, and European word orders)
      ['Use Node.js 24.', '使用 24 版本的 Node.js。', 'block'],
      ['Use Node.js 20 and 22.', '使用 20 和 22 版本的 Node.js。', 'block'],
      ['Supports Node.js 20, 22, and 24.', '支持 20、22 和 24 版本的 Node.js。', 'block'],
      ['Use Node.js 20 and 22.', 'Verwende die Versionen 20 und 22 von Node.js.', 'block'],
      ['Use Node.js 20 and 22.', 'Utilisez les versions 20 et 22 de Node.js.', 'block'],
      ['Use Node.js 24.', 'Verwende Version 24 von Node.js.', 'block'],
      ['Use Node.js 24.', 'Utilisez la version 24 de Node.js.', 'block'],
      ['Use MongoDB 5.0.', '5.0 버전의 MongoDB를 사용합니다.', 'block'],
      ['Use MongoDB 5.0 or later.', '使用 5.0 及以上版本的 MongoDB。', 'block'],
      // Inline Markdown links and emphasis around product names
      [
        'Users need [Node.js](https://nodejs.org) 22.21+.',
        'Benutzer benötigen [Node.js](https://nodejs.org) 22.21+.',
        'block',
      ],
      // Comma-separated integer lists expanded or kept compact without eating clause numbers
      [
        'Supports Node.js 20, 22, and 24.',
        'Unterstützt Node.js 20, Node.js 22 und Node.js 24.',
        'block',
      ],
      ['Supports Node.js 20, 22, and 24.', '支持 Node.js 20，22 和 24。', 'block'],
      ['Supports Node.js 20, 22, 24.', '支持 Node.js 20，22，24。', 'block'],
      ['Use Gemini 3.6/3.7/3.8 Flash.', 'Gemini 3.6・3.7・3.8 Flash を使用します。', 'block'],
      ['Supports Node.js 20, 22, 24.', 'Unterstützt Node.js 20, Node.js 22, Node.js 24.', 'block'],
      [
        'In MongoDB 8.0, 2 replicas handle failover.',
        'In MongoDB 8.0 übernehmen zwei Replikate das Failover.',
        'block',
      ],
      // Coordinated counts after a versioned product must not be treated as a second version
      ['Use GPT-5 and 2 other models.', 'Verwende GPT-5 und zwei weitere Modelle.', 'block'],
      ['Use GPT-5 and 10 other models.', 'Verwende GPT-5 und 10 weitere Modelle.', 'block'],
      // Decimal measurements after a product version are quantities, not versions
      [
        'Use GPT-5 and 2.5 hours of compute.',
        'Use GPT-5 and two and a half hours of compute.',
        'block',
      ],
      [
        'Use GPT-5 and 2.5 hours of compute.',
        'Verwende GPT-5 und 2,5 Stunden Rechenzeit.',
        'block',
      ],
      ['Use GPT-5 and 2,000 tokens.', 'Verwende GPT-5 und 2.000 Token.', 'block'],
      ['GPT-5 tokens are cheaper.', 'Les jetons de GPT-5 coûtent moins cher.', 'block'],
      ['Sonnet 5 tokens are cheaper.', 'Les jetons de Sonnet 5 coûtent moins cher.', 'block'],
      ['Use `Node.js` 24.', 'Verwende `Node.js` 24.', 'block'],
      [
        'MongoDB 1.5 GB storage quota applies.',
        'Es gilt ein Speicherlimit von 1,5 GB für MongoDB.',
        'block',
      ],
      [
        'Supports Node.js 20 and 22 for local builds.',
        'Unterstützt Node.js 20 und Node.js 22 für lokale Builds.',
        'block',
      ],
      ['Supports Node.js 20 and 22 releases.', 'Unterstützt Node.js 20 und 22.', 'block'],
      ['Use Opus 4.6 or 4.7.', '使用 Opus 4.6 或者 4.7。', 'block'],
      ['Use Opus 4.6 and 4.7.', '使用 Opus 4.6 以及 4.7。', 'block'],
      ['Use Claude 3.5 Haiku.', 'Verwende Claude Haiku 3.5.', 'block'],
      [
        'Use Claude 3.5 and 3.7 Sonnet.',
        'Verwende Claude Sonnet 3.5 und Claude Sonnet 3.7.',
        'block',
      ],
      [
        'This includes direct DeepSeek and Mistral connections in v0.9.0.',
        'Dotyczy to także bezpośrednich połączeń z DeepSeek i Mistral w wersji v0.9.0.',
        'block',
      ],
      // European thousands-grouped millions are not bare 3-part semver tags
      [
        'Context window is 1,048,576 tokens and max limit is 16,777,216 bytes.',
        'Das Kontextfenster beträgt 1.048.576 Token und das Limit ist 16.777.216 Bytes.',
        'block',
      ],
      // Soft line breaks between products, versions, and connectors in prose
      ['Use Node.js 24.', 'Use Node.js\n24.', 'block'],
      [
        'Use Node.js 24. Otherwise install nvm.',
        'Use Node.js\n24. Otherwise install nvm.',
        'block',
      ],
      [
        '> Install the runtime and\n> use Node.js 24.',
        '> Installiere die Laufzeit und verwende Node.js\n> 24.',
        'block',
      ],
      [
        'Users need [Node.js](https://nodejs.org) 22.21+.',
        'Users need [Node.js](https://nodejs.org)\n22.21+.',
        'block',
      ],
      // Separate list items and headings must not merge across newlines
      [
        '1. Install Claude\n2. Configure API key',
        '1. Installiere Claude\n2. API-Schlüssel einrichten',
        'block',
      ],
      [
        '- Install Claude\n- 5 minutes setup',
        '- Installiere Claude\n- 5 Minuten Einrichtung',
        'block',
      ],
      // Korean copula `-일`, Polish `można`, Japanese compounds, and English `tag`/`go`
      [
        'If the model is GPT-5, enable this setting.',
        '모델이 GPT-5일 경우 이 설정을 활성화하세요.',
        'block',
      ],
      [
        'When using Sonnet 5, keep streaming enabled.',
        'Sonnet 5일 때는 스트리밍을 활성화하세요.',
        'block',
      ],
      [
        'With Gemini 4 you can adjust the token limit.',
        'W Gemini 4 można ustawić limit tokenów.',
        'block',
      ],
      [
        'GPT-5 Japanese documentation is available.',
        'GPT-5日本語ドキュメントが利用可能です。',
        'block',
      ],
      [
        'Retained receipts whose 90-day MongoDB TTL has elapsed.',
        'MongoDB 90일 TTL이 지난 영수증이 보관됩니다.',
        'block',
      ],
      // Inline title
      ['Claude Sonnet 5 guide', 'Claude Sonnet 5 指南', 'inline'],
    ]

    for (const [src, out, kind] of goodCases) {
      expect(validatePreservedText(src, out, kind), `${src} -> ${out}`).toEqual({ ok: true })
    }

    // Direct extraction checks so symmetric false positives cannot cancel out
    expect(collectProductVersions('> Use Node.js\n> 24.')).toEqual(['node:24'])
    expect(collectProductVersions('1. Install Claude\n2. Configure API key')).toEqual([])
    expect(collectProductVersions('### Claude\n1. First step')).toEqual([])
    expect(collectProductVersions('* Install Claude\n* 5 minutes setup')).toEqual([])
    expect(collectProductVersions('MongoDB 90일 동안')).toEqual([])
    expect(collectProductVersions('모델이 GPT-5일 경우')).toEqual(['gpt:5'])
    expect(collectProductVersions('Use GPT-5 go to settings.')).toEqual(['gpt:5'])
    expect(collectProductVersions('Requires v0.9.0-rc and Python 3.14.0-beta.')).toEqual([
      'python:3.14.0-beta',
      'v:0.9.0-rc',
    ])
    expect(collectProductVersions('Use GPT-5 and 2 other models.')).toEqual(['gpt:5'])
    expect(collectProductVersions('Use GPT-5 and 2-3 other models.')).toEqual(['gpt:5'])
    expect(collectProductVersions('GPT-5 및 2가지 방법')).toEqual(['gpt:5'])
    expect(collectProductVersions('Claude 3.5 Haiku and Claude 3.7 Sonnet')).toEqual([
      'haiku:3.5',
      'sonnet:3.7',
    ])
    expect(collectProductVersions('Use GPT-5 and 2.5 hours of compute.')).toEqual(['gpt:5'])
    expect(collectProductVersions('Verwende GPT-5 und 2,5 Stunden Rechenzeit.')).toEqual(['gpt:5'])
    expect(collectProductVersions('Use GPT-5 and 2,000 tokens.')).toEqual(['gpt:5'])
    expect(collectProductVersions('GPT-5 tokens are cheaper.')).toEqual(['gpt:5'])
    expect(collectProductVersions('Use `Node.js` 24.')).toEqual(['node:24'])
    expect(collectProductVersions('使用 20 和 22 版本的 Node.js。')).toEqual(['node:20', 'node:22'])
  })

  it('ignores heading anchors in whole-file validation while catching version changes in body, headings, and frontmatter', () => {
    const src = [
      '---',
      'title: Using Claude Sonnet 5',
      'description: Setup for GPT-5.6 and v0.9.0',
      '---',
      '',
      '### Tools on GPT-6 and GPT-5.6',
      '',
      'Claude Sonnet 5 is available through direct Anthropic.',
      '',
      '## GPT-5.6',
      '',
      'Older builds before v0.8.9 ignore this setting.',
      '',
    ].join('\n')

    const good = [
      '---',
      'title: Claude Sonnet 5 使用指南',
      'description: GPT‑5.6 和 v0.9.0 设置',
      '---',
      '',
      '### Tools on GPT-6 和 GPT-5.6 [#tools-on-gpt-6-and-gpt-56]',
      '',
      'Claude Sonnet 5可通过直接 Anthropic 访问。',
      '',
      '## GPT-5.6',
      '',
      'v0.8.9之前的旧版本会忽略此设置。',
      '',
    ].join('\n')

    expect(validateTranslation(src, good)).toEqual({ ok: true })

    // Corrupted body version
    expect(
      validateTranslation(src, good.replace('Claude Sonnet 5可通过', 'Claude Sonnet 3.5可通过')).ok,
    ).toBe(false)

    // Corrupted frontmatter title
    expect(
      validateTranslation(src, good.replace('title: Claude Sonnet 5', 'title: Claude Sonnet 3.5'))
        .ok,
    ).toBe(false)

    // Corrupted verbatim identifier heading
    expect(validateTranslation(src, good.replace('## GPT-5.6', '## GPT-3.5')).ok).toBe(false)

    // A repeated version in another paragraph must not mask a swap in paragraph 1
    const multiSrc = [
      '---',
      'title: Models',
      '---',
      '',
      'Claude Sonnet 5 is fast.',
      '',
      'Legacy Claude Sonnet 3.5 is retired.',
      '',
    ].join('\n')
    const multiBad = [
      '---',
      'title: Modelle',
      '---',
      '',
      'Claude Sonnet 3.5 ist schnell.',
      '',
      'Das ältere Claude Sonnet 3.5 ist veraltet.',
      '',
    ].join('\n')
    expect(validateTranslation(multiSrc, multiBad).ok).toBe(false)
  })
})
