#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

scope=()
if [[ "${1:-}" == "--staged" ]]; then
  scope=(--cached)
fi

found=$(
  {
    git grep ${scope[@]+"${scope[@]}"} -n -E '(^|[[:space:]])(//|/\*)' -- '*.ts' '*.mjs' '*.js' '*.cjs'
    git grep ${scope[@]+"${scope[@]}"} -n -E '(^|[[:space:]])#' -- '*.sh' | grep -v -E '^[^:]+:1:#!'
    git grep ${scope[@]+"${scope[@]}"} -n -E '(^|[[:space:]])#' -- '*.yml' '*.yaml' | grep -v -E '@[0-9a-f]{40}[[:space:]]#[[:space:]]v[0-9][0-9.]*$'
  } || true
)

if [[ -n "$found" ]]; then
  printf 'Comments are not allowed in this repository; make the code say it instead:\n%s\n' "$found" >&2
  exit 1
fi
echo "No comments found."
