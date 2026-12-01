#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
hooks="$(git rev-parse --path-format=absolute --git-common-dir)/hooks"
hook="$hooks/pre-commit"
if [[ -L "$hook" ]]; then
  echo "$hook is a symlink; remove it before installing" >&2
  exit 1
fi
mkdir -p "$hooks"
shebang='#!/usr/bin/env bash'
{
  printf '%s\n' "$shebang"
  cat <<'HOOK'
exec "$(git rev-parse --show-toplevel)/scripts/check-comments.sh" --staged
HOOK
} > "$hook.tmp"
chmod +x "$hook.tmp"
mv "$hook.tmp" "$hook"
echo "Installed the no-comments pre-commit hook at $hook"
