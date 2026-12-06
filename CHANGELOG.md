# Changelog

What changed for the person who uses Taskdesk. Versions follow [semantic versioning](https://semver.org); releases are tagged `vX.Y.Z`. How releases are made: [docs/RELEASING.md](docs/RELEASING.md).

## Unreleased

## 0.2.0 (2026-12-06)

- Desktop app for Windows (installer, updates itself), an Android app (preview) next to the iPhone app, and a website with a guide for your own server.
- First run on a server: an admin signs in to Claude right in the welcome tour, a GitHub step signs the agents in with a device code, and Settings › Passwords adds a password vault without a Mac. The checklist starts with what a fresh server needs.
- Website logins: Bitwarden (also Vaultwarden) and KeePassXC next to 1Password. Sites with "Sign in with Google / Microsoft / Apple" work: the agent uses that account's login on the provider's sign-in page.
- Engines as equals: Claude Code, Codex and Google Antigravity share one table of what each can do; Codex runs as the owner on a shared server.
- Bots (a job, a budget, a team and wake-ups), to-dos and Later and Workflows as pages, several Macs per server, voice messages, previews kept per task.
- Your own server in one step: the one-liner from [docs/deploy.md](docs/deploy.md) on a fresh Ubuntu 24.04 machine, or [deploy/cloud-init.yaml](deploy/cloud-init.yaml) with a Tailscale auth key pasted when you create it (DigitalOcean, Hetzner, Vultr, Linode, AWS). It joins your tailnet, installs, hardens, puts the web UI on `https://taskdesk.<tailnet>.ts.net/` and makes you the first person; the welcome tour does the rest. `scripts/server/tailnet.sh` does the tailnet part alone. A DigitalOcean Marketplace image is ready to build in `deploy/marketplace/digitalocean`.
- Several Macs (server): pair more than one Mac with the server, for example a MacBook Air and a MacBook Pro. A new Mac no longer replaces the paired one: ⇧D lists every Mac with its state, "Make default" and "Forget this Mac". `run_on_mac` takes `mac` (a name or id) to pick one; without it the default Mac runs it. Cards, the queue for an offline Mac and the Mac guard work per Mac. Macs that an earlier version kept quiet after a replacement may ask once more.
- Setup (Mac): a Claude account counts as connected only when Claude Code says its login works (`claude auth status`), not when an expired login still shows a name. So the first-start tour cannot be skipped with an expired login. The setup agent never offers "Later" or "No" for the model account. The "Allow Taskdesk on this Mac" screen is also in the welcome tour you can open again from ⌘K (Mac app).
- Setup: connecting a model account is the only mandatory step. On first start the welcome tour cannot be skipped until a model is connected, and the model account has no "Later" or "No" in the checklist. Every other checklist item is optional.
- Setup checklist (Mac): two new items, "Chrome for agents" (Chrome and the `chrome-devtools` connector; the person switches on remote debugging once) and "Dictation" (optional; ticks itself when the speech models are installed).
- Computer use comes with the install: `install.sh` installs Cua Driver (and its connector) on every Mac. The welcome tour has a new screen, "Allow Taskdesk on this Mac": Accessibility, Input Monitoring, Microphone, Notifications and Cua Driver's Accessibility and Screen Recording, each with its state and one button. The setup checklist's "Computer use" item is no longer optional and ticks only when both Cua Driver permissions are on.
- Mac app: the preview next to the chat also shows pages on your Mac (`http://localhost:<port>`) and on your tailnet (`*.ts.net`), not only claude.ai artifacts. Any other page shows an "Open in Chrome" note instead of a spinner that never stops.
- Update channels: `stable` (the newest release, the default for new installs) and `trunk` (every merge). Set with `~/.taskdesk/update-channel` (server: `/etc/taskdesk/update-channel`) or `TASKDESK_UPDATE_CHANNEL`.
- `pnpm licenses:check`: fails on dependencies with a copyleft or unknown license that are not a reviewed exception.
- Docs: [docs/README.md](docs/README.md) (index and concepts) and [docs/security-model.md](docs/security-model.md) (who can reach Taskdesk, what agents see, what leaves the machine).

## 0.1.0

The first version: tasks as background Claude Code sessions, question and done cards, the orchestrator, workflows, places, connectors, the server mode with the server browser, and the iPhone app.
