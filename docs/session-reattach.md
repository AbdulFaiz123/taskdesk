# Deploys keep agent sessions running

A shared server updates itself on every merge (`taskdesk-update.timer`). Before this change each restart of
`taskdesk.service` waited up to 120 s for every session to finish its tool call, ended it, and started it again with
`--resume`: a busy day with many merges meant many cut-off turns, lost tool calls and a slow restart.

Claude Code already runs in its own unit per task (`td-task-<id>`, started by the run-as wrapper), so it does not have
to die with the service. What dies is the pipe: the Agent SDK in the service owns Claude Code's stdin and stdout.

## Design

- **Relay in the unit.** The wrapper's `start … --relay` runs `deploy/taskdesk-relay.mjs serve` in the unit, as the
  person, with Claude Code as its child. The relay owns the child's stdin and stdout, keeps the stdout lines with their
  byte offsets (up to 64 MB; the service acks what it has, so it is freed early) and listens on
  `/run/taskdesk-relay/<unit>/sock` (the unit's `RuntimeDirectory`, 0700, the socket 0600).
- **Attach process.** The service never opens the socket itself: it runs `taskdesk-as attach <unit> <offset>`, which
  checks the unit and its user and runs `taskdesk-relay.mjs attach` as that person. The attach process is a plain pipe:
  stdout lines go to the SDK, NUL-prefixed frames carry stderr, the exit code and "gone". `server/relaychild.ts` turns it
  into the SDK's `SpawnedProcess`.
- **Detach on SIGTERM.** `drain` no longer waits for tool calls of these sessions. It holds the stream, waits up to 15 s
  for open control requests (in-process MCP calls, hooks) to be answered and then for 300 ms of quiet, stores the turn's
  state, the offset and still open requests in `Task.relay`, and ends only the attach process. Claude Code keeps working;
  a tool call that runs meanwhile finishes.
- **Reattach on start.** `recover()` starts a new `query()` with the same options and a spawner that attaches from the
  offset. Open requests are replayed first, then everything Claude Code wrote meanwhile follows from the relay. The new
  SDK's `initialize` is answered inside `RelayChild` with Claude Code's first answer: Claude Code treats a second
  `initialize` as a reconnect and denies a hook that is still waiting ("The SDK host reconnected before its PreToolUse
  hook answered"), so it must never see one. Hook callback ids are deterministic for the same hooks config, so the new
  SDK answers the old ids.

## Trade-offs

- **Scope.** Only Claude Code sessions on a shared server (they have a unit). Incognito boxes, Codex, Antigravity, other
  places and the Mac keep the old drain and resume. A crash of the service (no detach) also resumes as before; the
  relay ends a child nobody attached for 30 min and exits 10 min after its child ended.
- **Fallback.** A relay that is gone or no longer has the offset (exit 75), or a snapshot older than 30 min, falls back
  to the old "service restarted" resume. `TASKDESK_RELAY=off` turns the relay off for new sessions.
- **Requests answered twice.** An MCP call or hook the old service got but had not answered within 15 s is replayed to
  the new service, so its side effect may run twice. Rare: drain waits for them first.
- **Hooks changed by the deploy.** If a deploy changes the hooks config, the callback ids may no longer match; the call
  is then answered with an error and the agent retries. The session itself goes on.
- **Memory.** About 40 MB of node per working session for the relay, plus what it keeps of stdout until acked.
- **Security.** The relay runs as the person inside the sandboxed unit; the socket is reachable only by the person
  (directory 0700) and the attach goes through the wrapper as that person. Root never follows a path the person owns.
