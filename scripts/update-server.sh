#!/usr/bin/env bash
# Updates Taskdesk on a server set up by scripts/install-server.sh: brings this checkout to the newest trunk and runs
# the installer again (it copies the checkout to /srv/taskdesk/app and builds it; the open web UI reloads itself on the
# new build). It restarts the service only when server code changed (working tasks then resume); a web-only change
# keeps every task running. Run as root from the checkout:
#
#   sudo ./scripts/update-server.sh
#
# Where the new commit comes from:
# - UPDATE_FROM=<path or URL>: fetch from there, for example a person's clone (UPDATE_FROM=/home/td-<person>/Source/taskdesk).
#   Nothing is pushed there and its working tree is not touched.
# - Else origin. When the checkout belongs to root (root has no GitHub login) and you ran it with sudo, the fetch uses
#   your own `gh` login for this one command: the token goes to git through the environment, nothing is stored for root.
# UPDATE_REF: what to install (branch, tag or commit; default: the trunk, origin's default branch, else master; from a
# local clone its origin/<trunk>, so fetch there first).
# Without UPDATE_REF the update channel decides (scripts/update-channel.sh): trunk = the newest trunk commit, stable = the
# newest release tag vX.Y.Z on the trunk. The channel is in /etc/taskdesk/update-channel or TASKDESK_UPDATE_CHANNEL; a
# server set up before channels existed stays on trunk. It never goes back to an older commit.
# A checkout on a branch is fast-forwarded; a detached checkout (a deploy copy) is moved to the new commit.
# FORCE=1 installs again also when nothing changed.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
[ "$(id -u)" = 0 ] || { echo "Run it as root: sudo $0" >&2; exit 2; }
OWNER="$(stat -c %U "$ROOT")"
CALLER="${SUDO_USER:-}"
[ "$CALLER" = root ] && CALLER=""

# git as the checkout's owner (root needs safe.directory only for a checkout it does not own).
git_root() { if [ "$OWNER" = root ]; then git -c safe.directory="$ROOT" -C "$ROOT" "$@"; else sudo -u "$OWNER" -H git -C "$ROOT" "$@"; fi; }

# shellcheck source=scripts/update-channel.sh
. "$ROOT/scripts/update-channel.sh"
CHANNEL=""
if [ -z "${UPDATE_REF:-}" ]; then
  EXISTING=0
  { [ -f /etc/taskdesk/deployed-commit ] || [ -d /srv/taskdesk/app ]; } && EXISTING=1
  CHANNEL="$(td_update_channel /etc/taskdesk/update-channel "$EXISTING" "$ROOT")" || exit 2
fi

SRC="${UPDATE_FROM:-origin}"
if [ -n "${UPDATE_FROM:-}" ] && [ -d "$UPDATE_FROM" ]; then SRC="$(cd "$UPDATE_FROM" && pwd)"; fi

REF="${UPDATE_REF:-}"
# The trunk may go live; another ref (a branch) only with DEPLOY_BRANCH=1 (install-server.sh checks it again).
if [ -n "$REF" ] && [ "${DEPLOY_BRANCH:-0}" != 1 ]; then
  TRUNK="$(git_root symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null | sed 's#^origin/##' || true)"
  case "$REF" in "${TRUNK:-master}" | "origin/${TRUNK:-master}" | "refs/remotes/origin/${TRUNK:-master}") REF="" ;; *)
    echo "UPDATE_REF=$REF: only merged code goes live on this shared server. Merge it first, or DEPLOY_BRANCH=1 to deploy it anyway." >&2
    exit 3 ;;
  esac
fi
if [ -z "$REF" ]; then
  export TASKDESK_DEPLOY_TRUNK=1
  REF="$(git_root symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null | sed 's#^origin/##' || true)"
  [ -n "$REF" ] || REF=master
  # A local clone: its last fetched state of the trunk (its own branch may be old or carry unpushed work).
  if [ -d "$SRC" ] && git -c safe.directory="$SRC" -C "$SRC" rev-parse --quiet --verify "refs/remotes/origin/$REF" >/dev/null; then
    REF="refs/remotes/origin/$REF"
  fi
fi

BEFORE="$(git_root rev-parse --short HEAD)"
BRANCH="$(git_root symbolic-ref --quiet --short HEAD 2>/dev/null || true)"

fetch() {  # fetch <refspec>...
  # A local clone of another user: git refuses its repository unless it is marked safe (read only here).
  local safe=()
  [ -d "$SRC" ] && safe=(-c "safe.directory=$SRC" -c "safe.directory=$SRC/.git")
  if [ "$OWNER" != root ]; then
    sudo -u "$OWNER" -H git "${safe[@]}" -C "$ROOT" fetch --quiet "$SRC" "$@"
    return
  fi
  local token=""
  if [ "$SRC" = origin ] && [ -n "$CALLER" ] && git_root remote get-url origin 2>/dev/null | grep -q '^https://github.com/'; then
    token="$(sudo -u "$CALLER" -H gh auth token 2>/dev/null || true)"
    [ -n "$token" ] && echo "Fetching from GitHub with $CALLER's gh login (not stored)."
  fi
  if [ -n "$token" ]; then
    # Only this helper (the empty one clears any configured helper); it reads the token from the environment.
    GH_UPDATE_TOKEN="$token" GIT_TERMINAL_PROMPT=0 git -c safe.directory="$ROOT" -c credential.helper= \
      -c 'credential.helper=!f() { [ "$1" = get ] && echo username=x-access-token && echo "password=$GH_UPDATE_TOKEN"; }; f' \
      -C "$ROOT" fetch --quiet "$SRC" "$@"
  else
    GIT_TERMINAL_PROMPT=0 git -c safe.directory="$ROOT" "${safe[@]}" -C "$ROOT" fetch --quiet "$SRC" "$@"
  fi
}
if ! fetch "$REF"; then
  echo "Could not fetch $REF from $SRC." >&2
  [ "$SRC" = origin ] && [ "$OWNER" = root ] && echo "Run it with sudo from a user with \`gh auth login\`, or set UPDATE_FROM=<a local clone>." >&2
  exit 1
fi
NEW="$(git_root rev-parse FETCH_HEAD)"
WHAT="$REF"
if [ "$CHANNEL" = stable ]; then
  # The release tags of the source (a moved tag cannot take the server back: see td_update_target and install-server.sh).
  if ! fetch '+refs/tags/v*:refs/tags/v*'; then echo "Could not fetch the release tags from $SRC." >&2; exit 1; fi
  STATUS=0
  TARGET="$(td_update_target git_root stable "$(git_root rev-parse HEAD)" "$NEW")" || STATUS=$?
  case "$STATUS" in
    0) NEW="${TARGET%% *}"; WHAT="${TARGET#* }" ;;
    4) echo "Channel stable: no release (vX.Y.Z tag) yet. Staying on $BEFORE."; exit 0 ;;
    *) exit 3 ;;
  esac
fi

if [ -n "$BRANCH" ]; then
  git_root merge --ff-only --quiet "$NEW"
else
  git_root checkout --quiet --detach "$NEW"
fi
AFTER="$(git_root rev-parse --short HEAD)"
if [ "$BEFORE" = "$AFTER" ] && [ "${FORCE:-0}" != 1 ]; then echo "Already up to date ($AFTER). FORCE=1 installs again anyway."; exit 0; fi
echo "Updating $BEFORE → $AFTER ($WHAT from $SRC${CHANNEL:+, channel $CHANNEL})"
"$ROOT/scripts/install-server.sh"
