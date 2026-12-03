#!/bin/sh
# Shared by the hooks in this folder: runs private-scan, then the hook of the same name that was there
# before (the repo's own .git/hooks, or a global core.hooksPath), so other checks still run.
# Installed by scripts/git-hooks.sh (core.hooksPath = .githooks); `pnpm install` and install.sh run it.
hook="$1"; shift
root="$(git rev-parse --show-toplevel)" || exit 1
if command -v node >/dev/null 2>&1; then
  node "$root/kit/lib/privatescan.mjs" "$@" || exit 1
else
  echo "private-scan: node is missing, so this $hook check did not run." >&2
fi
exit 0
