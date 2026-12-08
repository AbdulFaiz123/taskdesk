#!/usr/bin/env bash
# Builds a Hetzner Cloud snapshot of Taskdesk (a personal app template; Hetzner builds the official apps in its own CI).
#
#   export HCLOUD_TOKEN=...      # a read/write token of a project (never commit it)
#   deploy/marketplace/hetzner/build.sh [validate]
#
# Needs packer on the PATH (https://developer.hashicorp.com/packer/install; take an exact version that is out for 3 days
# and check its SHA256SUMS). Runs from this folder, like Hetzner's own build.sh runs from their repository root.
# `validate` only checks the template (a dummy HCLOUD_TOKEN is enough).
set -euo pipefail
cd "$(dirname "$0")"

APP=taskdesk
common=../common/taskdesk-first-login.sh
copy=apps/hetzner/$APP/files/etc/profile.d/taskdesk-first-login.sh
[ -f "$common" ] || { echo "missing $common" >&2; exit 1; }
install -D -m 0644 "$common" "$copy"
trap 'rm -f "$copy"' EXIT

: "${HCLOUD_TOKEN:?set HCLOUD_TOKEN}"
packer init "apps/hetzner/$APP/"
packer validate "apps/hetzner/$APP/"
[ "${1:-}" = validate ] && exit 0

SNAPSHOT_NAME="$APP-$(date +%Y%m%d-%H%M)"
packer build -color=false -on-error=abort -var "snapshot_name=$SNAPSHOT_NAME" ${TASKDESK_REF:+-var "taskdesk_ref=$TASKDESK_REF"} "apps/hetzner/$APP/"
echo "Snapshot $SNAPSHOT_NAME made. Create a server from it: hcloud server create --image <id> --type cx33 --ssh-key <key> ..."
