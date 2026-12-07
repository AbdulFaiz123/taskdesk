// Computer use on the person's own computer through Cua Driver (github.com/trycua/cua): which connector a task gets and
// what the computer may start for it. Pure, tested in computercua.test.ts.
//
// - A Mac: `cua_mac`, as before (Taskdesk's install.sh installs the driver; it is assumed there, also while the Mac is
//   away for a moment: its tool list comes from the cache).
// - A Windows PC or a Linux desktop: `cua_pc`, only while it is connected and says Cua Driver is there (cap `cua`; the
//   desktop app installs and updates it on Windows, electron/cuadriver.cjs).
// Both only while the person lets their computer run without asking (`auto`): the tools then act at once, without a
// card. The background-only rule (macpointer.ts, kit/lib/cuabackground.mjs) guards both.
import type { ComputerPlatform } from '../web/device.ts';

export type CuaConnector = 'cua_mac' | 'cua_pc';
/** Every name the Cua connector can have (kept out of a fresh run's kit connectors). */
export const CUA_CONNECTORS: readonly CuaConnector[] = ['cua_mac', 'cua_pc'];
/** The one process a computer without general `spawn` (Windows) starts for the server. */
export const CUA_ARGV = ['cua-driver', 'mcp'] as const;

export type CuaInput = {
  /** The connected computer's platform, else the paired one's; null: none known (older pairings are Macs). */
  platform: ComputerPlatform | null;
  /** A computer is paired, or one is connected and runs processes. */
  present: boolean;
  /** Connected and ready now. */
  online: boolean;
  /** What the connected computer said it can do. */
  caps: readonly string[];
  /** The person lets their computer run without asking. */
  auto: boolean;
};

/** The Cua connector this person's tasks get, or null. */
export function cuaConnector(i: CuaInput): CuaConnector | null {
  if (!i.auto || !i.present) return null;
  if ((i.platform ?? 'mac') === 'mac') return 'cua_mac';
  return i.online && i.caps.includes('cua') ? 'cua_pc' : null;
}

/** May a computer with these caps start this process? `spawn`: anything (a Mac, a Linux desktop); `cua` alone: exactly
 *  Cua Driver's MCP server, nothing else (no script, no other argument). */
export function spawnAllowed(caps: readonly string[], o: { argv: readonly string[]; script?: string }): boolean {
  if (caps.includes('spawn')) return true;
  return caps.includes('cua') && !o.script && o.argv.length === CUA_ARGV.length && o.argv.every((a, i) => a === CUA_ARGV[i]);
}
