#!/usr/bin/env bash
set -uo pipefail

cd "$(dirname "$0")/.." || exit 1

group=${1:-all}
if (($# > 1)) || [[ ! "$group" =~ ^(all|test|package)$ ]]; then
  echo "Usage: scripts/check.sh [test|package]. Run it without an argument before a pull request; ci runs one group per job." >&2
  exit 2
fi

failed=()
trap 'exit 130' INT

check() {
  local name=$1 started=$SECONDS result=passed
  shift
  printf '\n==> %s: %s\n' "$name" "$*"
  if ! "$@"; then
    result=FAILED
    failed+=("$name: $*")
  fi
  printf '==> %s %s in %ss\n' "$name" "$result" "$((SECONDS - started))"
}

workspace_versions_agree() {
  local before
  before=$(git diff) || return 1
  node scripts/sync-workspace-versions.mjs || return 1
  if [[ "$(git diff)" != "$before" ]]; then
    echo "scripts/sync-workspace-versions.mjs changed the files below; commit them:" >&2
    git diff --stat >&2
    return 1
  fi
}

check "Install" npm ci
if [[ "$group" != package ]]; then
  check "No comments" scripts/check-comments.sh
  check "Typecheck" npm run typecheck
  check "Tests" npm test
fi
if [[ "$group" != test ]]; then
  check "Workspace versions" workspace_versions_agree
  check "Workflow tokens" scripts/check-workflows.sh
  check "Npm contents" npm run pack:check
fi

echo
if ((${#failed[@]})); then
  echo "Failed on Node $(node --version):" >&2
  printf '  %s\n' "${failed[@]}" >&2
  exit 1
fi
if [[ "$group" != all ]]; then
  echo "Every $group check passed on Node $(node --version)."
  exit 0
fi
echo "Every check passed on Node $(node --version). Ready for a pull request."
echo "Only ci covers the pull request title and the other Node version of 22 and 24."
echo "Nothing here calls a model: npm run test:e2e and npm run test:live need an endpoint."
