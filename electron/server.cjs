// Which Taskdesk service the Mac app opens. The environment wins for development; the saved address survives updates.
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_URL = 'http://127.0.0.1:5270';

function normalize(value) {
  const url = new URL(String(value || '').trim());
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('The Taskdesk server must be an http(s) address without a path, credentials, query or fragment.');
  }
  return url.origin;
}

function read(file) {
  try {
    return normalize(JSON.parse(fs.readFileSync(file, 'utf8')).url);
  } catch {
    return null;
  }
}

function write(file, value) {
  const url = normalize(value);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify({ url }, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
  return url;
}

function resolve({ env = process.env, file } = {}) {
  return env.TASKDESK_URL ? normalize(env.TASKDESK_URL) : (file && read(file)) || DEFAULT_URL;
}

/**
 * The Mac's own Taskdesk (the local service) as the private side, while the app shows a Taskdesk server: its address,
 * or null when the app already shows the local service (then there is no separate private side).
 */
function privateUrl(mainUrl) {
  try {
    const host = new URL(mainUrl).hostname;
    if (host === '127.0.0.1' || host === 'localhost' || host === '[::1]') return null;
  } catch {
    return null;
  }
  return DEFAULT_URL;
}

/**
 * The Mac folder for a private task started from the server's New task: the server's folder is not on the Mac, so the
 * same path below ~/Source here (…/Source/acme/app → ~/Source/acme/app), when it exists; else "auto".
 */
function privateCwd(cwd, home, exists) {
  if (!cwd || cwd === 'auto') return 'auto';
  if (cwd.startsWith(home + '/') && exists(cwd)) return cwd;
  const m = /\/Source\/(.+)$/.exec(cwd);
  const here = m ? path.join(home, 'Source', m[1]) : null;
  return here && exists(here) ? here : 'auto';
}

module.exports = { DEFAULT_URL, normalize, read, write, resolve, privateUrl, privateCwd };
