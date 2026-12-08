#!/bin/bash
# Stand-in for Hetzner's apps/shared/scripts/apt-upgrade.sh (same job).
set -e
apt -qqy update
apt -qqy -o Dpkg::Options::='--force-confdef' -o Dpkg::Options::='--force-confold' full-upgrade
apt-get -qqy clean
