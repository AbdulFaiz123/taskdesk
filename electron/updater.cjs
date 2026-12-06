// The Windows app's install and updates (Squirrel.Windows, the installer scripts/build-windows.mjs --installer makes).
// Setup.exe installs Taskdesk per person into %LOCALAPPDATA%\taskdesk (no admin): Update.exe there and the app in
// app-<version>\. New versions come from GitHub Releases: every release `desktop-v<version>` of the repository carries
// RELEASES and the full .nupkg (.github/workflows/desktop-release.yml makes one when the app changed). The app asks
// GitHub's API for the newest such release, points Electron's autoUpdater (Squirrel) at that release's download folder
// and lets it download in the background; the new version starts at the next start of the app, or at once with
// Update Now (File › Update Now, ⇧U, ⌘K). Pure parts are tested in updater.test.cjs.

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const REPO = 'linedesk/taskdesk-oss';
const TAG = /^desktop-v(\d+)\.(\d+)\.(\d+)$/;
const EVERY = 5 * 60 * 1000; // a check every 5 min, like the Mac app's update job (scripts/install.sh StartInterval 300)

/** The Squirrel event this start is for (Setup.exe and Update.exe start the app with one), else null. */
function squirrelEvent(argv) {
  const a = (argv || []).find((x) => /^--squirrel-(install|updated|uninstall|obsolete)$/.test(String(x)));
  return a ? String(a).slice('--squirrel-'.length) : null;
}

/** "1.2.3" → [1, 2, 3], else null. */
function parse(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v || ''));
  return m ? m.slice(1).map(Number) : null;
}

function newer(a, b) {
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

/**
 * The newest desktop release of GitHub's release list that is newer than `current`, as {version, feed}, else null.
 * Only published releases tagged desktop-vX.Y.Z that carry a RELEASES file count (a release still uploading does not).
 */
function pickRelease(releases, current, repo = REPO) {
  let best = null;
  for (const r of Array.isArray(releases) ? releases : []) {
    const m = TAG.exec(String(r?.tag_name || ''));
    if (!m || r.draft || r.prerelease) continue;
    if (!(r.assets || []).some((a) => a?.name === 'RELEASES')) continue;
    const version = `${m[1]}.${m[2]}.${m[3]}`;
    if (!newer(version, current)) continue;
    // The full package Squirrel downloads: its size is the download's 100 % (Update Now's progress bar).
    const full = (r.assets || []).find((a) => /-full\.nupkg$/i.test(String(a?.name || '')));
    if (!best || newer(version, best.version)) best = { version, feed: `https://github.com/${repo}/releases/download/${r.tag_name}`, size: Number(full?.size) || 0 };
  }
  return best;
}

/**
 * How much of version `version`'s package Squirrel has downloaded so far: the biggest .nupkg of that version in the
 * install's packages\ folder (it writes the file there while it downloads). `entries`: [{name, size}].
 */
function downloadedBytes(entries, version) {
  let most = 0;
  for (const e of Array.isArray(entries) ? entries : []) {
    const name = String(e?.name || '');
    if (!/\.nupkg$/i.test(name) || !name.includes(`-${version}-`)) continue;
    most = Math.max(most, Number(e.size) || 0);
  }
  return most;
}

/** Update.exe of a Squirrel install: one folder above the running app-<version>\ folder. */
function updateExe(execPath = process.execPath) {
  return path.resolve(path.dirname(execPath), '..', 'Update.exe');
}

// The AppUserModelID Squirrel writes into the shortcuts it makes: com.squirrel.<nuspec id>.<exe without .exe>
// (scripts/build-windows.mjs: name 'taskdesk', exe Taskdesk.exe). The installed app must claim exactly this id, so
// the taskbar finds its shortcut (icon, name, how to start it again) and notifications work.
const SQUIRREL_ID = 'com.squirrel.taskdesk.Taskdesk';

/**
 * Who this Windows start is on the taskbar: `appId` for the process and `details` for each window
 * (BrowserWindow.setAppDetails: the window's own AppUserModelID plus the icon, command and name the taskbar uses for
 * its button and a pin).
 *
 * Installed by Squirrel (Update.exe one folder above app-<version>\): the shortcuts' id, and the stable files of the
 * install (the Taskdesk.exe stub in the install folder carries our icon, Update.exe --processStart starts the newest
 * version), never the app-<version>\ folder an update deletes.
 *
 * Anything else (the zip unpacked somewhere, a dev run): no shortcut carries Squirrel's id there, so claiming it gave
 * the taskbar an id without a shortcut and the button showed Windows' generic icon (and a pin of an earlier copy could
 * take the id over). Such a start gets an id of its own per folder, and the window names this exe as its icon and
 * command.
 */
function windowsIdentity(execPath = process.execPath, exists = fs.existsSync) {
  const exe = path.basename(execPath);
  const update = updateExe(execPath);
  const name = 'Taskdesk';
  if (/^app-\d/i.test(path.basename(path.dirname(execPath))) && exists(update)) {
    const root = path.dirname(update);
    return {
      installed: true,
      appId: SQUIRREL_ID,
      details: { appId: SQUIRREL_ID, appIconPath: path.join(root, exe), appIconIndex: 0, relaunchCommand: `"${update}" --processStart "${exe}"`, relaunchDisplayName: name },
    };
  }
  const folder = require('node:crypto').createHash('sha256').update(path.dirname(execPath).toLowerCase()).digest('hex').slice(0, 10);
  const appId = `Taskdesk.Desktop.Portable.${folder}`;
  return {
    installed: false,
    appId,
    details: { appId, appIconPath: execPath, appIconIndex: 0, relaunchCommand: `"${execPath}"`, relaunchDisplayName: name },
  };
}

/**
 * A Squirrel event start: make or remove the shortcuts (Start menu, desktop) and quit. True when the app must not go
 * on (the caller returns at once).
 */
function handleSquirrelEvent(app, argv = process.argv) {
  const event = squirrelEvent(argv);
  if (!event) return false;
  const exe = path.basename(process.execPath);
  const run = (args) => {
    try {
      spawn(updateExe(), args, { detached: true }).on('close', () => app.quit());
    } catch {
      app.quit();
    }
  };
  if (event === 'install' || event === 'updated') run([`--createShortcut=${exe}`, '--shortcut-locations=StartMenu,Desktop']);
  else if (event === 'uninstall') {
    // Taskdesk no longer starts at sign-in, then the shortcuts go.
    try {
      app.setLoginItemSettings({ openAtLogin: false, path: updateExe(), args: ['--processStart', `"${exe}"`] });
    } catch {}
    run([`--removeShortcut=${exe}`, '--shortcut-locations=StartMenu,Desktop']);
  } else app.quit(); // obsolete: an older version after an update
  return true;
}

/**
 * The updater of the installed Windows app. `state()`: idle | checking | downloading | ready | latest | error | off.
 * `now()` checks at once and, once the new version is downloaded, restarts into it.
 */
function setup({ app, autoUpdater, net, log = () => {}, onChange = () => {}, onProgress = () => {}, repo = REPO }) {
  const installed = process.platform === 'win32' && app.isPackaged && fs.existsSync(updateExe());
  let state = installed ? 'idle' : 'off';
  let version = null;
  let installWhenReady = false;
  let busy = false;
  let etag = null; // GitHub answers 304 to an unchanged list, and a 304 does not count against its rate limit
  let size = 0; // the full package's size, from the release
  let watch = null;
  // While Squirrel downloads: the bytes so far, read from the packages folder twice a second (Electron's autoUpdater
  // reports no progress of its own on Windows).
  const stopWatch = () => {
    if (watch) clearInterval(watch);
    watch = null;
  };
  const startWatch = () => {
    stopWatch();
    const dir = path.join(path.dirname(updateExe()), 'packages');
    watch = setInterval(() => {
      let entries = [];
      try {
        entries = fs.readdirSync(dir).map((name) => ({ name, size: fs.statSync(path.join(dir, name)).size }));
      } catch {}
      onProgress({ received: downloadedBytes(entries, version), total: size });
    }, 500);
  };
  const set = (s, v) => {
    state = s;
    if (v) version = v;
    if (s === 'downloading') startWatch();
    else stopWatch();
    onChange(state, version);
  };
  if (!installed) return { state: () => state, version: () => version, now: async () => 'off' };

  autoUpdater.on('error', (err) => {
    busy = false;
    log('error', err?.message || err);
    set('error');
  });
  autoUpdater.on('update-not-available', () => {
    busy = false;
    set('latest');
  });
  autoUpdater.on('update-available', () => set('downloading'));
  autoUpdater.on('update-downloaded', () => {
    busy = false;
    set('ready');
    log('downloaded', version);
    if (installWhenReady) autoUpdater.quitAndInstall();
  });

  async function check() {
    if (busy || state === 'ready') return state === 'ready';
    busy = true;
    set('checking');
    try {
      const res = await net.fetch(`https://api.github.com/repos/${repo}/releases?per_page=30`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'Taskdesk', ...(etag ? { 'if-none-match': etag } : {}) } });
      if (res.status === 304) {
        busy = false;
        set('latest');
        return false;
      }
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
      etag = res.headers.get('etag');
      const pick = pickRelease(await res.json(), app.getVersion(), repo);
      if (!pick) {
        busy = false;
        set('latest');
        return false;
      }
      log('new version', pick.version, 'from', pick.feed);
      version = pick.version;
      size = pick.size || 0;
      autoUpdater.setFeedURL({ url: pick.feed });
      autoUpdater.checkForUpdates(); // Squirrel downloads it; 'update-downloaded' follows
      return true;
    } catch (err) {
      busy = false;
      log('check failed', err?.message || err);
      set('error');
      return false;
    }
  }

  setTimeout(check, 60_000); // not at the first second: the window comes first
  setInterval(check, EVERY);

  return {
    state: () => state,
    version: () => version,
    // Update Now: a downloaded version starts at once; else check, and restart when the download is done.
    // Answers 'restarting', 'downloading', 'latest' or 'error'.
    now: async () => {
      if (state === 'ready') {
        autoUpdater.quitAndInstall();
        return 'restarting';
      }
      installWhenReady = true;
      const found = await check();
      if (found || busy) return 'downloading';
      installWhenReady = false;
      return state === 'latest' ? 'latest' : 'error';
    },
  };
}

module.exports = { squirrelEvent, pickRelease, newer, downloadedBytes, updateExe, windowsIdentity, handleSquirrelEvent, setup, REPO, SQUIRREL_ID };
