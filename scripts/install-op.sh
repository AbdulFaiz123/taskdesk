#!/usr/bin/env bash
# The 1Password CLI (op) for website logins (server/onepass.ts, docs/logins.md): one pinned version, its SHA-256
# checked, installed to /usr/local/bin/op. Run as root; install-server.sh calls it. Safe to run again (a no-op when
# that version is there). A newer version: change OP_VERSION and both sums here (it must be out for 3 days, CLAUDE.md
# "Supply chain"; sha256sum of https://cache.agilebits.com/dist/1P/op2/pkg/v<version>/op_linux_<arch>_v<version>.zip).
set -euo pipefail
OP_VERSION=2.42.0
declare -A SUM=(
  [amd64]=261fe3844a43e7e83a3d85e8a9f36411729436a1d3add1dc7dd46cbbceebe9e5
  [arm64]=e56c379fabafb393ce699258e484694abe464870fb41f35ce1b5c3f17868ba61
)
ARCH="$(dpkg --print-architecture 2>/dev/null || uname -m)"
case "$ARCH" in x86_64) ARCH=amd64 ;; aarch64) ARCH=arm64 ;; esac
[ -n "${SUM[$ARCH]:-}" ] || { echo "No pinned 1Password CLI for $ARCH." >&2; exit 1; }
if [ -x /usr/local/bin/op ] && [ "$(/usr/local/bin/op --version 2>/dev/null)" = "$OP_VERSION" ]; then
  echo "1Password CLI $OP_VERSION"
  exit 0
fi
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
zip="op_linux_${ARCH}_v${OP_VERSION}.zip"
curl -fsSL "https://cache.agilebits.com/dist/1P/op2/pkg/v${OP_VERSION}/${zip}" -o "$tmp/$zip"
echo "${SUM[$ARCH]}  $tmp/$zip" | sha256sum -c --quiet -
unzip -q -o "$tmp/$zip" op -d "$tmp"
install -m 0755 -o root -g root "$tmp/op" /usr/local/bin/op
echo "1Password CLI $(/usr/local/bin/op --version) installed"
