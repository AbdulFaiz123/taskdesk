# Taskdesk Quick Deploy App

[Taskdesk](https://taskdesk.dev/) is an open-source app for background coding agents. One task is one Claude Code
session that works until it is done or needs you. This Quick Deploy App installs your own Taskdesk server on an
Ubuntu 24.04 Linode, so agents keep working while your laptop sleeps, and you answer them from the Taskdesk desktop app
(Windows, Linux, macOS) or the phone app.

The server brings its own private network, the Taskdesk network: no Tailscale or other account, no VPN. The web UI and
the API are never on the public internet. Your devices join it with a one-time code.

## Software Included

| Software  | Version   | Description   |
| :---      | :----     | :---          |
| Taskdesk | newest release | Server for background coding agents (installed to `/srv/taskdesk`, kept up to date by a timer) |
| Claude Code | pinned by Taskdesk | The agent that runs each task |
| Node.js | pinned by Taskdesk | Runs the Taskdesk service |
| Google Chrome | stable | The server browser agents use |
| Docker | distribution package | For agent work that needs containers |
| Headscale | pinned by Taskdesk | The Taskdesk network's coordination server and relay (443/tcp, 3478/udp) |

**Supported Distributions:**

- Ubuntu 24.04 LTS

## Linode Helpers Included

| Name  | Action  |
| :---  | :---    |
| Update Packages   | The Update Packages module performs apt update and upgrade actions as root.  |

Taskdesk's installer does the rest of the hardening itself (a firewall with only SSH and the network's ports, automatic
security updates, SSH with keys only where that cannot lock you out), so the UFW, Fail2Ban, Secure SSH and sudo user
helpers are not used.

## Deployment Details

The install takes 10 to 15 minutes. Watch it with `tail -f /var/log/taskdesk-bootstrap.log` over SSH.

There is no generated password and no sudo user: you log in as `root` with the SSH key you gave Akamai. The login
message shows a join code (`taskdesk://join?...`) and a QR code. A new code any time: `sudo taskdesk-join`.

## Join from your device

1. Install the Taskdesk desktop app (https://github.com/taskdeskdev/taskdesk/releases/tag/desktop) or the phone app.
2. Paste the join code into the app's start page, or scan the QR code with the phone app.
3. You are in as the server's admin. The welcome tour connects your model account (Claude, Codex, OpenRouter, ...).

## Resources

- [Taskdesk guide: your own server](https://github.com/taskdeskdev/taskdesk/blob/master/docs/deploy.md)
- [Support](https://github.com/taskdeskdev/taskdesk/issues)
