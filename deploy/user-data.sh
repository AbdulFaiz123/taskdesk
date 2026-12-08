#!/bin/bash
# Taskdesk on a new server, as a plain shell script: for providers whose first-boot field takes a script, not
# #cloud-config (Hostinger's post-install script, AWS Lightsail's launch script, UpCloud's initialization script), and
# for every cloud-init field too (cloud-init runs a script that starts with #!). Same result as deploy/cloud-init.yaml.
# Use it on a fresh Ubuntu 24.04 machine and add your SSH key as usual. After 10 to 15 minutes, `ssh root@<the IP>`
# shows a join code with a QR code for the desktop app or the phone app. Progress: /var/log/taskdesk-bootstrap.log.
# Tailscale instead: put TASKDESK_NETWORK=tailscale and TS_AUTHKEY=tskey-auth-… (a pre-approved key) on the env line.
# The guide: https://github.com/taskdeskdev/taskdesk/blob/master/docs/deploy.md
set -eu
export TASKDESK_NETWORK=mesh
curl -fsSL --retry 5 --retry-delay 10 https://taskdesk.dev/install.sh | bash
