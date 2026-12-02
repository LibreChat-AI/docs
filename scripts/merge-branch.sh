#!/usr/bin/env bash
set -euo pipefail

# Merge a ref into HEAD while resolving both in-file hunk conflicts (-X) and
# tree-level conflicts (modify/delete, rename/delete, rename/rename,
# file/directory) in favor of the chosen side ("theirs" or "ours").
#
# Git's `-X theirs` / `-X ours` options only resolve content hunk conflicts;
# tree-level conflicts still leave unmerged index entries and exit 1.

if [ "$#" -ne 2 ]; then
  echo "usage: $0 <ours|theirs> <ref>" >&2
  exit 2
fi

side="$1"
ref="$2"

case "$side" in
  theirs) winner_ref="$ref" ;;
  ours) winner_ref="HEAD" ;;
  *)
    echo "invalid merge preference: $side (expected 'ours' or 'theirs')" >&2
    exit 2
    ;;
esac

if git merge -X "$side" --no-edit "$ref"; then
  exit 0
fi

if ! git rev-parse -q --verify MERGE_HEAD >/dev/null; then
  echo "git merge $ref failed outside a merge conflict" >&2
  exit 1
fi

mapfile -d '' -t unmerged < <(git diff --name-only --diff-filter=U -z)
if [ "${#unmerged[@]}" -eq 0 ]; then
  echo "git merge $ref left MERGE_HEAD with no unmerged paths" >&2
  exit 1
fi

to_checkout=()
for path in "${unmerged[@]}"; do
  if [ "$(git cat-file -t "${winner_ref}:${path}" 2>/dev/null || true)" = "blob" ]; then
    to_checkout+=("$path")
  else
    git rm -f --ignore-unmatch -- "$path"
    # merge-ort moves a file colliding with a directory to "<path>~<ref>".
    # If the original path is a blob on winner_ref and a directory currently
    # occupies that path, remove the obstructing directory and restore the blob.
    if [[ "$path" == *~* ]]; then
      orig="${path%~*}"
      if [ -d "$orig" ] && [ "$(git cat-file -t "${winner_ref}:${orig}" 2>/dev/null || true)" = "blob" ]; then
        git rm -rf --ignore-unmatch -- "$orig"
        rm -rf -- "$orig"
        to_checkout+=("$orig")
      fi
    fi
  fi
done

if [ "${#to_checkout[@]}" -gt 0 ]; then
  for path in "${to_checkout[@]}"; do
    if [ -d "$path" ]; then
      git rm -rf --ignore-unmatch -- "$path"
      rm -rf -- "$path"
    fi
  done
  git checkout "$winner_ref" -- "${to_checkout[@]}"
fi

if [ -n "$(git diff --name-only --diff-filter=U)" ]; then
  echo "unmerged paths remain after resolving conflicts with $ref" >&2
  git status --short >&2
  exit 1
fi

git commit --no-verify --no-edit
