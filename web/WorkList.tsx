// A Bot's work list in the details panel (web/worklist.ts, docs/bots.md "Work list"): what it does now, what waits,
// and what runs on a schedule, in tabs Now · Backlog · Schedule · Done. The Bot keeps the list itself through the api
// tool; its owner and team change it here. Keys: ⇧E adds work (opens the panel on Backlog), ⌘K "Bot work: …" opens a tab.
import { useEffect, useRef, useState } from 'react';
import { history, quiet, record, undoable, type UndoStep } from './undo.ts';
import { api, type Task, type WorkflowJob } from './api.ts';
import { I } from './icons.tsx';
import { ago } from './md.tsx';
import { cronText, nextRunText, schedTitle } from './Panel.tsx';
import { pausedTip, runJobNow, toggleJob } from './jobs.tsx';
import { isMine } from './team.ts';
import { STATUS_LABEL, sortWork, type WorkItem, type WorkStatus } from './worklist.ts';
import { Dot } from "./ui.tsx";

export type WorkTab = 'doing' | 'backlog' | 'jobs' | 'done';
/** Opens the work list on a tab (`add`: and puts the cursor into "Add work"). App opens the panel first. */
export const WORK_EVENT = 'taskdesk:work';
export type WorkEvent = { tab: WorkTab; add?: boolean };

/** "5m ago", or "just now" (md.tsx ago says "now" under a minute). */
const since = (t: number) => (ago(t) === 'now' ? 'just now' : `${ago(t)} ago`);
const flash = (m: string) => window.dispatchEvent(new CustomEvent('taskdesk:flash', { detail: m }));
const set = (task: Task, item: Parameters<typeof api.setWork>[1]) => api.setWork(task.id, item).catch((e: Error) => flash(e.message));

/** The tab a Bot's list opens on: what it does now, else what waits, else its routines. */
export function firstTab(task: Pick<Task, 'work' | 'workflow'>): WorkTab {
  const w = task.work ?? [];
  if (w.some((x) => x.status === 'doing')) return 'doing';
  if (w.some((x) => x.status === 'backlog')) return 'backlog';
  return task.workflow?.jobs.length ? 'jobs' : 'backlog';
}

function ItemRow({ task, w, onRemove }: { task: Task; w: WorkItem; onRemove: (w: WorkItem) => void }) {
  const next: WorkStatus = w.status === 'backlog' ? 'doing' : w.status === 'doing' ? 'done' : 'backlog';
  const facts = [w.from && `from ${w.from}`, w.status === 'done' && w.doneAt ? `done ${since(w.doneAt)}` : since(w.createdAt)].filter(Boolean).join(' · ');
  return (
    <div className={`work-item ${w.status}`} data-testid="work-item">
      <button type="button" className={`work-dot ${w.status}`} aria-label={`Move to ${STATUS_LABEL[next]}`} data-tip={`${STATUS_LABEL[w.status]} · click: ${STATUS_LABEL[next]}`} onClick={() => (record(`Moved “${w.title.slice(0, 40)}” to ${STATUS_LABEL[next]}`, () => api.setWork(task.id, { id: w.id, status: w.status })), set(task, { id: w.id, status: next }))}>
        {w.status === 'done' ? <I.check /> : null}
      </button>
      <div className="work-body">
        <div className="work-title">
          {w.url ? (
            <a href={w.url} target="_blank" rel="noreferrer">
              {w.title}
            </a>
          ) : (
            w.title
          )}
        </div>
        {w.note && <div className="work-note">{w.note}</div>}
        <div className="work-facts">{facts}</div>
      </div>
      <button type="button" className="icon-btn sm work-x" aria-label="Remove" data-tip="Remove from the list (Undo for a few seconds)" onClick={() => onRemove(w)}>
        <I.close />
      </button>
    </div>
  );
}

/** How the last run ended, as a dot's tone: quiet (nothing to say) green, a report blue, failed red, none grey. */
const endTone = (end: string | undefined) => (end === "quiet" ? "ok" : end === "report" ? "info" : end === "failed" ? "bad" : "muted");
const lastText = (j: WorkflowJob) =>
  !j.last ? (j.lastRunAt ? `Last run ${since(j.lastRunAt)}` : 'Not run yet') : `${since(j.last.at)}: ${j.last.text || (j.last.end === 'quiet' ? 'nothing new' : j.last.end === 'failed' ? 'failed' : 'reported')}`;

/** One routine (a scheduled job): folded to its bold title, the last run's dot and two icon buttons; a click on the
 *  title opens what it does, when it runs, how the last run ended, and Delete. */
function RoutineRow({ task, j }: { task: Task; j: WorkflowJob }) {
  const [gone, setGone] = useState(false);
  const [open, setOpen] = useState(false);
  if (gone) return null;
  const mine = isMine(task);
  const title = j.title || schedTitle(j.prompt);
  return (
    <div className={`work-routine ${j.paused ? 'paused' : ''} ${open ? 'open' : ''}`} data-testid="work-routine">
      <div className="work-rhead">
        <button
          type="button"
          className="work-rtoggle"
          aria-expanded={open}
          data-tip={open ? 'Hide the details' : 'Show what it does, when it runs and the last run'}
          onClick={() => setOpen(!open)}
          onDoubleClick={() => {
            if (!mine) return;
            const t = window.prompt('Name of this scheduled job', title);
            if (t !== null) (record(`Renamed the job “${title}”`, () => api.nameJob(task.id, j.id, j.title ?? '')), void api.nameJob(task.id, j.id, t));
          }}
        >
          <I.chevron />
          <Dot tone={endTone(j.last?.end)} size="sm" className="work-last-dot" label={`Last run: ${lastText(j)}`} tip={`Last run: ${lastText(j)}`} />
          <span className="work-rtitle">{title}</span>
          {j.paused ? <span className="work-rtag">paused</span> : j.failures ? <span className="work-rtag warn" data-tip="Runs in a row that ended with Failed:; at 3 the job pauses">{j.failures} failed</span> : null}
        </button>
        <span className="work-ricons">
          <button type="button" className="icon-btn sm" aria-label="Run now" disabled={!mine || !!task.busy} data-tip={task.busy ? 'The agent is working' : 'Run now: a run at once, without the gate; the schedule stays · ⇧F'} onClick={() => runJobNow(task, j)}>
            <I.play />
          </button>
          <button type="button" className={`icon-btn sm ${j.paused ? 'on' : ''}`} aria-label={j.paused ? 'Resume' : 'Pause'} aria-pressed={!!j.paused} disabled={!mine} data-tip={j.paused ? 'Resume: it runs on its schedule again · ⇧Z' : 'Pause: no runs until you resume it · ⇧Z'} onClick={() => toggleJob(task, j)}>
            <I.pause />
          </button>
        </span>
      </div>
      {open && (
        <div className="work-rdetails">
          {j.about && <div className="work-note">{j.about}</div>}
          <div className="work-facts">
            <span data-tip={`Cron: ${j.cron}`}>{cronText(j.cron)}</span> · <span data-tip={j.paused ? pausedTip(j) : 'Next run'}>{j.paused ? 'paused' : `next ${nextRunText(j.nextRunAt)}`}</span>
          </div>
          <div className={`work-last ${j.last?.end ?? 'none'}`} data-tip="How the last run ended">
            <Dot tone={endTone(j.last?.end)} size="sm" className="work-last-dot" />
            {lastText(j)}
          </div>
          <div className="work-rmore" title={[j.prompt, j.gate ? `Gate: ${j.gate}${j.skips ? ` (${j.skips} skipped)` : ''}` : '', j.tally ? `Since ${new Date(j.tally.since).toLocaleDateString()}: ${j.tally.checks} checks, ${j.tally.runs} runs, ${j.tally.quiet} quiet` : ''].filter(Boolean).join('\n')}>
            {j.tally ? `${j.tally.runs} runs, ${j.tally.quiet} quiet since ${new Date(j.tally.since).toLocaleDateString()}` : 'Double-click the title to rename'}
            <button
              type="button"
              className="btn sm ghost danger"
              disabled={!mine}
              onClick={() => {
                setGone(true);
                api.unscheduleJob(task.id, j.id).catch((e: Error) => {
                  setGone(false);
                  flash(e.message);
                });
              }}
            >
              Delete
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function AddItem({ task, status, focus }: { task: Task; status: WorkStatus; focus: number }) {
  const [text, setText] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focus) ref.current?.focus();
  }, [focus]);
  return (
    <form
      className="work-add"
      onSubmit={(e) => {
        e.preventDefault();
        const t = text.trim();
        if (!t) return;
        setText('');
        void undoable(`Added “${t.slice(0, 40)}” to the work list`, () => api.setWork(task.id, { title: t, status }), (r) => r.item && api.setWork(task.id, { id: r.item.id, remove: true })).catch((e: Error) => flash(e.message));
      }}
    >
      <I.plus />
      <input
        ref={ref}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            ref.current?.blur();
          }
        }}
        placeholder={status === 'doing' ? 'Add work it does now…' : 'Add work for the Bot…'}
        aria-label="Add work"
        data-tip="Add work · ⇧E"
      />
    </form>
  );
}

const EMPTY: Record<WorkTab, string> = {
  doing: 'Nothing in progress.',
  backlog: 'Nothing waits.',
  jobs: 'No routines on a schedule.',
  done: 'Nothing done yet.',
};

/** The panel's part for a Bot: one card with the tabs Now · Backlog · Schedule · Done. */
export function WorkPanel({ task }: { task: Task }) {
  const all = sortWork(task.work ?? []);
  const lists: Record<Exclude<WorkTab, 'jobs'>, WorkItem[]> = { doing: all.filter((w) => w.status === 'doing'), backlog: all.filter((w) => w.status === 'backlog'), done: all.filter((w) => w.status === 'done') };
  const jobs = [...(task.workflow?.jobs ?? [])].sort((a, b) => Number(!!a.paused) - Number(!!b.paused) || a.nextRunAt - b.nextRunAt);
  const [tab, setTab] = useState<WorkTab>(() => firstTab(task));
  const [focus, setFocus] = useState(0);
  const [removed, setRemoved] = useState<WorkItem | null>(null);
  useEffect(() => setTab(firstTab(task)), [task.id]);
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<WorkEvent>).detail;
      setTab(d.tab);
      if (d.add) setFocus((n) => n + 1);
    };
    window.addEventListener(WORK_EVENT, on);
    return () => window.removeEventListener(WORK_EVENT, on);
  }, []);
  useEffect(() => {
    if (!removed) return;
    const t = setTimeout(() => setRemoved(null), 6000);
    return () => clearTimeout(t);
  }, [removed]);
  const removedStep = useRef<UndoStep | null>(null);
  const remove = (w: WorkItem) => {
    setRemoved(w);
    removedStep.current = record(`Removed “${w.title.slice(0, 40)}” from the work list`, () => readd(w));
    void quiet(() => set(task, { id: w.id, remove: true }));
  };
  const undo = (w: WorkItem) => {
    setRemoved(null);
    if (removedStep.current) history.drop(removedStep.current);
    void readd(w);
  };
  const readd = (w: WorkItem) => set(task, { title: w.title, status: w.status, ...(w.note ? { note: w.note } : {}), ...(w.from ? { from: w.from } : {}), ...(w.url ? { url: w.url } : {}) });
  const tabs = [
    ['doing', 'Now', lists.doing.length],
    ['backlog', 'Backlog', lists.backlog.length],
    ['jobs', 'Schedule', jobs.length],
    ['done', 'Done', lists.done.length],
  ] as const;
  const shown = tab === 'jobs' ? null : lists[tab];
  return (
    <section className="work" data-testid="work-list">
      <h3>Work</h3>
      <div className="out-filters" role="tablist" aria-label="Bot work">
        {tabs.map(([id, label, n]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)} data-tip={`Bot work: ${label} · ⌘K`}>
            {label}
            <span className="out-n">{n}</span>
          </button>
        ))}
      </div>
      {removed && (
        <div className="work-undo">
          Removed “{removed.title}”
          <button type="button" className="link-btn" onClick={() => undo(removed)}>
            Undo
          </button>
        </div>
      )}
      {shown ? shown.map((w) => <ItemRow key={w.id} task={task} w={w} onRemove={remove} />) : jobs.map((j) => <RoutineRow key={j.id} task={task} j={j} />)}
      {(shown ? !shown.length : !jobs.length) && <div className="work-empty">{EMPTY[tab]}</div>}
      {(tab === 'backlog' || tab === 'doing') && <AddItem task={task} status={tab} focus={focus} />}
    </section>
  );
}
