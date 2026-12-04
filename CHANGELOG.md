# Changelog

What changed for the person who uses Taskdesk. Versions follow [semantic versioning](https://semver.org); releases are tagged `vX.Y.Z`. How releases are made: [docs/RELEASING.md](docs/RELEASING.md).

## Unreleased

- Mac app: the preview next to the chat also shows pages on your Mac (`http://localhost:<port>`) and on your tailnet (`*.ts.net`), not only claude.ai artifacts. Any other page shows an "Open in Chrome" note instead of a spinner that never stops.
- Update channels: `stable` (the newest release, the default for new installs) and `trunk` (every merge). Set with `~/.taskdesk/update-channel` (server: `/etc/taskdesk/update-channel`) or `TASKDESK_UPDATE_CHANNEL`.
- `pnpm licenses:check`: fails on dependencies with a copyleft or unknown license that are not a reviewed exception.
- Docs: [docs/README.md](docs/README.md) (index and concepts) and [docs/security-model.md](docs/security-model.md) (who can reach Taskdesk, what agents see, what leaves the machine).

## 0.1.0

The first version: tasks as background Claude Code sessions, question and done cards, the orchestrator, workflows, places, connectors, the server mode with the server browser, and the iPhone app.
