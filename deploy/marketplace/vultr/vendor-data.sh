#!/bin/bash
# Taskdesk as an "imageless" Vultr Marketplace app: this whole script goes into the "Build App Image From Vendor Data"
# field of the app's Builds tab (Vultr Console > Marketplace > your app > Builds), base OS Ubuntu 24.04 LTS x64.
# Vultr runs it through cloud-init at the first boot of every instance made from the app. It installs Taskdesk with the
# one-step installer (scripts/bootstrap.sh, https://taskdesk.dev/install.sh) and sets up the Taskdesk network (no
# account needed). After 10 to 15 minutes `ssh root@<the IP>` shows a join code with a QR code for the desktop app or
# the phone app. Progress: /var/log/taskdesk-bootstrap.log. Same as deploy/user-data.sh; keep them in step.
# Plain ASCII and Unix line endings only (carriage returns break scripts on Linux).
set -eu
export TASKDESK_NETWORK=mesh
curl -fsSL --retry 5 --retry-delay 10 https://taskdesk.dev/install.sh | bash
