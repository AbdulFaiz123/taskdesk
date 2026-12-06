#!/usr/bin/env bash
# Taskdesk on your own server in one step. On a fresh Ubuntu 24.04 machine (amd64 or arm64), as root:
#
#   curl -fsSL https://linedesk.github.io/taskdesk-oss/install.sh | sudo bash
#
# or as the machine's cloud-init user data (deploy/cloud-init.yaml), with a Tailscale auth key so nobody has to be at
# the terminal:
#
#   curl -fsSL https://linedesk.github.io/taskdesk-oss/install.sh | TS_AUTHKEY=tskey-auth-… bash
#
# What it does (safe to run again; a second run updates):
#  1. git, curl and jq; clones linedesk/taskdesk-oss to /opt/taskdesk-deploy (TASKDESK_DEPLOY_DIR), on the newest
#     release vX.Y.Z (channel stable) or the newest trunk commit (TASKDESK_UPDATE_CHANNEL=trunk).
#  2. Tailscale, and joins your tailnet first (TS_AUTHKEY, else a sign-in link when you run it in a terminal), so the
#     hardening below can close password and root SSH without locking you out (you reach the machine over Tailscale SSH).
#  3. scripts/install-server.sh with TASKDESK_MULTIPLAYER=1 (each person's agents as their own Linux user; you are the
#     first) and WITH_HARDEN=1 (automatic updates, firewall: nothing open but SSH and Tailscale).
#  4. scripts/server/tailnet.sh: the web UI on https://<name>.<tailnet>.ts.net/ (tailnet only) and you as its first
#     person. The last line it prints is the address to open; the welcome tour there connects your model and the rest.
#
# Settings (environment): TS_AUTHKEY, TASKDESK_HOSTNAME (default taskdesk), TASKDESK_OWNER_LOGIN (your Tailscale login,
# needed only for a tagged machine), TASKDESK_UPDATE_CHANNEL (stable | trunk), TASKDESK_REPO (another clone URL),
# TASKDESK_REF (a branch, tag or commit to install instead), WITH_HARDEN=0, TASKDESK_IMAGE_BUILD=1 (build a machine
# image: install everything, join no tailnet; the first SSH login finishes it). Everything is logged to
# /var/log/taskdesk-bootstrap.log.
set -euo pipefail

REPO="${TASKDESK_REPO:-https://github.com/linedesk/taskdesk-oss.git}"
DIR="${TASKDESK_DEPLOY_DIR:-/opt/taskdesk-deploy}"
LOG=/var/log/taskdesk-bootstrap.log
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() { printf '\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "Run it as root: curl -fsSL https://linedesk.github.io/taskdesk-oss/install.sh | sudo bash"
[ "$(uname)" = Linux ] || die "This is for a Linux server. On a Mac: git clone the repository and run ./scripts/install.sh"
command -v apt-get >/dev/null || die "This needs Ubuntu (24.04 recommended): apt-get is missing"

# Everything also goes into the log (cloud-init runs without a terminal; `tail -f` it over SSH).
touch "$LOG" && chmod 600 "$LOG"
exec > >(tee -a "$LOG") 2>&1
echo "=== Taskdesk bootstrap $(date -u +%FT%TZ)"

say "1/4 Taskdesk's code"
# apt may be busy right after boot (unattended-upgrades): wait for its lock instead of failing.
apt_get() { apt-get -o DPkg::Lock::Timeout=900 "$@"; }
for i in 1 2 3 4 5; do
  if apt_get update -qq; then break; fi
  echo "apt update failed, retry $i"; sleep 20
done
apt_get install -y -qq git curl ca-certificates jq >/dev/null
g() { git -c safe.directory="$DIR" -C "$DIR" "$@"; }
if [ -d "$DIR/.git" ]; then
  g fetch --quiet --tags origin
else
  git clone --quiet "$REPO" "$DIR"
fi
TRUNK="$(g symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null | sed 's#^origin/##')" || true
TRUNK="${TRUNK:-master}"
# shellcheck source=scripts/update-channel.sh disable=SC1091
. "$DIR/scripts/update-channel.sh"
EXISTING=0
[ -f /etc/taskdesk/deployed-commit ] && EXISTING=1
CHANNEL="$(td_update_channel /etc/taskdesk/update-channel "$EXISTING" "$DIR")"
if [ -n "${TASKDESK_REF:-}" ]; then
  TARGET="$(g rev-parse "origin/$TASKDESK_REF" 2>/dev/null || g rev-parse "$TASKDESK_REF^{commit}")"
  WHAT="$TASKDESK_REF"
  export DEPLOY_BRANCH=1
else
  HEAD_NOW=""
  [ "$EXISTING" = 1 ] && HEAD_NOW="$(cat /etc/taskdesk/deployed-commit)"
  if OUT="$(td_update_target g "$CHANNEL" "$HEAD_NOW" "$(g rev-parse "origin/$TRUNK")")"; then
    TARGET="${OUT%% *}" WHAT="${OUT#* }"
  else
    TARGET="$(g rev-parse "origin/$TRUNK")" WHAT="$TRUNK (no release yet)"
  fi
  # A release older than this one-step setup has no tailnet.sh: take the trunk then.
  if ! g cat-file -e "$TARGET:scripts/server/tailnet.sh" 2>/dev/null; then
    TARGET="$(g rev-parse "origin/$TRUNK")" WHAT="$TRUNK (the newest release predates bootstrap.sh)"
  fi
  export TASKDESK_DEPLOY_TRUNK=1
fi
g checkout --quiet --detach "$TARGET"
echo "  $(g rev-parse --short HEAD) ($WHAT, channel $CHANNEL) in $DIR"
# From here on the checkout's own copy of this script and its helpers run.

say "2/4 Tailscale"
if ! command -v tailscale >/dev/null; then
  curl -fsSL https://tailscale.com/install.sh | sh >/dev/null
fi
echo "  $(tailscale version | head -1)"
TS_UP=0
if [ "${TASKDESK_IMAGE_BUILD:-0}" = 1 ]; then
  echo "  machine image build: no tailnet now (the first SSH login joins it)"
elif [ "$(tailscale status --json 2>/dev/null | jq -r '.BackendState // ""')" = Running ]; then
  TS_UP=1
  echo "  already on a tailnet"
elif [ -n "${TS_AUTHKEY:-}" ]; then
  "$DIR/scripts/server/tailnet.sh" --join-only || die "could not join the tailnet (see above)"
  TS_UP=1
elif (exec </dev/tty) 2>/dev/null; then
  # Run from an SSH session: Tailscale prints a sign-in link and waits for it.
  "$DIR/scripts/server/tailnet.sh" --join-only </dev/tty || die "could not join the tailnet (see above)"
  TS_UP=1
else
  echo "  no TS_AUTHKEY and no terminal: joining later (the SSH login message says how)"
fi

say "3/4 Install (10 to 15 minutes on a new machine)"
HARDEN="${WITH_HARDEN:-1}"
# Key-only SSH without root login needs another way in first: Tailscale SSH. tailnet.sh hardens once it is up.
[ "$TS_UP" = 1 ] || HARDEN=0
WITH_HARDEN="$HARDEN" TASKDESK_MULTIPLAYER=1 "$DIR/scripts/install-server.sh" \
  | sed '/^Left for you/,$d'
[ "${PIPESTATUS[0]}" = 0 ] || die "install-server.sh failed (see above and $LOG)"

# An SSH login shows /etc/taskdesk/motd (the address, or the step that is left).
install -d -m 0755 /etc/update-motd.d
cat >/etc/update-motd.d/90-taskdesk <<'MOTD'
#!/bin/sh
# Written by Taskdesk's bootstrap.sh.
[ -r /etc/taskdesk/motd ] && { echo; cat /etc/taskdesk/motd; echo; }
exit 0
MOTD
chmod 0755 /etc/update-motd.d/90-taskdesk

if [ "${TASKDESK_IMAGE_BUILD:-0}" = 1 ]; then
  echo "Machine image build: done. The first root SSH login runs $DIR/scripts/server/tailnet.sh."
  exit 0
fi

say "4/4 On your tailnet"
# Hardened above already when the tailnet was up; else tailnet.sh does it once Tailscale SSH works.
WITH_HARDEN="$([ "$HARDEN" = 1 ] && echo 0 || echo "${WITH_HARDEN:-1}")" "$DIR/scripts/server/tailnet.sh"
