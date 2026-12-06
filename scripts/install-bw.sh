#!/usr/bin/env bash
# The Bitwarden CLI (bw) for website logins from Bitwarden or a self-hosted Vaultwarden (server/bitwarden.ts,
# docs/logins.md "Other password managers"): one pinned version of the official open-source build, its SHA-256
# checked, installed to /usr/local/bin/bw. Run as root; install-server.sh calls it. Safe to run again (a no-op when
# that version is there). A newer version: change BW_VERSION and both sums here (it must be out for 3 days, CLAUDE.md
# "Supply chain"; the sums are the `digest` of the release assets: gh api repos/bitwarden/clients/releases/tags/cli-v<version>).
set -euo pipefail
BW_VERSION=2026.11.1
declare -A ZIP=(
  [amd64]=bw-oss-linux-${BW_VERSION}.zip
  [arm64]=bw-oss-linux-arm64-${BW_VERSION}.zip
)
declare -A SUM=(
  [amd64]=242d77fa741230cbc2f4972eecfc709c73e431cb46adfbd6dade1f367e5a5262
  [arm64]=02682ca2198ebe10072e33e27964bf33a964c53910657a568ebcf419c3800f3f
)
ARCH="$(dpkg --print-architecture 2>/dev/null || uname -m)"
case "$ARCH" in x86_64) ARCH=amd64 ;; aarch64) ARCH=arm64 ;; esac
[ -n "${SUM[$ARCH]:-}" ] || { echo "No pinned Bitwarden CLI for $ARCH." >&2; exit 1; }
if [ -x /usr/local/bin/bw ] && [ "$(/usr/local/bin/bw --version 2>/dev/null)" = "$BW_VERSION" ]; then
  echo "Bitwarden CLI $BW_VERSION"
  exit 0
fi
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
zip="${ZIP[$ARCH]}"
curl -fsSL "https://github.com/bitwarden/clients/releases/download/cli-v${BW_VERSION}/${zip}" -o "$tmp/$zip"
echo "${SUM[$ARCH]}  $tmp/$zip" | sha256sum -c --quiet -
unzip -q -o "$tmp/$zip" bw -d "$tmp"
install -m 0755 -o root -g root "$tmp/bw" /usr/local/bin/bw
echo "Bitwarden CLI $(/usr/local/bin/bw --version) installed"
