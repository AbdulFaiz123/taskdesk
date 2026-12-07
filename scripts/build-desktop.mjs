#!/usr/bin/env node
// Builds the Taskdesk desktop app for Windows and Linux from the Electron of node_modules, the way install.sh builds
// the Mac app: Electron's own files, its executable renamed to Taskdesk (on Windows with our icon and version info,
// rcedit), our electron/ files as its app. The folder runs as it is (unzip it anywhere, start Taskdesk.exe); the
// installer (Windows) installs it per person and keeps it up to date (electron/updater.cjs); on Linux the AppImage does
// the same, next to a .deb and an .rpm (scripts/desktop-linux.mjs). The app is only a window
// on a Taskdesk server; the address comes from the start page or `Taskdesk.exe --server=https://…`.
//
//   node scripts/build-desktop.mjs [--out dist-desktop] [--version X.Y.Z] [--smoke] [--zip] [--installer]
//   node scripts/build-desktop.mjs [--out dist-desktop] [--version X.Y.Z] [--smoke] [--zip] --linux
//   node scripts/build-desktop.mjs --fingerprint
//
// Run it on the platform it builds for (pnpm installs that platform's Electron). --version sets the app's version
// (default: package.json's). --zip packs the folder (Taskdesk-<platform>-<arch>.zip, with the tar of Windows 10+ or
// zip on Linux). --smoke starts the built app once (TASKDESK_SMOKE=1: it draws its first page and quits) and fails
// when it did not. --installer (Windows) makes the Squirrel installer in <out>/installer: TaskdeskSetup.exe, and the
// RELEASES file and full .nupkg the updates come from (.github/workflows/desktop-release.yml publishes them).
// Code signing (Windows, scripts/windows-sign.mjs): with Azure Artifact Signing (AZURE_SIGNING_*) or a .pfx
// (WINDOWS_CERT_FILE, WINDOWS_CERT_PASSWORD) every .exe and .dll of the app, Squirrel's own and TaskdeskSetup.exe are
// signed (signtool, timestamped); without them it is unsigned and SmartScreen warns on the first start.
// The Taskdesk network's helper (electron/mesh.cjs, mesh/cmd/taskdesk-net) is built with Go next to the app's files;
// --require-net fails without Go (the release and CI do), else a build without Go only has no join codes.
// --linux (Linux): Taskdesk-<arch>.AppImage, taskdesk_<arch>.deb, taskdesk-<arch>.rpm (when rpmbuild is installed)
// and SHA256SUMS-linux in <out>; --smoke then also starts the AppImage once.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createSigner, peFiles } from './windows-sign.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'package.json'));
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
};
const platform = process.platform;
if (platform === 'darwin') {
  console.error('On a Mac, ./scripts/install.sh builds and installs the app.');
  process.exit(1);
}
const exeName = platform === 'win32' ? 'Taskdesk.exe' : 'taskdesk';
const electronExe = platform === 'win32' ? 'electron.exe' : 'electron';
const outRoot = path.resolve(root, opt('--out') || 'dist-desktop');
const name = `Taskdesk-${platform}-${process.arch}`;
const out = path.join(outRoot, name);

const electronDir = path.dirname(require.resolve('electron/package.json'));

// --fingerprint: one hash of what the app is made of (its electron/ files, icons, this script, the packages' repository
// files in deploy/linux, Electron's version).
// The release workflow publishes a new version only when it differs from the newest release's.
if (args.includes('--fingerprint')) {
  const { createHash } = await import('node:crypto');
  const h = createHash('sha256');
  const files = [
    ...fs.readdirSync(path.join(root, 'electron')).filter((f) => !/\.test\.cjs$/.test(f) && /\.(cjs|html)$/.test(f)).sort().map((f) => `electron/${f}`),
    'assets/Taskdesk.ico',
    'assets/Taskdesk.png',
    'scripts/build-desktop.mjs',
    'scripts/desktop-linux.mjs',
    // What the .deb/.rpm carry of our package repository.
    ...fs.readdirSync(path.join(root, 'deploy', 'linux')).sort().map((f) => `deploy/linux/${f}`),
    'scripts/windows-sign.mjs',
    // The Taskdesk network's helper (Go), built into the app.
    ...meshSources(),
  ];
  for (const f of files) h.update(`${f}\0`).update(fs.readFileSync(path.join(root, f))).update('\0');
  h.update(`electron@${JSON.parse(fs.readFileSync(path.join(electronDir, 'package.json'), 'utf8')).version}`);
  console.log(h.digest('hex').slice(0, 16));
  process.exit(0);
}
/** The Go files the helper is built from (its module, the client package and the command), sorted. */
function meshSources() {
  const out = ['mesh/go.mod', 'mesh/go.sum'];
  for (const d of ['mesh/meshclient', 'mesh/cmd/taskdesk-net']) {
    for (const f of fs.readdirSync(path.join(root, d)).sort()) if (f.endsWith('.go') && !f.endsWith('_test.go')) out.push(`${d}/${f}`);
  }
  return out;
}

/** Build taskdesk-net for this platform into `dir` (Go from PATH or GO); false when there is no Go. */
function buildNet(dir) {
  const go = process.env.GO || 'go';
  if (spawnSync(go, ['version'], { stdio: 'ignore' }).status !== 0) return false;
  const bin = path.join(dir, platform === 'win32' ? 'taskdesk-net.exe' : 'taskdesk-net');
  const r = spawnSync(go, ['build', '-trimpath', '-ldflags=-s -w', '-o', bin, './cmd/taskdesk-net'], {
    cwd: path.join(root, 'mesh'),
    stdio: 'inherit',
    env: { ...process.env, CGO_ENABLED: '0', GOOS: platform === 'win32' ? 'windows' : platform, GOARCH: process.arch === 'x64' ? 'amd64' : process.arch },
  });
  if (r.status !== 0 || !fs.existsSync(bin)) throw new Error('Building the Taskdesk network helper failed.');
  return true;
}

const dist = path.join(electronDir, 'dist');
if (!fs.existsSync(path.join(dist, electronExe))) {
  // pnpm can skip Electron's download (its build script, from the store's cache): fetch it now.
  const r = spawnSync(process.execPath, [path.join(electronDir, 'install.js')], { stdio: 'inherit' });
  if (r.status !== 0 || !fs.existsSync(path.join(dist, electronExe))) {
    console.error(`Electron for ${platform} is not in node_modules: node node_modules/electron/install.js`);
    process.exit(1);
  }
}

// 1. Electron itself, its executable renamed.
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(outRoot, { recursive: true });
fs.cpSync(dist, out, { recursive: true, verbatimSymlinks: true });
fs.renameSync(path.join(out, electronExe), path.join(out, exeName));
fs.rmSync(path.join(out, 'resources', 'default_app.asar'), { force: true });

// 2. Our app: every file of electron/ except tests (as in install.sh), the icons, and a package.json that names it.
const app = path.join(out, 'resources', 'app');
fs.mkdirSync(path.join(app, 'electron'), { recursive: true });
for (const f of fs.readdirSync(path.join(root, 'electron'))) {
  if (/\.test\.cjs$/.test(f) || !/\.(cjs|html)$/.test(f)) continue;
  fs.copyFileSync(path.join(root, 'electron', f), path.join(app, 'electron', f));
}
// 2a. The Taskdesk network's helper, next to main.cjs (mesh.cjs finds it there).
try {
  if (buildNet(path.join(app, 'electron'))) console.log('Built the Taskdesk network helper (taskdesk-net).');
  else if (args.includes('--require-net')) throw new Error('No Go here: the Taskdesk network helper needs it (--require-net). Install Go (mesh/go.mod names the version).');
  else console.log('No Go here: this build has no Taskdesk network helper (join codes do not work).');
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
fs.mkdirSync(path.join(app, 'assets'), { recursive: true });
for (const f of ['Taskdesk.ico', 'Taskdesk.png']) fs.copyFileSync(path.join(root, 'assets', f), path.join(app, 'assets', f));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = opt('--version') || pkg.version;
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error(`--version must be X.Y.Z (got ${version}).`);
  process.exit(1);
}
const electronVersion = JSON.parse(fs.readFileSync(path.join(electronDir, 'package.json'), 'utf8')).version;
fs.writeFileSync(
  path.join(app, 'package.json'),
  // desktopName: the Linux desktop entry the window belongs to (electron/linux.cjs).
  `${JSON.stringify({ name: 'taskdesk', productName: 'Taskdesk', version, description: 'Taskdesk', author: 'Taskdesk', license: pkg.license, main: 'electron/main.cjs', desktopName: 'taskdesk.desktop' }, null, 2)}\n`,
);

// 2b. Windows: our icon and name in the executable (Explorer, the taskbar, Task Manager), instead of Electron's.
if (platform === 'win32') {
  const { rcedit } = await import('rcedit');
  await rcedit(path.join(out, exeName), {
    icon: path.join(root, 'assets', 'Taskdesk.ico'),
    'file-version': version,
    'product-version': version,
    'version-string': {
      ProductName: 'Taskdesk',
      FileDescription: 'Taskdesk',
      CompanyName: 'Taskdesk',
      LegalCopyright: `MIT License, Taskdesk contributors`,
      OriginalFilename: exeName,
      InternalFilename: 'Taskdesk',
    },
  });
}
console.log(`Built ${path.relative(root, out)} ${version} (Electron ${electronVersion})`);

// 2c. Windows: sign the app's own files (before the zip and the installer take them).
let signer = null;
if (platform === 'win32') {
  try {
    signer = createSigner();
    if (signer) {
      const signed = signer.sign(peFiles(out));
      console.log(`Signed ${signed.length} files with ${signer.label} (${signer.signtool}).`);
    }
  } catch (err) {
    console.error(`Signing failed: ${err.message}`);
    process.exit(1);
  }
}

// 3. Smoke test: the built app starts, draws its first page (the start page: no server here) and quits.
if (args.includes('--smoke')) {
  const env = { ...process.env, TASKDESK_SMOKE: '1', TASKDESK_URL: 'http://127.0.0.1:9' };
  delete env.ELECTRON_RUN_AS_NODE;
  const extra = platform === 'linux' ? ['--no-sandbox'] : [];
  const r = spawnSync(path.join(out, exeName), extra, { env, encoding: 'utf8', timeout: 90_000 });
  process.stdout.write(r.stdout || '');
  if (r.status !== 0 || !/\[smoke\] ok/.test(r.stdout || '')) {
    process.stderr.write(r.stderr || '');
    console.error(`Smoke test failed (exit ${r.status ?? r.signal}).`);
    process.exit(1);
  }
}

// 4. One file to hand on.
if (args.includes('--zip')) {
  const zip = path.join(outRoot, `${name}.zip`);
  fs.rmSync(zip, { force: true });
  // Windows' own tar (bsdtar) writes zip; on Linux zip(1).
  const r = platform === 'win32' ? spawnSync('tar', ['-a', '-c', '-f', zip, name], { cwd: outRoot, stdio: 'inherit' }) : spawnSync('zip', ['-qry', zip, name], { cwd: outRoot, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error('Could not zip the app.');
    process.exit(1);
  }
  console.log(`Packed ${path.relative(root, zip)}`);
}

// 5. The installer (Windows): Squirrel's Setup.exe, plus RELEASES and the full .nupkg for the updates.
if (args.includes('--installer')) {
  if (platform !== 'win32') {
    console.error('The installer is built on Windows.');
    process.exit(1);
  }
  // electron-winstaller picks its 7-Zip for this machine in its install script, which `--ignore-scripts` skips.
  const winstaller = path.dirname(require.resolve('electron-winstaller/package.json'));
  if (!fs.existsSync(path.join(winstaller, 'vendor', '7z.exe'))) {
    const r = spawnSync(process.execPath, [path.join(winstaller, 'script', 'select-7z-arch.js')], { cwd: winstaller, stdio: 'inherit' });
    if (r.status !== 0) {
      console.error('Could not set up 7-Zip for the installer.');
      process.exit(1);
    }
  }
  const { createWindowsInstaller } = await import('electron-winstaller');
  const installer = path.join(outRoot, 'installer');
  fs.rmSync(installer, { recursive: true, force: true });
  await createWindowsInstaller({
    // Signing: Squirrel signs what it adds (Update.exe, the stubs, Setup.exe) through its signtool.exe, here the SDK's.
    ...(signer ? { vendorDirectory: signer.squirrelVendor(path.join(winstaller, 'vendor')), signWithParams: signer.squirrelParams } : {}),
    appDirectory: out,
    outputDirectory: installer,
    name: 'taskdesk',
    title: 'Taskdesk',
    exe: exeName,
    version,
    authors: 'Taskdesk',
    description: 'Taskdesk: background Claude Code agents',
    setupExe: 'TaskdeskSetup.exe',
    setupIcon: path.join(root, 'assets', 'Taskdesk.ico'),
    // Apps & features shows this icon; Squirrel fetches it at install time (an https address, no file).
    iconUrl: 'https://raw.githubusercontent.com/taskdeskdev/taskdesk/master/assets/Taskdesk.ico',
    noMsi: true,
    noDelta: true, // every update is the full package: simpler, and no older package needed at build time
  });
  for (const f of fs.readdirSync(installer)) console.log(`Installer: ${path.relative(root, path.join(installer, f))}`);
  if (!signer) console.log('Not signed (no AZURE_SIGNING_* or WINDOWS_CERT_FILE): SmartScreen warns on the first start.');
}

// 6. Linux packages: the AppImage (updates itself), .deb, .rpm, and their SHA-256 sums.
if (args.includes('--linux')) {
  if (platform !== 'linux') {
    console.error('The Linux packages are built on Linux.');
    process.exit(1);
  }
  const L = await import('./desktop-linux.mjs');
  const icon = path.join(root, 'assets', 'Taskdesk.png');
  const built = [];
  try {
    built.push(await L.appImage({ app: out, outRoot, icon }));
    built.push(L.deb({ app: out, outRoot, icon, version }));
    const r = L.rpm({ app: out, outRoot, icon, version });
    if (r) built.push(r);
    else console.log('No rpmbuild here: no .rpm (apt install rpm).');
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
  fs.writeFileSync(path.join(outRoot, 'SHA256SUMS-linux'), L.sums(built));
  for (const f of built) console.log(`Package: ${path.relative(root, f)} (${Math.round(fs.statSync(f).size / 2 ** 20)} MB)`);
  if (args.includes('--smoke')) {
    const env = { ...process.env, TASKDESK_SMOKE: '1', TASKDESK_URL: 'http://127.0.0.1:9' };
    delete env.ELECTRON_RUN_AS_NODE;
    const r = spawnSync(built[0], [], { env, encoding: 'utf8', timeout: 90_000 });
    process.stdout.write(r.stdout || '');
    if (r.status !== 0 || !/\[smoke\] ok/.test(r.stdout || '')) {
      process.stderr.write(r.stderr || '');
      console.error(`AppImage smoke test failed (exit ${r.status ?? r.signal}).`);
      process.exit(1);
    }
  }
}

signer?.done();
