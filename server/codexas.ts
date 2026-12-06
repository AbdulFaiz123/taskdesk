#!/usr/bin/env -S node --no-warnings
// The Codex CLI as the task's owner on a shared server. @openai/codex-sdk starts its CLI itself (no spawn hook), so
// runner.ts gives it this file as `codexPathOverride`: it runs the real CLI through the run-as wrapper (runas.ts, mode
// codex: /usr/local/bin/codex in the owner's unit, their home, their ~/.codex sign-in) with the same argv, stdin, stdout
// and exit code. Who and where come from TASKDESK_CODEX_USER / _UNIT / _CWD; an API key from CODEX_API_KEY (the SDK
// sets it) and the task's connector token TASKDESK_MCP_TOKEN go in as secrets on stdin, never argv. A stop of this process stops the unit.
import { runAs } from './runas.ts';

const env = process.env;
const user = env.TASKDESK_CODEX_USER ?? '';
const unit = env.TASKDESK_CODEX_UNIT || undefined;
const cwd = env.TASKDESK_CODEX_CWD ?? '';
// Secrets of the unit, on stdin: the owner's own key (the SDK sets CODEX_API_KEY) and the task's connector token.
const secrets: Record<string, string> = {
  ...(env.CODEX_API_KEY ? { CODEX_API_KEY: env.CODEX_API_KEY } : {}),
  ...(env.TASKDESK_MCP_TOKEN ? { TASKDESK_MCP_TOKEN: env.TASKDESK_MCP_TOKEN } : {}),
};

let child: ReturnType<typeof runAs>;
try {
  child = runAs({ linuxUser: user }, 'codex', process.argv.slice(2), { cwd, unit, secrets });
} catch (e) {
  process.stderr.write(`codexas: ${(e as Error).message}\n`);
  process.exit(2);
}
process.stdin.pipe(child.stdin!);
child.stdout!.pipe(process.stdout);
child.stderr!.pipe(process.stderr);
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(sig, () => child.kill(sig === 'SIGINT' ? 'SIGTERM' : sig));
child.on('error', (e) => {
  process.stderr.write(`codexas: ${e.message}\n`);
  process.exit(2);
});
child.on('close', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
