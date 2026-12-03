#!/bin/sh
# claude-kit focus: brings the Claude desktop app to the front, on the session that needs you.
# Claude Code runs it as a hook when a turn ends, when a tool needs approval, on a notification, and
# before a question or plan approval. The hook's JSON on stdin names the session (session_id, the CLI
# id); the desktop app keeps the matching local_… id in claude-code-sessions/*/*/local_*.json as
# cliSessionId, and claude://code/continue?session=local_… opens that session.
# If Claude is already the front app, nothing happens: no jumping away from the session you type in.
input=$(cat)
[ "$(uname)" = Darwin ] || exit 0
# claude-kit use is switching the app's account: don't start it again in between (lib/app.mjs).
lock="${CLAUDE_KIT_HOME:-$HOME/.config/claude-kit}/app-switching"
[ -n "$(find "$lock" -mmin -5 2>/dev/null)" ] && exit 0
lsappinfo info -only bundleid "$(lsappinfo front)" 2>/dev/null | grep -q '"com.anthropic.claudefordesktop"' && exit 0

id=$(printf '%s' "$input" | sed -n 's/.*"session_id" *: *"\([A-Za-z0-9-]*\)".*/\1/p' | head -n 1)
dir="$HOME/Library/Application Support/Claude/claude-code-sessions"
if [ -n "$id" ] && [ -d "$dir" ]; then
  file=$(grep -lE "\"cliSessionId\" *: *\"$id\"" "$dir"/*/*/local_*.json 2>/dev/null | head -n 1)
  local_id=$(basename "${file:-}" .json)
  case "$local_id" in
    local_*) open "claude://code/continue?session=$local_id&source=claude_kit" 2>/dev/null && exit 0 ;;
  esac
fi
# A terminal session or one the app doesn't know: just the app.
open -a Claude 2>/dev/null || osascript -e 'tell application "Claude" to activate' >/dev/null 2>&1
exit 0
