# Taskdesk in provider marketplaces

The goal: a person picks "Taskdesk" in a provider's catalog and gets a server that starts in minutes. Everything here is
**prepared, not submitted** (a submission is outward-facing: the maintainers do it, with the provider account). The
steps for each provider are in its folder: `README.md` (what the listing is, build, test) and `SUBMIT.md` (where to
submit, the listing text, sizes, support link). Until a listing is live, [docs/deploy.md](../../docs/deploy.md) gives the
same result with the provider's user data field.

Research date: 2026-12-08. Vendor programs change; each README names its sources.

## Overview

| Provider | Type | Status | Time to first login | Folder |
| --- | --- | --- | --- | --- |
| DigitalOcean | 1-Click App, Packer snapshot | ready to submit; needs a vendor account and a build token | about 2 to 3 minutes | [digitalocean/](digitalocean/) |
| Vultr | Imageless app (cloud-init vendor data), optional Packer snapshot | ready to submit; needs a vendor account (verified vendor application) | imageless 10 to 15 minutes; snapshot about 2 to 3 | [vultr/](vultr/) |
| Akamai (Linode) | Quick Deploy App (Ansible + StackScript) | files ready; **Akamai takes no submissions at present**: ask first | 10 to 15 minutes | [linode/](linode/) |
| Hetzner Cloud | App (Packer snapshot) in the layout of `hetznercloud/apps` | files ready; **Hetzner takes no new apps at present**: ask first; works as your own snapshot today | about 2 minutes | [hetzner/](hetzner/) |
| Hostinger | none: no template or catalog program | no listing possible (see below) | one pasted line or the post-install script, 10 to 15 minutes | none |
| AWS Marketplace / Lightsail | AMI product | assessed, no files (see below) | n/a | none |
| Google Cloud Marketplace | VM product | assessed, no files (see below) | n/a | none |

"Time to first login" is until `ssh root@<IP>` shows the join code. Snapshot images only run the last step there (the
Taskdesk network setup, about a minute); imageless and Ansible apps run the whole install at first boot (10 to 15
minutes, [docs/deploy.md](../../docs/deploy.md)). Times are estimates until a build was done: nothing was built from
this repository (builds need provider tokens).

## What is shared

- [`common/taskdesk-first-login.sh`](common/taskdesk-first-login.sh): goes to `/etc/profile.d/` of every snapshot image
  (DigitalOcean, Vultr snapshot, Hetzner). The first interactive root login runs `scripts/server/mesh-first.sh` (the
  Taskdesk network, the first person, a join code with a QR code) or, with `/etc/taskdesk/network` set to `tailscale`,
  `scripts/server/tailnet.sh`.
- The installer: `scripts/bootstrap.sh`, served as https://taskdesk.dev/install.sh. Snapshot builds run it with
  `TASKDESK_IMAGE_BUILD=1` (install everything, set up no network, no person, no key); imageless and Ansible apps run it
  as it is, with `TASKDESK_NETWORK=mesh`.
- Support link: https://github.com/taskdeskdev/taskdesk/issues. Website: https://taskdesk.dev/.
- Sizes: minimum 2 vCPU and 4 GB RAM, recommended 4 vCPU and 8 GB RAM (one person), 8 vCPU and 16 GB for a team.

## Supply chain in the builds

Packer templates pin their plugin to an exact version out for at least 3 days (DigitalOcean 1.4.1, Vultr 2.7.0,
hcloud 1.8.2) and every script fetched from a provider's repository is pinned by commit and checked by SHA-256 before it
runs (DigitalOcean's `90-cleanup.sh` and `99-img-check.sh`, Vultr's `vultr-helper.sh`). The Linode app's Python and Ansible
versions are Akamai's own pins from their current apps. Our installer itself comes from https://taskdesk.dev/install.sh,
which cannot carry a fixed hash (it changes with every release); pin a release with `TASKDESK_REF=<tag>` where that
matters.

## Checks done here

`packer init` and `packer validate` of the DigitalOcean, Vultr and Hetzner templates (Packer 1.16.3, downloaded and
checked against HashiCorp's `SHA256SUMS`; dummy tokens, nothing built), `packer fmt -check`, `shellcheck` on every shell
script, `yamllint` and `ansible-lint` (profile `production`, Akamai's own config) on the Linode playbooks with Akamai's
pinned versions. Not done: any build or deploy (tokens), and any submission.

## Providers without a listing path

### Hostinger

No vendor or partner program for VPS OS templates, and none for the Docker catalog (the Docker Manager's application
catalog). What exists is the Developers Partner Program: maintainers of public GitHub projects get a "Deploy on
Hostinger" button for their README (VPS: "Docker Compose apps"), a commission of 20 % of the first purchase of each
referred customer, and may be "featured in Hostinger's app catalog". Source: https://www.hostinger.com/open-source-partners
(no contact address; the program's payout terms are "confirmed before launch", so it may not be live). Hostinger's
support pages describe only the templates it offers itself ([VPS OS and templates](https://www.hostinger.com/support/vps/vps-os-and-templates/)).

Assessment: a native listing is not possible. Two options, neither urgent: (1) join the Developers Partner Program when
it is live: it needs a Docker Compose file of Taskdesk, which does not exist yet (the server runs systemd units, not
containers), so it means building one; (2) keep the one-line installer in docs/deploy.md (hPanel's browser terminal).
Recommendation: do (2) only for now.

### AWS Marketplace and Lightsail

Effort: high (about 1 to 2 weeks plus waiting). Requirements, from
https://docs.aws.amazon.com/marketplace/latest/userguide/product-and-ami-policies.html:

- A seller registration with tax and bank information, also for free products; an AMI built in us-east-1, region-agnostic,
  EBS-backed, with no encrypted snapshots; the name starts with the seller name; at most two years old.
- The AMI passes AWS's scan (no critical or high unpatched vulnerabilities), re-scanned continuously, and must be
  rebuilt when it falls out of date. Needs a rebuild process per release or quarterly.
- SSH policy: no password logins, no authorized keys in the image, SSH reachable by their scanner; users get sudo. Our
  first-login wizard needs a root shell; on Ubuntu AMIs the user is `ubuntu`, so the wizard must also run for `sudo -i`.
- "For Launch from Website, the AMI can't require customer or user data at instance creation to function": satisfied by the
  wizard. Software downloaded at first boot must be disclosed in the usage instructions (the join step downloads Headscale,
  the one-step installer needs internet).
- Open-source repackaging has extra rules (the logo matches the seller's company logo).

Lightsail: no third-party blueprints (Lightsail's blueprints are AWS-packaged; the Bitnami ones end updates on 2026-05-19).
Since 2026-08-19 "select" AWS Marketplace AMIs can be launched on Lightsail; the announcement names Windows Server, SQL Server
Express, Ubuntu, cPanel & WHM and Plesk and does not define who is eligible
(https://aws.amazon.com/about-aws/whats-new/2026/08/aws-marketplace-launch-ami-amazon-lightsail). Today the Lightsail path
is the launch script in docs/deploy.md.

Recommendation: not now. EC2 and Lightsail customers are served by the user data script. Revisit when sign-ups from AWS users
justify a rebuild pipeline; then start with a free AMI product, `arm64` and `amd64`.

### Google Cloud Marketplace

Effort: high (weeks; Google says some reviews take up to two weeks, pricing review up to four business days). Requirements,
from https://docs.cloud.google.com/marketplace/docs/partners/vm:

- Join the Google Cloud Partner Network, accept the Marketplace Vendor Agreement as Partner Admin, fill in the Onboarding
  Validation Form and the Project Info Form for Producer Portal access.
- The product must run on Compute Engine from a Cloud Marketplace-hosted image with the attached Compute Engine license,
  comply with the Cloud Marketplace open source policy, ship a deployment package, and carry a consumption label.
- Vendor-hosted documentation; critical security issues fixed.

Recommendation: not now. It is the largest process of the three clouds and reaches the audience that already has the
user data route (docs/deploy.md has the Google Cloud row). Revisit with a partner contact at Google.

## Recommended order

1. Submit DigitalOcean (the image and README are done) and Vultr (imageless needs no build).
2. Write to Akamai and Hetzner (a short message each, see their SUBMIT.md) and ask whether they take the app.
3. Build the DigitalOcean snapshot and the Hetzner snapshot once each in a test account to measure the real first-login time
   and fill in the table above.
