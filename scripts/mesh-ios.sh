#!/bin/sh
# The Taskdesk network for the iPhone app (docs/mesh.md, "The client contract"): mesh/mobile built with gomobile into
# ios/TaskdeskNet.xcframework (not in the repo, ~40 MB; ios/Taskdesk/TaskdeskNet.swift calls it). Go is the exact
# version of mesh/go.mod, downloaded from go.dev and checked against the SHA-256 below; gomobile and gobind are the
# tool versions of mesh/go.mod (checked by its go.sum). Needs a Mac with Xcode (cgo for iOS).
# Run before xcodegen (ios/ci_scripts/ci_post_clone.sh, scripts/mobile-install.sh, the iOS workflows). Builds again
# only when mesh/ or this script changed (the hash in the framework's .stamp).
# A new Go: change `go` in mesh/go.mod and the four sums here (https://go.dev/dl/?mode=json&include=all).
set -eu
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/ios/TaskdeskNet.xcframework"
GO_VERSION="$(sed -n 's/^go \([0-9.]*\)$/\1/p' "$ROOT/mesh/go.mod")"
sum_for() {
  case "$1" in
    go1.27.4.darwin-arm64) echo 91a44a2b8a716600ad94a4f143e156116620db8828086a6e3602291be9bd0bb4 ;;
    go1.27.4.darwin-amd64) echo 2b799377704ef12db39bd254995d5c348c9cc8d86562ca817724390e56c38f43 ;;
    go1.27.4.linux-amd64) echo 7226736c2339719cda28fbf3a54d71aa63bcefe376e98cef00034268dab24840 ;;
    go1.27.4.linux-arm64) echo 3392582988a273a87ab5043ee1b2c9c17a2c3c00580bf9326c47a2e0aaaeac92 ;;
  esac
}
sha256() { if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$@"; else sha256sum "$@"; fi; }

# What the framework is built from: the Go code and modules of mesh/, the Go version and this script.
STAMP="$(cd "$ROOT" && { find mesh -type f \( -name '*.go' -o -name go.mod -o -name go.sum \) ! -name '*_test.go' | LC_ALL=C sort | xargs cat; cat scripts/mesh-ios.sh; } | sha256 | cut -d' ' -f1)"
if [ -f "$OUT/.stamp" ] && [ "$(cat "$OUT/.stamp")" = "$STAMP" ]; then
  echo "TaskdeskNet.xcframework: up to date."
  exit 0
fi
[ "$(uname -s)" = Darwin ] || { echo "The iPhone's Taskdesk network builds on a Mac with Xcode only." >&2; exit 1; }
command -v xcrun >/dev/null 2>&1 || { echo "Needs Xcode (xcrun)." >&2; exit 1; }

case "$(uname -m)" in arm64) ARCH=arm64 ;; *) ARCH=amd64 ;; esac
NAME="go$GO_VERSION.darwin-$ARCH"
WANT="$(sum_for "$NAME")"
[ -n "$WANT" ] || { echo "No SHA-256 for $NAME in scripts/mesh-ios.sh: add it (https://go.dev/dl/?mode=json&include=all)." >&2; exit 1; }
CACHE="${TASKDESK_GO_CACHE:-$HOME/Library/Caches/taskdesk-go}"
GOROOT_DIR="$CACHE/$NAME"
if [ ! -x "$GOROOT_DIR/go/bin/go" ]; then
  TMP="$(mktemp -d)"
  trap 'rm -rf "$TMP"' EXIT
  curl -fsSL "https://go.dev/dl/$NAME.tar.gz" -o "$TMP/go.tgz"
  GOT="$(sha256 "$TMP/go.tgz" | cut -d' ' -f1)"
  [ "$GOT" = "$WANT" ] || { echo "$NAME.tar.gz does not match its SHA-256 in scripts/mesh-ios.sh." >&2; exit 1; }
  mkdir -p "$TMP/x" && tar xzf "$TMP/go.tgz" -C "$TMP/x"
  rm -rf "$GOROOT_DIR" && mkdir -p "$CACHE" && mv "$TMP/x" "$GOROOT_DIR"
fi
GO="$GOROOT_DIR/go/bin/go"
export GOTOOLCHAIN=local GOFLAGS=-mod=readonly
MOBILE="$(awk '$1 == "golang.org/x/mobile" { print $2; exit }' "$ROOT/mesh/go.mod")"
BIN="$CACHE/gomobile-$GO_VERSION-$MOBILE"
mkdir -p "$BIN"
# gomobile runs gobind from PATH: both from the tool versions of mesh/go.mod.
(cd "$ROOT/mesh" && "$GO" build -o "$BIN/" golang.org/x/mobile/cmd/gomobile golang.org/x/mobile/cmd/gobind)
export PATH="$BIN:$GOROOT_DIR/go/bin:$PATH"
WORK="$(mktemp -d)"
(cd "$ROOT/mesh" && gomobile bind -target ios,iossimulator -iosversion 17.0 -trimpath -ldflags='-s -w' -o "$WORK/TaskdeskNet.xcframework" ./mobile)
rm -rf "$OUT"
mv "$WORK/TaskdeskNet.xcframework" "$OUT"
rm -rf "$WORK"
echo "$STAMP" > "$OUT/.stamp"
echo "TaskdeskNet.xcframework built with Go $GO_VERSION."
