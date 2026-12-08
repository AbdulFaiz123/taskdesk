#!/bin/bash
# Run on a server made from the image, as root, after the first login finished the setup (join code printed).
set -uexo pipefail

systemctl is-active --quiet taskdesk
[[ "$(head -1 /etc/taskdesk/network)" == mesh ]]
[[ -s /srv/taskdesk/data/people.json ]]
/srv/taskdesk/app/scripts/doctor-server.sh
