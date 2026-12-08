// Later and Workflows have pages of their own (#/later, G R; #/workflows, G F), like To-dos and All Bots: the sidebar
// keeps one row with the count that opens the page in the main column. A row opens its task; Later's rows can bring a
// task back now. The phone keeps them as segments of its Tasks list.
import type { ReactNode } from "react";
import type { Task, WorkflowJob } from "./api.ts";
import { Page } from "./Page.tsx";
import { TaskMark } from "./icons.tsx";
import { whenText } from "./when.ts";
import { viewOf } from "./view.ts";

/** A short name for a job: its title, else its prompt up to the first "run." or sentence end (like the panel's). */
export function jobName(j: WorkflowJob) {
  if (j.title?.trim()) return j.title.trim();
  const t = j.prompt.trim().split(/\s+run\b|(?<=[.!?])\s/)[0] ?? j.prompt;
  return t.length > 60 ? `${t.slice(0, 57)}…` : t;
}

type Common = {
  now: number;
  /** The second line's place: a Bot's name, "Incognito" or the folder. */
  where: (t: Task) => string;
  /** The owner's name when the task is someone else's (multiplayer), else null. */
  owner: (t: Task) => string | null;
  onOpen: (t: Task) => void;
  onBack: () => void;
};

function Row({ t, now, where, owner, onOpen, pill, meta, when, action }: Omit<Common, "onBack"> & { t: Task; pill?: ReactNode; meta?: ReactNode; when: ReactNode; action?: ReactNode }) {
  const who = owner(t);
  return (
    <div className="tp-row">
      <button type="button" className="tp-main" onClick={() => onOpen(t)}>
        <TaskMark busy={t.busy} pending={t.pending} status={t.status} view={viewOf(t, now)} loginExpired={t.limitLogin} />
        <span className="tp-text">
          <span className="tp-title">{t.bot?.name?.trim() || t.title}</span>
          <span className="tp-meta">
            {pill}
            {who && <span>{who}</span>}
            <span className="tp-where">{where(t)}</span>
            {meta}
          </span>
        </span>
        <span className="tp-when">{when}</span>
      </button>
      {action}
    </div>
  );
}

export function LaterPage({ tasks, onBackNow, ...c }: Common & { tasks: Task[]; onBackNow: (t: Task) => void }) {
  // Soonest back first.
  const rows = [...tasks].sort((a, b) => (a.remindAt ?? Infinity) - (b.remindAt ?? Infinity));
  return (
    <Page title="Later" lede="Tasks you put away until a time. Each one comes back to Needs you by itself." onBack={c.onBack} back={false} className="tp-pg">
      {rows.length === 0 ? (
        <p className="tp-empty">Nothing for later. Press H on a task to hide it until a time.</p>
      ) : (
        <div className="tp-list">
          {rows.map((t) => (
            <Row
              key={t.id}
              t={t}
              {...c}
              when={t.remindAt ? `back ${whenText(t.remindAt, c.now)}` : ""}
              action={
                <button type="button" className="btn tp-act" onClick={() => onBackNow(t)} data-tip="Bring it back to Needs you now">
                  Back now
                </button>
              }
            />
          ))}
        </div>
      )}
    </Page>
  );
}

export function WorkflowsPage({ tasks, ...c }: Common & { tasks: Task[] }) {
  const next = (t: Task) => (t.workflow?.jobs.length ? Math.min(...t.workflow.jobs.map((j) => j.nextRunAt)) : Infinity);
  // Running now and the ones that need the person first, then by next run.
  const rank = (t: Task) => (t.busy ? 0 : t.status === "input" ? 1 : 2);
  const rows = [...tasks].sort((a, b) => rank(a) - rank(b) || next(a) - next(b));
  return (
    <Page title="Workflows" lede="Tasks that run again and again. They wait here between runs." onBack={c.onBack} back={false} className="tp-pg">
      {rows.length === 0 ? (
        <p className="tp-empty">No workflows. Ask a task to do something again and again (“check this channel every 20 minutes”).</p>
      ) : (
        <div className="tp-list">
          {rows.map((t) => {
            const jobs = t.workflow?.jobs ?? [];
            const paused = jobs.some((j) => j.paused);
            const n = next(t);
            return (
              <Row
                key={t.id}
                t={t}
                {...c}
                pill={
                  t.busy ? (
                    <span className="tp-pill live">Running</span>
                  ) : t.status === "input" ? (
                    <span className="tp-pill">Needs you</span>
                  ) : paused ? (
                    <span className="tp-pill bad">Paused</span>
                  ) : null
                }
                meta={jobs.length > 0 && <span className="tp-jobs">{jobs.map(jobName).join(" · ")}</span>}
                when={Number.isFinite(n) ? `next run ${whenText(n, c.now)}` : ""}
              />
            );
          })}
        </div>
      )}
    </Page>
  );
}
