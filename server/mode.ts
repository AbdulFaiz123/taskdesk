// Where this service runs: on the person's Mac (the default) or on a Linux server (TASKDESK_MODE=server).
// Server mode has no Keychain, no Electron app, no keep awake, no local Chrome and (by default) no dictation.
// Everything Mac-only checks the flags below, so the Mac behaves exactly as before when TASKDESK_MODE is not set.
import os from 'node:os';

export type Mode = 'mac' | 'server';

export const MODE: Mode = process.env.TASKDESK_MODE === 'server' ? 'server' : 'mac';
export const isServer = () => MODE === 'server';
/** Several people share this service (<DATA_DIR>/people.json exists, see people.ts). Off on a normal Mac or server. */
export { isMultiplayer } from './people.ts';

const server = MODE === 'server';

/** What this machine can do. On the Mac all of it. */
export const caps = {
  /** macOS Keychain (`security`) and claude-kit accounts. */
  keychain: !server,
  /** The Electron app shell (window tiling, the app menu). */
  electron: !server,
  /** Keep awake with pmset while tasks work. */
  awake: !server,
  /** Local dictation with whisper.cpp. On a server only with TASKDESK_DICTATION=1. */
  dictation: !server || process.env.TASKDESK_DICTATION === '1',
  /** The person's Chrome next to the app (Claude in Chrome, the chrome-devtools relay). */
  chromeLocal: !server,
};

/** The name of the machine the service runs on, as the UI and the agents see it. */
export const hubName = () => (server ? os.hostname() : 'This Mac');

/** Extra Host names the API and the web UI answer to in server mode (TASKDESK_PUBLIC_HOSTS, comma list),
 * for example the tailnet name that `tailscale serve` forwards. Empty on the Mac. */
export function publicHosts(): string[] {
  if (!server) return [];
  return (process.env.TASKDESK_PUBLIC_HOSTS ?? '')
    .split(',')
    .map((h) => h.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/:\d+$/, ''))
    .filter((h) => /^[a-z0-9.-]+$/.test(h));
}
