#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

code_fetch='actions/checkout|uses:[[:space:]]*\./|git[[:space:]]+(fetch|checkout|clone|switch)|gh[[:space:]]+(pr|repo)[[:space:]]+(checkout|clone)'
found=""
while IFS= read -r workflow; do
  hits=$(grep -n -E "$code_fetch" "$workflow" || true)
  [[ -z "$hits" ]] || found+="$workflow: $hits"$'\n'
done < <(grep -l -E '^[[:space:]]*pull_request_target:' .github/workflows/*.yml 2>/dev/null || true)

if [[ -n "$found" ]]; then
  printf 'A pull_request_target workflow gets a write token, so it must not check out or run pull request code:\n%s' "$found" >&2
  exit 1
fi
echo "No pull_request_target workflow checks out code."
