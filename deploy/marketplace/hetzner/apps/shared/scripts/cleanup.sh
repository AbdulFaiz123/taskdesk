#!/bin/bash
# Stand-in for Hetzner's apps/shared/scripts/cleanup.sh (theirs does the same and more): nothing of the build machine
# stays in the image. Unique values (machine id, SSH host keys, cloud-init instance state) come back on first boot.
set -eux

chmod 1777 /tmp

echo "==> Removing machine ID"
truncate -s0 /etc/machine-id
rm -f /var/lib/dbus/machine-id

echo "==> Cleaning up leftover dhcp leases"
rm -f /var/lib/dhcp/* 2>/dev/null || true

apt-get -y autoremove
apt-get -qqy clean
rm -rf /var/lib/apt/lists/*

echo "==> Removing logs, history, SSH keys and instance state"
cat /dev/null >/root/.bash_history
find /var/log -type f -exec truncate -s 0 {} \;
rm -rf /var/log/*.gz /var/log/*.[0-9] /var/lib/cloud/instances/*
rm -f /root/.ssh/authorized_keys /etc/ssh/ssh_host_*
# timers must not run at once on the first boot
rm -f /var/lib/systemd/timers/*

echo "==> Cleaning up tmp"
rm -rf /tmp/* /var/tmp/* || true

sync
