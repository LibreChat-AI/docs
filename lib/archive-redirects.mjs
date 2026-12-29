import { readdirSync } from 'node:fs'

const RELEASE_PATTERN = /^v\d+\.\d+\.\d+$/

/** The snapshot directories in `content/docs-archive`, e.g. `v0.8.9`. */
export function readArchivedVersions(directory) {
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
}

/**
 * A release's candidate snapshots are deleted once the release itself is
 * archived, so links into them go to the same page of the release. A release
 * that still has a candidate snapshot gets no redirect: redirects run before
 * pages and would hide that snapshot.
 */
export function candidateRedirects(versions) {
  return versions
    .filter((id) => RELEASE_PATTERN.test(id))
    .filter((id) => !versions.some((other) => other.startsWith(`${id}-rc`)))
    .map((id) => [`/${id}-rc(\\d*)/docs/:path*`, `/${id}/docs/:path*`])
}
