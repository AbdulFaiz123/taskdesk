// A workflow's scheduled runs from the web: Run now, Pause and Resume (server: run-job, pause-job, resume-job in
// routes/tasks.ts). The panel's Scheduled list and Bot settings show the buttons; ⇧F and ⇧Z (App.tsx) and ⌘K run them.
import { api, type Task, type WorkflowJob } from './api.ts';
import { isMine } from './team.ts';

const flash = (m: string) => window.dispatchEvent(new CustomEvent('taskdesk:flash', { detail: m }));

/** Run now: a wake-up at once, without the gate; the schedule stays. */
export function runJobNow(task: Task, job: WorkflowJob) {
  if (task.busy) return flash('The agent is working: run it when this turn has ended.');
  api.runJob(task.id, job.id).then(
    () => flash('Run started.'),
    (e: Error) => flash(e.message),
  );
}

/** Pause or resume one scheduled run. */
export function toggleJob(task: Task, job: WorkflowJob) {
  (job.paused ? api.resumeJob(task.id, job.id) : api.pauseJob(task.id, job.id)).then(
    () => flash(job.paused ? 'Resumed.' : 'Paused: it does not run until you resume it.'),
    (e: Error) => flash(e.message),
  );
}

/** ⇧Z: pauses every run of the task, or resumes them all when all are paused. */
export function toggleAllJobs(task: Task) {
  const jobs = task.workflow?.jobs ?? [];
  if (!jobs.length) return flash('This task has no scheduled runs.');
  const resume = jobs.every((j) => j.paused);
  const todo = jobs.filter((j) => !!j.paused === resume);
  Promise.all(todo.map((j) => (resume ? api.resumeJob(task.id, j.id) : api.pauseJob(task.id, j.id)))).then(
    () => flash(resume ? 'Scheduled runs resumed.' : 'Scheduled runs paused.'),
    (e: Error) => flash(e.message),
  );
}

/** ⇧F: runs the job that is due next now (a paused one only when all are paused). */
export function runNextNow(task: Task) {
  const jobs = task.workflow?.jobs ?? [];
  const job = [...jobs].sort((a, b) => Number(!!a.paused) - Number(!!b.paused) || a.nextRunAt - b.nextRunAt)[0];
  if (!job) return flash('This task has no scheduled runs.');
  runJobNow(task, job);
}

/** Why a job is paused: by hand, or after failed runs (countFailure in runner.ts). */
export const pausedTip = (j: WorkflowJob) => ((j.failures ?? 0) >= 3 ? `Paused after ${j.failures} failed runs in a row` : 'Paused: it does not run until you resume it');

/** The two buttons of one scheduled run. */
export function JobButtons({ task, job }: { task: Task; job: WorkflowJob }) {
  const mine = isMine(task);
  return (
    <span className="job-btns">
      <button type="button" className="link-btn" disabled={!mine || !!task.busy} data-tip={task.busy ? 'The agent is working' : 'Run now: a run at once, without the gate; the schedule stays · ⇧F'} onClick={() => runJobNow(task, job)}>
        Run now
      </button>
      <button type="button" className="link-btn" disabled={!mine} data-tip={job.paused ? 'Resume: it runs on its schedule again · ⇧Z' : 'Pause: no runs until you resume it · ⇧Z'} onClick={() => toggleJob(task, job)}>
        {job.paused ? 'Resume' : 'Pause'}
      </button>
    </span>
  );
}
