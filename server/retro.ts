// The nightly retro for every person: one task per person with a nightly workflow job that reads the day's
// interruptions (GET /api/retro/episodes), labels them, keeps a ledger in the person's ~/.claude/retro and opens
// "retro:" PRs that make the agents need the person less (kit/retro/NIGHTLY.md). Report + PR mode: nothing merges by
// itself. A person who ends its workflow (removes the job) is off for good (retro.json); TASKDESK_RETRO=off turns it
// off for everyone.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DATA_DIR, addEvent, createTask, getEvents, getTask, listTasks, updateTask, type Task } from './store.ts';
import { isMultiplayer, listPeople, getPerson } from './people.ts';
import { insideHome, personHome } from './authz.ts';
import { nextCron } from './runner.ts';
import { retroIntro, retroRunPrompt } from './prompts.ts';
import { userName } from './settings.ts';
import { isServer } from './mode.ts';
import { defaultProvider } from './modelready.ts';
import { getProvider } from './providers.ts';
import { extract } from '../kit/retro/extract.mjs';

export const RETRO_CRON = '30 3 * * *';
const FILE = path.join(DATA_DIR, 'retro.json');
const SINGLE = '_'; // single-user mode: the one person
type Entry = { taskId: string | null; off?: boolean };

function load(): Record<string, Entry> {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return {}; }
}
function save(s: Record<string, Entry>) {
  fs.writeFileSync(FILE, JSON.stringify(s, null, 2));
}

/** A task's retro job: a workflow job that runs the nightly retro. */
export const isRetroJob = (prompt: string) => prompt.includes('kit/retro/NIGHTLY.md');
const hasRetroJob = (t: Task | undefined) => !!t && !!t.workflow?.jobs?.some((j) => isRetroJob(j.prompt));

/** Makes sure every person has their nightly retro task (once; never again after they turned it off). */
export function ensureRetro(): string[] {
  // The runbook and scripts live in /opt/taskdesk/kit on a server; the Mac has no nightly retro yet.
  if (process.env.TASKDESK_RETRO === 'off' || !isServer()) return [];
  const state = load();
  const made: string[] = [];
  const people = isMultiplayer() ? listPeople().map((p) => p.id) : [SINGLE];
  for (const id of people) {
    const owner = id === SINGLE ? undefined : id;
    const entry = state[id];
    if (entry?.off) continue;
    const person = owner ? getPerson(owner) : undefined;
    if (entry?.taskId) {
      // The person ended its workflow: they turned it off. (Archive only puts the card away; the retro goes on.)
      if (!hasRetroJob(getTask(entry.taskId))) state[id] = { taskId: entry.taskId, off: true };
      else homeFix(getTask(entry.taskId), person);
      continue;
    }
    // A retro the person scheduled by hand before this existed: take it over.
    const own = listTasks().find((t) => (t.owner ?? undefined) === owner && hasRetroJob(t));
    if (own) { homeFix(own, person); state[id] = { taskId: own.id }; continue; }
    const name = person?.name ?? userName();
    const cwd = person ? personHome(person) : os.homedir();
    // On Claude (Opus); on an install without Claude on the person's default provider.
    const use = defaultProvider(owner ?? null);
    const p = getProvider(use.provider);
    const model = use.model ?? (p.kind === 'claude' ? 'opus' : (p.models.find(Boolean) ?? ''));
    const task = createTask({ prompt: retroIntro(name), cwd, model, provider: p.id, title: 'Nightly retro', ...(owner ? { owner, createdBy: { kind: 'person', person: owner } } : {}) });
    const next = nextCron(RETRO_CRON, Date.now()) ?? Date.now() + 864e5;
    updateTask(task.id, { status: 'input', pending: 'done', workflow: { jobs: [{ id: randomUUID().slice(0, 8), cron: RETRO_CRON, prompt: retroRunPrompt(owner ?? null), nextRunAt: next }] } });
    addEvent(task.id, { kind: 'done', summary: task.prompt, links: [] });
    state[id] = { taskId: task.id };
    made.push(task.id);
  }
  save(state);
  return made;
}

/**
 * The folder a person's retro task must run in, when its own one cannot work: a retro made while the server was
 * still single-user sits in the service's home, and the move to several people gave it an owner but kept that folder.
 * The run-as wrapper only starts a person's sessions inside their own home, so every run failed ("exited with code 2").
 * null: the folder is fine (or nobody owns the task).
 */
export function retroHome(task: Pick<Task, 'cwd'>, person: { linuxUser: string } | undefined): string | null {
  if (!person || insideHome(person, task.cwd)) return null;
  return personHome(person);
}

function homeFix(task: Task | undefined, person: { linuxUser: string } | undefined) {
  const home = task ? retroHome(task, person) : null;
  if (!task || !home) return;
  console.error(`retro: task ${task.id} ran in ${task.cwd}, outside its owner's home: moved to ${home}`);
  updateTask(task.id, { cwd: home });
}

/** The interruptions of one person's own tasks since a time (the retro's first step). */
export function retroEpisodes(person: string | null, since: number, until = Date.now()) {
  const tasks = listTasks().filter((t) => !t.incognito && (person === null || t.owner === person));
  return extract({ tasks, eventsOf: (id) => getEvents(id), person, since, until });
}
