// Tests only: a real headless Chrome over a pipe, for the tests that need one (browsertabs, cardfill). On a busy
// machine (CI, many test files at once) Chrome sometimes cannot start a helper process ("Zygote could not fork") and
// closes right away or in the middle of a test. That is the machine, not the code under test: `withChrome` then starts
// a fresh Chrome and runs the test body again (up to `tries` times). Any other failure fails at once.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { CdpMux, PipeTransport, type CdpCaller } from './cdpmux.ts';

export const chromeBin = ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((b) => fs.existsSync(b));

export type TestChrome = { cdp: CdpCaller; mux: CdpMux; dir: string; attempt: number };

export type ChromeOpts = { tries?: number; headless?: boolean; env?: NodeJS.ProcessEnv };

/** Runs `body` with a fresh Chrome; `args` come after the base flags. `body` must set up its own state each time it runs.
 * Only this Chrome's own end counts: a test with two Chromes (nested calls) retries the one that closed. */
export async function withChrome<T>(args: string[], body: (c: TestChrome) => Promise<T>, opts: ChromeOpts = {}): Promise<T> {
  const tries = opts.tries ?? 3;
  if (!chromeBin) throw new Error('needs Chrome');
  for (let attempt = 1; ; attempt++) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-chrome-'));
    const proc = spawn(chromeBin, [...(opts.headless === false ? [] : ['--headless=new']), '--remote-debugging-pipe', `--user-data-dir=${path.join(dir, 'p')}`, '--no-first-run', '--no-default-browser-check', '--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', ...args, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'], env: opts.env ?? process.env });
    let stderr = '';
    proc.stderr!.on('data', (d: Buffer) => (stderr = (stderr + d.toString('utf8')).slice(-4000)));
    const exited = new Promise<void>((res) => proc.once('exit', () => res()));
    // A dead pipe ends every call with "the browser closed"; a hung one must not leave the test pending.
    const keep = setInterval(() => {}, 1000);
    const transport = new PipeTransport(proc.stdio[3] as NodeJS.WritableStream, proc.stdio[4] as NodeJS.ReadableStream);
    const mux = new CdpMux(transport);
    let closed = false;
    transport.on('close', () => (closed = true));
    try {
      const { cdp } = await mux.caller('internal');
      await cdp.call('Browser.getVersion');
      return await body({ cdp, mux, dir, attempt });
    } catch (e) {
      const gone = closed || proc.exitCode !== null || proc.signalCode !== null;
      if (!gone) throw e;
      const why = `Chrome closed (attempt ${attempt}/${tries}): ${stderr.split('\n').filter((l) => /fork|fatal|crash|check failed|memory/i.test(l)).slice(-3).join(' | ') || 'no reason on stderr'}`;
      if (attempt >= tries) throw new Error(`${(e as Error)?.message ?? e}; ${why}`);
      console.error(`# ${why}; starting a fresh Chrome`);
    } finally {
      if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGKILL');
      await Promise.race([exited, new Promise((res) => setTimeout(res, 5000))]);
      clearInterval(keep);
      try {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
      } catch {
        // Chrome's helpers may still write for a moment
      }
    }
  }
}
