import { describe, it, expect } from 'vitest'
import { validatePreservedText, validateTranslation } from './validate'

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
  it('rejects changed, added, or lost product and release versions', () => {
    const badCases: Array<[string, string, 'block' | 'inline']> = [
      [
        'Claude Sonnet 5 is available through direct Anthropic.',
        'Claude Sonnet 3.5 可通过直接使用 Anthropic 进行访问。',
        'block',
      ],
      [
        'Switch to `global` for models newer than Sonnet 4.6.',
        'Chuyển sang `global` cho các model mới hơn Sonnet 3.5.',
        'block',
      ],
      [
        'Use Claude Sonnet 5 for fast tasks.',
        'Verwende Claude Sonnet für schnelle Aufgaben.',
        'block',
      ],
      ['Requires v0.9.0 or later.', 'Erfordert v0.8.9 oder neuer.', 'block'],
      ['Claude Sonnet 5 setup', 'Einrichtung von Claude Sonnet 3.5', 'inline'],
    ]
    for (const [src, out, kind] of badCases) {
      const res = validatePreservedText(src, out, kind)
      expect(res.ok, `${src} -> ${out}`).toBe(false)
      expect(res.error).toMatch(/product version/i)
    }

    const pageSrc = '---\ntitle: Claude Sonnet 5\n---\n\nClaude Sonnet 5 is fast.\n'
    const pageBad = '---\ntitle: Claude Sonnet 3.5\n---\n\nClaude Sonnet 5 ist schnell.\n'
    expect(validateTranslation(pageSrc, pageBad).ok).toBe(false)
  })

  it('accepts reordered CJK, expanded lists, separator variants, Turkish suffixes, and code-only versions', () => {
    const goodCases: Array<[string, string, 'block' | 'inline']> = [
      [
        'Use Node.js 24 and Claude Sonnet 5.',
        'Claude Sonnet 5可通过 24 版本的 Node.js 使用。',
        'block',
      ],
      [
        'Use Opus 4.6 and 4.7 for long tasks.',
        'Verwende Opus 4.6 und Opus 4.7 für lange Aufgaben.',
        'block',
      ],
      ['GPT-5.6 refuses tools.', 'GPT\u20115.6 lehnt Tools ab.', 'block'],
      ['GPT-5.6 refuses tools.', 'GPT 5.6 lehnt Tools ab.', 'block'],
      ['Available after v0.9.0.', "v0.9.0'dan sonra kullanılabilir.", 'block'],
      ['MongoDB 16 MB limit.', 'MongoDB hat ein Limit von sechzehn MB.', 'block'],
      ['### GPT-5.6', '### GPT-5.6 [#gpt-56]', 'block'],
      [
        'Use `claude-sonnet-4-6` for reasoning.',
        'Verwende `claude-sonnet-4-6` zum Nachdenken.',
        'block',
      ],
    ]
    for (const [src, out, kind] of goodCases) {
      expect(validatePreservedText(src, out, kind), `${src} -> ${out}`).toEqual({ ok: true })
    }
  })
})
