# The Inbox

One list for every message other people send the person (mail, Slack, Telegram, WhatsApp, LinkedIn, …), with the whole conversation and the agent next to it. Like Superhuman: a list, ↵ opens a conversation, its whole thread in the middle, the chat of that conversation's own agent on the right.

- Page: `#/inbox` (G M, sidebar "Inbox" with the count of conversations that need the person), `#/inbox/<thread>` for one conversation. `web/InboxPage.tsx`.
- Store: `server/inbox.ts`, one file per person (`<data>/people/<id>/inbox.json`, single-user `<data>/inbox.json`). API: `server/routes/inbox.ts`. Pure rules shared by both: `web/inbox-rules.ts`. Tests `server/inbox.test.ts`.

## Who reads the channels

Taskdesk reads no channel itself. One task is the person's **Inbox agent**, a sync agent: it reads each channel with its connectors (Gmail, Slack, Telegram, …) and writes what it finds into the Inbox through the API. It does not draft. Any connector works, so a new channel needs no code.

- `POST /api/inbox/agent {task}` makes a task the Inbox agent (`"self"`: the calling agent's own task). "Start an Inbox agent" on the empty Inbox starts one with `INBOX_SETUP_PROMPT`.
- The agent's prompt gets `inboxNote` (`server/prompts.ts`): the sync contract below and the channels (`inboxAppend` in `runner.ts`, every engine).

## One agent per conversation

Every conversation has its own session (`thread.task`, a task with `channel: 'inbox'`: hidden from the task lists, no push, no orchestrator; its turn ends back in Needs you of the Inbox, not of the task list).

- When the sync agent's upsert brings a new message from someone else, Taskdesk starts that conversation's session (or sends to it) at once: it researches the message (files, mail, calendar, earlier threads, with the person's connectors) and writes a draft, or says with `waits` what it needs from the person (`research` in `routes/inbox.ts`; the row shows "Researching" meanwhile). Its reasoning is its chat, which the right pane shows.
- Its prompt is `inboxThreadNote`: the thread, the rules for drafts and Send, the level, and that channel's style profile.
- Automatic drafts: on by default, on a cheaper model (`draftModel`: Sonnet on Claude; on other providers a mini/flash/haiku-type model; OpenRouter's cheap open model). The person changes it in Channels and style ("Drafts on their own": on/off, provider and model; `POST /api/inbox/auto`, the person only). Off: a session starts only on "Draft it for me" (`POST /api/inbox/threads/:id/research`) or "Just open a chat" (`…/session`).
- Level 0 (read only) channels get no automatic research.

## Threads

The agent keeps one thread per conversation, with **every message it knows**, not only the newest:

- `POST /api/inbox/threads {source, ext, subject?, url?, people?, summary?, state?, draft?, messages[]}`: upsert by `source` + `ext` (the channel's own conversation id). Messages merge by `id`, oldest first; `at` in ms (seconds are taken as seconds). `fromMe` marks the person's own messages.
- Mail: the whole mail thread. Slack: the channel's messages plus sub-thread replies with `reply` = the id of the message they answer (the page nests them under it). Channels without threads (Telegram, WhatsApp, SMS): the continuous chat as far back as the agent has it.
- A new message from someone else opens a Done or Handled thread again (Needs you, unread).
- States: `needs` (the person must decide), `draft` (a reply waits), `handled` (the agent did it), `fyi`, `done`. Snooze: `snoozeUntil`; it comes back by itself.

## Drafts and Send

- The agent writes a draft (`draft: {text, note?, to?}`); `note` says in one line what it used.
- Once the person edited a draft, the agent's next upsert does not replace it (only with `replace: true`).
- Send is the person's: `POST /api/inbox/threads/:id/send` (403 for agents). Taskdesk tells the conversation's agent to send exactly that text in the same conversation (`sendNote`); the agent reports with `POST …/sent {messageId, url}` or `{error}` (the draft shows "Not sent" and Send again).
- Slack: every reply is a thread reply, never a new top-level message. `slackReplyTarget` (`web/inbox-rules.ts`) picks the thread: the one of the newest message from someone else (its root when it is a reply), and the send note names its `channel_id` and `thread_ts`.
- Level per channel: 0 read only, 1 drafts (default), 2 the agent sends routine replies itself (confirmations, scheduling, thanks), 3 it sends replies itself. What it sent goes into the thread (`fromMe`, state `handled`).

## Writing style per channel

People write differently in mail and in Slack, so every channel (channel + account) has its own **style profile**.

- When a channel is added (`POST /api/inbox/sources`), Taskdesk starts a session of its own ("Writing style · …", on the draft model) to study the person's style there (`styleStudyPrompt`): read about 40 of the person's own sent messages in exactly that channel and account, then save a profile with the fixed sections of `STYLE_SECTIONS` (language, address, greeting and sign-off, length, tone, punctuation, phrases, never does, examples) with `POST /api/inbox/sources/:id/style {style, samples}` or `{error}`.
- "Study again" asks again; the person can edit the profile (Channels and style). An edit by the person is marked `by: person`.
- Every draft for that channel follows its profile: it is in the prompt of each conversation's agent on every turn.

## Keys

J/K move, ↵ opens, ⌘↵ sends the draft, R edits it, A asks the conversation's agent (focuses its reply box), E done, H snooze (1–4), Esc back.
