# Taskdesk in the Vultr Marketplace

This folder prepares the "Taskdesk" app for the [Vultr Marketplace](https://www.vultr.com/marketplace/). A person picks
Taskdesk in the catalog when they deploy an instance and gets a server that installs itself. Until it is listed,
[docs/deploy.md](../../../docs/deploy.md) gives the same result with a plain Ubuntu 24.04 instance and the user data
field (Vultr: Additional features > Enable Cloud-Init User-Data).

Status: ready to submit, needs a Vultr vendor account. Nothing here was built or submitted from this repository
(a build needs the vendor account's API key).

## Two ways, and which one to take

Vultr offers two build types for a Marketplace app: a snapshot, or "imageless" from cloud-init Vendor Data. Vultr
"recommends building imageless apps from Vendor Data whenever possible"
([Build an image from Vendor Data](https://docs.vultr.com/platform/marketplace/build-images/build-an-image-from-vendor-data)).
We prepared both:

| | Imageless (recommended) | Snapshot (optional) |
| --- | --- | --- |
| File | [`vendor-data.sh`](vendor-data.sh) | [`taskdesk.pkr.hcl`](taskdesk.pkr.hcl) (Packer) |
| What Vultr stores | a script | an image of a built server |
| First start | 10 to 15 minutes (the install runs at boot) | about 2 to 3 minutes |
| Upkeep | none: the script always installs the newest release | build and upload a new snapshot per release (the server updates itself afterwards, so an old snapshot only starts a bit slower) |
| Risks | a slow first boot; the instance needs internet (GitHub, Let's Encrypt) | Vultr wants the smallest filesystem and builds on the `marketplace-2c-2gb` plan (8 GB disk by their docs); our install (Node, Claude Code, Chrome, Docker) may not fit: check `df -h /` in the build log and try the plan `vc2-2c-4gb` (`-var plan_id=vc2-2c-4gb`) |

Recommendation: submit the imageless app first. It needs no build pipeline and no token, and the first-boot time is
the same as every other way to deploy Taskdesk today. Add the snapshot later only if the 10 to 15 minutes cost sign-ups.

## What the app does

- Base OS: Ubuntu 24.04 LTS x64 (Vultr OS id 2284, `GET https://api.vultr.com/v2/os`).
- Imageless: `vendor-data.sh` runs through cloud-init at the first boot, calls the one-step installer
  (`scripts/bootstrap.sh`, served as https://taskdesk.dev/install.sh) with `TASKDESK_NETWORK=mesh` and sets up the
  Taskdesk network ([docs/mesh.md](../../../docs/mesh.md): no account needed). `ssh root@<the IP>` then shows a join
  code with a QR code for the desktop app or the phone app. Progress: `/var/log/taskdesk-bootstrap.log`.
- Snapshot: the same installer with `TASKDESK_IMAGE_BUILD=1` (everything installed, no network, no person, no key),
  plus [`../common/taskdesk-first-login.sh`](../common/taskdesk-first-login.sh): the first root login finishes the
  setup. Vultr's own `clean_system` (pinned by commit and SHA-256 in the template) wipes keys, logs and the machine id.
- A customer's own user data merges with vendor data and wins ([cloud-init on Vultr](https://docs.vultr.com/how-to-deploy-a-vultr-server-with-cloudinit-userdata)),
  so someone who wants Tailscale puts `TASKDESK_NETWORK=tailscale` and `TS_AUTHKEY` in their user data as in docs/deploy.md.

## Check before submitting

```bash
shellcheck deploy/marketplace/vultr/vendor-data.sh
packer init deploy/marketplace/vultr && packer validate deploy/marketplace/vultr   # needs VULTR_API_KEY set (any value)
```

Try the real thing in your own Vultr account first:

1. Imageless: create the app (steps in [SUBMIT.md](SUBMIT.md)) but keep it private, paste `vendor-data.sh`, build,
   then Deploy Image with a `vc2-4c-8gb` plan. Wait 15 minutes, SSH in as root, join with the code.
2. Snapshot: `export VULTR_API_KEY=...; packer init deploy/marketplace/vultr; packer build deploy/marketplace/vultr`
   (add `-var taskdesk_ref=<tag>` for a release). It makes a snapshot "Taskdesk <date>"; deploy it, SSH in as root.

Vultr's API only lets a key work from addresses on the account's API access list (Account > API): add the build
machine's address first.

## Sources (read 2026-12-08)

- Vendor program and publish steps: https://docs.vultr.com/vultr-marketplace
- Imageless build: https://docs.vultr.com/platform/marketplace/build-images/build-an-image-from-vendor-data
- Image requirements (small filesystem, cloud-init 21.2+, the `vultr` kernel option): https://docs.vultr.com/platform/marketplace/build-images/check-the-requirements
- Vultr's example repository (packer-example, helper-scripts, vultr-imageless): https://github.com/vultr/vultr-marketplace
- Packer plugin (v2.7.0, pinned): https://github.com/vultr/packer-plugin-vultr
