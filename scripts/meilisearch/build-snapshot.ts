/**
 * Build a Meilisearch snapshot of the docs index on a machine other than the
 * search VPS (embedding is the expensive part and must not run there).
 *
 * Usage (see scripts/meilisearch/README.md):
 *   pnpm search:records
 *   pnpm search:snapshot
 *
 * Steps: start the pinned Meilisearch on 127.0.0.1 with a throwaway database,
 * create the index with lib/docs-search-index.json, upload the section records,
 * wait for indexing and embedding, run one hybrid query as a smoke test, then
 * write `docs.snapshot` plus `manifest.json` to the output folder and stop.
 *
 * Environment:
 *   MEILI_BIN                   use this binary instead of downloading the pinned release
 *   MEILI_PORT                  local port (default 7711)
 *   MEILI_MAX_INDEXING_MEMORY   passed through to Meilisearch (e.g. 1Gb)
 *   MEILI_MAX_INDEXING_THREADS  passed through to Meilisearch (e.g. 2)
 *   SNAPSHOT_OUT                output folder (default scripts/meilisearch/out)
 *   RECORDS                     records file (default <SNAPSHOT_OUT>/records.json)
 */
import { spawn, execFileSync, type ChildProcess } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { chmod, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import config from '../../lib/docs-search-index.json'

const VERSION = config.meilisearchVersion
const OUT = process.env.SNAPSHOT_OUT ?? join(process.cwd(), 'scripts', 'meilisearch', 'out')
const RECORDS = process.env.RECORDS ?? join(OUT, 'records.json')
const PORT = Number(process.env.MEILI_PORT ?? 7711)
const HOST = `http://127.0.0.1:${PORT}`
const MASTER_KEY = randomBytes(24).toString('hex')
const WORK = join(OUT, 'work')

const log = (message: string) => console.log(`[snapshot] ${message}`)

function releaseAsset(): string {
  const arch = process.arch === 'arm64' ? 'aarch64' : 'amd64'
  if (process.platform === 'linux') return `meilisearch-linux-${arch}`
  if (process.platform === 'darwin')
    return `meilisearch-macos-${process.arch === 'arm64' ? 'apple-silicon' : 'amd64'}`
  throw new Error(`no prebuilt Meilisearch for ${process.platform}; set MEILI_BIN`)
}

async function resolveBinary(): Promise<string> {
  const bin = process.env.MEILI_BIN ?? join(OUT, 'bin', `meilisearch-v${VERSION}`)
  if (!existsSync(bin)) {
    const url = `https://github.com/meilisearch/meilisearch/releases/download/v${VERSION}/${releaseAsset()}`
    log(`downloading ${url}`)
    const res = await fetch(url)
    if (!res.ok || !res.body) throw new Error(`download failed: ${res.status}`)
    await mkdir(join(OUT, 'bin'), { recursive: true })
    await pipeline(Readable.fromWeb(res.body as never), createWriteStream(`${bin}.part`))
    await rename(`${bin}.part`, bin)
    await chmod(bin, 0o755)
  }
  const version = execFileSync(bin, ['--version'], { encoding: 'utf8' }).trim()
  if (version !== `meilisearch ${VERSION}`) {
    throw new Error(
      `${bin} is "${version}", expected meilisearch ${VERSION}: snapshots only load on the same version`,
    )
  }
  return bin
}

async function api<T = Record<string, unknown>>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(HOST + path, {
    method,
    headers: { Authorization: `Bearer ${MASTER_KEY}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text}`)
  return (text ? JSON.parse(text) : {}) as T
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitTask(task: { taskUid: number }, label: string) {
  const started = Date.now()
  let lastLog = 0
  for (;;) {
    const t = await api<{ status: string; error?: unknown; duration?: string }>(
      'GET',
      `/tasks/${task.taskUid}`,
    )
    if (t.status === 'succeeded') {
      log(`${label}: done in ${t.duration}`)
      return t
    }
    if (t.status === 'failed' || t.status === 'canceled') {
      throw new Error(`${label} ${t.status}: ${JSON.stringify(t.error)}`)
    }
    if (Date.now() - lastLog > 30_000) {
      log(`${label}: ${t.status} (${Math.round((Date.now() - started) / 1000)}s)`)
      lastLog = Date.now()
    }
    await sleep(500)
  }
}

async function waitHealthy(child: ChildProcess) {
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw new Error(`meilisearch exited with ${child.exitCode}`)
    try {
      const res = await fetch(`${HOST}/health`)
      if (res.ok) return
    } catch {
      // not listening yet
    }
    await sleep(500)
  }
  throw new Error('meilisearch did not become healthy within 60s')
}

async function sha256(file: string): Promise<string> {
  const hash = createHash('sha256')
  await pipeline(createReadStream(file), hash)
  return hash.digest('hex')
}

async function main() {
  const t0 = Date.now()
  if (!existsSync(RECORDS))
    throw new Error(`${RECORDS} not found; run \`pnpm search:records\` first`)
  const records = JSON.parse(await readFile(RECORDS, 'utf8')) as unknown[]
  const bin = await resolveBinary()

  await rm(WORK, { recursive: true, force: true })
  await mkdir(join(WORK, 'tmp'), { recursive: true })
  const snapshotDir = join(WORK, 'snapshots')
  log(`starting meilisearch ${VERSION} on ${HOST}`)
  const child = spawn(
    bin,
    [
      '--db-path',
      join(WORK, 'data.ms'),
      '--dump-dir',
      join(WORK, 'dumps'),
      '--snapshot-dir',
      snapshotDir,
      '--http-addr',
      `127.0.0.1:${PORT}`,
      '--env',
      'production',
      '--no-analytics',
    ],
    {
      // Meilisearch stages the snapshot copy in TMPDIR; keep it inside the work folder.
      env: {
        MEILI_LOG_LEVEL: 'WARN',
        ...process.env,
        MEILI_MASTER_KEY: MASTER_KEY,
        TMPDIR: join(WORK, 'tmp'),
      },
      stdio: ['ignore', 'ignore', 'inherit'],
    },
  )
  const stop = () => {
    if (child.exitCode === null) child.kill('SIGTERM')
  }
  process.on('SIGINT', () => {
    stop()
    process.exit(130)
  })

  try {
    await waitHealthy(child)
    await waitTask(
      await api('POST', '/indexes', { uid: config.uid, primaryKey: config.primaryKey }),
      'create index',
    )
    await waitTask(
      await api('PATCH', `/indexes/${config.uid}/settings`, config.settings),
      'settings',
    )
    const tEmbed = Date.now()
    await waitTask(
      await api('POST', `/indexes/${config.uid}/documents`, records),
      `index + embed ${records.length} records`,
    )
    const embedSeconds = Math.round((Date.now() - tEmbed) / 1000)

    const stats = await api<{ numberOfDocuments: number; numberOfEmbeddedDocuments?: number }>(
      'GET',
      `/indexes/${config.uid}/stats`,
    )
    if (stats.numberOfDocuments !== records.length) {
      throw new Error(`indexed ${stats.numberOfDocuments} of ${records.length} records`)
    }
    if (
      stats.numberOfEmbeddedDocuments !== undefined &&
      stats.numberOfEmbeddedDocuments !== records.length
    ) {
      throw new Error(`embedded ${stats.numberOfEmbeddedDocuments} of ${records.length} records`)
    }
    const smoke = await api<{ hits: { page_id: string }[]; semanticHitCount?: number }>(
      'POST',
      `/indexes/${config.uid}/search`,
      { ...config.search, q: 'how do I keep users logged in longer' },
    )
    if (smoke.hits.length === 0) throw new Error('smoke query returned no hits')
    log(
      `smoke query: ${smoke.hits
        .slice(0, 3)
        .map((h) => h.page_id)
        .join(', ')} (semantic hits: ${smoke.semanticHitCount ?? 'n/a'})`,
    )

    await waitTask(await api('POST', '/snapshots'), 'snapshot')
    const produced = (await readdir(snapshotDir)).find((name) => name.endsWith('.snapshot'))
    if (!produced) throw new Error(`no .snapshot file in ${snapshotDir}`)
    const target = join(OUT, 'docs.snapshot')
    await rm(target, { force: true })
    await rename(join(snapshotDir, produced), target)

    const { size } = await stat(target)
    const manifest = {
      meilisearchVersion: VERSION,
      index: config.uid,
      records: records.length,
      embedder: config.settings.embedders,
      sha256: await sha256(target),
      bytes: size,
      embedSeconds,
      totalSeconds: Math.round((Date.now() - t0) / 1000),
      createdAt: new Date().toISOString(),
    }
    await writeFile(join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
    log(`wrote ${target} (${(size / 1024 / 1024).toFixed(1)} MiB) in ${manifest.totalSeconds}s`)
  } finally {
    stop()
    await new Promise((resolve) =>
      child.exitCode === null ? child.once('exit', resolve) : resolve(null),
    )
    await rm(WORK, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
