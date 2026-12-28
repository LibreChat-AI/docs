# Hosted docs search (Meilisearch pilot)

English docs search can query a hosted Meilisearch index with hybrid (keyword plus
semantic) ranking. It is off unless the site is built with both
`NEXT_PUBLIC_DOCS_SEARCH_API` and `NEXT_PUBLIC_DOCS_SEARCH_KEY`; see
`lib/docs-search-api.ts`. Other locales, and any failed or slow (over 800 ms) request,
use the static Orama search.

The index is built here, on a machine with spare CPU, and shipped to the search
server as a snapshot. The server never computes document embeddings; it only embeds
the short query text at search time.

## Files

- `lib/docs-search-index.json`: index uid, Meilisearch version, index settings
  (searchable attributes, `distinctAttribute`, stop words, the `bge` embedder) and the
  search parameters the site sends (`hybrid.semanticRatio`). When the top hit after ranking
  shares no word with the query, `lib/docs-search-api.ts` sends one more request with
  `semanticRatio` 0 and uses that order (typo tolerance), inside the same 800 ms timeout.
- `lib/search-records.ts`: one record per docs section, built from the same structured
  data as the static index, including `<OptionTable>` rows.
- `export-records.ts`: writes `out/records.json` from `content/docs` (English only).
- `build-snapshot.ts`: builds `out/docs.snapshot` and `out/manifest.json`.

## Build a snapshot

```bash
pnpm search:records
MEILI_MAX_INDEXING_MEMORY=1Gb MEILI_MAX_INDEXING_THREADS=2 \
  systemd-run --user --scope -p MemoryMax=2G -p CPUQuota=200% \
  pnpm search:snapshot
```

`systemd-run` is optional; it keeps the embedding run from starving the rest of the
machine. With those caps, about 2,500 sections embed with `BAAI/bge-small-en-v1.5` in
under 4 minutes, peak memory stays near 450 MB, and the snapshot is about 10 MB.

The script downloads the pinned Meilisearch release into `out/bin/` (or uses
`MEILI_BIN`), refuses any other version, starts it on `127.0.0.1:7711` (`MEILI_PORT`)
with a throwaway database and a random master key, creates the index, uploads the
records, waits for indexing and embedding, runs one hybrid query as a smoke test,
writes the snapshot, and stops the process. The model is downloaded from Hugging Face
on first use. `out/` is gitignored.

Environment:

| Variable                     | Default                       | Purpose                                  |
| ---------------------------- | ----------------------------- | ---------------------------------------- |
| `MEILI_MAX_INDEXING_MEMORY`  | Meilisearch default           | Cap indexing RAM, e.g. `1Gb`             |
| `MEILI_MAX_INDEXING_THREADS` | Meilisearch default           | Cap indexing threads, e.g. `2`           |
| `MEILI_BIN`                  | download to `out/bin/`        | Use an existing binary (must be the pin) |
| `MEILI_PORT`                 | `7711`                        | Local port                               |
| `SNAPSHOT_OUT`               | `scripts/meilisearch/out`     | Output folder                            |
| `RECORDS`                    | `<SNAPSHOT_OUT>/records.json` | Records file                             |

## Compare ranking locally

Build the snapshot above. From the repository root, start an isolated development
instance with an empty database directory and bind it only to loopback.

```bash
scripts/meilisearch/out/bin/meilisearch-v1.59.0 --no-analytics \
  --http-addr 127.0.0.1:7719 --db-path scripts/meilisearch/out/eval.ms \
  --import-snapshot scripts/meilisearch/out/docs.snapshot
```

In a second terminal, run `pnpm tsx scripts/search-eval.ts --local tune 7719`.
Use the 44 tuning cases to choose the change. Freeze it before comparing
`pnpm tsx scripts/search-eval.ts --local judge 7719` on both revisions with
the same index. The two sets contain different public docs queries and equal
counts per group. The judge reports counts at ranks one and three, mean
reciprocal rank of the first accepted page (zero if missing), and median
client time including any keyword retry. Stop the local instance afterward.

The browser keeps hybrid results for full questions and boosts matching titles,
headings and guides. For environment variable names it prefers a Configuration
page already in the first three. If the top result still shares no meaningful word with the query, the
client retries with keyword search. Each request still shares the same 800 ms deadline.

## Load it on the search server

Run the same version as `meilisearchVersion` in `lib/docs-search-index.json`
(`getmeili/meilisearch:v1.59.0`); snapshots only load on the version that wrote them.
Copy `docs.snapshot` to the data volume and start Meilisearch with
`--import-snapshot /meili_data/docs.snapshot` on an empty database (or delete
`data.ms` first). Then create the search-only key with a fixed `uid`, so the key value
stays the same after every reload with the same master key:

```bash
curl -X POST "$MEILI_URL/keys" -H "Authorization: Bearer $MEILI_MASTER_KEY" \
  -H 'Content-Type: application/json' \
  --data '{"uid":"<fixed uuid>","name":"docs-search","actions":["search"],"indexes":["docs"],"expiresAt":null}'
```

Only that search key goes into `NEXT_PUBLIC_DOCS_SEARCH_KEY`; the master key never
leaves the server.

## Result excerpts

The nightly snapshot must include `content` and `description` in
`displayedAttributes`. These fields contain public English docs text and page
descriptions from the same files as the static search index. The search-only
key can retrieve those fields in full. The dialog requests only cropped text in
`_formatted` and renders highlights as text. Until the snapshot is replaced,
the same request returns the original page and heading links without excerpts.
