# Nightly retro (report + PR mode)

Goal: fewer interruptions per finished task. The person should only review results, not unblock agents.
You run this as a scheduled Taskdesk turn at night. State lives in `~/.claude/retro/` (`ledger.json`, `runs/<day>/`, `reports/<day>.md`).
Taxonomy: `taxonomy.md` next to this file. Scripts: `extract.mjs`, `ledger.mjs` next to this file.

## 1. Extract (last run until now)
Taskdesk makes one "Nightly retro" task per person (`server/retro.ts`) that runs this every night at 03:30.
```bash
D=$(date +%F); W=~/.claude/retro/runs/$D; mkdir -p $W ~/.claude/retro/reports
SINCE=$(jq -r '.lastRun // empty' ~/.claude/retro/ledger.json 2>/dev/null); SINCE=${SINCE:-$(date -d '-1 day' -Is)}
```
Then call the taskdesk `api` tool: `GET /api/retro/episodes?since=<SINCE>`. It returns `{ metrics, episodes }` for your own tasks only. Write `metrics` to `$W/metrics.json` and each episode as one line to `$W/episodes.jsonl` (a large result is saved to a file: read it from there).
Backfill or a copied data folder: `node /opt/taskdesk/kit/retro/extract.mjs --data <dir> --person <id> --since <time> --metrics $W/metrics.json > $W/episodes.jsonl`.
No episodes: write a one-line report, set `lastRun`, end without a card.

## 2. Label
Label every episode with the taxonomy. Over 150 episodes: split into chunks and let subagents (model sonnet) label them in parallel, each writing `labels-NN.jsonl`; join them in order into `$W/labels.jsonl`. Reuse the pattern slugs that already are in `ledger.json` (`jq -r '.patterns|keys[]'`) before you invent a new one.

## 3. Ledger
```bash
node /opt/taskdesk/kit/retro/ledger.mjs --ledger ~/.claude/retro/ledger.json --episodes $W/episodes.jsonl --labels $W/labels.jsonl --metrics $W/metrics.json --day $D > ~/.claude/retro/reports/$D.md
```
Then set `.lastRun` in `ledger.json` to the time you started step 1.
Check open remedy PRs (`gh pr list --author @me --search "retro:" --state all`): a merged one sets its patterns to `"status":"fixed","fixedOn":"<day>"`.

## 3b. Router calibration (Automatic)
Call the taskdesk `api` tool: `GET /api/retro/routes?since=<SINCE>`. It returns `{ summary, outcomes, rows }` for your own tasks: every start pick of Automatic (Opus or Sonnet, with the mode and the router's reason), every move up to Opus, and per task a `verdict`:
- `under-pick`: it started on Sonnet and had to move up (errors, stuck, early check). The start pick was too low.
- `check`: it started on Opus and ended in 2 turns or fewer. Read its title and first message: was Sonnet enough?
- `ok`: nothing to see.
Write it to `$W/routes.json` and add one line to the report: tasks, Sonnet/Opus share, under-picks, checks. Keep a running count per kind of task in `ledger.json` under `.router` (slug → `{under, over, examples}`; an `over` is a `check` that clearly was small work).
A kind of task with 3 or more under-picks or over-picks (across nights) is a pattern like the others in step 4: its remedy is a change to `routeSystem` or `earlySystem` in `server/modelroute.ts` (layer "Taskdesk prompts"). The PR names the examples and must keep the fail-safe (doubt → Opus in Balanced). Test the new text against the examples with Haiku (two calls each, as Automatic does) before you open it.

## 4. Remedies (at most 3 new per night)
First check what is already fixed, so nothing is fixed twice:
- PRs merged since the last run in the repos you would touch (`gh pr list --state merged --search "merged:>=<lastRun date>"`) and open PRs of other tasks (`gh pr list --state open`): a pattern one of them covers gets `"status":"fixed"` (merged) or `"status":"in-progress"` (open) with the PR number, and no new remedy.
- Working tasks (`list_tasks`): a task that already works on the pattern's topic gets no parallel remedy; name it in the report.
- The code or rule itself: grep the current master and the person's memory and rules for the behavior. A rule that exists but is not followed needs a stronger place (prompt, orchestrator, code), not a second copy of the rule.
Pick patterns with `count >= 3` (or one that cost the person a lot of time) whose status is `open` or `regressed` and that have no open remedy. For each, choose the lowest layer that fixes it:

| Layer | Where | How |
|---|---|---|
| memory | `~/.claude/memory/` | propose the exact file text on the morning card; write it after the OK |
| global rules | the person's global CLAUDE.md (source on the Mac: a Taskdesk profile or `~/.claude/CLAUDE.md`) | propose the exact diff on the card |
| repo rules / skill | that repo's CLAUDE.md or skill | branch `retro/<slug>`, PR, do not merge |
| Taskdesk prompts / orchestrator | `server/prompts.ts`, `server/runner.ts` (judge) | PR in the Taskdesk repo, with a test where one fits, do not merge |
| Taskdesk / kit code | the bug's file | PR, tests, `pnpm typecheck`, do not merge |
| access grant | a key, SSH access, a standing permission | ask on the morning card, once |

Rules:
- PR titles start with `retro:`. The PR text names the pattern, its count, 2-3 example episodes (no secrets, no customer data) and how the change removes the interruption.
- Never make a hard limit looser on your own: production, money, messages to other people, prompt text the assistant reads, secrets, AI attribution. For these, only propose to batch the questions or to prepare the work so one click is enough.
- A rule that only one person's answers taught goes into that person's memory or rules, not into shared prompts.
- Prefer one general rule over many narrow ones. Before you add a rule, search for an existing one that says nearly the same; change that one instead.
- Sundays: also read the person's memory index and global rules for duplicates and contradictions, and propose one merge.

## 5. Morning card
One `ask_user` card (never two), short:
- the metrics line and the trend against the last 7 days (`ledger.json` `.days`),
- top 5 open patterns with counts,
- the PRs you opened (links),
- the proposed memory / rule / access changes, each with the exact text.
Options: "Apply all (Recommended)" (you then write the memory/rule changes and merge the PRs after green CI, deploy as the repo says), "Review one by one", "Skip tonight's changes".
