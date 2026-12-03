#!/usr/bin/env bash
# Moves this Mac from its own claude-kit clone to the kit inside this Taskdesk checkout (kit/). Safe to run again:
#
#   ./scripts/kit-adopt-mac.sh
#
# 1. ~/Source/claude-kit: the clone is moved to ~/.local/share/taskdesk/claude-kit-clone-<time> (nothing deleted;
#    local changes stay in it) and replaced by a link to this checkout's kit/, so every path that names it keeps
#    working (headersHelper entries in ~/.claude.json, hooks, skill links).
# 2. ~/.local/bin/claude-kit and ~/.local/bin/taskdesk point to kit/bin/claude-kit.
# 3. `claude-kit setup` with this Mac's saved choices: the sync job and the limit watcher (launchd) now run the kit
#    from this checkout. The kit no longer updates itself: git pull here, then ./scripts/install.sh.
# Keys (Keychain), accounts, connectors, server mode and memory sync stay as they are (~/.config/claude-kit).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
KIT="$ROOT/kit"
ok() { printf '  \033[32m✓\033[0m %s\n' "$1"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$1"; }
fail() { printf '  \033[31m✗\033[0m %s\n' "$1"; exit 1; }

[ "$(uname)" = Darwin ] || fail "This is for the Mac. On a server: sudo ./scripts/kit-adopt-server.sh td-<person>."
[ -x "$KIT/bin/claude-kit" ] || fail "no kit in $KIT"
command -v node >/dev/null || fail "node is missing"

echo "Kit for this Mac → $KIT"
SRC="$HOME/Source/claude-kit"
if [ -L "$SRC" ] && [ "$(readlink "$SRC")" = "$KIT" ]; then
  ok "$SRC → $KIT"
else
  if [ -e "$SRC" ] || [ -L "$SRC" ]; then
    if [ -d "$SRC/.git" ]; then
      changes="$(git -C "$SRC" status --porcelain 2>/dev/null | grep -c . || true)"
      [ "$changes" = 0 ] || warn "the old clone has $changes local change(s); they stay in the copy below"
    fi
    back="$HOME/.local/share/taskdesk/claude-kit-clone-$(date +%Y%m%d-%H%M%S)"
    mkdir -p "$(dirname "$back")"
    mv "$SRC" "$back"
    ok "old $SRC kept as $back"
  fi
  mkdir -p "$HOME/Source"
  ln -sfn "$KIT" "$SRC"
  ok "$SRC → $KIT"
fi
mkdir -p "$HOME/.local/bin"
for n in claude-kit taskdesk; do ln -sfn "$KIT/bin/claude-kit" "$HOME/.local/bin/$n"; done
ok "$HOME/.local/bin/claude-kit and taskdesk → $KIT/bin/claude-kit"

if [ -f "$HOME/.config/claude-kit/config.json" ]; then
  echo "claude-kit setup (this Mac's saved choices)"
  CLAUDE_KIT_UPDATE=1 node "$KIT/bin/claude-kit" setup || fail "setup failed (see above); the old clone is in ~/.local/share/taskdesk"
  ok "sync job and limit watcher run the kit from $KIT"
else
  warn "no ~/.config/claude-kit/config.json: first setup by hand: claude-kit setup --profile <profiles> (SETUP.md, section 3)"
fi
node "$KIT/bin/claude-kit" doctor 2>/dev/null | sed -n '1,12p' || true
