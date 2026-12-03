#!/usr/bin/env bash
# Backups (optional; install-server.sh runs it with WITH_BACKUP=1): restic, encrypted on the server, to any restic
# repository, usually an S3-compatible bucket at another provider (so losing the server or its provider account does not
# lose the backups). Daily timer. Run as root:
#
#   sudo ./scripts/server/backup.sh             # install restic, the settings file, the command and the timer
#   sudo ./scripts/server/backup.sh --dry-run   # show what would change
#
# First run: it writes /etc/taskdesk/backup.env (root 0600) with the settings commented out and a new random
# /etc/taskdesk/restic.pass, and leaves the timer off. Fill in backup.env (sudoedit), run it again: it creates the
# repository (restic init) and turns the timer on (daily, BACKUP_TIME, default 03:15 local time).
#
# What it backs up (BACKUP_PATHS): /srv/taskdesk/data (tasks, chats, uploads, the server browser's sign-ins, people),
# /etc/taskdesk (the env file with tokens and keys, the lists), /home (each person's ~/.claude, ~/.config/claude-kit
# with connector logins and keys, ~/Source). Rebuildable things stay out (backup-excludes: node_modules, caches,
# worktrees, browser caches, incognito boxes). The app itself (/srv/taskdesk/app) is not backed up: install-server.sh
# builds it again from git. The backup holds every secret of the server: keep the bucket key narrow (one bucket,
# read+write, ideally limited to the server's address) and the password outside the server.
#
# Restore (SETUP.md "Backups and restore"): install-server.sh on the new server, the same backup.env and restic.pass,
# then `sudo taskdesk-backup restore latest /` (or `--include` single folders), then install-server.sh again.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
# shellcheck source-path=SCRIPTDIR source=lib.sh
. "$HERE/lib.sh"
parse_dry "$@"
set -- "${ARGS[@]+"${ARGS[@]}"}"
[ $# = 0 ] || { sed -n '2,22p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
need_root
ETC=/etc/taskdesk
ENVF="$ETC/backup.env"
PASSF="$ETC/restic.pass"

step "restic"
if have restic; then ok "$(restic version | cut -d' ' -f1-2)"; else run apt-get update -qq; apt_install restic openssl; fi

step "Settings and password"
[ -d "$ETC" ] || run install -d -o root -g root -m 0700 "$ETC"
if [ ! -f "$ENVF" ]; then
  write_file "$ENVF" 0600 <<'EOF'
# Taskdesk backups (scripts/server/backup.sh, taskdesk-backup). root:root 0600. After a change run backup.sh again.
#
# Where: any restic repository. An S3-compatible bucket (AWS S3, Cloudflare R2, Backblaze B2, Wasabi, MinIO, ...):
#   RESTIC_REPOSITORY=s3:https://<endpoint>/<bucket>/restic
#   AWS_ACCESS_KEY_ID=
#   AWS_SECRET_ACCESS_KEY=
#   (AWS_DEFAULT_REGION=<region> for AWS itself)
# Or SFTP (sftp:user@host:/path, needs root's SSH key there) or a local disk (/mnt/backup/restic).
RESTIC_REPOSITORY=
#
# What and how long (defaults shown):
# BACKUP_PATHS="/srv/taskdesk/data /etc/taskdesk /home"
# BACKUP_KEEP="--keep-daily 7 --keep-weekly 4 --keep-monthly 6"
# BACKUP_TIME=03:15
# With an object lock / bucket lock rule of N days on the repository's data, snapshots, keys and config: a broken-into
# server can add data but cannot delete the last N days. Then set:
# BACKUP_LOCK_DAYS=14
EOF
  ok "$ENVF written: fill it in (sudoedit $ENVF), then run this again"
else
  ok "$ENVF exists"
fi
if [ -s "$PASSF" ]; then
  ok "$PASSF exists"
elif dry; then
  echo "    would make a random $PASSF (0600)"
else
  (umask 077 && openssl rand -base64 36 >"$PASSF")
  ok "$PASSF made: keep a copy in your password manager (sudo cat $PASSF), the backups are useless without it"
fi
dry || { chown root:root "$ENVF" "$PASSF"; chmod 0600 "$ENVF" "$PASSF"; }

write_file "$ETC/backup-excludes" 0644 <<'EOF'
# restic excludes (scripts/server/backup.sh). Rebuildable or re-clonable data stays out.
node_modules
.pnpm-store
.turbo
.next/cache
**/.claude/worktrees
**/.worktrees
/srv/taskdesk/app
/srv/taskdesk/work
/home/*/.cache
/home/*/.npm
/home/*/.local/share/pnpm
/home/*/.local/share/Trash
/home/*/.local/share/claude/versions
/home/*/.local/share/docker
/home/*/tmp
/var/lib/tdx
/srv/taskdesk/data/browser/profiles/*/*/Cache
/srv/taskdesk/data/browser/profiles/*/*/Code Cache
/srv/taskdesk/data/browser/profiles/*/*/Service Worker/CacheStorage
/home/*/.vscode-server
EOF
install_copy "$HERE/taskdesk-backup" /usr/local/sbin/taskdesk-backup 0750
ok "taskdesk-backup, $ETC/backup-excludes"

step "Timer"
TIME=03:15
if [ -r "$ENVF" ]; then
  t="$(sed -n 's/^BACKUP_TIME=//p' "$ENVF" | tail -1 | tr -d '"')"
  [[ $t =~ ^[0-2][0-9]:[0-5][0-9]$ ]] && TIME="$t"
fi
u=0
install_copy "$ROOT/deploy/taskdesk-backup.service" /etc/systemd/system/taskdesk-backup.service
changed && u=1
sed "s/^OnCalendar=.*/OnCalendar=*-*-* $TIME/" "$ROOT/deploy/taskdesk-backup.timer" | write_file /etc/systemd/system/taskdesk-backup.timer
changed && u=1
systemd_up && [ "$u" = 1 ] && run systemctl daemon-reload
repo="$(sed -n 's/^RESTIC_REPOSITORY=//p' "$ENVF" 2>/dev/null | tail -1)"
if [ -z "$repo" ]; then
  systemd_up && run systemctl disable --now taskdesk-backup.timer >/dev/null 2>&1 || true
  warn "not configured yet: RESTIC_REPOSITORY in $ENVF is empty (timer off)"
  exit 0
fi
run /usr/local/sbin/taskdesk-backup init
systemd_up && run systemctl enable --now taskdesk-backup.timer >/dev/null
ok "daily backup at $TIME to ${repo%%\?*}; first one now: sudo systemctl start taskdesk-backup && journalctl -u taskdesk-backup -f"
