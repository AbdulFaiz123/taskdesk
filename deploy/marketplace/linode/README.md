# Taskdesk as an Akamai (Linode) Quick Deploy App

A submission-ready copy of a Taskdesk "Quick Deploy App" (what Linode called a Marketplace app, now "Akamai Quick Deploy
Apps") in the layout of the public repository
[akamai-compute-marketplace/marketplace-apps](https://github.com/akamai-compute-marketplace/marketplace-apps). A person
picks "Taskdesk" in Cloud Manager's Marketplace, enters at most one optional field (a domain) and gets a server that
installs itself. Until it is listed, [docs/deploy.md](../../../docs/deploy.md) gives the same result with a plain
Ubuntu Linode and "Add user data" (Linode: Create Linode > Add user data).

Status: **ready to submit, but Akamai is not taking submissions at present** (see [SUBMIT.md](SUBMIT.md)); the files are
also a working app you can test from your own fork today.

## What is in here

The two folders are copied into the same names of that repository (the old repository `linode/marketplace-apps` is
deprecated and read-only).

| Path | What |
| --- | --- |
| `apps/linode-marketplace-taskdesk/` | The Ansible playbooks: `provision.yml`, `site.yml`, the roles `common` (Update Packages helper), `taskdesk` (fetches and runs our installer, https://taskdesk.dev/install.sh, with `TASKDESK_NETWORK=mesh`), `post` (a MOTD line), plus `ansible.cfg`, `collections.yml`, `requirements.txt`, `.ansible-lint`, `.yamllint` copied from Akamai's current apps (their pinned versions) |
| `apps/linode-marketplace-taskdesk/README.md` | The app README in Akamai's format |
| `deployment_scripts/linode-marketplace-taskdesk/` | `taskdesk-deploy.sh` (the StackScript: one optional field, `mesh_host`, an own domain for the network), `linode-config.sh` and `test-vars.sh` (their CI's region, plan and variables) |

How it runs: the StackScript clones the app repository, builds a Python venv, installs the pinned Ansible, writes the
UDF into `group_vars/linode/vars` and runs `provision.yml` and `site.yml`. The `taskdesk` role does the real work
through our one-step installer, so a deploy always installs the newest Taskdesk release (the server updates itself
afterwards).

First start: 10 to 15 minutes (the install runs at first boot; Akamai Quick Deploy Apps have no image build).
`ssh root@<the IP>` then shows the join code with a QR code.

Deviations from Akamai's development guidelines (say so in the submission; Akamai decides):

- No limited sudo user and no `.credentials` file: Taskdesk's first person is made by a join code, and root SSH keeps
  its key login. Taskdesk's own installer sets the firewall, SSH policy and automatic updates instead of the UFW,
  Fail2Ban and Secure SSH helpers (they would fight over the same rules).
- The `taskdesk` role fetches our installer from https://taskdesk.dev/install.sh at deploy time instead of pinning a
  version in the playbook; the installer itself installs the newest release of the repository. Akamai may prefer a pinned release: set `TASKDESK_REF=<tag>` in the role's `environment`.

## Test it before submitting

You need a Linode account with an API token (never commit it). Without Akamai's repository you test from a fork:

1. Fork `akamai-compute-marketplace/marketplace-apps`, put the two folders in, push a branch (the fork is public, so
   no private data in it).
2. Create a Linode (Ubuntu 24.04, `g6-standard-4`) with a StackScript made from `taskdesk-deploy.sh`, and set
   `GH_USER=<your fork's owner>` and `BRANCH=<the branch>` (the StackScript reads both: see the lines under
   `#GH_USER=""`), so it clones your fork instead of Akamai's repository.
3. Wait 15 minutes, SSH in as root, join with the code.

Local checks that need no Linode (done here, pinned versions of Akamai's `requirements.txt`):

```bash
python3 -m venv /tmp/lint && /tmp/lint/bin/pip install ansible==14.5.0 ansible-lint==26.10.1 yamllint==1.38.0
# ansible.cfg points at ../linode_helpers/roles: clone Akamai's linode_helpers next to the app (or stub update_pkgs)
cd deploy/marketplace/linode/apps/linode-marketplace-taskdesk && /tmp/lint/bin/yamllint . && /tmp/lint/bin/ansible-lint
shellcheck deploy/marketplace/linode/deployment_scripts/linode-marketplace-taskdesk/*.sh
```

## Sources (read 2026-12-08)

- Akamai's repository and layout: https://github.com/akamai-compute-marketplace/marketplace-apps (README, `docs/DEVELOPMENT.md`, `docs/CONTRIBUTING.md`, the app `apps/linode-marketplace-opencode` as the template)
- Submissions: `docs/CONTRIBUTING.md` there says "We are currently not receiving app submissions at this time."
- The deprecated former home: https://github.com/linode/marketplace-apps (archived, points to the repository above)
- Akamai's partner programs (for a listing outside the open-source catalog): https://www.akamai.com/partners/technology-partner-program
