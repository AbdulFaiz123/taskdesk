// makeBotDir on a shared server: the Bot's folder is made as the owner (runAs, here a fake sudo and wrapper). A failed
// spawn or a failed mkdir only goes to the log; it never ends the service with an unhandled 'error' event.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-botdir-'));
const data = path.join(dir, 'data');
const homes = path.join(dir, 'home');
fs.mkdirSync(path.join(data, 'events'), { recursive: true });
fs.mkdirSync(path.join(homes, 'td-sam'), { recursive: true });
process.env.TASKDESK_DATA = data;
process.env.HOME = dir;
process.env.TASKDESK_MOBILE = '0';
process.env.TASKDESK_CLAUDE = path.join(dir, 'no-claude');
process.env.TASKDESK_PEOPLE_HOME = homes;

// sudo runs the command; the wrapper drops its own options and runs `bash -c …` (mode pty), or exits 3 when asked.
fs.writeFileSync(path.join(dir, 'sudo'), '#!/bin/bash\n[ "$1" = -n ] || exit 1\nshift\nexec "$@"\n', { mode: 0o755 });
fs.writeFileSync(
  path.join(dir, 'taskdesk-as'),
  `#!/bin/bash
[ -f '${dir}/refuse' ] && exit 3
while [ $# -gt 0 ] && [ "$1" != -- ]; do shift; done
shift
exec /bin/bash "$@"
`,
  { mode: 0o755 },
);
process.env.TASKDESK_RUNAS_SUDO = path.join(dir, 'sudo');
process.env.TASKDESK_RUNAS_WRAPPER = path.join(dir, 'taskdesk-as');

const person = { id: 'sam', name: 'Sam', logins: ['sam@example.com'], linuxUser: 'td-sam', admin: true, git: { name: 'sam', email: 'sam@example.com' }, gateway: { port: 1 }, accountOrder: [], allowAgentWake: 'notify' };
fs.writeFileSync(path.join(data, 'people.json'), JSON.stringify({ people: [person] }));

const { makeBotDir } = await import('./routes/tasks.ts');
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs fn and collects console.error lines until `until` holds (or the time is up). */
async function logged(fn: () => void, until: (lines: string[]) => boolean, ms = 5000): Promise<string[]> {
  const lines: string[] = [];
  const orig = console.error;
  console.error = (...a: unknown[]) => void lines.push(a.join(' '));
  try {
    fn();
    for (const end = Date.now() + ms; Date.now() < end && !until(lines); ) await wait(25);
    await wait(100);
  } finally {
    console.error = orig;
  }
  return lines;
}

test('shared server: the folder is made as the owner, nothing logged', async () => {
  const abs = path.join(homes, 'td-sam', '.claude', 'bots', 'ok-bot');
  const lines = await logged(() => makeBotDir({ owner: 'sam' }, '~/.claude/bots/ok-bot'), () => fs.existsSync(abs));
  assert.ok(fs.statSync(abs).isDirectory());
  assert.deepEqual(lines, []);
});

test('shared server: a non-zero exit is logged', async () => {
  fs.writeFileSync(path.join(dir, 'refuse'), '');
  try {
    const lines = await logged(() => makeBotDir({ owner: 'sam' }, '~/.claude/bots/refused'), (l) => l.length > 0);
    assert.ok(lines.some((l) => /\[bot\] folder ~\/\.claude\/bots\/refused: mkdir exited 3/.test(l)), lines.join('\n'));
  } finally {
    fs.rmSync(path.join(dir, 'refuse'));
  }
});

test('shared server: a failed spawn (no sudo) is logged, not an unhandled error', async () => {
  const sudo = process.env.TASKDESK_RUNAS_SUDO;
  process.env.TASKDESK_RUNAS_SUDO = path.join(dir, 'no-such-sudo');
  try {
    const lines = await logged(() => makeBotDir({ owner: 'sam' }, '~/.claude/bots/nosudo'), (l) => l.length > 0);
    assert.ok(lines.some((l) => /\[bot\] folder ~\/\.claude\/bots\/nosudo: .*ENOENT/.test(l)), lines.join('\n'));
  } finally {
    process.env.TASKDESK_RUNAS_SUDO = sudo;
  }
});

test('a folder outside the owner’s home is not made', async () => {
  const lines = await logged(() => makeBotDir({ owner: 'sam' }, path.join(dir, 'outside')), () => false, 300);
  assert.equal(fs.existsSync(path.join(dir, 'outside')), false);
  assert.deepEqual(lines, []);
});
