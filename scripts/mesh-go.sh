# shellcheck shell=sh
# Sourced by scripts/mesh-ios.sh, scripts/mesh-android.sh and scripts/install.sh (the desktop helper, `mesh_go_bin`
# only): the exact Go of mesh/go.mod, downloaded from go.dev and
# checked against the SHA-256 below, and gomobile + gobind at the tool versions of mesh/go.mod (checked by its go.sum).
# After it: $GO, $GO_VERSION, and gomobile, gobind and go on PATH. Needs $ROOT.
# A new Go: change `go` in mesh/go.mod and the four sums here (https://go.dev/dl/?mode=json&include=all).
GO_VERSION="$(sed -n 's/^go \([0-9.]*\)$/\1/p' "$ROOT/mesh/go.mod")"
mesh_go_sum() {
  case "$1" in
    go1.27.4.darwin-arm64) echo 91a44a2b8a716600ad94a4f143e156116620db8828086a6e3602291be9bd0bb4 ;;
    go1.27.4.darwin-amd64) echo 2b799377704ef12db39bd254995d5c348c9cc8d86562ca817724390e56c38f43 ;;
    go1.27.4.linux-amd64) echo 7226736c2339719cda28fbf3a54d71aa63bcefe376e98cef00034268dab24840 ;;
    go1.27.4.linux-arm64) echo 3392582988a273a87ab5043ee1b2c9c17a2c3c00580bf9326c47a2e0aaaeac92 ;;
  esac
}
sha256() { if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$@"; else sha256sum "$@"; fi; }

# Only Go itself (the desktop helper needs no gomobile): $GO and $goroot_dir.
mesh_go_bin() {
  case "$(uname -s)" in Darwin) os=darwin; cache_default="$HOME/Library/Caches/taskdesk-go" ;; *) os=linux; cache_default="${XDG_CACHE_HOME:-$HOME/.cache}/taskdesk-go" ;; esac
  case "$(uname -m)" in arm64|aarch64) arch=arm64 ;; *) arch=amd64 ;; esac
  name="go$GO_VERSION.$os-$arch"
  want="$(mesh_go_sum "$name")"
  [ -n "$want" ] || { echo "No SHA-256 for $name in scripts/mesh-go.sh: add it (https://go.dev/dl/?mode=json&include=all)." >&2; exit 1; }
  cache="${TASKDESK_GO_CACHE:-$cache_default}"
  goroot_dir="$cache/$name"
  if [ ! -x "$goroot_dir/go/bin/go" ]; then
    tmp="$(mktemp -d)"
    curl -fsSL "https://go.dev/dl/$name.tar.gz" -o "$tmp/go.tgz"
    got="$(sha256 "$tmp/go.tgz" | cut -d' ' -f1)"
    [ "$got" = "$want" ] || { rm -rf "$tmp"; echo "$name.tar.gz does not match its SHA-256 in scripts/mesh-go.sh." >&2; exit 1; }
    mkdir -p "$tmp/x" && tar xzf "$tmp/go.tgz" -C "$tmp/x"
    rm -rf "$goroot_dir" && mkdir -p "$cache" && mv "$tmp/x" "$goroot_dir"
    rm -rf "$tmp"
  fi
  GO="$goroot_dir/go/bin/go"
}

mesh_go() {
  mesh_go_bin
  export GOTOOLCHAIN=local GOFLAGS=-mod=readonly
  mobile="$(awk '$1 == "golang.org/x/mobile" { print $2; exit }' "$ROOT/mesh/go.mod")"
  bin="$cache/gomobile-$GO_VERSION-$mobile"
  mkdir -p "$bin"
  # gomobile runs gobind from PATH: both from the tool versions of mesh/go.mod.
  (cd "$ROOT/mesh" && "$GO" build -o "$bin/" golang.org/x/mobile/cmd/gomobile golang.org/x/mobile/cmd/gobind)
  export PATH="$bin:$goroot_dir/go/bin:$PATH"
}

# What a build is made of: the Go code and modules of mesh/, this file and the calling script ($1).
mesh_stamp() {
  (cd "$ROOT" && { find mesh -type f \( -name '*.go' -o -name go.mod -o -name go.sum \) ! -name '*_test.go' | LC_ALL=C sort | xargs cat; cat scripts/mesh-go.sh "$1"; } | sha256 | cut -d' ' -f1)
}
