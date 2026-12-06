// "I'm closing my computer" (closing.ts): the script that pushes what is left in a folder, run against real git
// repositories with a bare origin (in bash, and in zsh when the machine has it: a Mac's login shell); its result
// line; the closing mark the placement reads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clearClosing, closingNow, markClosing, parseWip, wipLine, wipPrefix, wipScript } from './closing.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'td-closing-'));
const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com', GIT_CONFIG_GLOBAL: '/dev/null' };
const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, env, encoding: 'utf8' }).trim();
const shells = ['bash', ...(spawnSync('sh', ['-c', 'command -v zsh']).status === 0 ? ['zsh'] : [])];
let n = 0;
/** A clone of a fresh bare origin with one commit on `trunk` (default main), pushed. */
function repo(trunk = 'main', setHead = true): { dir: string; origin: string } {
  const base = path.join(root, String(++n));
  const origin = path.join(base, 'origin.git');
  const dir = path.join(base, 'work');
  fs.mkdirSync(base);
  git(base, 'init', '-q', '--bare', '-b', trunk, origin);
  git(base, 'clone', '-q', origin, dir);
  git(dir, 'checkout', '-q', '-b', trunk);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
  fs.writeFileSync(path.join(dir, '.gitignore'), 'secret.env\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'first');
  git(dir, 'push', '-q', '-u', 'origin', trunk);
  if (setHead) git(dir, 'remote', 'set-head', 'origin', trunk);
  else spawnSync('git', ['remote', 'set-head', 'origin', '-d'], { cwd: dir, env });
  return { dir, origin };
}
const run = (dir: string, id = 'task1', shell = 'bash') => {
  const r = spawnSync(shell, ['-c', wipScript(dir, id, "WIP: it's a test")], { env, encoding: 'utf8' });
  return parseWip(r.stdout, r.status);
};
const wipRe = (id: string) => new RegExp(`^taskdesk/wip-${id}-\\d{8}-\\d{6}$`);

for (const sh of shells) {
  test(`${sh}: clean folder: nothing to push`, () => {
    const { dir } = repo();
    assert.deepEqual(run(dir, 'task1', sh), { kind: 'clean' });
  });

  test(`${sh}: not a git folder, or gone`, () => {
    const d = path.join(root, `plain-${sh}`);
    fs.mkdirSync(d);
    assert.deepEqual(run(d, 'task1', sh), { kind: 'nogit' });
    assert.deepEqual(run(path.join(root, 'nothing-here'), 'task1', sh), { kind: 'nogit' });
  });

  test(`${sh}: changed tracked files: a commit on a wip branch; untracked files stay out; the checkout stays as it was`, () => {
    const { dir, origin } = repo();
    fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n');
    fs.writeFileSync(path.join(dir, 'new.txt'), 'new\n');
    fs.writeFileSync(path.join(dir, '.env.local'), 'KEY=1\n');
    fs.writeFileSync(path.join(dir, 'secret.env'), 'KEY=2\n');
    fs.writeFileSync(path.join(dir, 'staged.txt'), 'staged\n');
    git(dir, 'add', 'staged.txt');
    const before = { head: git(dir, 'rev-parse', 'HEAD'), status: git(dir, 'status', '--porcelain'), branch: git(dir, 'branch', '--show-current') };
    const r = run(dir, 'task1', sh);
    assert.equal(r.kind, 'pushed');
    assert.match(r.branch!, wipRe('task1'));
    assert.equal(r.untracked, 2, 'new.txt and .env.local (secret.env is ignored)');
    assert.deepEqual({ head: git(dir, 'rev-parse', 'HEAD'), status: git(dir, 'status', '--porcelain'), branch: git(dir, 'branch', '--show-current') }, before);
    const files = git(origin, 'ls-tree', '-r', '--name-only', r.branch!).split('\n').sort();
    assert.deepEqual(files, ['.gitignore', 'a.txt', 'staged.txt'], 'only tracked and staged files');
    assert.equal(git(origin, 'show', `${r.branch}:a.txt`), 'two');
    assert.equal(git(origin, 'rev-parse', `${r.branch}^`), before.head, 'on top of HEAD');
    assert.equal(git(origin, 'log', '-1', '--format=%s', r.branch!), "WIP: it's a test");
  });

  test(`${sh}: only untracked files: nothing pushed, the line says how many stay`, () => {
    const { dir } = repo();
    fs.writeFileSync(path.join(dir, 'new.txt'), 'new\n');
    assert.deepEqual(run(dir, 'task1', sh), { kind: 'clean', untracked: 1 });
  });

  test(`${sh}: a second close of the same task gets its own branch`, async () => {
    const { dir } = repo();
    fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n');
    const first = run(dir, 'again', sh);
    await new Promise((r) => setTimeout(r, 1100));
    fs.writeFileSync(path.join(dir, 'a.txt'), 'three\n');
    const second = run(dir, 'again', sh);
    assert.equal(first.kind, 'pushed');
    assert.equal(second.kind, 'pushed');
    assert.notEqual(first.branch, second.branch);
  });

  test(`${sh}: commits ahead on a feature branch with its own upstream: that branch is pushed`, () => {
    const { dir, origin } = repo();
    git(dir, 'checkout', '-q', '-b', 'feat');
    git(dir, 'push', '-q', '-u', 'origin', 'feat');
    fs.writeFileSync(path.join(dir, 'b.txt'), 'b\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'b');
    assert.deepEqual(run(dir, 'task1', sh), { kind: 'pushed', branch: 'feat' });
    assert.equal(git(origin, 'rev-parse', 'feat'), git(dir, 'rev-parse', 'HEAD'));
    assert.deepEqual(run(dir, 'task1', sh), { kind: 'clean' });
  });

  test(`${sh}: commits on a branch without an upstream go to a wip branch`, () => {
    const { dir, origin } = repo();
    git(dir, 'checkout', '-q', '-b', 'local-only');
    fs.writeFileSync(path.join(dir, 'b.txt'), 'b\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'b');
    const r = run(dir, 'lo', sh);
    assert.match(r.branch!, wipRe('lo'));
    assert.equal(git(origin, 'rev-parse', r.branch!), git(dir, 'rev-parse', 'HEAD'));
    assert.equal(spawnSync('git', ['rev-parse', '-q', '--verify', 'refs/heads/local-only'], { cwd: origin }).status, 1, 'no branch of that name');
  });

  test(`${sh}: commits on the trunk never go to the trunk, also when it is not main and origin/HEAD is not set`, () => {
    const { dir, origin } = repo('develop', false);
    const trunk0 = git(origin, 'rev-parse', 'develop');
    fs.writeFileSync(path.join(dir, 'c.txt'), 'c\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'c');
    const r = run(dir, 't2', sh);
    assert.match(r.branch!, wipRe('t2'));
    assert.equal(git(origin, 'rev-parse', 'develop'), trunk0);
    assert.equal(git(origin, 'rev-parse', r.branch!), git(dir, 'rev-parse', 'HEAD'));
  });
}

test('a push that fails says why', () => {
  const { dir, origin } = repo();
  fs.rmSync(origin, { recursive: true });
  fs.writeFileSync(path.join(dir, 'a.txt'), 'x\n');
  const r = run(dir);
  assert.equal(r.kind, 'failed');
  assert.ok(r.reason && r.reason.length > 0);
});

test('result lines', () => {
  assert.deepEqual(parseWip('noise\npushed feat\n', 0), { kind: 'pushed', branch: 'feat' });
  assert.deepEqual(parseWip('pushed taskdesk/wip-x-1 3 untracked\n', 0), { kind: 'pushed', branch: 'taskdesk/wip-x-1', untracked: 3 });
  assert.deepEqual(parseWip('', null), { kind: 'failed', reason: 'the computer did not answer' });
  assert.deepEqual(parseWip('', 2), { kind: 'failed', reason: 'exit 2' });
  assert.equal(wipPrefix('x'), 'taskdesk/wip-x');
  assert.match(wipLine({ kind: 'pushed', branch: 'taskdesk/wip-x' }, '/Users/a/repo'), /pushed .* to the branch `taskdesk\/wip-x`\.$/);
  assert.match(wipLine({ kind: 'pushed', branch: 'b', untracked: 2 }, '/r'), /2 new files that git does not track yet stay there/);
  assert.match(wipLine({ kind: 'clean', untracked: 1 }, '/r'), /^In \/r on the computer: 1 new file/);
  assert.match(wipLine({ kind: 'failed', reason: 'no origin' }, '/Users/a/repo'), /could not push .*no origin/);
  assert.equal(wipLine({ kind: 'clean' }, '/x'), '');
});

test('closing mark: on until cleared or expired', () => {
  assert.equal(closingNow('ann'), false);
  markClosing('ann');
  assert.equal(closingNow('ann'), true);
  assert.equal(closingNow('bob'), false);
  clearClosing('ann');
  assert.equal(closingNow('ann'), false);
  markClosing(null, -1);
  assert.equal(closingNow(null), false, 'expired');
});

test('the mobile app may press it (phone listener allowlist); pairing stays on the web', async () => {
  const { allowed } = await import('./mobile.ts');
  assert.equal(allowed('POST', ['api', 'mac', 'closing']), true);
  assert.equal(allowed('GET', ['api', 'mac', 'closing']), false);
  assert.equal(allowed('POST', ['api', 'mac', 'pairing']), false);
});
