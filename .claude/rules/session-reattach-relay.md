---
paths:
  - "deploy/taskdesk-relay.mjs"
  - "server/relaychild.ts"
  - "server/codexas.ts"
  - "server/relay.test.ts"
  - "server/antigravity.test.ts"
---

Deploys keep sessions running (multiplayer server; docs/session-reattach.md is the design): Claude Code runs in its task's unit behind `deploy/taskdesk-relay.mjs` (the wrapper's `--relay`, root-installed to `/usr/local/libexec/taskdesk-relay.mjs`), which holds its stdin and stdout and keeps the stdout lines with their offsets (64 MB) on a socket in the unit's `RuntimeDirectory`; the service talks to it through an attach process (`taskdesk-as attach <unit> <offset>`, as the person). `server/relaychild.ts` makes that the SDK's process (frames, offset, open control requests, Claude Code's `initialize` answer, hold/detach). On SIGTERM `drain` detaches these sessions at once (`detach` in `runner.ts`: waits for open requests and quiet, stores `Task.relay`) instead of waiting for tool calls; `recover()` attaches a new `query()` from the offset (`reattach`), replays open requests and answers the new SDK's `initialize` itself, so Claude Code never sees a reconnect. Codex and Antigravity turns run behind the relay too (wrapper `--relay` for modes codex and agy, `RelayChild` with `proto` `lines`/`jsonrpc`): Codex through `codexas.ts` (`TASKDESK_CODEX_RELAY=1`; SIGUSR2 lets go), the service counts the CLI's lines and `codexReattach` reads the relay again from 0 and skips them; agy's turn is let go once its `session/prompt` is out and `agyReattach` adopts that request id (`Acp.adopt`), its agent requests replayed. Their snapshot also keeps the task's MCP token (`restoreMcpToken`), the connectors are registered again, and the agy bridge waits up to 60 s for a restarting service. A relay that is gone, a crash or more than 30 min falls back to the old resume. Incognito boxes and other places keep the old drain. `TASKDESK_RELAY=off` turns it off. Tests `server/relay.test.ts`, `server/antigravity.test.ts`.

See also (notes that name the same files; read them before you change shared rules): `providers-engines`.
