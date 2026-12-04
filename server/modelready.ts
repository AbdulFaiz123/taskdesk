// Which models a person can run: the setup check (/api/setup `models`) and the provider of a new task. Taskdesk works
// without a Claude account too: Codex, OpenRouter, local models (Ollama, LM Studio) or any Anthropic-compatible
// endpoint each count, and Google Antigravity. All but Codex and Antigravity run on the Claude Code binary, which must be installed (no Claude login needed).
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { claudeConfigured } from './accounts.ts';
import { agyBin } from './antigravity.ts';
import { KINDS, codexBin, engineOf, listProviders, providerStatus, readKeyFor, type Provider } from './providers.ts';
import { getSettings } from './settings.ts';

/** Is the Claude Code binary there (`bin`: an absolute path, or a name on the PATH)? */
export function binInstalled(bin: string): boolean {
  if (bin.startsWith('/')) return fs.existsSync(bin);
  try {
    execFileSync('/bin/sh', ['-c', 'command -v "$1"', '_', bin], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** Without a network call: has the provider what it needs to start (its key, or no key needed)? For the default only. */
function looksReady(p: Provider, person: string | null): boolean {
  if (p.kind === 'claude') return claudeConfigured(person);
  if (p.kind === 'codex') return !!codexBin();
  if (p.kind === 'antigravity') return !!agyBin();
  return !!KINDS[p.kind].keyOptional || !!readKeyFor(p.key, person);
}

/**
 * The provider a new task starts on when none was picked: the one the person made default (⇧A), else Claude when they
 * have a Claude login, else the first other provider that has its key. Claude when nothing fits (the task then says
 * what is missing). Same result as before for everyone with a Claude account.
 */
export function defaultProvider(person: string | null, providers: Provider[] = listProviders()): { provider: string; model?: string } {
  const use = getSettings(person).use;
  if (use && providers.some((p) => p.id === use.provider)) return use;
  if (looksReady(providers.find((p) => p.kind === 'claude') ?? providers[0], person)) return { provider: 'claude' };
  const other = providers.find((p) => p.kind !== 'claude' && looksReady(p, person));
  return other ? { provider: other.id } : { provider: 'claude' };
}

/** Is at least one provider ready for this person, and which (names, for the setup check). */
export async function modelsReady(person: string | null, claudeBin: string): Promise<{ ready: boolean; which: string[] }> {
  const installed = binInstalled(claudeBin);
  const which = await Promise.all(
    listProviders().map(async (p) => {
      // Every provider but Codex and Antigravity runs on Claude Code.
      if (engineOf(p) === 'claude' && !installed) return null;
      if (p.kind === 'claude') return claudeConfigured(person) ? p.name : null;
      const s = await providerStatus(p, person).catch(() => null);
      return s?.ready ? p.name : null;
    }),
  );
  const names = which.filter((n): n is string => !!n);
  return { ready: names.length > 0, which: names };
}
