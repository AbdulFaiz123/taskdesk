#!/usr/bin/env bash
# The Google Antigravity CLI (agy) for the Antigravity engine (server/antigravity.ts): one pinned version, its SHA-512
# checked, installed root-owned to /usr/local/bin/agy, so agy's own background updater cannot replace it (CLAUDE.md
# "Supply chain"). Run as root; install-server.sh calls it. Safe to run again (a no-op when that version is there).
# A newer version: it must be out for 3 days. The list is at <UPDATER>/releases (version + execution_id); the file is
# https://storage.googleapis.com/antigravity-public/antigravity-cli/<version>-<execution_id>/linux-x64/cli_linux_x64.tar.gz
# (its Last-Modified header is the release date). Change AGY_VERSION, AGY_BUILD and the sum (sha512sum of that file).
set -euo pipefail
AGY_VERSION=1.5.21
AGY_BUILD=6662629461196800
declare -A SUM=(
  [x64]=bc704c0539f15dcf6f9b0661a68a2a5c18d63ef5e87061b677200e0c2f44cb93ab8920fd3db609cd54b061559620734955112fdc64900ddaa7c48ad621dc06ae
)
DEST=${AGY_DEST:-/usr/local/bin/agy}
ARCH="$(uname -m)"
case "$ARCH" in x86_64|amd64) ARCH=x64 ;; aarch64|arm64) ARCH=arm64 ;; esac
[ -n "${SUM[$ARCH]:-}" ] || { echo "No pinned Antigravity CLI for $ARCH: the Antigravity engine stays off." >&2; exit 1; }
if [ -x "$DEST" ] && [ "$("$DEST" --version 2>/dev/null)" = "$AGY_VERSION" ]; then
  echo "Antigravity CLI $AGY_VERSION"
  exit 0
fi
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
curl -fsSL "https://storage.googleapis.com/antigravity-public/antigravity-cli/${AGY_VERSION}-${AGY_BUILD}/linux-${ARCH}/cli_linux_${ARCH}.tar.gz" -o "$tmp/agy.tar.gz"
echo "${SUM[$ARCH]}  $tmp/agy.tar.gz" | sha512sum -c --quiet -
tar -xzf "$tmp/agy.tar.gz" -C "$tmp" antigravity
install -m 0755 -o root -g root "$tmp/antigravity" "$DEST"
echo "Antigravity CLI $("$DEST" --version) installed"
