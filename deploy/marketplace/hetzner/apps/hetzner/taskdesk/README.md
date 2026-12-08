# Hetzner Cloud Taskdesk

This app contains a ready-to-use [Taskdesk](https://taskdesk.dev/) server: an open-source app for background coding
agents (Claude Code and others) that keep working around the clock while your laptop sleeps. You answer them from the
Taskdesk desktop app (Windows, Linux, macOS) or the phone app.

You can install it via the [Hetzner Cloud Console](https://console.hetzner.cloud) or the
[Hetzner Cloud API](https://docs.hetzner.cloud/#servers-create-a-server).

## What is installed

- Taskdesk (`/srv/taskdesk/app`, updated by itself every few minutes from its releases), with each person's agents
  running as their own Linux user.
- Node.js, Claude Code, Google Chrome (the server browser), Docker, the Tailscale client (not signed in).
- Nothing else: no network, person, key or sign-in is set up in the image.

## Getting started

Create your server in the Cloud Console, choose the app **Taskdesk**, a type with at least 2 vCPU and 4 GB RAM (4 vCPU
and 8 GB recommended) and add your SSH key.

1. Log in as `root` over SSH. The first login finishes the setup (about a minute): Taskdesk builds its own private
   network for your devices (no Tailscale or other account needed) and prints a **join code** with a QR code.
2. Install the Taskdesk desktop app (<https://github.com/taskdeskdev/taskdesk/releases/tag/desktop>) or the phone app,
   paste or scan the code, and you are in as the server's admin. The welcome tour connects your model account (Claude,
   Codex, OpenRouter, ...).
3. A new code any time: `sudo taskdesk-join`.

There is no generated password. If you create the server without an SSH key, Hetzner mails you a root password as for
every image.

## Firewall

If you attach a Cloud Firewall, allow inbound 22/tcp, 443/tcp, 3478/udp and 41642/udp, or your devices cannot reach the
server. The web UI and the API are never on the public internet; only the network's coordination server and SSH are.

## Resources

- [Guide: your own Taskdesk server](https://github.com/taskdeskdev/taskdesk/blob/master/docs/deploy.md)
- [Taskdesk on GitHub](https://github.com/taskdeskdev/taskdesk), support: [issues](https://github.com/taskdeskdev/taskdesk/issues)
