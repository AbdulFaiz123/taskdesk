#!/usr/bin/env bash
# Moves one person (Linux user td-<person>) from their own claude-kit clone to the kit Taskdesk brings
# (/opt/taskdesk/kit, installed by install-server.sh). Run as root; safe to run again:
#
#   sudo ./scripts/kit-adopt-server.sh td-<person>
#
# 1. ~/Source/claude-kit: the clone is moved to ~/.local/share/taskdesk/claude-kit-clone-<time> (nothing deleted) and
#    replaced by a link to /opt/taskdesk/kit, so every path that names it keeps working: the headersHelper entries in
#    ~/.claude.json, the CLAUDE.md import of assets/server-claude.md, the skill links, ~/.local/bin/claude-kit.
# 2. ~/.local/bin/claude-kit and ~/.local/bin/taskdesk point to /opt/taskdesk/kit/bin/claude-kit.
# 3. Gateway: taskdesk-gateway@<user> on (once the person has a gateway.json, from export-to), then its /health is
#    checked.
set -euo pipefail

KIT=/opt/taskdesk/kit
U="${1:-}"
ok() { printf '  \033[32m✓\033[0m %s\n' "$1"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$1"; }
fail() { printf '  \033[31m✗\033[0m %s\n' "$1"; exit 1; }

[ "$(id -u)" = 0 ] || fail "Run it as root: sudo $0 td-<person>"
[[ $U =~ ^td-[a-z0-9-]+$ ]] || fail "Usage: $0 td-<person>"
H="$(getent passwd "$U" | cut -d: -f6)"
[ "$H" = "/home/$U" ] || fail "$U has no home /home/$U"
[ -x "$KIT/bin/claude-kit" ] || fail "no kit at $KIT: run scripts/install-server.sh first"
as_u() { sudo -u "$U" -H "$@"; }

echo "Kit for $U"
SRC="$H/Source/claude-kit"
if [ -L "$SRC" ] && [ "$(readlink "$SRC")" = "$KIT" ]; then
  ok "$H/Source/claude-kit → $KIT"
else
  if [ -e "$SRC" ] || [ -L "$SRC" ]; then
    back="$H/.local/share/taskdesk/claude-kit-clone-$(date +%Y%m%d-%H%M%S)"
    as_u mkdir -p "$(dirname "$back")"
    mv "$SRC" "$back"
    ok "old $H/Source/claude-kit kept as $back"
  fi
  as_u mkdir -p "$H/Source"
  as_u ln -sfn "$KIT" "$SRC"
  ok "$H/Source/claude-kit → $KIT"
fi
as_u mkdir -p "$H/.local/bin"
for n in claude-kit taskdesk; do as_u ln -sfn "$KIT/bin/claude-kit" "$H/.local/bin/$n"; done
ok "$H/.local/bin/claude-kit and $H/.local/bin/taskdesk → $KIT/bin/claude-kit"

# Port: gateway.env wins over gateway.json (as in the kit).
port="$( { sed -n 's/^CLAUDE_KIT_GATEWAY_PORT=\([0-9]*\).*/\1/p' "$H/.config/claude-kit/gateway.env" 2>/dev/null || true; } | tail -1)"
[ -n "$port" ] || port="$(jq -r '.port // empty' "$H/.config/claude-kit/gateway.json" 2>/dev/null || true)"
if [ -z "$port" ]; then
  warn "no gateway.json for $U yet: no gateway (set it up from the person's Mac with export-to --user $U)"
  exit 0
fi
[ -f /etc/systemd/system/taskdesk-gateway@.service ] || fail "taskdesk-gateway@.service is not installed: run scripts/install-server.sh"
systemctl enable "taskdesk-gateway@$U" >/dev/null 2>&1
systemctl is-active -q "taskdesk-gateway@$U" || systemctl start "taskdesk-gateway@$U"
for _ in $(seq 1 30); do curl -fsS -o /dev/null "http://127.0.0.1:$port/health" 2>/dev/null && break; sleep 0.5; done
curl -fsS -o /dev/null "http://127.0.0.1:$port/health" || fail "taskdesk-gateway@$U does not answer on $port: journalctl -u taskdesk-gateway@$U -n 30"
ok "taskdesk-gateway@$U answers on 127.0.0.1:$port"
