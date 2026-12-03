// Bots (docs/bots.md, server/bots.ts): tasks with a job instead of an end. The UI, like Devin's Bots:
// - BotsSide: the sidebar's Bots section (one row per Bot: face, name, status line, needs-you dot, budget bar; G B, ⇧N).
// - BotsBoard: All Bots, one card per Bot in the main pane (G B), with the templates when there is none yet.
// - BotTiles: the stat tiles on top of a Bot's chat (outcome, shipped, budget, wake-ups).
// - HireBot (⇧N): a new Bot from a template or from scratch. BotSettings (⇧G on a Bot): name, face, job, budget, level, end.
import { useEffect, useState, type ReactNode } from "react";
import { api, type BotStats, type Task } from "./api.ts";
import { I } from "./icons.tsx";
import { whenText } from "./when.ts";

export const LEVELS = ["Watch and tell", "Propose", "Merge on green", "Deploy"] as const;
const LEVEL_HINT = [
  "Looks and reports. Everything it wants to do is a card for you.",
  "Opens PRs and drafts. You merge and send.",
  "Merges its own PRs when CI is green. Deploys stay yours.",
  "Merges and deploys by itself. Messages to people stay cards.",
];
const FACES = ["🤖", "🧭", "🟢", "🩺", "🌱", "📚", "🧪", "📥", "🛡️", "🚀", "🔭", "🦉", "🐝", "🧹", "📈", "🎯"];
const WAKES = ["every 3 hours", "every morning at 9:00", "weekdays at 9:00", "3 times a day (8:00, 13:00, 18:00)", "Mondays at 9:00"];

export type BotTemplate = { id: string; face: string; name: string; job: string; wake: string; budget: number; level: 0 | 1 | 2 | 3 };
export const TEMPLATES: BotTemplate[] = [
  { id: "oss", face: "🧭", name: "OSS Manager", job: "Run our public open-source repo like a great full-time maintainer: every outside person answered within 24 h, the repo best in class (docs, community files, CI, security, releases), steady growth, and nothing that breaks trust.", wake: WAKES[0], budget: 0, level: 1 },
  { id: "ci", face: "🟢", name: "CI Keeper", job: "Keep the trunk green: when CI fails, find the cause and open a fix PR; quarantine a flaky test with an issue; keep CI fast.", wake: WAKES[0], budget: 0, level: 2 },
  { id: "sentry", face: "🩺", name: "Sentry Medic", job: "Watch Sentry for new and rising errors, find the root cause, and open a fix PR with a test. Tell me at once when users are hit hard.", wake: WAKES[1], budget: 0, level: 1 },
  { id: "deps", face: "🌱", name: "Deps Gardener", job: "Keep dependencies fresh and safe: group the update PRs, fix what breaks, keep the 3-day rule, close security alerts.", wake: WAKES[4], budget: 0, level: 2 },
  { id: "docs", face: "📚", name: "Docs Writer", job: "Keep the docs true to the code: after merges update the README and docs, and fill the gaps people ask about.", wake: WAKES[1], budget: 0, level: 1 },
  { id: "qa", face: "🧪", name: "QA Tester", job: "Use the app like a real user every morning: the main flows on staging. File clear issues with screenshots for what breaks.", wake: WAKES[2], budget: 0, level: 0 },
  { id: "inbox", face: "📥", name: "Inbox Triage", job: "Sort my new mail: label it, draft replies for my OK, and list what needs a decision from me.", wake: WAKES[3], budget: 0, level: 0 },
  { id: "outbound", face: "📈", name: "Outbound Manager", job: "Run our outbound: find the right customers, set up and keep healthy the sending (domains, mailboxes, warm-up), write and test sequences, and book meetings. Best practice, nothing that hurts our domains or name.", wake: WAKES[3], budget: 150, level: 1 },
];

const money = (n: number) => `$${n < 10 && n % 1 ? n.toFixed(2) : Math.round(n)}`;
const pct = (b: BotStats) => (b.budget > 0 ? Math.min(100, Math.round((b.spent / b.budget) * 100)) : 0);
const ago = (ms: number, now: number) => {
  const m = Math.round((now - ms) / 60_000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const statusLine = (b: BotStats) => (b.stuck ? `Stuck: ${b.stuck.why}` : b.bot.metric?.text ?? (b.working ? "Working…" : "No status yet"));

/** The budget bar: grey, amber at 80 %, red when used up. */
function Bar({ b, big = false }: { b: BotStats; big?: boolean }) {
  if (b.budget <= 0) return null;
  return (
    <span className={`bot-bar ${b.budgetState} ${big ? "big" : ""}`} title={`${money(b.spent)} of ${money(b.budget)} company spend this month`}>
      <i style={{ width: `${pct(b)}%` }} />
    </span>
  );
}

function Mark({ b }: { b: BotStats }) {
  if (b.stuck) return <span className="bot-dot bad" title={`Stuck: ${b.stuck.why}`} />;
  if (b.needsYou) return <span className="bot-dot" title="Needs you" />;
  if (b.working) return <span className="bot-dot live" title="Working" />;
  return null;
}

/** The sidebar section: "Bots" (opens All Bots), + (Hire), then one compact row per Bot. */
export function BotsSide({ bots: all, selected, board, onBoard, onOpen, onHire, onAssistant }: { bots: BotStats[]; selected: string | null; board: boolean; onBoard: () => void; onOpen: (id: string) => void; onHire: () => void; onAssistant: () => void }) {
  // The personal assistant (the WhatsApp chat) has its own row at the end; it lives in WhatsApp, not in a chat here.
  const bots = all.filter((b) => !b.channel);
  const pa = all.find((b) => b.channel === "whatsapp");
  const need = bots.filter((b) => b.needsYou || b.stuck).length;
  // Folded or open like the to-dos, remembered on this device (open at first).
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem("bots:open") !== "0";
    } catch {
      return true;
    }
  });
  const fold = () => {
    setOpen(!open);
    try {
      localStorage.setItem("bots:open", open ? "0" : "1");
    } catch {
      /* private mode: this session only */
    }
  };
  return (
    <div className={`bots-side${open ? "" : " folded"}`} data-testid="bots-side">
      <div className={`side-item bots-head ${board ? "sel" : ""}`}>
        <button type="button" className="bots-head-btn" onClick={onBoard} data-tip="All Bots · G B">
          <I.orchestrator />
          <span>Bots</span>
          {need > 0 ? <span className="count strong" title="Bots that need you">{need}</span> : bots.length > 0 && <span className="count">{bots.length}</span>}
        </button>
        <button type="button" className="bots-fold" onClick={fold} aria-expanded={open} aria-label={open ? "Fold Bots" : "Show Bots"} data-tip={open ? "Fold" : "Show"}>
          <span className={`chev${open ? " down" : ""}`}>
            <I.chevron />
          </span>
        </button>
        <button type="button" className="bots-hire" onClick={onHire} data-tip="Hire a Bot · ⇧N" aria-label="Hire a Bot">
          <I.plus />
        </button>
      </div>
      {open && bots.map((b) => (
        <button type="button" key={b.id} className={`bot-row ${b.id === selected && !board ? "sel" : ""}`} onClick={() => onOpen(b.id)}>
          <span className="bot-face">{b.bot.face}</span>
          <span className="bot-row-text">
            <span className="bot-row-name">
              <span>{b.bot.name}</span>
              <Mark b={b} />
            </span>
            <span className={`bot-row-line ${b.stuck ? "bad" : ""}`} title={statusLine(b)}>{statusLine(b)}</span>
            <Bar b={b} />
          </span>
        </button>
      ))}
      {open && pa && (
        <button type="button" className="bot-row assistant" onClick={onAssistant} data-tip="Personal Assistant: you talk to it in WhatsApp · ⇧H">
          <span className="bot-face">{pa.bot.face}</span>
          <span className="bot-row-text">
            <span className="bot-row-name">
              <span>{pa.bot.name}</span>
              <Mark b={pa} />
            </span>
            <span className={`bot-row-line ${pa.stuck ? "bad" : ""}`}>{pa.stuck ? pa.stuck.why : `WhatsApp · ${pa.bot.metric?.text ?? ""}`}</span>
          </span>
        </button>
      )}
    </div>
  );
}

/** The personal assistant on All Bots: what it did this week and its routines. Read only: it is run from WhatsApp,
 *  its settings are WhatsApp's (⇧H). */
function AssistantCard({ b, now, onOpen }: { b: BotStats; now: number; onOpen: () => void }) {
  const wa = b.wa;
  return (
    <div role="button" tabIndex={0} className="bot-card assistant" onClick={onOpen} onKeyDown={(e) => e.key === "Enter" && onOpen()} data-tip="WhatsApp settings · ⇧H">
      <span className="bot-card-top">
        <span className="bot-face big">{b.bot.face}</span>
        <span className="bot-card-title">
          <b>{b.bot.name}</b>
          <span className="bot-sub">
            In WhatsApp{wa?.number ? ` · ${wa.number}` : ""} · {wa?.linked ? (wa.state === "connected" ? "connected" : wa.state) : "not linked"}
          </span>
        </span>
        {b.stuck ? <span className="bot-pill bad">Not linked</span> : b.working ? <span className="bot-pill live">Working</span> : null}
      </span>
      <span className="bot-job">{b.bot.job}</span>
      {wa && (
        <span className="pa-stats">
          <span>
            <small>Messages · this week</small>
            <b>{wa.fromYou + wa.fromAssistant}</b> <small>{wa.fromYou} from you · {wa.fromAssistant} from it</small>
          </span>
          <span>
            <small>Last message</small>
            <b>{wa.lastAt ? ago(wa.lastAt, now) : "none yet"}</b>
          </span>
          <span>
            <small>Who can write</small>
            <b>{wa.allowed}</b> <small>number{wa.allowed === 1 ? "" : "s"}{wa.guests ? ` · ${wa.guests} on your line` : ""}</small>
          </span>
          <span>
            <small>Claude use · this week</small>
            <b>{money(b.aiCost)}</b>
          </span>
        </span>
      )}
      {wa && wa.routines.length > 0 && (
        <span className="pa-routines">
          {wa.routines.map((r, i) => (
            <span key={i} className={r.paused ? "paused" : ""}>
              <span>{r.what || r.cron}</span>
              <small>{r.paused ? "paused" : r.nextRunAt ? whenText(r.nextRunAt, now) : r.cron}</small>
            </span>
          ))}
        </span>
      )}
    </div>
  );
}

/** All Bots: one card per Bot; with none yet, the templates to start from. */
export function BotsBoard({ bots: all, now, onOpen, onHire, onSettings, onAssistant }: { bots: BotStats[]; now: number; onOpen: (id: string) => void; onHire: (t?: BotTemplate) => void; onSettings: (id: string) => void; onAssistant: () => void }) {
  const bots = all.filter((b) => !b.channel);
  const pa = all.find((b) => b.channel === "whatsapp");
  const spent = bots.reduce((n, b) => n + b.spent, 0);
  const budget = bots.reduce((n, b) => n + b.budget, 0);
  const shipped = bots.reduce((n, b) => n + b.shipped, 0);
  return (
    <section className="bots-board" data-testid="bots-board">
      <header className="bots-board-head">
        <h1>Bots</h1>
        {bots.length > 0 && (
          <span className="bots-sum">
            {money(spent)}{budget > 0 ? ` of ${money(budget)}` : ""} spent this month · {shipped} PR{shipped === 1 ? "" : "s"} shipped
          </span>
        )}
        <button type="button" className="btn primary" onClick={() => onHire()} data-tip="Hire a Bot · ⇧N">
          <I.plus /> Hire a Bot <kbd>⇧N</kbd>
        </button>
      </header>
      {pa && (
        <div className="pa-wrap">
          <AssistantCard b={pa} now={now} onOpen={onAssistant} />
        </div>
      )}
      {bots.length === 0 ? (
        <>
          <p className="bots-intro">
            A Bot is a teammate with a job, not a task with an end. It wakes up on its own, does the work, keeps its own notes, and asks you only
            when it must. Each one has a level of trust and, when its job costs money, a monthly budget for company spend. Start with one of these:
          </p>
          <div className="bots-grid">
            {TEMPLATES.map((t) => (
              <button type="button" key={t.id} className="bot-card tpl" onClick={() => onHire(t)}>
                <span className="bot-card-top">
                  <span className="bot-face big">{t.face}</span>
                  <span className="bot-card-title">
                    <b>{t.name}</b>
                    <span className="bot-sub">{LEVELS[t.level]} · {t.wake}{t.budget ? ` · $${t.budget}/month` : ""}</span>
                  </span>
                </span>
                <span className="bot-job">{t.job}</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <div className="bots-grid">
          {bots.map((b) => (
            <div
              key={b.id}
              role="button"
              tabIndex={0}
              className={`bot-card ${b.needsYou ? "needs" : ""}`}
              onClick={() => onOpen(b.id)}
              onKeyDown={(e) => e.key === "Enter" && onOpen(b.id)}
            >
              <span className="bot-card-top">
                <span className="bot-face big">{b.bot.face}</span>
                <span className="bot-card-title">
                  <b>{b.bot.name}</b>
                  <span className="bot-sub">
                    {LEVELS[b.bot.level]} · {b.working ? "working now" : b.nextWake ? `wakes ${whenText(b.nextWake, now)}` : "no wake-ups"}
                  </span>
                </span>
                {b.stuck ? <span className="bot-pill bad">Stuck</span> : b.needsYou ? <span className="bot-pill">Needs you</span> : b.working ? <span className="bot-pill live">Working</span> : null}
                <button
                  type="button"
                  className="link-btn bot-gear"
                  aria-label={`Settings of ${b.bot.name}`}
                  data-tip="Bot settings"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSettings(b.id);
                  }}
                >
                  <I.gear />
                </button>
              </span>
              <span className={`bot-metric ${b.stuck ? "bad" : ""}`}>{statusLine(b)}</span>
              <span className="bot-foot">
                <span>Shipped {b.shipped} PR{b.shipped === 1 ? "" : "s"} · {b.lastWake ? `last ${ago(b.lastWake, now)}` : "not awake yet"}</span>
                <span title={`Claude use this week: ${money(b.aiCost)}`}>{b.budget > 0 ? `${money(b.spent)} / ${money(b.budget)} a month` : b.spent > 0 ? `${money(b.spent)} this month` : "no budget"}</span>
              </span>
              <Bar b={b} big />
            </div>
          ))}
          <button type="button" className="bot-card add" onClick={() => onHire()}>
            <I.plus />
            <span>Hire a Bot</span>
          </button>
        </div>
      )}
    </section>
  );
}

/** The stat tiles on top of a Bot's chat. */
export function BotTiles({ b, now, onSettings }: { b: BotStats; now: number; onSettings: () => void }) {
  const tile = (k: string, v: ReactNode, sub: ReactNode, extra?: ReactNode) => (
    <div className="bot-tile">
      <span className="bot-tile-k">{k}</span>
      <span className="bot-tile-v">{v}</span>
      <span className="bot-tile-s">{sub}</span>
      {extra}
    </div>
  );
  return (
    <div className="bot-tiles" data-testid="bot-tiles">
      {tile("Outcome", <span className={b.stuck ? "bad" : ""}>{statusLine(b)}</span>, b.bot.metric ? `updated ${ago(b.bot.metric.at, now)}` : "the Bot sets this line after each wake-up")}
      {tile("Shipped · 7 days", `${b.shipped} PR${b.shipped === 1 ? "" : "s"}`, `a Bot since ${new Date(b.bot.since).toLocaleDateString()}`)}
      {tile(
        "Spend · this month",
        <>
          {money(b.spent)} <small>{b.budget > 0 ? `/ ${money(b.budget)} a month` : "· no budget: every payment is a card"}</small>
        </>,
        <>
          {b.budgetState === "over" ? "used up: payments are cards first" : b.budgetState === "near" ? "80 % used" : "domains, mailboxes, tools"} · Claude use {money(b.aiCost)} this week
        </>,
        <Bar b={b} big />,
      )}
      {tile(
        "Wake-ups",
        b.working ? "Working now" : b.nextWake ? `next ${whenText(b.nextWake, now)}` : "none planned",
        <>
          {b.lastWake ? `last ${ago(b.lastWake, now)} · ` : ""}level {b.bot.level} {LEVELS[b.bot.level]}
        </>,
      )}
      <button type="button" className="link-btn bot-tiles-gear" onClick={onSettings} data-tip="Bot settings · ⇧G" aria-label="Bot settings">
        <I.gear />
      </button>
    </div>
  );
}

/** Esc closes a Bot dialog (the app's own keys stay off while it is open). */
function useEsc(onClose: () => void) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [onClose]);
}

function Faces({ face, setFace }: { face: string; setFace: (f: string) => void }) {
  return (
    <div className="bot-faces" role="radiogroup" aria-label="Face">
      {FACES.map((f) => (
        <button type="button" key={f} role="radio" aria-checked={f === face} className={f === face ? "on" : ""} onClick={() => setFace(f)}>
          {f}
        </button>
      ))}
    </div>
  );
}

function Levels({ level, setLevel }: { level: number; setLevel: (l: 0 | 1 | 2 | 3) => void }) {
  return (
    <div className="bot-levels" role="radiogroup" aria-label="Level">
      {LEVELS.map((l, i) => (
        <button type="button" key={l} role="radio" aria-checked={i === level} className={i === level ? "on" : ""} onClick={() => setLevel(i as 0 | 1 | 2 | 3)} title={LEVEL_HINT[i]}>
          <b>{i}</b> {l}
        </button>
      ))}
      <span className="bot-hint">{LEVEL_HINT[level]}</span>
    </div>
  );
}

/** The first message of a new Bot's task: set itself up in its folder, schedule its wake-ups, look around once, then one card. */
export function hirePrompt(id: string, name: string, job: string, wake: string): string {
  return [
    `You are the new Bot "${name}". Your job: ${job}`,
    "",
    "Set yourself up now, then work:",
    "1. Write your bot.md in your Bot folder (the wake-up note names it): the outcome you own, how you measure it, your routines, what needs a card first, and your style. Start memory.md, threads.md and journal.md there.",
    `2. Schedule your wake-ups with the schedule tool: ${wake}, fresh runs, a gate where a shell command can tell whether there is anything new, and only the connectors you need.`,
    "3. Look around once: the current state of what you own, the biggest gaps, quick wins.",
    `4. Set your status line (POST /api/tasks/${id}/bot with {"metric": "…"}) and end with one card: what you found, your plan for the first week, and questions only I can answer.`,
  ].join("\n");
}

export type Hire = { name: string; face: string; job: string; cwd: string; wake: string; budget: number; level: 0 | 1 | 2 | 3 };

/** Hire a Bot: a template (or Custom), then name, face, job, folder, wake-ups, budget and level. */
export function HireBot({ start, onClose, onHire }: { start?: BotTemplate; onClose: () => void; onHire: (h: Hire) => Promise<void> }) {
  useEsc(onClose);
  const [tpl, setTpl] = useState<string>(start?.id ?? "");
  const [face, setFace] = useState(start?.face ?? "🤖");
  const [name, setName] = useState(start?.name ?? "");
  const [job, setJob] = useState(start?.job ?? "");
  const [cwd, setCwd] = useState("");
  const [wake, setWake] = useState(start?.wake ?? WAKES[1]);
  const [budget, setBudget] = useState(start?.budget ?? 0);
  const [level, setLevel] = useState<0 | 1 | 2 | 3>(start?.level ?? 1);
  const [folders, setFolders] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.folders().then((f) => setFolders(f.map((x) => x.path)), () => {});
  }, []);
  const pick = (t: BotTemplate | null) => {
    setTpl(t?.id ?? "custom");
    setFace(t?.face ?? "🤖");
    setName(t?.name ?? "");
    setJob(t?.job ?? "");
    setWake(t?.wake ?? WAKES[1]);
    setBudget(t?.budget ?? 0);
    setLevel(t?.level ?? 1);
  };
  const ok = name.trim() && job.trim() && !busy;
  const go = async () => {
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await onHire({ name: name.trim(), face, job: job.trim(), cwd: cwd.trim(), wake, budget, level });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="scrim" onMouseDown={onClose}>
      <div className="dialog bot-dialog" role="dialog" aria-label="Hire a Bot" onMouseDown={(e) => e.stopPropagation()}>
        <h2>Hire a Bot</h2>
        <p className="dialog-lede">A teammate with a job. It wakes up on its own and asks you only when it must.</p>
        <div className="bot-tpls">
          {TEMPLATES.map((t) => (
            <button type="button" key={t.id} className={tpl === t.id ? "on" : ""} onClick={() => pick(t)} title={t.job}>
              <span>{t.face}</span>
              {t.name}
            </button>
          ))}
          <button type="button" className={tpl === "custom" ? "on" : ""} onClick={() => pick(null)}>
            <span>✨</span>
            From scratch
          </button>
        </div>
        {tpl && (
          <form
            className="bot-form"
            onSubmit={(e) => {
              e.preventDefault();
              void go();
            }}
          >
            <Faces face={face} setFace={setFace} />
            <label>
              Name
              <input autoFocus={!start} value={name} onChange={(e) => setName(e.target.value)} placeholder="CI Keeper" />
            </label>
            <label>
              Job: the outcome it owns
              <textarea rows={3} value={job} onChange={(e) => setJob(e.target.value)} placeholder="Keep master green: …" />
            </label>
            <div className="bot-form-row">
              <label>
                Folder
                <input list="bot-folders" value={cwd} onChange={(e) => setCwd(e.target.value)} placeholder="Automatic" />
                <datalist id="bot-folders">
                  {folders.map((f) => (
                    <option key={f} value={f} />
                  ))}
                </datalist>
              </label>
              <label>
                Wakes up
                <select value={wake} onChange={(e) => setWake(e.target.value)}>
                  {WAKES.map((w) => (
                    <option key={w}>{w}</option>
                  ))}
                </select>
              </label>
              <label className="narrow" title="Real company spend a month (domains, mailboxes, tools). Not its Claude use. Every payment still needs your OK on the phone.">
                Spend a month
                <span className="bot-money">
                  $<input type="number" min={0} step={5} value={budget} onChange={(e) => setBudget(Math.max(0, Number(e.target.value) || 0))} />
                </span>
              </label>
            </div>
            <Levels level={level} setLevel={setLevel} />
            {error && <p className="bot-error">{error}</p>}
            <div className="bot-actions">
              <button type="button" className="btn ghost" onClick={onClose}>
                Cancel <kbd>esc</kbd>
              </button>
              <button type="submit" className="btn primary" disabled={!ok}>
                {busy ? "Hiring…" : `Hire ${face} ${name.trim() || "Bot"}`} <kbd>↵</kbd>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/** A Bot's settings: name, face, job, budget, level; End Bot keeps the task and its workflow. */
export function BotSettings({ task, onClose, flash }: { task: Task; onClose: () => void; flash: (m: string) => void }) {
  useEsc(onClose);
  const bot = task.bot!;
  const [face, setFace] = useState(bot.face);
  const [name, setName] = useState(bot.name);
  const [job, setJob] = useState(bot.job);
  const [budget, setBudget] = useState(bot.budget);
  const [level, setLevel] = useState<0 | 1 | 2 | 3>(bot.level);
  const [ending, setEnding] = useState(false);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api.setBot(task.id, { face, name: name.trim(), job: job.trim(), budget, level });
      flash(`${face} ${name.trim()} saved.`);
      onClose();
    } catch (e) {
      flash((e as Error).message);
      setBusy(false);
    }
  };
  const end = async () => {
    try {
      await api.endBot(task.id);
      flash(`${bot.name} is a normal task again. Its scheduled runs go on until you end the workflow.`);
      onClose();
    } catch (e) {
      flash((e as Error).message);
    }
  };
  return (
    <div className="scrim" onMouseDown={onClose}>
      <div className="dialog bot-dialog" role="dialog" aria-label="Bot settings" onMouseDown={(e) => e.stopPropagation()}>
        <h2>
          {face} {name || bot.name}
        </h2>
        <p className="dialog-lede">
          Its notes: <code>{bot.dir}</code>
        </p>
        <form
          className="bot-form"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Faces face={face} setFace={setFace} />
          <label>
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            Job
            <textarea rows={4} value={job} onChange={(e) => setJob(e.target.value)} />
          </label>
          <label className="narrow" title="Real company spend a month (domains, mailboxes, tools). Not its Claude use. Every payment still needs your OK on the phone.">
            Spend a month (0 = every payment is a card)
            <span className="bot-money">
              $<input type="number" min={0} step={5} value={budget} onChange={(e) => setBudget(Math.max(0, Number(e.target.value) || 0))} />
            </span>
          </label>
          <Levels level={level} setLevel={setLevel} />
          <div className="bot-actions">
            {ending ? (
              <span className="bot-end">
                End the Bot? The task and its runs stay.
                <button type="button" className="btn sm danger" onClick={() => void end()}>
                  End Bot
                </button>
                <button type="button" className="btn sm ghost" onClick={() => setEnding(false)}>
                  Keep
                </button>
              </span>
            ) : (
              <button type="button" className="btn ghost" onClick={() => setEnding(true)}>
                End Bot…
              </button>
            )}
            <span style={{ flex: 1 }} />
            <button type="button" className="btn ghost" onClick={onClose}>
              Cancel <kbd>esc</kbd>
            </button>
            <button type="submit" className="btn primary" disabled={busy || !name.trim() || !job.trim()}>
              Save <kbd>↵</kbd>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
