#!/usr/bin/env bash
# Points this checkout's git hooks at .githooks/ (private-scan before every commit and push). The hooks
# there still run the repo's own .git/hooks and a global core.hooksPath after their check, so nothing
# that was set up before is lost. `pnpm install` (prepare) and scripts/install.sh run this; safe to rerun.
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
git -C "$ROOT" rev-parse --git-dir >/dev/null 2>&1 || exit 0
[ -d "$ROOT/.githooks" ] || exit 0
current="$(git -C "$ROOT" config --local --get core.hooksPath 2>/dev/null || true)"
if [ -n "$current" ] && [ "$current" != .githooks ]; then
  echo "git hooks: core.hooksPath is $current here; private-scan's hooks are not set (run .githooks/* from there)." >&2
  exit 0
fi
git -C "$ROOT" config --local core.hooksPath .githooks 2>/dev/null || true
exit 0
