# Messengers

Your Taskdesk agent can be your assistant in a chat app. There is one assistant chat (the Personal Assistant under Bots); every messenger you link talks to that same chat. You write, send a voice note, a photo or a file, and the agent answers in the messenger you wrote from last.

| Messenger | How Taskdesk connects | Guide |
| --- | --- | --- |
| WhatsApp | A number of its own, linked as a WhatsApp linked device | [whatsapp.md](whatsapp.md) |
| Telegram | A bot of your own (BotFather), long polling, no public address needed | below |

## Telegram

### What you need

- A Telegram account (on the phone or the desktop app).
- `ffmpeg` on the machine that runs Taskdesk, for voice notes.

### Set it up

1. In Telegram, open [@BotFather](https://t.me/BotFather), send `/newbot`, give it a name and a username that ends in `bot`. BotFather answers with a token like `123456789:AA…`.
2. In Taskdesk: Settings › Telegram (⌘K › "Add Telegram"). Paste the token, click **Connect**.
3. Click **Link my Telegram**. Open the link on the device with Telegram and tap **Start** (or send the code `TD-…` to your bot). The page turns to **Linked** by itself. The code works for 30 minutes, once.

Now write to your bot.

### What works

- Text with formatting (bold, italic, code, links), long answers in several messages.
- Questions come with buttons; tap one, or answer with a number or in your own words.
- Done reports list the next steps as buttons.
- Voice notes are written down (the same transcription as everywhere in Taskdesk); photos, files and videos reach the agent as files (up to 20 MB, the bot limit).
- Reply to a message to quote it; the agent sees the quote.
- The agent reacts to your message with an emoji (Telegram's own set) and shows "typing…" while it works.
- Commands: `/new` starts a fresh chat, `/stop` stops the agent, `/help` lists them.
- What you type in the Taskdesk app in the assistant's chat also shows in Telegram ("💻 In Taskdesk: …"), so the chat there stays whole.
- Scheduled runs of the chat (a morning briefing) send their message to Telegram.

### Who may write

Only accounts you linked with a code (or added by their numeric Telegram user ID under **Who may write to your agent**) reach your agent. Every other chat, group or channel is ignored. Linking, the allowlist and Disconnect are the person's own: an agent cannot change them (`403`).

### Privacy

Messages go through Telegram's servers to your bot and from there to Taskdesk. Bot chats are not end-to-end encrypted. The bot token stays in Taskdesk's data folder (`<data>/channels/telegram/<person>/secret.json`, readable only by the service); the chat log stays where the WhatsApp chat log is. **Disconnect** forgets the token and the allowlist.

### For admins

- `TASKDESK_TELEGRAM=off` turns Telegram off for the whole server.
- One bot can be read by one program only. If you see "Another program reads this bot", stop the other program (a webhook, a second Taskdesk) or make a new bot.

## How it works (for developers)

- `server/channels.ts` is the core: the one chat per person (`<data>/assistant/<person>.json`: its task, the messenger it answers on, the last message number), cards as numbered text (`cardAsk`, `cardDone`, `outgoingMd`), typed or tapped numbers as picks (`routeReply`), commands, link codes (`linkCode`, `claimCode`), the dispatcher that sends the chat's new events to the messenger (`startChannels`).
- Each messenger is an adapter (`Channel`: `send`, `typing`, `react`, `format`, `maxLen`, `buttons`) that calls `inbound()` for every message it lets in. WhatsApp is `server/whatsapp.ts`, Telegram `server/telegram.ts` (plain `fetch` to the Bot API, no library).
- The API: `GET /api/chat` (which messengers, which are linked), `POST /api/chat/send|react|new` for the agent; `GET /api/channels/<id>` and `POST /api/channels/<id>/setup|link|allow|unlink` for the Settings page (`server/routes/channels.ts`, `web/Messenger.tsx`).
- Tests: `server/telegram.test.ts` runs the adapter against a fake Bot API (`TASKDESK_TELEGRAM_API`).
