# Taskdesk on your own server, in one step

Your own Taskdesk server works around the clock: agents keep going while your laptop sleeps, and you answer them from
the browser, the desktop app or your phone. It runs on any cloud machine with Ubuntu 24.04 and is reached only through
your own [Tailscale](https://tailscale.com) network (free for personal use): nothing of it is on the public internet.

You need:

- A cloud account (DigitalOcean, Hetzner, Vultr, Linode, AWS, ... any provider with Ubuntu 24.04).
- A free Tailscale account, with Tailscale on the device you open Taskdesk on (laptop or phone).
- A model account for the agents: a Claude subscription (recommended), or Codex, OpenRouter, ... The welcome tour
  connects it after the install.

About 15 minutes, most of it waiting.

## 1. A Tailscale auth key

Open [Tailscale › Settings › Keys](https://login.tailscale.com/admin/settings/keys) and **Generate auth key**:
leave "Reusable" and "Ephemeral" off, turn "Pre-approved" on, no tags. Copy the key (`tskey-auth-…`). It works once and
only for this one server.

With Tailnet Lock on, sign the new machine afterwards (`tailscale lock sign …`, the admin console shows the command).

## 2. The machine

Pick a size with **4 vCPU and 8 GB RAM** (2 vCPU / 4 GB is the least; a team wants 8 vCPU / 16 GB), **Ubuntu 24.04**,
any region near you, and paste [deploy/cloud-init.yaml](../deploy/cloud-init.yaml) with your key in place of
`tskey-auth-REPLACE-ME` into the user data field:

```yaml
#cloud-config
write_files:
  - path: /root/.taskdesk-bootstrap.env
    permissions: '0600'
    content: |
      TS_AUTHKEY=tskey-auth-REPLACE-ME
      TASKDESK_HOSTNAME=taskdesk
runcmd:
  - [bash, -c, 'set -a; . /root/.taskdesk-bootstrap.env; set +a; curl -fsSL https://linedesk.github.io/taskdesk-oss/install.sh | bash; rm -f /root/.taskdesk-bootstrap.env']
```

| Provider | Where | Size (4 vCPU, 8 GB) | About |
| --- | --- | --- | --- |
| DigitalOcean | [Create Droplet](https://cloud.digitalocean.com/droplets/new?image=ubuntu-24-04-x64&size=s-4vcpu-8gb) → Advanced options → Add initialization scripts | `s-4vcpu-8gb` (Basic, Regular) | $48 / month |
| Hetzner | [Cloud console](https://console.hetzner.cloud/) → your project → Add server → Cloud config | CX33 or CPX31 | €7–17 / month |
| Vultr | [Deploy](https://my.vultr.com/deploy/) → Cloud Compute → Additional features → Cloud-init user data | 4 vCPU, 8 GB | $40–48 / month |
| Linode (Akamai) | [Create Linode](https://cloud.linode.com/linodes/create) → Add user data | Linode 8 GB | $48 / month |
| AWS EC2 | Launch instance → Advanced details → User data | `t3.large` or bigger | ~$60 / month |

Add your SSH key as usual (you will not need the password). Prices change; check the provider.

## 3. Open Taskdesk

After 10 to 15 minutes the machine shows up in your [Tailscale machines](https://login.tailscale.com/admin/machines)
as `taskdesk`. Open **https://taskdesk.\<your tailnet\>.ts.net/** on a device in your tailnet (the Machines page shows
the full name). The welcome tour connects your model account and walks you through the rest: GitHub for your repos,
the server browser for sign-ins, passwords from your password manager, the mobile app.

You are the server's first person and its admin (your Tailscale login). Others join with
`sudo /srv/taskdesk/app/scripts/add-person.sh <id> --login <their Tailscale login>` ([SETUP.md](../SETUP.md),
"Several people").

Watching the install: `ssh root@taskdesk` (Tailscale SSH) and `tail -f /var/log/taskdesk-bootstrap.log`. Every SSH
login shows the address and the update command.

## A server you already have

On a fresh Ubuntu 24.04 machine, over SSH:

```bash
curl -fsSL https://linedesk.github.io/taskdesk-oss/install.sh | sudo bash
```

It asks you to sign in to Tailscale with a link, installs, and prints the address to open. With an auth key it asks
nothing: `curl -fsSL https://linedesk.github.io/taskdesk-oss/install.sh | sudo TS_AUTHKEY=tskey-auth-… bash`.

Before you run a script from the internet as root, read it:
[scripts/bootstrap.sh](../scripts/bootstrap.sh) (it clones this repository to `/opt/taskdesk-deploy` and runs
[scripts/install-server.sh](../scripts/install-server.sh) and [scripts/server/tailnet.sh](../scripts/server/tailnet.sh)).

## What the install does

1. Clones Taskdesk to `/opt/taskdesk-deploy`, on the newest release (`TASKDESK_UPDATE_CHANNEL=trunk` follows every
   merge instead).
2. Installs Tailscale and joins your tailnet as `taskdesk` with Tailscale SSH on.
3. Runs [scripts/install-server.sh](../scripts/install-server.sh): Node, Claude Code, Google Chrome for the server
   browser, Docker, the systemd units, each person's agents as their own Linux user; and the base hardening
   (automatic security updates, a firewall that lets in only SSH and Tailscale, SSH with keys only).
4. Runs [scripts/server/tailnet.sh](../scripts/server/tailnet.sh): the web UI on `https://taskdesk.<tailnet>.ts.net/`
   over HTTPS (tailnet only) and you as the first person.

Afterwards:

- **Update:** `sudo /opt/taskdesk-deploy/scripts/update-server.sh` (working tasks resume after a restart).
- **Check:** `sudo /srv/taskdesk/app/scripts/doctor-server.sh`.
- **Close public SSH** once `ssh root@taskdesk` over Tailscale works: `sudo /srv/taskdesk/app/scripts/server/harden.sh --lockdown`.
- **Backups, memory limits, quiet reboots:** [SETUP.md](../SETUP.md), "Optional server scripts".

## When something is off

- **The machine is not in Tailscale after 15 minutes:** the key was used, expired or needs approval (device approval
  or Tailnet Lock in your tailnet). SSH in with the public address and run `sudo /opt/taskdesk-deploy/scripts/server/tailnet.sh`:
  it prints a sign-in link instead.
- **The address answers 403:** you opened it on the server itself, or under another name. Use the name from the
  Machines page, on another device.
- **Install errors:** `/var/log/taskdesk-bootstrap.log`. Running the one-liner again is safe; it goes on where it stopped.
- **A tagged machine** (an auth key with tags) has no owner: run `sudo TASKDESK_OWNER_LOGIN=<your Tailscale login> /opt/taskdesk-deploy/scripts/server/tailnet.sh`.

Every step by hand, with all options: [SETUP.md](../SETUP.md), "Server".
