/**
 * Script-side constants for the docs translation pipeline.
 * NOTE: this module uses build-time env and must not be imported by app/ components.
 */
export const DEFAULT_LOCALE = 'en'
export const TARGET_LOCALES = [
  'zh',
  'es',
  'fr',
  'de',
  'ja',
  'pt-BR',
  'it',
  'nl',
  'pl',
  'vi',
  'ko',
  'id',
  'tr',
] as const

/** Front matter values that hold prose. Every other key is copied unchanged. */
export const TRANSLATED_FRONTMATTER_KEYS = ['title', 'seoTitle', 'description'] as const

/**
 * Bump to intentionally invalidate the whole translation memory (e.g. after a
 * prompt or model change). It is mixed into every block hash. Bumped to 2 with
 * the switch to gemini-3.1-flash-lite so cached gpt-nano output is re-translated.
 */
export const PROMPT_VERSION = '2'

/**
 * Bump when the preservation validator changes. Blocks the model could never get
 * past validation are recorded as "give up, keep English" markers namespaced by
 * this version, so relaxing or tightening `validate.ts` retries exactly those
 * blocks without invalidating the (far larger) set of good translations that a
 * PROMPT_VERSION bump would discard.
 */
export const VALIDATOR_VERSION = '4'

/**
 * Model id used for translation. Validate CJK quality before changing the default.
 * `||` (not `??`) so an empty string — which CI sets when the optional
 * OPENROUTER_TRANSLATE_MODEL repo variable is unset — falls back to the default
 * instead of becoming an invalid empty model id.
 */
export const TRANSLATE_MODEL =
  process.env.OPENROUTER_TRANSLATE_MODEL || 'anthropic/claude-haiku-5.5'

/** Terms that must never be translated and must stay spelled exactly as written. */
export const GLOSSARY = [
  'LibreChat',
  'librechat.yaml',
  '.env',
  'Docker',
  'MCP',
  'OpenAI',
  'Anthropic',
  'Azure',
  'Bedrock',
  'OpenRouter',
  'endpoint',
  'Model Specs',
]

/**
 * Product, model, and runtime families whose version numbers must stay exact
 * across translations. Each entry maps a canonical family key to one or more
 * spellings; add a new entry or alias here to cover another family.
 * Standalone `vX.Y(.Z)` release tags (such as `v0.9.0` or `v0.9.0-rc1`) are
 * checked alongside these families.
 */
export const VERSIONED_PRODUCT_FAMILIES: ReadonlyArray<{
  readonly family: string
  readonly names: readonly string[]
  readonly parentFamily?: string
}> = [
  // AI model families
  { family: 'claude', names: ['Claude'] },
  { family: 'sonnet', names: ['Sonnet'], parentFamily: 'claude' },
  { family: 'opus', names: ['Opus'], parentFamily: 'claude' },
  { family: 'haiku', names: ['Haiku'], parentFamily: 'claude' },
  { family: 'fable', names: ['Fable'], parentFamily: 'claude' },
  { family: 'mythos', names: ['Mythos'], parentFamily: 'claude' },
  { family: 'gpt', names: ['GPT'] },
  { family: 'chatgpt', names: ['ChatGPT'] },
  { family: 'dall-e', names: ['DALL-E', 'DALL·E'] },
  { family: 'gemini', names: ['Gemini'] },
  { family: 'gemma', names: ['Gemma'] },
  { family: 'imagen', names: ['Imagen'] },
  { family: 'veo', names: ['Veo'] },
  { family: 'llama', names: ['Llama'] },
  { family: 'grok', names: ['Grok'] },
  { family: 'deepseek', names: ['DeepSeek'] },
  { family: 'qwen', names: ['Qwen'] },
  { family: 'mistral', names: ['Mistral'] },
  { family: 'mixtral', names: ['Mixtral'] },
  { family: 'codestral', names: ['Codestral'] },
  { family: 'pixtral', names: ['Pixtral'] },
  { family: 'whisper', names: ['Whisper'] },
  { family: 'nova', names: ['Nova'] },
  { family: 'kimi', names: ['Kimi'] },
  { family: 'glm', names: ['GLM'] },
  { family: 'minimax', names: ['MiniMax'] },
  { family: 'phi', names: ['Phi'] },
  // Runtimes, databases, and tooling documented with versions
  { family: 'node', names: ['Node.js', 'Node'] },
  { family: 'mongodb', names: ['MongoDB'] },
  { family: 'documentdb', names: ['DocumentDB'] },
  { family: 'postgresql', names: ['PostgreSQL', 'Postgres'] },
  { family: 'redis', names: ['Redis'] },
  { family: 'python', names: ['Python'] },
  { family: 'docker-compose', names: ['Docker Compose'] },
  { family: 'kubernetes', names: ['Kubernetes'] },
  { family: 'ubuntu', names: ['Ubuntu'] },
  { family: 'zod', names: ['Zod'] },
]
