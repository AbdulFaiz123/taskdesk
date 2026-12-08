#!/bin/bash
# Installs Taskdesk into the image: everything scripts/bootstrap.sh installs with TASKDESK_IMAGE_BUILD=1 (Taskdesk,
# Node, Claude Code, Chrome, Docker, the multiplayer wrapper) and no network, person, key, task or sign-in. The first
# root login (files/etc/profile.d/taskdesk-first-login.sh) finishes the server. Environment: TASKDESK_IMAGE_BUILD=1 and
# TASKDESK_REF (optional) come from template.pkr.hcl.
set -euo pipefail

chmod 0644 /etc/profile.d/taskdesk-first-login.sh

# The installer is our own one-step script (scripts/bootstrap.sh, served as https://taskdesk.dev/install.sh).
# Download it to a file first, so a failed download cannot run half a script.
installer="$(mktemp)"
curl -fsSL --retry 5 --retry-delay 10 -o "$installer" https://taskdesk.dev/install.sh
bash "$installer"
rm -f "$installer"

printf '%s\n' 'Taskdesk is installed. Log in as root over SSH once: it finishes the setup and prints your join code.' >/etc/taskdesk/motd

# Nothing of the build machine stays in the image: no tasks, people, sign-ins or tokens.
systemctl stop taskdesk taskdesk-browser || true
rm -rf /srv/taskdesk/data/* /home/taskdesk/.claude/.credentials.json
rm -rf /var/lib/tailscale/tailscaled.state
