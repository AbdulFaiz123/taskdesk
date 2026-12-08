# Submit Taskdesk as a Hetzner Cloud App

For the maintainers.

## Where it stands (read 2026-12-08)

- Hetzner builds and lists its apps itself (their internal CI; `hetznercloud/apps` is a mirror of the Packer templates and
  metadata). Its README says: "we cannot accept large refactors or suggestions for new apps as of now. But we will let you
  know when this changes." I found no partner or vendor program, no submission form and no third-party apps in the
  catalog (`apps/hetzner/` holds only Hetzner's own: coolify, docker-ce, gitlab, jitsi, lamp, nextcloud, owncast,
  photoprism, prometheus-grafana, rustdesk, wireguard, wordpress).
- So there is nothing to "submit" to yet. Recommended order:
  1. Write to Hetzner (a Cloud support ticket or the contact in their docs) and ask whether third-party apps are
     planned or whether they take a request for a Taskdesk app. Offer this folder; it is in their layout.
  2. Until a yes: customers use the user data route in [docs/deploy.md](../../../docs/deploy.md) (Hetzner has its
     row there), or build their own snapshot with `build.sh` (README.md).
  3. If they say yes: open a pull request to `hetznercloud/apps` with `apps/hetzner/taskdesk/` from this folder (copy
     `../common/taskdesk-first-login.sh` into `files/etc/profile.d/`; drop our `apps/shared` stand-ins).

## What Hetzner fills in itself

`metadata.json` lacks two numbers only Hetzner has: `os_id` (their id of the Ubuntu 24.04 image) and
`recommended_server_type` (their id for the type they recommend; we recommend CX33). Also theirs: the logo in `images/`
(the app icon is `web/public/icon-512.png`; vector files from the maintainers), the documentation page on
docs.hetzner.com (they publish `README.md` and `README.de.md` there) and the deploy button
(`https://console.hetzner.cloud/deploy/taskdesk`).

## Listing information

| Field | Value |
| --- | --- |
| Name | Taskdesk |
| Version | latest (the server updates itself from Taskdesk's releases) |
| Operating system | Ubuntu 24.04 (amd64; arm64 works too, Hetzner builds both architectures) |
| Minimum type | CX23 (2 vCPU, 4 GB RAM) |
| Recommended type | CX33 (4 vCPU, 8 GB RAM) for one person; CX43 (8 vCPU, 16 GB) for a team |
| License | MIT |
| Website | https://taskdesk.dev/ |
| Support | https://github.com/taskdeskdev/taskdesk/issues |
| Documentation | https://github.com/taskdeskdev/taskdesk/blob/master/docs/deploy.md |
| Open ports | 22/tcp, 443/tcp, 3478/udp, 41642/udp (only matters with a Cloud Firewall) |
| Description EN / DE | in `metadata.json` |

Type names and sizes change; check https://docs.hetzner.com/cloud/servers/overview before sending anything.

## What a reviewer at Hetzner will want to know

- The image holds no secret, person or key; the first root login creates them (README.md). Generated values (the first
  person, the network's keys) are made on the server, as in their other apps.
- The build downloads from https://taskdesk.dev/install.sh, which clones https://github.com/taskdeskdev/taskdesk at the
  newest release. The result is therefore reproducible from public sources; pin a release with `-var taskdesk_ref=<tag>`.
- Maintenance: a new image per Taskdesk release is not needed (the server updates itself every 5 minutes by default);
  rebuild when the base system or the installer's steps change.
