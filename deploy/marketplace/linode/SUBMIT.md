# Submit Taskdesk to the Akamai (Linode) Marketplace

For the maintainers.

## Where it stands (read 2026-12-08)

- The apps live in https://github.com/akamai-compute-marketplace/marketplace-apps. Its `docs/CONTRIBUTING.md` says:
  "We are currently not receiving app submissions at this time." The old process (a pull request against `develop` with
  the app, the listing information and the assets) is struck through there.
- So a pull request now would very likely be closed. Recommended order:
  1. Ask first. Akamai points vendors to the Technology Partner Program
     (https://www.akamai.com/partners/technology-partner-program) and the Partner Referrals beta (API `POST /marketplace`,
     announced 2026-02-24); the deprecated repository names Linode support as the contact. Open an issue in the
     Akamai repository or write to the partner team: "We have a Quick Deploy App for Taskdesk, ready in your layout; are
     you taking submissions?"
  2. If yes: follow the steps below.
  3. If no: nothing is lost. [docs/deploy.md](../../../docs/deploy.md) already has Linode in its table (Add user data).

## Steps (the process as it was documented in `docs/CONTRIBUTING.md`)

1. Fork the repository, branch from `develop` (their text; check the default branch, it may be `main` now).
2. Copy `apps/linode-marketplace-taskdesk/` and `deployment_scripts/linode-marketplace-taskdesk/` from this folder.
   The `linode_helpers` submodule is theirs (`apps/linode_helpers`).
3. Add the listing information and assets below in a `.md` file and a zip (they asked for both in the pull request).
4. Add `DOCUMENTATION.md` next to the app's `README.md` (their guideline: distribution, suggested plan, login details,
   screenshots of the GUI). Taskdesk's text is in [../../../docs/deploy.md](../../../docs/deploy.md); reuse its
   sections "The machine" and "Your join code". Screenshots: the desktop app's start page and the welcome tour, demo
   data only.
5. Open the pull request; Akamai tests it with their CI (`linode-config.sh`, `test-vars.sh`) and publishes the
   StackScript (they fill in `STACKSCRIPT_ID`).

## Listing information

| Field | Value |
| --- | --- |
| App name | Taskdesk |
| Version number | latest (the installer takes the newest release) |
| Support URL | https://github.com/taskdeskdev/taskdesk/issues |
| Website | https://taskdesk.dev/ |
| Operating system | Ubuntu 24.04 LTS |
| Suggested plan | Dedicated or Shared 8 GB (4 vCPU, 8 GB RAM; `g6-standard-4`); minimum 4 GB (`g6-standard-2`); a team 16 GB |
| Open ports | 22/tcp, 443/tcp, 3478/udp, 41642/udp (the installer sets the instance firewall; a Cloud Firewall in front must allow them) |
| User defined fields | `mesh_host`: optional own domain for the Taskdesk network (an A record to the Linode); empty uses `<ip>.sslip.io` |
| Brand colors | pick from the Taskdesk logo (maintainers) |
| Logo | vector files in white and full color (maintainers; the app icon is `web/public/icon-512.png`, not vector) |

App description (100 to 125 words, Akamai edits it):

> Taskdesk is an open-source app for background coding agents. Every task is one Claude Code session that works until it
> is done or needs you. Run your own Taskdesk server on an Akamai Cloud compute instance and agents keep going around
> the clock while your laptop sleeps; you answer them from the Taskdesk desktop app for Windows, Linux and macOS, or
> from the phone app. The server brings its own private network: no Tailscale or other account and no VPN, and the web
> UI and the API are never on the public internet. Your devices join with a one-time code shown when you log in over
> SSH. Bring your own model account: Claude, Codex, OpenRouter and more. The first start takes 10 to 15 minutes while the
> installer runs.

## Before you open anything

- Test from a fork (see [README.md](README.md)): a real Linode, 15 minutes, a join from the desktop app.
- Re-run the local lint (README.md) after pulling Akamai's newest `requirements.txt`, `.ansible-lint` and `.yamllint`; copy
  theirs over ours when they changed.
- No private data in the pull request (public repository): no keys, hosts or addresses of ours.
