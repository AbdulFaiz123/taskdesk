# Bots: tasks that never end (concept)

Status: concept, nothing built. The picture version is [bots.html](bots.html) (open it in a browser).

## The idea in one paragraph

A task has an end: it is done, you archive it. A **Bot** has a job: "keep master green", "triage new Sentry errors", "keep the dependencies current". It wakes up, looks at its job, does what is necessary (itself, or with worker tasks it starts), reports only when something is new or it needs you, writes down what it learned, and sleeps again. It is a continuous employee, not a one-off session. We do not build org charts or departments; one person with a few Bots is the target.

## What Cognition built (Devin Bots, Nov 2026)

Sources: [launch post](https://devin.ai/blog/introducing-devin-bots), [docs](https://docs.devin.ai/work-with-devin/bots), [usage limits](https://docs.devin.ai/work-with-devin/bots/usage-limits), [release notes](https://docs.devin.ai/release-notes/overview), [Level 7 essay](https://x.com/walden_yan/status/2128579875783196872).

- **A Bot owns an outcome, not a task.** "Give a Bot an outcome to own, not a task to finish." You describe the outcome in its chat.
- **Loop: investigate, delegate, evaluate.** Each piece of work runs in a **child Devin session** with its own machine. The Bot starts them, follows up, and decides what to do next.
- **Identity:** a name per scope ("Android Bot", "Layout Bot"), its own Slack app, iMessage, and its own connectors and secrets (separate from the people who talk to it).
- **Instructions** that it reads at the start of every session (a settings page), plus **memory** files it writes itself. Nightly "dreaming" refines memory from recent sessions, with rules made for Bot memory.
- **Automations** (schedule or event: Slack, Linear, GitHub) that the Bot can create itself from chat, with an approval switch.
- **Needs you inbox:** decision (recommended option marked), review/merge PR, permission request (new access, automation, network host, usage limit increase), report/FYI. Reply, snooze, dismiss.
- **Evidence:** screen recordings and before/after videos with each change; it learns how you like to review.
- **Lifecycle:** Recycle (end the current session; a fresh one starts when needed), Archive, Delete. Templates and a marketplace.
- **Money:** the creator pays. Teams: an on-demand $ cap per Bot; Enterprise: ACU or $ limit, the Bot stops until reset or raise.
- **Results they report:** an Android Bot merged 1,134 PRs in 44 days, and the person sent no message on 22 of those days; a Layout Bot ran a check every 3 h and merged 159 PRs in 3 weeks.

We did not try it ourselves: Bots need a paid Devin plan (Max $200/month or Teams), and the docs and blog are detailed enough for this concept.

**What we take:** outcome instead of task, a fresh session per wake-up with instructions and memory read at start, child sessions for real work, one Needs-you inbox, a $ cap per Bot, evidence with every change.
**What we leave:** org charts, Bot marketplaces, enterprise roles, cloud machines per child (we use worktrees and places).

## Taskdesk already has most of the parts

| Bot part | What exists today | What is missing |
| --- | --- | --- |
| Wake-ups | workflows: cron + `gate` (`schedgate.ts`), fresh runs, `run_input` | event triggers (webhooks) |
| Job description | the workflow prompt | a file the person and the Bot both edit (`bot.md`) |
| Memory | `~/.claude/memory` (shared, per person), 2 KB workflow state file | a folder per Bot: memory, journal, open threads |
| Long chat with you | the WhatsApp chat task: one session per day, threads.md and the last days injected (`chatHooks`) | the same for every Bot |
| Needs you | `ask_user` cards, push, iPhone dock | a "more budget" / "higher level" card kind is just an ask |
| Cost | `usagelog.ts`: every model call per task, list-price $ | a cap per Bot, summed over its runs and workers |
| Real work | tasks, worktrees, places | a Bot may start worker tasks (today agents may not start tasks) |
| Nightly learning | nightly retro (`retro.ts`) | the same per Bot, for its own memory |
| Proto-Bots | Slack watch, daily call analysis, inbox cleaner, nightly retro: all workflows | "Turn into Bot" |

So a Bot is mostly **a workflow task with a face, a folder, a budget and the right to start workers**.

## Anatomy of a Bot

- **Name and face:** an emoji or a picture; shown in lists, cards, pushes and WhatsApp.
- **`bot.md`:** the job, the outcome to protect, what it must never do, how to report. Read at every wake-up. Both you and the Bot edit it (the Bot proposes changes on a card).
- **Metric:** a shell check (the gate) that prints a state or a number. Taskdesk keeps its history, so the stats can show a trend.
- **Triggers:** cron + gate (now), events later.
- **Desk:** the Bot's one chat with you. Talk to it like a colleague ("why did you skip the flaky test?"). Built like the WhatsApp chat: a new session per day, `threads.md` and the last journal days injected.
- **Folder:** `<data>/bots/<id>/` with `bot.md`, `memory/`, `journal.md` (one line per wake-up), `threads.md` (open work), `metric.jsonl`.
- **Workers:** normal tasks that the Bot starts, with `parent: <bot>`. They run in their own worktree, report back to the Bot (not to you), and their cost counts to the Bot. You can open any of them.
- **Budget:** $ per month of real company spend (domains, mailboxes, tools), not Claude use. The Bot records each payment (`{"spend": {usd, what}}`); within what is left it may start a payment (card_fill still asks the person), above it a card first. Claude use shows on the Bot page as information and is never capped.
- **Autonomy level:** 0 watch and tell, 1 propose (PR, draft), 2 merge on green, 3 deploy. Everything above the level becomes a card. You raise it when the Bot has earned it.
- **Stats line:** metric · shipped (PRs, fixes) · spent/budget · stuck since · next wake-up.

## The loop

1. **Wake:** a trigger fires (cron, gate change, an event, your message).
2. **Look:** a fresh session reads `bot.md`, memory, the last journal lines, the open threads and what woke it. Small and cheap: the start is the same every run, so the prompt cache holds it.
3. **Act:** small work itself; big or parallel work as worker tasks. It waits for them across wake-ups (open threads), not in one long session.
4. **Report:** nothing new: no message at all (the `Quiet:` end of today's workflows). News: one line in the Bot's feed. Needs you: one card. A daily digest only when something happened.
5. **Remember:** one journal line per wake-up; at night the Bot reads its runs and your corrections and makes its memory better.

## Design decisions (proposed)

- **Fresh session per wake-up, not one endless session.** Same as Devin's Recycle and our cheap workflow runs: a long session costs the whole context at every turn (see `kit/docs/token-budget.md`). The continuity lives in files (journal, threads, memory), not in the context.
- **Workers are tasks, not subagents.** They survive restarts, have their own worktree, can run on another place, and you can open them. The Bot judges their result like the orchestrator judges a turn.
- **Fresh wake-ups keep Claude use low.** Claude use is shown per Bot, not capped; the budget is for money the Bot spends.
- **Quiet by default.** The Taskdesk promise is "you hear only when it matters". A Bot that reports every wake-up fails it.
- **Owner = the person who made it.** Team-owned Bots only later, on a shared server.

## UI

- A **Bots** section at the top of the sidebar: one row per Bot with its face, name and stats line; a dot when it needs you.
- The Bot page: job, level, stats tiles (metric, shipped, budget, stuck), the feed (wake-ups that did something), open threads, workers, and the open card. "Talk" opens its desk chat.
- "Hire a Bot": templates (CI Keeper, Sentry Medic, Deps Gardener, Docs Writer, QA Tester) or "Turn this workflow into a Bot" in a workflow task's panel.
- iPhone: the same list as a segment next to Active · Later · Archive · Flows (Bots replaces Flows in the end).

## Rollout

1. **Bot = upgraded workflow.** Bot flag on a task (name, face, folder, `bot.md`); fresh wake-ups read the folder instead of the 2 KB state file; a monthly budget for company spend; stats line and the Bots section; "Turn into Bot" for the existing workflows.
2. **Bots that delegate.** Worker tasks with `parent`; autonomy levels; metric history; nightly memory refinement; templates.
3. **Bots in your channels.** Webhook triggers (GitHub, Linear, Sentry, Slack); talk to a Bot by name on WhatsApp and the iPhone; Bot-to-Bot messages; shared Bots on a team server.

## Open questions

- Budget unit: $ list-price equivalent (clear, but subscriptions do not bill $) or share of the weekly limit (what really runs out)? Proposal: show both, cap in $.
- How does a Bot wait for workers: a wake-up when a worker finishes (event) or the next scheduled wake-up? Proposal: the worker's done card wakes the Bot.
- Where may workers run: always on this server, or Auto places? Proposal: same rules as tasks.
- Do Bots replace workflows fully? Proposal: yes in the end; a workflow is a Bot without workers at level 0.

## The Personal Assistant (WhatsApp)

The WhatsApp chat (docs/whatsapp.md) is a Bot too: one that lives in WhatsApp. `GET /api/bots` lists it last with `channel: "whatsapp"` (`assistantStats` in `server/bots.ts`): messages this week, the last message, who can write, its routines and its Claude use. The Bots views show it read only, with its own row and card; a click opens WhatsApp's settings (⇧H). Its chat stays hidden in the task lists, and its cards are answered in WhatsApp, so it never counts as Needs you here.
