---
paths:
  - "server/runner.ts"
  - "web/Chat.tsx"
---

Rewind, fork, queued messages (like Claude Code desktop): each person message stores its Claude Code `uuid` and `parentUuid` (`Inbox` in `runner.ts`). `rewind` restores files (`rewindFiles`, file checkpointing is on) and/or the conversation (later events get `hidden`, the next turn resumes with `resumeSessionAt`); `forkAt` copies the session (`forkSession`); `cancelQueued` takes back a message the agent has not read. Code rewind works for Claude tasks here, on other places and on the person's Mac (the control session in `withSession` runs where the turns run: `remoteSpawner` over SSH, which forwards `CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING`, or `macSpawner`); not for Codex. A fork of a task on another place starts a new session with a handover note. UI: hover actions and `RewindDialog` in `web/Chat.tsx` (⇧R), code-block copy in `md.tsx`, scheduled runs with delete in `Panel.tsx`.
