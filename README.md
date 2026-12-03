# Taskdesk

**A Mac app for background Claude Code agents.** Each task is one Claude Code session that works on its own until it is done or really needs you. You get a card when it needs a decision, a key or an approval, and a done card with a summary, links and a video when it is finished. Everything else, it does by itself.

> **Status: alpha.** Taskdesk is used every day by its makers, but it changes fast and expects a developer setup. A Mac, or a Linux server reached over Tailscale ([SETUP.md](SETUP.md), "Server").

## Why

Coding agents are good at long tasks, but they stop all the time to ask "should I continue?". Taskdesk lets you run many of them at once and only hear from them when it matters:

- **One task, one session.** A task is a normal Claude Code session (`claude --resume <id>` works). It runs in the background, survives restarts and keeps your CLAUDE.md files, skills, hooks and MCP servers.
- **An orchestrator reads every stop.** After each turn a second model decides: continue, answer the agent itself, or escalate to you. You only see real questions.
- **Cards instead of chat scrolling.** Agents stop only through `ask_user` (question, option buttons, links, commands to run) and `report_done` (summary, links, media, next-step buttons).
- **Keyboard first.** `C` new task, `J/K` move, `↵` reply, `1–9` pick an option, `E` archive, `⌘K` for everything.
- **Your real browser.** Agents check their work in your Chrome with your sign-ins (Chrome DevTools MCP), next to the app.
- **More than Claude.** Tasks can also run on OpenRouter, OpenAI Codex, Ollama, LM Studio or any Anthropic-compatible endpoint. A Claude account is optional: one ready provider is enough (the welcome tour checks it).
- **Extras:** recurring tasks (cron), reminders, an embedded terminal, local dictation (whisper.cpp), keep-awake while agents work, remote places (run agents on another machine over SSH), and an optional iPhone app over Tailscale.

## What it runs on

- **Local (path A):** macOS only today (Apple silicon or Intel). Node 22.18 or newer, pnpm, Google Chrome; ffmpeg for the UI walkthrough videos.
- **Claude Code** installed: it runs every provider but Codex. A Claude login is needed only for Claude models; OpenRouter, Ollama, LM Studio and custom endpoints use their own key (or none), and Codex brings its own CLI.
- **Server (path B):** a Linux server (Ubuntu 24.04) in your [Tailscale](https://tailscale.com) tailnet, used from the web UI, the Mac app and the iPhone app. Agents keep working while your Mac sleeps.
- **iPhone and iPad app:** not in the App Store yet; build it yourself with Xcode and your own Apple ID (a free one works): `TASKDESK_BUNDLE_ID=<your bundle id> pnpm mobile:install`. Push notifications are optional and need a paid Apple team and your own APNs key. Step by step: [docs/iphone.md](docs/iphone.md).

## Model providers

- **Claude** through [Claude Code](https://docs.claude.com/en/docs/claude-code) (your own Claude login or API key). This is the main engine and the best tested one. A Claude account is optional: one ready provider is enough (the welcome tour checks it).
- **OpenAI Codex** (Codex SDK, your ChatGPT login or API key).
- **OpenRouter**, **Ollama** and **LM Studio** (local models), and any **custom Anthropic-compatible endpoint**: these run through Claude Code with their own address and key.

You need your own account with each provider you use. Taskdesk adds no service of its own in between.

## Privacy

Taskdesk sends **no telemetry** and no analytics, and the app does not upload crash reports. What it connects to (your model provider, GitHub for updates, Tailscale, and optional services you turn on) is listed in [docs/security-model.md](docs/security-model.md).

## Install

The easiest way: paste this one prompt into Claude Code (or Codex) on your Mac. The agent installs Taskdesk and the Mac app, connects a model, and sets up the rest: passwords and payment cards from 1Password with Face ID / Touch ID approvals, mail and calendar, the iPhone app, computer use, WhatsApp and notifications. It asks you only for sign-ins, keys (in hidden prompts) and taps on your devices.

```text
Set up Taskdesk for me: follow https://github.com/linedesk/taskdesk-oss/blob/master/docs/AGENTS-SETUP.md step by step.
Recommend the full setup. Do every step yourself; stop only for my sign-ins, my keys (I type them into hidden
prompts, never into this chat) and taps on my devices.
```

Agents on a server that keeps working while your Mac sleeps: the same prompt; the agent asks where agents should run ([docs/AGENTS-SETUP.md](docs/AGENTS-SETUP.md)).

By hand: `./scripts/install.sh` (Taskdesk then runs its own copy in `~/.taskdesk/app` and updates itself to each new release), then open `~/Applications/Taskdesk.app`. A welcome tour starts on the first open. [SETUP.md](SETUP.md) has every step, including the optional parts (Chrome, dictation, other providers, iPhone app, keep awake).

- **Service:** launchd job `dev.taskdesk.service` on http://127.0.0.1:5270, log in `~/.taskdesk/service.log`. Working tasks resume after a restart.
- **App:** `~/Applications/Taskdesk.app`, a thin Electron shell that sits on the left half of the screen. `⌥⌘L` puts Chrome on the right half; Window → "Open Chrome on the Right at Start" does it at every start (on by default; untick it and Taskdesk opens on the whole screen instead).
- **Data:** `~/.taskdesk/tasks.json` and `~/.taskdesk/events/<task>.jsonl`.
- **Updates:** channel `stable` (default) installs each new release tag `vX.Y.Z`; `trunk` follows every merge to `master` within minutes. Set it with `echo trunk > ~/.taskdesk/update-channel` (server: `/etc/taskdesk/update-channel`) or `TASKDESK_UPDATE_CHANNEL`. Taskdesk never goes back to an older version.

All docs: [docs/README.md](docs/README.md).

## How it works

```
Taskdesk.app (Electron) ──► service (Node, 127.0.0.1:5270) ──► Claude Agent SDK / Codex SDK ──► agent sessions
        ▲                          │                                   │
        └──── web UI (React) ◄─────┘◄──── taskdesk MCP tools ◄─────────┘
                                   (ask_user, report_done, schedule, ui, …)
```

- `server/runner.ts` runs a turn with the Claude Agent SDK and gives the agent the `taskdesk` MCP tools (`server/tools.ts`). After each stop, the orchestrator (`judge`) decides continue / answer / escalate (at most 8 automatic turns in a row).
- `server/prompts.ts` holds all text the agents and the orchestrator read.
- `server/index.ts` and `server/routes/` are the HTTP API, `web/` the React UI, `electron/` the app shell, `ios/` the SwiftUI iPhone app, `kit/` the Claude setup layer (the former claude-kit: accounts, connectors, keys).
- [CLAUDE.md](CLAUDE.md) is the full map of the code.

## Security

Taskdesk runs agents with **bypass permissions**: they can read and change files and run commands as your user, without asking. Use it only on a machine and with accounts you trust it with. The full picture: [docs/security-model.md](docs/security-model.md).

- The API listens on `127.0.0.1` only and requires a `Host` check and an `x-taskdesk` header, so web pages cannot call it.
- Keys stay in the macOS Keychain (on a server: `/etc/taskdesk/env`, root only); Taskdesk stores only their names.
- The iPhone listener binds to the Tailscale address only and needs a token.

Found a problem? See [SECURITY.md](SECURITY.md).

## Develop

After `TASKDESK_INSTALL_HERE=1 ./scripts/install.sh` (your checkout runs instead of the copy): `pnpm watch` (UI rebuilds on save, the app reloads), `pnpm restart` (service), `./scripts/install.sh` (app shell), `pnpm typecheck` and `pnpm test` before you commit. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © Sauerbier & Gutberlet GmbH and contributors. The name and logo are covered by [TRADEMARK.md](TRADEMARK.md). <!-- private-scan: allow copyright holder -->

Third-party packages keep their own licenses. One to know: the WhatsApp chat uses [Baileys](https://github.com/WhiskeySockets/Baileys), which depends on `libsignal` (GPL-3.0). npm installs it on your machine; Taskdesk ships no binary that contains it. If you redistribute Taskdesk with WhatsApp included, check what GPL-3.0 asks of you, or turn WhatsApp off (`TASKDESK_WHATSAPP=off`).

Taskdesk is not affiliated with Anthropic or OpenAI. It uses the Claude Agent SDK and the Codex SDK, which have their own terms; you need your own Claude (or other provider) account to use it.
