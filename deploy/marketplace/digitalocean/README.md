# Taskdesk 1-Click image for the DigitalOcean Marketplace

This folder builds the image behind a "Create Taskdesk Droplet" button in the DigitalOcean Marketplace. Until it is
listed there, [docs/deploy.md](../../../docs/deploy.md) gives the same result with a plain Ubuntu droplet and
[deploy/cloud-init.yaml](../../cloud-init.yaml).

## What the image is

- Ubuntu 24.04 with everything `scripts/bootstrap.sh` installs (`TASKDESK_IMAGE_BUILD=1`): Taskdesk in
  `/srv/taskdesk/app` from the clone `/opt/taskdesk-deploy`, Node, Claude Code, Google Chrome for the server browser,
  Docker, Tailscale (not signed in), the multiplayer wrapper.
- No tailnet, person, key, task or sign-in. DigitalOcean's `90-cleanup.sh` and `99-img-check.sh` run last (fetched at
  a fixed commit and checked by SHA-256 in `taskdesk.pkr.hcl`).
- `files/taskdesk-first-login.sh` goes to `/etc/profile.d/`: the first interactive root login runs
  `scripts/server/tailnet.sh`, which prints a Tailscale sign-in link, then puts the web UI on
  `https://taskdesk.<tailnet>.ts.net/` and makes the signed-in tailnet user the first person. A droplet created with
  user data from `deploy/cloud-init.yaml` (a Tailscale auth key) finishes by itself without a login.

## Build

```bash
export DIGITALOCEAN_TOKEN=…   # a write token of the team that publishes the image (never commit it)
packer init deploy/marketplace/digitalocean
packer build deploy/marketplace/digitalocean
# packer build -var taskdesk_ref=<tag> deploy/marketplace/digitalocean   # a given release
```

It makes a snapshot `taskdesk-<date>` in that team. Try it before submitting: create a droplet from the snapshot,
SSH in as root, follow the link, open the address it prints.

## Submit

1. Sign up as a vendor: https://marketplace.digitalocean.com/vendors (a company account).
2. In the vendor portal: a new 1-Click App, the snapshot from above, category "Developer Tools".
3. The listing: name Taskdesk, the website (https://linedesk.github.io/taskdesk-oss/), support link (GitHub issues),
   the "Getting started" text below, the minimum size `s-2vcpu-4gb` and the recommended `s-4vcpu-8gb`.
4. Each new release: build again and upload the new snapshot as a new version.

Getting started text for the listing:

> SSH into your droplet as root. Taskdesk asks you to sign in to Tailscale (free for personal use) with a link, puts
> itself on your tailnet and prints its address, `https://taskdesk.<your tailnet>.ts.net/`. Open it on a device in
> your tailnet: the welcome tour connects your model account (Claude, Codex, OpenRouter, ...) and the rest. Nothing is
> reachable from the public internet but SSH, which you can close once Tailscale SSH works
> (`sudo /srv/taskdesk/app/scripts/server/harden.sh --lockdown`).
