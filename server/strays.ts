// Processes a command leaves behind (Linux). Some helpers fork into a session of their own and outlive the command
// that started them: `op` starts `op daemon`, and its D-Bus autolaunch starts a `dbus-daemon`. A process-group kill
// does not reach them, and in the service's cgroup they piled up until the next restart (issue #249). Every process
// inherits its parent's environment, so a unique entry there (a temp folder of one run) finds all of them.
// Only processes of this user can be read. Without /proc (macOS) `ps -E` is read instead.

import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

/**
 * macOS: `ps -axwwE` prints each process's environment after its command, separated by spaces. An entry with a space
 * in its value splits (a run's folder never has one); the match sees each piece.
 */
export function parsePsEnv(out: string): { pid: number; entries: string[] }[] {
  const rows: { pid: number; entries: string[] }[] = [];
  for (const line of out.split('\n')) {
    const m = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (m) rows.push({ pid: Number(m[1]), entries: m[2].split(/\s+/) });
  }
  return rows;
}

function pidsFromPs(match: (entry: string) => boolean): number[] {
  const r = spawnSync('/bin/ps', ['-axwwE', '-o', 'pid=,command='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 10_000 });
  if (r.status !== 0 || !r.stdout) return [];
  return parsePsEnv(r.stdout).filter((p) => p.pid !== process.pid && p.entries.some(match)).map((p) => p.pid);
}

/** The pids (other than this process) with an environment entry that `match` accepts. */
export function pidsWithEnv(match: (entry: string) => boolean, proc = '/proc'): number[] {
  let names: string[];
  try {
    names = fs.readdirSync(proc);
  } catch {
    return process.platform === 'darwin' && proc === '/proc' ? pidsFromPs(match) : [];
  }
  const out: number[] = [];
  for (const n of names) {
    if (!/^\d+$/.test(n)) continue;
    const pid = Number(n);
    if (pid === process.pid) continue;
    let env: string;
    try {
      env = fs.readFileSync(`${proc}/${n}/environ`, 'latin1');
    } catch {
      continue; // gone, or another user's
    }
    if (env.split('\0').some(match)) out.push(pid);
  }
  return out;
}

/** SIGKILL every process with such an entry; the number killed. */
export function killWithEnv(match: (entry: string) => boolean, proc = '/proc'): number {
  let n = 0;
  for (const pid of pidsWithEnv(match, proc)) {
    try {
      process.kill(pid, 'SIGKILL');
      n++;
    } catch {
      // already gone
    }
  }
  return n;
}
