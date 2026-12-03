#!/usr/bin/env bash
# First-time install of claude-kit on a Mac. After this, use `claude-kit` directly.
#   ./install.sh                         asks nothing, sets up without a profile
#   ./install.sh --profile team          with a profile (see profiles/ and docs/profiles.md)
# Any arguments are passed on to `claude-kit setup`.
set -euo pipefail
KIT="$(cd "$(dirname "$0")" && pwd)"

[[ "$(uname)" == Darwin ]] || { echo "claude-kit setup needs macOS (Keychain, desktop app paths). For a Linux server run claude-kit export-to <host> on the Mac (docs/server.md)."; exit 1; }
command -v node >/dev/null || { echo "Node.js 20+ missing: brew install node"; exit 1; }
node -e 'process.exit(+process.versions.node.split(".")[0] >= 20 ? 0 : 1)' || { echo "Node.js 20+ needed: brew upgrade node"; exit 1; }
command -v claude >/dev/null || { echo "Claude Code missing: https://code.claude.com"; exit 1; }
command -v uvx >/dev/null || echo "Note: uv is missing (brew install uv). Only the Google and Qonto recipes need it."

chmod +x "$KIT/bin/claude-kit"
exec "$KIT/bin/claude-kit" setup "$@"
