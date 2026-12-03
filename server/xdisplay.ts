// A virtual screen (Xvfb) for the server browser: Chrome with a real window instead of headless. Its tab capture
// (the live view's video, livevideo.ts) then follows Fit's size, so the docked panel gets smooth video instead of
// still pictures. No Xvfb on the machine (or TASKDESK_BROWSER_HEADLESS=1): Chrome stays headless, as before.
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** The Xvfb binary, or null when it is not installed. */
export function xvfbBin(): string | null {
  if (process.env.TASKDESK_BROWSER_HEADLESS === '1' || process.platform !== 'linux') return null;
  for (const dir of (process.env.PATH ?? '/usr/bin:/bin').split(':')) {
    const p = path.join(dir, 'Xvfb');
    try {
      fs.accessSync(p, fs.constants.X_OK);
      return p;
    } catch {}
  }
  return null;
}

/** The screen is as large as a big monitor: Fit sizes up to this fit in it. */
const SCREEN = '2560x1600x24';

/**
 * Starts Xvfb on a free display (it picks the number itself, -displayfd) and keeps it running (same number after a
 * crash). Resolves to ":<n>", or null when it could not start.
 */
export function startDisplay(bin: string, onLog: (line: string) => void): Promise<string | null> {
  let display: string | null = null;
  let proc: ChildProcess | null = null;
  const run = (): Promise<string | null> =>
    new Promise((resolve) => {
      const args = [...(display ? [display] : ['-displayfd', '3']), '-screen', '0', SCREEN, '-nolisten', 'tcp', '-noreset'];
      proc = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe', 'pipe'] });
      let done = false;
      const finish = (v: string | null) => {
        if (!done) {
          done = true;
          resolve(v);
        }
      };
      if (display) setTimeout(() => finish(display), 300);
      else {
        let buf = '';
        proc.stdio[3]?.on('data', (d: Buffer) => {
          buf += d.toString();
          const n = /(\d+)\s*$/.exec(buf.trim());
          if (buf.includes('\n') && n) finish(`:${n[1]}`);
        });
      }
      proc.stderr?.on('data', () => {}); // Xvfb is chatty about fonts and keymaps
      proc.on('error', (e) => {
        onLog(`[xvfb] did not start: ${e.message}`);
        finish(null);
      });
      proc.on('exit', (code, signal) => {
        finish(null);
        if (!display) return;
        onLog(`[xvfb] ${display} exited (${signal ?? code}); starting it again`);
        setTimeout(() => void run(), 1_000).unref();
      });
      setTimeout(() => finish(null), 10_000).unref();
    });
  return run().then((d) => {
    display = d;
    if (d) process.once('exit', () => proc?.kill('SIGTERM'));
    return d;
  });
}
