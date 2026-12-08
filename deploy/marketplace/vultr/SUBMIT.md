# Submit Taskdesk to the Vultr Marketplace

For the maintainers. Vultr's own steps: https://docs.vultr.com/vultr-marketplace

## Before you start

1. Apply as a verified vendor: https://www.vultr.com/marketplace/become-a-verified-vendor/ (a company account).
2. In the customer portal: https://my.vultr.com/marketplace/ > Get Started Now, accept the Publisher Agreement, choose a
   vendor username.

## Steps

1. Create New App (https://my.vultr.com/marketplace/app/create/) and fill in the listing below.
2. Builds tab: "Build App Image From Vendor Data", base OS Ubuntu 24.04 LTS x64, paste the whole of
   [`vendor-data.sh`](vendor-data.sh) (plain ASCII, Unix line endings), Build App Image. (A snapshot build instead:
   `packer build deploy/marketplace/vultr`, add the snapshot, assign it as the build.)
3. Test: Deploy Image, plan `vc2-4c-8gb`, wait 15 minutes, `ssh root@<IP>`, join with the code
   ([README.md](README.md) has the check list).
4. Publish that build as Live, set the URL slug (`taskdesk`), preview the landing page, Make Public.
   Vultr then tests the app and answers by email; the app stays private until approved.
5. A new release needs nothing for the imageless app (the script installs the newest release at every deploy).

## Listing

| Field | Value |
| --- | --- |
| App name | Taskdesk |
| Description (one line) | Run Claude Code and other coding agents around the clock on your own server; answer them from the desktop app or your phone. |
| Operating system | Ubuntu 24.04 LTS x64 |
| Category | Developer Tools (also AI / Machine Learning if offered) |
| Website | https://taskdesk.dev/ |
| Support URL | https://github.com/taskdeskdev/taskdesk/issues |
| Support email | the maintainers' support address (fill in; not stored in this repository) |
| Source and license | https://github.com/taskdeskdev/taskdesk (open source) |
| Minimum plan | `vc2-2c-4gb` (2 vCPU, 4 GB RAM, 80 GB) |
| Recommended plan | `vc2-4c-8gb` (4 vCPU, 8 GB RAM, 160 GB) for one person; 8 vCPU / 16 GB for a team |
| Firewall | 22/tcp, 443/tcp, 3478/udp and 41642/udp reachable (the installer sets the instance firewall; a Vultr Firewall group, if one is attached, must allow them) |
| Application variables | none |

Plan sizes and prices change; check https://api.vultr.com/v2/plans before submitting.

### Readme (Markdown, public landing page)

> **Taskdesk** is an app for background coding agents. One task is one Claude Code session that works until it is done or
> needs you. Your own Taskdesk server keeps agents going while your laptop sleeps, and you answer them from the desktop
> app (Windows, Linux, macOS) or the phone app.
>
> - Installs itself on a fresh Ubuntu 24.04 instance in 10 to 15 minutes.
> - Brings its own private network: no Tailscale or other account, no VPN. The web UI and the API are never on the
>   public internet.
> - Bring your own model account: Claude (recommended), Codex, OpenRouter and more.
> - Open source: https://github.com/taskdeskdev/taskdesk

### App Instructions (Markdown, shown after deployment)

> 1. Wait about 15 minutes for the install. You can watch it: `ssh root@{{ip}}`, then `tail -f /var/log/taskdesk-bootstrap.log`.
> 2. `ssh root@{{ip}}` shows a join code (`taskdesk://join?...`) and a QR code.
> 3. Install the Taskdesk desktop app (https://github.com/taskdeskdev/taskdesk/releases/tag/desktop) or the phone app,
>    paste or scan the code, and you are in as the server's admin. The welcome tour connects your model account.
> 4. A new code any time: `sudo taskdesk-join`.
>
> If the app cannot reach the server, make sure 443/tcp, 3478/udp and 41642/udp are open in any Vultr Firewall group.
> Guide: https://github.com/taskdeskdev/taskdesk/blob/master/docs/deploy.md

### Images

Icon: the Taskdesk app icon (`web/public/icon-512.png`). Gallery: 800x500 px (8:5), JPG, GIF or PNG, demo data only.
Not in this repository yet; the maintainers add them in the portal.
