#!/bin/sh
# Runs the hook "$1" that core.hooksPath now hides: the global one (git config --global core.hooksPath),
# then the repo's own .git/hooks/<name>. Remaining arguments and stdin go to it.
hook="$1"; shift
here="$(cd "$(dirname "$0")" && pwd)"
global="$(git config --global --get core.hooksPath 2>/dev/null)"
# shellcheck disable=SC2088 # a literal "~/" in the config value
case "$global" in "~/"*) global="$HOME/${global#\~/}" ;; esac
local_dir="$(git rev-parse --git-common-dir 2>/dev/null)/hooks"
stdin_copy=""
if [ "$hook" = pre-push ]; then stdin_copy="$(cat)"; fi
for dir in "$global" "$local_dir"; do
  [ -n "$dir" ] || continue
  f="$dir/$hook"
  [ -x "$f" ] || continue
  [ "$(cd "$dir" 2>/dev/null && pwd)" = "$here" ] && continue
  if [ "$hook" = pre-push ]; then printf '%s\n' "$stdin_copy" | "$f" "$@" || exit 1
  else "$f" "$@" || exit 1; fi
done
exit 0
