#!/usr/bin/env bash
# Builds the tree of the public Taskdesk repository from a commit of this (private) repository: one fresh commit, no
# history, without the paths in .public-exclude and without any directory that holds a `.taskdesk-private` file. Then it
# scans the result for secrets (gitleaks) and private data (the private-data scanner, when the repository has one) and
# refuses on any hit. It never pushes: publishing is a separate step that needs the owner's OK (docs/RELEASING.md).
#
#   ./scripts/export-public.sh [--commit <rev>] [--message <text>] <target dir>
#
#   --commit   what to export (default HEAD; a tag like v0.2.0 for a release)
#   --message  the commit message (default "Taskdesk <version from package.json>")
#   --repo     the public repository (owner/name): links to this private repository (github.com/linedesk/taskdesk,
#              `gh repo clone linedesk/taskdesk`) in docs and scripts point there instead. CI's checks for the private
#              repository's own runners stay as they are.
#   The target dir must be empty or missing. REQUIRE_SCANS=1 fails when gitleaks is not installed (CI and releases).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REV=HEAD
MSG=""
REPO=""
TARGET=""
while [ $# -gt 0 ]; do
  case "$1" in
    --commit) REV="$2"; shift 2 ;;
    --message) MSG="$2"; shift 2 ;;
    --repo) REPO="$2"; shift 2 ;;
    -h | --help) sed -n '2,15p' "$0"; exit 0 ;;
    -*) echo "Unknown option $1" >&2; exit 2 ;;
    *) TARGET="$1"; shift ;;
  esac
done
[ -n "$TARGET" ] || { echo "Usage: $0 [--commit <rev>] [--message <text>] <target dir>" >&2; exit 2; }
if [ -e "$TARGET" ] && [ -n "$(ls -A "$TARGET" 2>/dev/null)" ]; then
  echo "$TARGET is not empty. Use a new folder." >&2
  exit 2
fi
g() { git -C "$ROOT" "$@"; }
COMMIT="$(g rev-parse --verify "$REV^{commit}")" || { echo "No commit $REV." >&2; exit 2; }
mkdir -p "$TARGET"
TARGET="$(cd "$TARGET" && pwd)"

echo "Exporting $(g rev-parse --short "$COMMIT") ($REV) to $TARGET"
g archive --format=tar "$COMMIT" | tar -x -C "$TARGET"

# What stays private: the list of that commit (else the working tree's), and the marked directories.
LIST="$(g show "$COMMIT:.public-exclude" 2>/dev/null || cat "$ROOT/.public-exclude" 2>/dev/null || true)"
[ -n "$LIST" ] || { echo "No .public-exclude in $REV: refusing to export without one." >&2; exit 2; }
EXCLUDED=()
shopt -s globstar nullglob dotglob
while IFS= read -r line; do
  line="${line%%#*}"
  line="$(printf '%s' "$line" | sed 's/[[:space:]]*$//; s#^/##; s#/$##')"
  [ -n "$line" ] || continue
  case "$line" in *..*) echo "Skipping \"$line\" in .public-exclude: no .. allowed." >&2; continue ;; esac
  matched=0
  # shellcheck disable=SC2206 # the glob is meant to expand
  for p in "$TARGET"/$line; do
    [ -e "$p" ] || [ -L "$p" ] || continue
    rm -rf "$p"
    EXCLUDED+=("${p#"$TARGET"/}")
    matched=1
  done
  [ "$matched" = 1 ] || echo "  (not in this commit: $line)"
done <<< "$LIST"
while IFS= read -r marker; do
  dir="$(dirname "$marker")"
  [ -e "$dir" ] || continue
  rm -rf "$dir"
  EXCLUDED+=("${dir#"$TARGET"/}/ (.taskdesk-private)")
done < <(find "$TARGET" -name .taskdesk-private -print | sort -r)
shopt -u globstar nullglob dotglob

if [ -n "$REPO" ]; then
  case "$REPO" in */*) ;; *) echo "--repo is owner/name." >&2; exit 2 ;; esac
  printf '%s' "$REPO" | grep -Eq '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$' || { echo "--repo is owner/name." >&2; exit 2; }
  n=0
  while IFS= read -r f; do
    case "$f" in "$TARGET"/.github/*) continue ;; esac
    sed -i.bak -e "s#github\.com/linedesk/taskdesk\([./\"' )]\)#github.com/$REPO\1#g" -e "s#github\.com/linedesk/taskdesk\$#github.com/$REPO#g" -e "s#repo clone linedesk/taskdesk-oss #repo clone $REPO #g" -e "s#\(git clone https://github\.com/$REPO\.git\) && cd taskdesk#\1 taskdesk \&\& cd taskdesk#g" -e "s#REPO=\"\${1:-linedesk/taskdesk}\"#REPO=\"\${1:-$REPO}\"#g" "$f" && rm -f "$f.bak"
    n=$((n + 1))
  done < <(grep -rlE 'linedesk/taskdesk' "$TARGET" --exclude-dir=.git --exclude-dir=node_modules || true)
  echo "Links to the private repository now point to $REPO ($n file(s))."
fi

FILES="$(find "$TARGET" -type f -o -type l | wc -l | tr -d ' ')"
echo "Left out ${#EXCLUDED[@]} path(s):"
for p in "${EXCLUDED[@]}"; do echo "  - $p"; done
echo "$FILES files in the public tree."

# Scans before the commit: on any hit there is nothing to push.
FAIL=0
if command -v gitleaks >/dev/null 2>&1; then
  echo "gitleaks: scanning the tree"
  if ! gitleaks dir --redact --no-banner "$TARGET"; then
    echo "gitleaks found something: not exported." >&2
    FAIL=1
  fi
elif [ "${REQUIRE_SCANS:-0}" = 1 ]; then
  echo "gitleaks is not installed and REQUIRE_SCANS=1: not exported." >&2
  FAIL=1
else
  echo "gitleaks is not installed: secret scan SKIPPED (install it, or REQUIRE_SCANS=1 to make this fail)."
fi
# The private-data scanner (names, addresses, hosts, people). It scans what git lists, so the tree is staged first
# (no commit yet).
git -C "$TARGET" init --quiet -b master
git -C "$TARGET" add -A
SCANNER="$ROOT/kit/lib/privatescan.mjs"
if [ -f "$SCANNER" ]; then
  echo "private-data scan: kit/lib/privatescan.mjs tree"
  if ! (cd "$TARGET" && node "$SCANNER" tree); then
    echo "The private-data scan found something: not exported." >&2
    FAIL=1
  fi
elif [ "${REQUIRE_SCANS:-0}" = 1 ]; then
  echo "No private-data scanner (kit/lib/privatescan.mjs) and REQUIRE_SCANS=1: not exported." >&2
  FAIL=1
else
  echo "No private-data scanner in this repository (kit/lib/privatescan.mjs): that scan SKIPPED."
fi
if [ "$FAIL" = 1 ]; then
  echo "Fix the hits in the private repository (or add the path to .public-exclude), then export again into a new folder." >&2
  exit 1
fi

VERSION="$(node -p 'require(process.argv[1]).version' "$TARGET/package.json" 2>/dev/null || echo "")"
[ -n "$MSG" ] || MSG="Taskdesk${VERSION:+ $VERSION}"
git -C "$TARGET" -c commit.gpgsign=false commit --quiet -m "$MSG"
if command -v gitleaks >/dev/null 2>&1 && ! gitleaks git --redact --no-banner "$TARGET" >/dev/null; then
  echo "gitleaks found something in the new commit: delete $TARGET, do not push it." >&2
  exit 1
fi
echo "Done: $TARGET has one commit ($(git -C "$TARGET" rev-parse --short HEAD), \"$MSG\"), $FILES files. Nothing was pushed."
