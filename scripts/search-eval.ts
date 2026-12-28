/**
 * Search relevance check against a real exported index.
 *
 * Usage:
 *   pnpm tsx scripts/search-eval.ts https://www.librechat.ai/api/search/en
 *   pnpm tsx scripts/search-eval.ts .next/server/app/api/search/en.body
 *
 *   pnpm tsx scripts/search-eval.ts --local tune 7700
 *   pnpm tsx scripts/search-eval.ts --local judge 7700
 *
 * Local Meilisearch mode measures the hosted client with an unauthenticated
 * loopback snapshot. Tune reports individual ranks. Judge prints aggregates
 * only and should be run after deciding on the candidate.
 *
 * In static mode, each case lists the pages that must appear in the top 3 results (any one of
 * them passes). Exits 1 when a case fails, so it can gate ranking changes.
 */
import { readFile } from 'node:fs/promises'
import { create, load } from '@orama/orama'
import { unpackSearchIndex, type PackedSearchIndex } from '../lib/search-index'
import { searchDocsApi } from '../lib/docs-search-api'
import { searchRanked } from '../lib/search-ranking'

const TOP_N = 3

const CASES: { query: string; expect: string[] }[] = [
  { query: 'docker', expect: ['/docs/local/docker'] },
  { query: 'docker override', expect: ['/docs/configuration/docker_override'] },
  { query: 'ollama', expect: ['/docs/configuration/librechat_yaml/ai_endpoints/ollama'] },
  { query: 'mcp', expect: ['/docs/features/mcp'] },
  { query: 'rag api', expect: ['/docs/features/rag_api', '/docs/configuration/rag_api'] },
  { query: 'meilisearch', expect: ['/docs/configuration/meilisearch'] },
  { query: 'helm', expect: ['/docs/local/helm_chart'] },
  { query: 'nginx', expect: ['/docs/remote/nginx'] },
  { query: 'ldap', expect: ['/docs/configuration/authentication/ldap'] },
  { query: 'keycloak', expect: ['/docs/configuration/authentication/OAuth2-OIDC/keycloak'] },
  { query: 'azure openai', expect: ['/docs/configuration/librechat_yaml/ai_endpoints/azure'] },
  { query: 'bedrock', expect: ['/docs/configuration/pre_configured_ai/bedrock'] },
  { query: 'redis', expect: ['/docs/configuration/redis'] },
  { query: 'web search', expect: ['/docs/features/web_search'] },
  { query: 'memory', expect: ['/docs/features/memory'] },
  { query: 'agents', expect: ['/docs/features/agents'] },
  { query: 'code interpreter', expect: ['/docs/features/code_interpreter'] },
  { query: 'environment variables', expect: ['/docs/configuration/dotenv'] },
  { query: 'custom endpoints', expect: ['/docs/quick_start/custom_endpoints'] },
  { query: 'openrouter', expect: ['/docs/configuration/librechat_yaml/ai_endpoints/openrouter'] },
  {
    query: 'model specs',
    expect: ['/docs/configuration/librechat_yaml/object_structure/model_specs'],
  },
  { query: 'railway', expect: ['/docs/remote/railway'] },
  { query: 'mongodb atlas', expect: ['/docs/configuration/mongodb/mongodb_atlas'] },
  { query: 'artifacts', expect: ['/docs/features/artifacts'] },
  { query: 'ocr', expect: ['/docs/features/ocr'] },
]

async function readIndex(source: string): Promise<unknown> {
  if (/^https?:\/\//.test(source)) {
    const res = await fetch(source)
    if (!res.ok) throw new Error(`${source} returned ${res.status}`)
    return res.json()
  }
  return JSON.parse(await readFile(source, 'utf8'))
}

type QueryCase = { group: string; query: string; expect: string[] }

async function evaluateHosted(split: string, port = '7700') {
  if (!['tune', 'judge'].includes(split) || !/^\d{1,5}$/.test(port)) {
    throw new Error('usage: tsx scripts/search-eval.ts --local <tune|judge> [port]')
  }
  const cases: QueryCase[] = JSON.parse(
    await readFile(new URL(`./search-${split}.json`, import.meta.url), 'utf8'),
  )
  const config = { url: `http://127.0.0.1:${port}`, key: '' }
  const scores = new Map<string, { rank: number; ms: number }[]>()
  for (const { group, query, expect } of cases) {
    const start = performance.now()
    const results = await searchDocsApi(query, config, {
      fetchImpl: async (url, init) => {
        const response = await fetch(url, {
          ...init,
          redirect: 'error',
          headers: { 'Content-Type': 'application/json' },
        })
        if (!response.ok) throw new Error(`local search failed: ${response.status}`)
        return response
      },
    })
    const ms = performance.now() - start
    const pages = results.filter((r) => r.type === 'page').map((r) => r.url.split('#')[0])
    const rank = pages.findIndex((url) => expect.includes(url)) + 1
    if (split === 'tune') console.log(rank, query, pages.slice(0, 3).join(' '))
    for (const key of [group, 'all']) {
      const rows = scores.get(key) ?? []
      rows.push({ rank, ms })
      scores.set(key, rows)
    }
  }

  console.log('| Group | n | First | Top 3 | MRR | Median ms |')
  console.log('| --- | ---: | ---: | ---: | ---: | ---: |')
  for (const [group, rows] of scores) {
    const n = rows.length
    const times = rows.map((r) => r.ms).sort((a, b) => a - b)
    const median = (times[Math.floor((n - 1) / 2)] + times[Math.floor(n / 2)]) / 2
    const hits = (k: number) => rows.filter(({ rank }) => rank > 0 && rank <= k).length
    const mrr = rows.reduce((sum, { rank }) => sum + (rank ? 1 / rank : 0), 0) / n
    console.log(
      `| ${group} | ${n} | ${hits(1)} | ${hits(3)} | ${mrr.toFixed(3)} | ${median.toFixed(1)} |`,
    )
  }
}

async function main() {
  if (process.argv[2] === '--local') return evaluateHosted(process.argv[3], process.argv[4])
  const source = process.argv[2]
  if (!source) {
    console.error('usage: tsx scripts/search-eval.ts <index url or file>')
    process.exit(2)
  }

  const exported = (await readIndex(source)) as { data: { en: PackedSearchIndex } }
  const db = create({ schema: { _: 'string' }, language: 'english' })
  load(db, unpackSearchIndex(exported.data.en) as Parameters<typeof load>[1])

  let failed = 0
  for (const { query, expect } of CASES) {
    const pages = (await searchRanked(db, query))
      .filter((r) => r.type === 'page')
      .slice(0, TOP_N)
      .map((r) => r.url)
    const ok = pages.some((url) => expect.includes(url))
    if (!ok) failed++
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${query.padEnd(22)} ${pages.join('  ')}`)
  }

  console.log(`\n${CASES.length - failed}/${CASES.length} passed`)
  if (failed > 0) process.exit(1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
