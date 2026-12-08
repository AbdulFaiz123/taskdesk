# Taskdesk as a Hetzner Cloud App

A submission-ready copy of a Taskdesk app in the layout of Hetzner's public repository
[hetznercloud/apps](https://github.com/hetznercloud/apps) (`apps/hetzner/<app>/` with `template.pkr.hcl`, `metadata.json`,
`README.md`, `README.de.md`, `scripts/`, `files/`, `test.sh`). A person would pick "Taskdesk" under Apps when they
create a server in the Cloud Console and get a snapshot with everything installed.

Status: **needs Hetzner's agreement; they are not taking new apps at present** (see [SUBMIT.md](SUBMIT.md)). Until
then [docs/deploy.md](../../../docs/deploy.md) gives the same result with Cloud config (user data), and this folder
builds the same image as a snapshot in your own project (for yourself or your team: "app template" in Hetzner's words).

## What is in here

| Path | What |
| --- | --- |
| `apps/hetzner/taskdesk/` | The app in their layout. `template.pkr.hcl` builds on `ubuntu-24.04`, runs `scripts/taskdesk.sh` (our one-step installer with `TASKDESK_IMAGE_BUILD=1`: everything installed, no network, person, key or sign-in) and then the shared cleanup. `defaults.pkr.hcl` is a link to the shared file, as in their repository. `metadata.json` has the description and license. `test.sh` checks a server made from the image. |
| `apps/shared/` | Stand-ins for Hetzner's own `apps/shared` (`defaults.pkr.hcl`, `scripts/apt-upgrade.sh`, `scripts/cleanup.sh`). Their repository has these; a pull request would not carry ours. |
| `build.sh` | Local build in your project: copies [`../common/taskdesk-first-login.sh`](../common/taskdesk-first-login.sh) into `files/`, runs `packer init`, `validate` and `build`. |

Like the other images, the first interactive root login finishes the setup: the Taskdesk network (no account needed)
and a join code with a QR code ([docs/mesh.md](../../../docs/mesh.md)). First start after "Create server": under a minute
to boot, about a minute for that first login. (The user data route of docs/deploy.md instead takes 10 to 15 minutes, since
it installs at boot.)

Build size: the snapshot is built on `cx23` (40 GB disk) so it boots on every server type; Hetzner needs the target's
disk to be at least the snapshot's source disk. Check `df -h /` in the log if it ever grows near 40 GB.

## Build and test in your own project

```bash
export HCLOUD_TOKEN=...                                  # a project token with read and write (never commit it)
deploy/marketplace/hetzner/build.sh                       # snapshot "taskdesk-<date>"; TASKDESK_REF=<tag> for a release
hcloud server create --image <snapshot id> --type cx33 --location fsn1 --ssh-key <key> --name taskdesk-test
ssh root@<IP>                                             # the first login finishes the setup and prints the join code
```

Then join with the desktop app and run `deploy/marketplace/hetzner/apps/hetzner/taskdesk/test.sh` on the server.
`build.sh validate` checks the template only (`HCLOUD_TOKEN=dummy`).

Done here without a token: `packer init` and `packer validate` of the template (Packer 1.16.3, plugin hcloud 1.8.2,
both pinned; the plugin version is `= 1.8.2` in `apps/shared/defaults.pkr.hcl`) and shellcheck on the scripts. Nothing was built.

## Sources (read 2026-12-08)

- Layout, build and contribution policy: https://github.com/hetznercloud/apps (README: "we cannot accept large refactors or suggestions for new apps as of now")
- Apps overview for customers: https://docs.hetzner.com/cloud/apps/overview/
- Packer builder: https://developer.hashicorp.com/packer/integrations/hetznercloud/hcloud
