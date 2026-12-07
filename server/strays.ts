// Processes a command leaves behind (Linux). Some helpers fork into a session of their own and outlive the command
// that started them: `op` starts `op daemon`, and its D-Bus autolaunch starts a `dbus-daemon`. A process-group kill
// does not reach them, and in the service's cgroup they piled up until the next restart (issue #249). Every process
// inherits its parent's environment, so a unique entry there (a temp folder of one run) finds all of them.
// Only processes of this user can be read; without /proc (macOS) nothing is found.

import fs from 'node:fs';

/** The pids (other than this process) with an environment entry that `match` accepts. */
export function pidsWithEnv(match: (entry: string) => boolean, proc = '/proc'): number[] {
  let names: string[];
  try {
    names = fs.readdirSync(proc);
  } catch {
    return [];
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
