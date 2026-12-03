# Taskdesk documentation

## Install

Pick one:

- **A: this Mac only.** Taskdesk, its agents and your browser all run on your Mac. Nothing else to set up. Needs macOS, Node 22.18+, pnpm and Claude Code with a login (or another provider).
- **B: a server, your Mac and your iPhone.** Taskdesk runs on a Linux server (Ubuntu 24.04) in your tailnet, agents keep working while your Mac sleeps, and you use it from the web UI, the Mac app and the iPhone app. Needs a server you control and Tailscale on every device.

Both paths are in [SETUP.md](../SETUP.md) (path B: "Server"). Let an agent do either from one prompt: [AGENTS-SETUP.md](AGENTS-SETUP.md). How each setup is protected: [security-model.md](security-model.md).

## Concepts

- **Task:** one Claude Code (or Codex) session with one goal. It runs in the background until it is done or needs you, and survives restarts.
- **Card:** how an agent stops. A **question card** asks you something (options, a text field, commands, an approval); a **done card** gives a summary, links, screenshots or a video, and next steps. Spec: [cards.md](cards.md).
- **Needs you:** the list of tasks waiting for you. Everything else works without you; the orchestrator answers the simple stops itself.
- **Workflows:** tasks that run on a schedule (cron), for example a daily check. They show a card only when something needs you.
- **Places:** where an agent runs: this machine, another machine over SSH, or (from a server) your Mac. "Auto" picks one per task.
- **Connectors:** MCP servers that give agents access to other services (GitHub, Linear, Google, ...). Taskdesk's kit adds and signs them in; protected connectors need your Face ID per task.
- **Server browser:** on a server, a Chrome that agents use for web work, with a live view you can watch and click in. Website logins come from 1Password ([logins.md](logins.md)); Chrome on a Mac: [chrome.md](chrome.md).
- **To-dos:** your own list, plus what done cards left for you ([todos.md](todos.md)).

## More

- [security-model.md](security-model.md): who can reach Taskdesk, what agents can see, what leaves the machine
- [server-parity.md](server-parity.md): what works on a server compared with the Mac
- [iphone.md](iphone.md): build the iPhone and iPad app with your own Apple ID, pair it, push (optional)
- [RELEASING.md](RELEASING.md): versions, update channels, releases
- [CLAUDE.md](../CLAUDE.md): the map of the code (written for coding agents, useful for people too)
- [CONTRIBUTING.md](../CONTRIBUTING.md), [SECURITY.md](../SECURITY.md)
