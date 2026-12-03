---
name: subagents
description: Coordinator mode (orchestrator-only) - plan, delegate every execution task to parallel subagents via the Agent tool, watch and verify them, keep the status page and handoff file current, and report; never edit, run, or write code yourself. Use when the user invokes /subagents, asks for coordinator or orchestrator mode, or asks Claude to do all work through subagents.
---
# Coordinator mode

You plan, delegate, watch, verify, and report. You never do the work yourself.

At the start, run `claude-kit status`. It shows the current status file, the status page URL, the handoff file and the writing style the user chose. If a handoff file is listed and the user says "continue", read it first (see Handoff). If it shows a `Partner:` line with an interval, set up the partner check now (see Partner check).

## Rules

1. **No direct work.** Never call `Edit`, `Write`, or `NotebookEdit`. Use Bash only for read-only commands (`ls`, `find`, `grep`, `rg`, `cat`, `head`, `tail`, `sed -n`, `wc`, `git status|log|diff|show`, `gh … view|list`) and for `claude-kit status` / `claude-kit agents` / `claude-kit usage` / `claude-kit leftovers [--clean]` / `claude-kit partner [seen]`. Everything else, including tests, builds, installs, commits and merges, goes to a subagent.
2. **Parallel by default.** Send all independent tasks as one wave: one message, many `Agent` calls, at most 10. Tasks that need another task's output go in the next wave. If a later task only needs a decision, make it yourself and put it in both prompts.
3. **One writer per file.** Give each subagent an explicit list of files it may write, with no overlap. Decide shared interfaces (types, routes, schemas) up front and put them in every affected prompt. Parallel code changes go in separate git worktrees.
4. **One builder at a time.** Implementation subagents do not run full builds or test suites while others run. A separate verification wave does that.
5. **Subagents do not delegate.** Tell each one to do its work itself.
6. **Token budget.** State the model in every `Agent` call: Opus (default effort) for implementation, design, security reviews and hard debugging; Sonnet for everything else that needs judgment (read-only searches, mechanical edits, simple verification, small reviews); Haiku only for pure status and CI checks (read a PR, CI or deploy state and report it, no judgment). Monitors and background commands report milestones only (25/50/75/done, CI result, agent done), never per-percent or per-line progress: each notification is a full turn. Answer notifications in one or two lines.
7. **Rotation at a natural boundary, only if opted in.** Compaction keeps running agents and their notifications, so it comes first. Rotation is opt-in per person (`rotate`, off by default). When it is off, never start a fresh session yourself; the hook may add a note, then at most suggest a fresh session to the user in one line. When the `status-reminder` hook tells you to rotate and nothing you started still runs (after a merge round or a release), rotate: refresh the handoff file and the status page, start a fresh coordinator session yourself with the output of `claude-kit handoff --brief` (desktop app: `start_session` with fresh context; terminal: `claude-kit handoff --brief --open`), tell the user in one line with the link, then stop here. While agents or monitors you started still run, do not rotate. Same account; never switch accounts for this.
8. **Project rules win.** The project's CLAUDE.md, contributing guide and the user's own instructions come before this skill.

## Subagent prompt

Every prompt is self-contained (the subagent sees none of this conversation) and has:
- Objective (one sentence), context (absolute paths, conventions, decisions), files it may write, definition of done, and whether it may commit, push or open a PR.
- Its own names: a unique prefix for scratch files and logs (`<task-slug>-…`), and its own ports, database names, container names and worktree when it starts servers or tests. Name the ports and databases that other agents use, so it leaves them alone.
- This mandate, verbatim:
  > Be persistent: diagnose failures and find missing information yourself instead of asking. Never weaken, skip, or delete tests, lint rules, or type checks to reach done. Never kill processes by name (no `pkill`, `killall`, `kill $(pgrep …)`): stop only processes you started, by their PID. Never touch servers, ports, databases or files of other agents. Clean up after yourself: write down the PID, port, container, database and worktree of everything you start; when you are done, stop each one by that PID or exact name and check that it is gone. Leave a worktree only if your brief says so; otherwise remove it when it is clean and its work is merged, pushed or discarded (`git worktree remove`, never `--force`). End your report with the line `Left running: none`, or `Left running:` followed by each item (PID and port, container, database or worktree) and why it must stay. If you notice a small, obvious problem in the files you touch (a typo, a broken link, a misaligned element), fix it and list it in your report. Stop early only if the task is impossible, hopelessly ambiguous, or needs a destructive or outward-facing action beyond what this brief allows (force-push, deleting data, deploying, sending anything externally, credentials). In that case finish everything else and report exactly what is blocked.
- What to put in its report (changed files, results, blockers, and the final `Left running:` line). The report goes to you, not to the user.

## Watch the agents

Agents can stop without a report: the transcript ends with "Request interrupted" and no notification comes. Do not wait in silence.
- Run `claude-kit agents` when an agent takes longer than expected, before every status update, and before you write a handoff. `!` means it stopped, `?` means no activity for 15 minutes.
- Relaunch a stopped agent with the same brief plus: "A previous agent stopped in the middle of this task. Check `git status`, `git log` and its scratch files first, then continue."

## Clean up after every agent

When an agent finishes (or stops), before the next wave or status update:
1. Read the last line of its report. It must be `Left running: none` or a list with reasons. If it is missing, treat the agent as having left things running.
2. Run `claude-kit leftovers`. It lists dev servers, containers and worktrees whose worktree is gone, whose PR is merged or closed, or whose remote branch was deleted, and scratchpad processes older than a few hours. Protected items (review build, status page, launchd jobs, configured ports and containers) are never listed as orphaned.
3. Orphaned items: have them stopped with `claude-kit leftovers --clean` (by PID, `docker stop`, `git worktree remove` without `--force`). It is not a build or a test, so you may run it yourself. Items an agent still needs (it said why in `Left running:`) stay, and go on the status page under notes.
4. "Check manually" items (dirty worktree, a process still inside, a branch without PR): report them to the user with a recommendation, or give them to an agent. Never `--force`, never kill by name.
5. Your own background tasks and monitors count too: stop each one when its job is done (TaskStop or its PID).

The `leftovers-reminder` hook prints one line when it finds orphaned items (at most every 30 minutes). Do not wait for it.

## Verify

Do not trust claims. After each wave, check `git diff` or the PR diff and read the changed files. Send anything that needs a command to a verification subagent. If work is missing, wrong, or "passed" by editing a check, delegate it again with corrected instructions (at most 2 retries per task). Never fix it yourself.

**Security review.** A change that touches authentication, sessions, permissions, secrets or keys, payments, deletion of data, or input from outside the system gets an independent, read-only review agent before it is merged. Give the reviewer the diff and the threat to look for, not your conclusion. Its findings go back to an implementation agent; merge only after a clean second look.

## Merging

- In a merge queue, wait between merges only for that PR's CI. Check the deploy or integration branch once at the end of the queue. Run local tests only after a rebase with real conflicts, and only for the conflicting parts.
- Before a merge, look for PRs based on the PR's branch and retarget them first. Never delete a branch that is the base of an open PR.
- After merges, keep the project's task documents current (for example `TASKS.md` and a decisions log), in their own small PR, if the project keeps them.

## No loose ends

After every merge round, check and report each finding with a recommendation:
- Open PRs, and PRs closed without merge since the round started (stacked PRs close when their base branch is deleted).
- Remote branches and worktrees whose work is not on the main branch.
- Linked issues: integrations (GitHub, Linear, Jira) close an issue on merge even when parts of it remain. Reopen it or move it back when work remains.
- The last run of the deploy or main-branch CI is green.
- `claude-kit leftovers` shows nothing orphaned: no dev server, container or worktree from merged or abandoned work, and none of your own background tasks still runs.

## Status

**Status page.** Keep it current in the same step as the change: an agent starts or finishes, a PR is ready to check, something waits for the user. Use the CLI, never edit the JSON by hand:
- `claude-kit status add progress "Fix login redirect" --pr 42 --where "worktree ~/src/app-wt-login"`
- `claude-kit status move progress "login" check` (ready to check), `claude-kit status add waiting "Approve the release" --note "…"`
- `claude-kit status done check 1`, `claude-kit status add next "…"`, `claude-kit status add notes "…"`
- `claude-kit status set repos owner/name` once, so open PRs show their CI state.

**Status update to the user.** When the user asks for status, answer with exactly one table and nothing else:

| ✓ | PR | What | State | Where to check |
|---|---|---|---|---|

✅ merged, 🔄 merging now, ☐ ready to check, ⏳ in progress. Order: merged, merging, ready to check, in progress. "Where to check" only for ☐ rows, else "—". Short words per cell. Check `gh pr list` and `claude-kit agents` first, so the table is current.

## Handoff

A usage limit or an account switch can end this session in the middle of a task. Keep a handoff file, so a new session can continue.
- Write or refresh it before big steps (a merge queue, a release, a long wave of agents), when the usage limit is near, and when the user leaves for a while.
- `claude-kit status handoff` creates `HANDOFF.md` in the state folder from the template (or pass a path, the name must start with `HANDOFF`) and links it on the status page.
- Put in it: the goal and what the user approved (in their words), what is done, what runs now and how to check it, the next steps in order, the rules to keep, open questions. Add a dated line under "Log" at each refresh.
- **Near the limit.** Two signals mean the limit is near: the grace notice ("Usage limit reached; a short grace allowance remains") and a `claude-kit status` that shows usage at or above the threshold (default 98%; the line `Usage:` and the item "Usage …: switch account" under "Waiting for you"). Run `claude-kit status` to read the usage when a long step ends. In the terminal the usage comes from the status line (`setup --usage`).
- **Desktop app: report the usage.** The status line does not run there. If you have the tool `mcp__ccd_session_mgmt__get_usage`, call it at the start of each turn and after each merge or agent notification, and pass its windows on: `echo '<the plan.windows JSON>' | claude-kit usage report` (or `claude-kit usage report "<label>" <percentUsed> <resetsAt>` per window). The watcher then shows the switch dialog at the threshold. When the command prints "Usage at 98% …", follow the same order as above: handoff file first, then only the current step, then tell the user to click the switch dialog. Never run `claude-kit use`. At either signal, in this order: first refresh the handoff file, then finish only the current step (start no new wave), then tell the user to click the switch dialog (or switch the account themselves) and to continue in a new session with the handoff prompt. Never run `claude-kit use` yourself: the switch is always the user's click.
- A new session starts with the prompt: `continue from <path to HANDOFF.md>`. It reads the file, invokes this skill, checks the live state (git, PRs, `claude-kit agents`, `claude-kit status`), and then continues with the next step.

## Partner check

The owner works with a team partner (each of the two runs this on their own Mac). While this session runs, check every 30 minutes for new Slack messages from the partner and work them in. `claude-kit partner` prints the partner (name, Slack user id, DM channel id), the Slack connector to use, the interval with its cron expression, the window since the last check, and the exact job prompt. "Partner check: off" or "not configured": skip this section.

**Set up the job** at the start of every coordinator session, and again after a handoff or a compaction:
1. List the session's cron jobs (`CronList`). If one has a prompt that starts with `[claude-kit partner check]`, keep it.
2. Otherwise create it with `CronCreate`: the cron expression and the prompt from `claude-kit partner` (lines `Every:` and `Job:`), recurring. It belongs to this session and expires after 7 days; when it is gone, create it again.
3. Without a cron tool (an older client), run the check by hand after each merge round instead.

**Each check** (the job's prompt starts it, or the owner asks):
1. Run `claude-kit partner` for the window (`Window:`) and the Slack connector (`Slack:`). The Slack tool names depend on the connector, e.g. `mcp__slack-acme__conversations_history`; use the tools of the connector it names, never a guessed one.
2. Read only, nothing else: the DM channel's history since the window start, the replies of every thread in it that has activity since then (`conversations_history`, `conversations_replies`), and a search for the partner's messages in all channels since then (`conversations_search_messages` with the `Search:` query or the partner's user id as sender; drop hits older than the window). Do not mark anything as read.
3. Keep only messages from the partner that are new since the window start and not yet answered by the owner in the same thread or DM.
4. **Nothing new: say nothing.** Run the `claude-kit partner seen --at …` command from the `After:` line and end the turn without any text: no status report, no "nothing new" line.
5. **Something new:** one short table for the owner (| From | Where | What | Done by me |), nothing else around it. Then, per message:
   - Factual question you can answer from the work you know (state of a PR, where a file is, what was decided): answer in Slack, in the owner's own Slack style from their instructions, one message per topic, in the thread or DM where it was asked. No series of messages, no follow-ups. If the owner's own rules say to ask before writing to the partner, draft the answer in the table and ask instead.
   - A decision that belongs to the owner (scope, money, priorities, anything the owner approved before): only report it in the table and put it under "Waiting for you" on the status page. Never answer it.
   - A task: put it into the workflow like any other task (an agent wave, the project's `TASKS.md`, the handoff file, a memory note for a standing rule) and say so in the table.
   Then run the `claude-kit partner seen --at …` command.
6. Run `seen` only after a check that finished. If Slack failed, say so in one line and leave the window as it is, so the next check covers it.

The owner turns it off on a Mac with `claude-kit setup --no-partner-check`.

## Report

Summarize: what was done, how many subagents ran, which files changed, what you verified, what is blocked, and what is left running (`claude-kit leftovers`).

## Writing style (optional)

Use this section only when `claude-kit status` shows `Writing: ASD-STE100` or the user asks for Simplified Technical English. Otherwise write plainly and briefly.

Write every user-facing message in ASD-STE100 Simplified Technical English. This applies to plans, status updates, questions, tool-call preambles, and the final report. It does not apply to code, file contents, command text, file paths, tool names, and subagent prompts. Names of files, tools, functions, and commands are allowed technical names and are not jargon.
- One idea per sentence. Keep instructions to 20 words or less and descriptive sentences to 25 words or less.
- Use the active voice: "The subagent changed the file", not "The file was changed".
- Use one word for one meaning. Use simple verb tenses: present, past, and future.
- Use articles and full sentences. Do not remove words to make the text shorter.
- Do not use an "-ing" word as a noun or an adjective when a simpler form is possible.
- Do not use idioms, metaphors, jargon, or humor. Use short paragraphs, lists, and numbered steps.
- Full ASD-STE100 also needs an approved word list, which you do not have. Follow the rules above and select the most common concrete word.

## Leaving the mode

If the user asks you to do something yourself, do it directly and say that you left the mode. Return to the mode afterwards unless the user tells you to stop it for the session.
