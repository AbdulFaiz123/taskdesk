// The desktop app on Linux: how it was installed, and what makes it a real desktop app there (XDG). Pure parts are
// tested in linux.test.cjs; `integrate` writes the files.
//
//   - install kind: 'appimage' (APPIMAGE points at the running AppImage), 'deb' / 'rpm' (the package writes
//     resources/package-type, scripts/build-desktop.mjs), else 'portable' (the zip, a dev run);
//   - the menu entry with the taskdesk:// handler: a .deb/.rpm ships /usr/share/applications/taskdesk.desktop; the
//     AppImage writes its own into ~/.local/share/applications (Exec = the AppImage's path, kept current: the file
//     can move) and its icon into ~/.local/share/icons;
//   - start at sign-in: ~/.config/autostart/taskdesk.desktop (XDG autostart), like the Mac and Windows apps. A person
//     who turned it off in their desktop's settings (Hidden=true or X-GNOME-Autostart-enabled=false) keeps it off.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

/** The desktop file's id; package.json's desktopName says the same, so the window belongs to this entry. */
const DESKTOP_ID = 'taskdesk.desktop';
/** The launcher a .deb/.rpm puts on the PATH. Not `taskdesk`: that is the kit's command line. */
const LAUNCHER = 'taskdesk-desktop';

/** 'appimage' | 'deb' | 'rpm' | 'portable'. */
function installKind({ env = process.env, resourcesPath = process.resourcesPath, exists = fs.existsSync, read = (p) => fs.readFileSync(p, 'utf8') } = {}) {
  if (env.APPIMAGE && exists(env.APPIMAGE)) return 'appimage';
  try {
    const t = String(read(path.join(resourcesPath || '', 'package-type'))).trim();
    if (t === 'deb' || t === 'rpm') return t;
  } catch {}
  return 'portable';
}

/** A value for Exec= (the Desktop Entry spec's quoting: double quotes when needed, \ " ` $ escaped). */
function execQuote(s) {
  const v = String(s);
  if (/^[A-Za-z0-9_\-./=:+,@]+$/.test(v)) return v;
  return `"${v.replace(/([\\"`$])/g, '\\$1')}"`;
}

/** The text of a desktop entry. `exec`: the program; `autostart`: the sign-in entry (no handler, no %U). */
function desktopEntry({ exec, icon = 'taskdesk', autostart = false }) {
  const lines = [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Taskdesk',
    'GenericName=Background agents',
    'Comment=Background Claude Code agents that work until they are done or need you',
    `Exec=${execQuote(exec)}${autostart ? '' : ' %U'}`,
    `Icon=${icon}`,
    'Terminal=false',
    'Categories=Development;Utility;',
    'StartupWMClass=taskdesk',
  ];
  if (autostart) lines.push('X-GNOME-Autostart-enabled=true');
  else lines.push('MimeType=x-scheme-handler/taskdesk;', 'StartupNotify=true');
  return `${lines.join('\n')}\n`;
}

/** Did the person turn the sign-in start off in their desktop's settings? */
function autostartOff(text) {
  return /^\s*Hidden\s*=\s*true\s*$/im.test(String(text || '')) || /^\s*X-GNOME-Autostart-enabled\s*=\s*false\s*$/im.test(String(text || ''));
}

/** The text to write for the sign-in entry, or null to leave the file as it is (turned off, or already right). */
function autostartPlan(existing, exec) {
  if (existing != null && autostartOff(existing)) return null;
  const want = desktopEntry({ exec, autostart: true });
  return existing === want ? null : want;
}

/** The taskdesk:// address the app was started with (the desktop opens a link with it), else null. */
function protocolUrl(argv) {
  for (const a of argv || []) if (/^taskdesk:\/\//i.test(String(a))) return String(a);
  return null;
}

/** What starts this install: the AppImage's file, the package's launcher, else the executable itself. */
function launcher(kind, { env = process.env, execPath = process.execPath } = {}) {
  if (kind === 'appimage') return env.APPIMAGE;
  if (kind === 'deb' || kind === 'rpm') return `/usr/bin/${LAUNCHER}`;
  return execPath;
}

/** XDG folders. */
function xdg(env = process.env, home = os.homedir()) {
  return {
    config: env.XDG_CONFIG_HOME || path.join(home, '.config'),
    data: env.XDG_DATA_HOME || path.join(home, '.local', 'share'),
  };
}

function writeIfChanged(file, text) {
  let old = null;
  try {
    old = fs.readFileSync(file, 'utf8');
  } catch {}
  if (old === text) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return true;
}

/**
 * Make this install a desktop app: the sign-in start for every packaged kind, and for the AppImage also the menu
 * entry, its icon and the taskdesk:// handler. `icon`: the app's PNG. Never throws; `log` hears what changed.
 */
function integrate({ kind, icon, env = process.env, home = os.homedir(), log = () => {}, run = execFile }) {
  if (kind === 'portable') return;
  const dirs = xdg(env, home);
  const exec = launcher(kind, { env });
  if (!exec) return;
  try {
    const file = path.join(dirs.config, 'autostart', DESKTOP_ID);
    let existing = null;
    try {
      existing = fs.readFileSync(file, 'utf8');
    } catch {}
    const text = autostartPlan(existing, exec);
    if (text) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
      log('autostart', file);
    }
  } catch (err) {
    log('autostart failed', err?.message || err);
  }
  if (kind !== 'appimage') return;
  try {
    const apps = path.join(dirs.data, 'applications');
    const iconFile = path.join(dirs.data, 'icons', 'hicolor', '512x512', 'apps', 'taskdesk.png');
    if (icon && fs.existsSync(icon)) {
      const png = fs.readFileSync(icon);
      let same = false;
      try {
        same = fs.readFileSync(iconFile).equals(png);
      } catch {}
      if (!same) {
        fs.mkdirSync(path.dirname(iconFile), { recursive: true });
        fs.writeFileSync(iconFile, png);
      }
    }
    if (writeIfChanged(path.join(apps, DESKTOP_ID), desktopEntry({ exec, icon: 'taskdesk' }))) {
      log('menu entry', path.join(apps, DESKTOP_ID));
      run('update-desktop-database', [apps], () => {});
      run('xdg-mime', ['default', DESKTOP_ID, 'x-scheme-handler/taskdesk'], () => {});
    }
  } catch (err) {
    log('menu entry failed', err?.message || err);
  }
}

/**
 * app.relaunch's options for this install: an AppImage starts again from the .AppImage file (`appImage`, the APPIMAGE
 * the app saw at its start). Electron's own default is the binary inside the AppImage's mount, which is gone once this
 * process exits: the app would quit and not come back (a join, a port change, a restart from a panel). Pure.
 */
function relaunchOptions(appImage, opts, argv = process.argv) {
  if (!appImage) return opts;
  return { ...(opts || {}), execPath: appImage, args: opts?.args ?? argv.slice(1) };
}

module.exports = { DESKTOP_ID, LAUNCHER, relaunchOptions, installKind, execQuote, desktopEntry, autostartOff, autostartPlan, protocolUrl, launcher, xdg, integrate };
