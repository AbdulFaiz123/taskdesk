// The nightly retro for every person (retro.ts): one task with the nightly job, made once, adopted when the person
// made one by hand, off for good once its workflow ends; GET /api/retro/episodes reads the own tasks. No Claude Code runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-retro-'));
process.env.TASKDESK_DATA = path.join(dir, 'data');
process.env.HOME = dir;
process.env.TASKDESK_MODE = 'server';
process.env.TASKDESK_CLAUDE = path.join(dir, 'no-claude');
fs.mkdirSync(path.join(dir, 'data', 'events'), { recursive: true });

const store = await import('./store.ts');
const { ensureRetro, retroEpisodes, retroHome, isRetroJob, RETRO_CRON } = await import('./retro.ts');
const retroTasks = () => store.listTasks().filter((t) => t.workflow?.jobs?.some((j) => isRetroJob(j.prompt)));

test('one retro task with the nightly job, made once', () => {
  const made = ensureRetro();
  assert.equal(made.length, 1);
  const t = store.getTask(made[0])!;
  assert.equal(t.title, 'Nightly retro');
  assert.equal(t.workflow?.jobs?.[0].cron, RETRO_CRON);
  assert.ok(t.workflow!.jobs![0].nextRunAt > Date.now());
  assert.ok(store.getEvents(t.id).some((e) => e.kind === 'done'), 'the intro shows as a card');
  assert.deepEqual(ensureRetro(), []);
  assert.equal(retroTasks().length, 1);
});

test('archived: the retro goes on', () => {
  const [t] = retroTasks();
  store.updateTask(t.id, { status: 'archived' });
  assert.deepEqual(ensureRetro(), []);
  const state = JSON.parse(fs.readFileSync(path.join(dir, 'data', 'retro.json'), 'utf8'));
  assert.notEqual(state._.off, true);
});

test('workflow ended by the person: off for good', () => {
  const [t] = retroTasks();
  store.updateTask(t.id, { workflow: null });
  assert.deepEqual(ensureRetro(), []);
  assert.deepEqual(ensureRetro(), []);
  const state = JSON.parse(fs.readFileSync(path.join(dir, 'data', 'retro.json'), 'utf8'));
  assert.equal(state._.off, true);
});

test('a retro scheduled by hand is taken over, not doubled', () => {
  fs.rmSync(path.join(dir, 'data', 'retro.json'));
  const own = store.createTask({ prompt: 'x', cwd: dir, model: 'opus', title: 'My retro' });
  store.updateTask(own.id, { status: 'input', pending: 'done', workflow: { jobs: [{ id: 'j', cron: '0 4 * * *', prompt: 'Follow /opt/taskdesk/kit/retro/NIGHTLY.md', nextRunAt: Date.now() + 1e6 }] } });
  assert.deepEqual(ensureRetro(), []);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'data', 'retro.json'), 'utf8'))._.taskId, own.id);
});

test('episodes: a card and the answer', () => {
  const t = store.createTask({ prompt: 'Fix it', cwd: dir, model: 'opus', title: 'Fix it' });
  store.addEvent(t.id, { kind: 'user', text: 'Fix it', by: 'person', mode: 'continue' });
  store.addEvent(t.id, { kind: 'ask', question: 'Merge PR #1?', options: [{ label: 'Merge' }], links: [], commands: [] });
  store.addEvent(t.id, { kind: 'user', text: 'Merge it.', by: 'person', mode: 'continue' });
  const r = retroEpisodes(null, Date.now() - 60_000);
  const ep = r.episodes.find((e) => e.task === t.id);
  assert.equal(ep?.type, 'ask');
  assert.equal(ep?.reply, 'Merge it.');
  assert.ok((r.metrics.asks as number) >= 1);
});

test('a retro from single-user days, owned by a person now, moves into their home (the wrapper refuses any other folder)', () => {
  const alice = { linuxUser: 'td-alice' };
  const home = path.join(process.env.TASKDESK_PEOPLE_HOME ?? '/home', 'td-alice');
  assert.equal(retroHome({ cwd: '/home/taskdesk' }, alice), home);
  assert.equal(retroHome({ cwd: '/home/td-alicex' }, alice), home);
  assert.equal(retroHome({ cwd: home }, alice), null);
  assert.equal(retroHome({ cwd: path.join(home, 'Source') }, alice), null);
  assert.equal(retroHome({ cwd: '/home/taskdesk' }, undefined), null, 'single-user: the service home is right');
});
