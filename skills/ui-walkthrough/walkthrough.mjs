#!/usr/bin/env node
// ui-walkthrough: record a short guide video of a UI change.
// Usage:
//   node walkthrough.mjs <steps.json> [--base-url URL] [--label TEXT] [--out DIR]
//   node walkthrough.mjs stack <before.mp4> <after.mp4> <out.mp4>
// See SKILL.md for the step format.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const OVERLAY_JS = fs.readFileSync(new URL('./overlay.js', import.meta.url), 'utf8');

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) args[a.slice(2)] = argv[++i];
    else args._.push(a);
  }
  return args;
}

function slugify(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'walkthrough';
}

function defaultOutDir(title) {
  let repo = 'misc';
  try {
    repo = path.basename(execFileSync('git', ['rev-parse', '--show-toplevel'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim());
  } catch {}
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
  return path.join(os.homedir(), 'ui-walkthroughs', repo, `${stamp}-${slugify(title)}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function ensureOverlay(page) {
  const has = await page.evaluate(() => !!window.__uiw).catch(() => false);
  if (!has) await page.evaluate(OVERLAY_JS);
}

function resolveUrl(base, url) {
  if (!url) return base;
  if (/^[a-z]+:/i.test(url)) return url;
  return new URL(url, base.endsWith('/') ? base : base + '/').toString();
}

async function locate(page, selector) {
  const loc = page.locator(selector).first();
  await loc.waitFor({ state: 'visible', timeout: 15000 });
  await loc.scrollIntoViewIfNeeded().catch(() => {});
  return loc;
}

// Runs one step. `rec` = true when this step is recorded (show overlay effects).
async function runStep(page, step, ctx, rec) {
  const pace = ctx.pace;
  if (step.goto !== undefined) {
    await page.goto(resolveUrl(ctx.baseUrl, step.goto), { waitUntil: 'load' });
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  }
  if (step.waitFor) await page.locator(step.waitFor).first().waitFor({ state: 'visible', timeout: 20000 });
  if (rec) {
    await ensureOverlay(page);
    if (ctx.label) await page.evaluate((t) => window.__uiw.badge(t), ctx.label);
  }

  if (rec && step.caption !== undefined) {
    await page.evaluate(([t, n, total]) => window.__uiw.caption(t, n, total), [step.caption, ctx.stepNo, ctx.total]);
  }
  if (rec && step.note) {
    await page.evaluate((t) => window.__uiw.note(t), step.note);
  }
  if (rec && step.highlight) {
    const sels = Array.isArray(step.highlight) ? step.highlight : [step.highlight];
    const handles = [];
    for (const s of sels) handles.push(await (await locate(page, s)).elementHandle());
    await page.evaluate(([els, label]) => window.__uiw.highlight(els, label), [handles, step.label || null]);
  }
  if (step.click) {
    const loc = await locate(page, step.click);
    if (rec) {
      const box = await loc.boundingBox();
      if (box) {
        await page.evaluate(([x, y]) => window.__uiw.moveCursor(x, y), [box.x + box.width / 2, box.y + box.height / 2]);
        await sleep(700);
        await page.evaluate(() => window.__uiw.clickPulse());
        await sleep(150);
      }
    }
    await loc.click();
  }
  if (step.hover) {
    const loc = await locate(page, step.hover);
    const box = await loc.boundingBox();
    if (rec && box) {
      await page.evaluate(([x, y]) => window.__uiw.moveCursor(x, y), [box.x + box.width / 2, box.y + box.height / 2]);
      await sleep(700);
    }
    await loc.hover();
  }
  if (step.fill) {
    const { selector } = step.fill;
    const text = String(step.fill.text).replace(/\$\{(\w+)\}/g, (_, k) => process.env[k] ?? '');
    const loc = await locate(page, selector);
    if (rec) {
      await loc.click();
      await loc.fill('');
      await loc.pressSequentially(String(text), { delay: 45 });
    } else {
      await loc.fill(String(text));
    }
  }
  if (step.press) {
    if (rec) await page.evaluate((k) => window.__uiw.key(k), step.press);
    await page.keyboard.press(step.press);
  }
  if (step.scroll) {
    if (typeof step.scroll === 'string') await (await locate(page, step.scroll)).scrollIntoViewIfNeeded();
    else await page.mouse.wheel(0, Number(step.scroll));
  }
  if (step.eval) await page.evaluate(step.eval);
  if (step.waitForAfter) await page.locator(step.waitForAfter).first().waitFor({ state: 'visible', timeout: 20000 });

  if (rec) {
    await sleep(step.wait ?? pace);
    if (step.screenshot) {
      const file = path.join(ctx.outDir, `${String(ctx.stepNo).padStart(2, '0')}-${slugify(step.screenshot)}.png`);
      await page.screenshot({ path: file });
      ctx.screenshots.push(file);
    }
    if (step.highlight && !step.keepHighlight) await page.evaluate(() => window.__uiw.clearHighlight());
    if (step.note && !step.keepNote) await page.evaluate(() => window.__uiw.clearNote());
  } else if (step.wait) {
    await sleep(step.wait);
  }
}

async function titleCard(page, title, subtitle, ms) {
  await page.setContent(`<html><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0b0b0c;color:#fff;font-family:-apple-system,BlinkMacSystemFont,'Inter','Segoe UI',sans-serif">
    <div style="max-width:70%;text-align:center">
      <div style="font-size:14px;letter-spacing:.12em;text-transform:uppercase;color:#9ca3af;margin-bottom:18px">${subtitle ? escapeHtml(subtitle) : 'UI change'}</div>
      <div style="font-size:40px;font-weight:650;line-height:1.2">${escapeHtml(title)}</div>
    </div></body></html>`);
  await sleep(ms);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

async function record(specPath, args) {
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
  const baseUrl = args['base-url'] || spec.baseUrl;
  if (!baseUrl) throw new Error('baseUrl missing (spec.baseUrl or --base-url)');
  const label = args.label || spec.label || '';
  const outDir = path.resolve(args.out || spec.outDir || defaultOutDir(spec.title || 'walkthrough'));
  fs.mkdirSync(outDir, { recursive: true });
  const viewport = spec.viewport || { width: 1440, height: 900 };
  const headed = args.headed === 'true';

  const browser = await chromium.launch({ headless: !headed });
  try {
    // 1. Setup (sign-in etc.), not recorded. Saves the session for the recorded context.
    let storageState = spec.storageState ? path.resolve(path.dirname(specPath), spec.storageState) : undefined;
    if (spec.setup?.length) {
      const sctx = await browser.newContext({ viewport, storageState });
      const spage = await sctx.newPage();
      const c = { baseUrl, pace: 0, outDir, screenshots: [], stepNo: 0, total: 0 };
      for (const st of spec.setup) await runStep(spage, st, c, false);
      storageState = path.join(outDir, '.session.json');
      await sctx.storageState({ path: storageState });
      await sctx.close();
    }

    // 2. Recorded run.
    const rawDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uiw-'));
    const ctx = await browser.newContext({
      viewport,
      deviceScaleFactor: 1,
      storageState,
      recordVideo: { dir: rawDir, size: viewport },
      colorScheme: spec.colorScheme || 'light',
    });
    const page = await ctx.newPage();
    const run = { label, baseUrl, pace: spec.pace ?? 1800, outDir, screenshots: [], stepNo: 0, total: spec.steps.length };
    const t0 = Date.now();
    await titleCard(page, spec.title || 'UI change', label || spec.subtitle, spec.titleMs ?? 2200);
    const startOffset = 0;
    let failed = null;
    for (const st of spec.steps) {
      run.stepNo++;
      try {
        await runStep(page, st, run, true);
      } catch (e) {
        failed = { step: run.stepNo, error: e.message.split('\n')[0] };
        const file = path.join(outDir, `failed-step-${run.stepNo}.png`);
        await page.screenshot({ path: file }).catch(() => {});
        run.screenshots.push(file);
        break;
      }
    }
    if (!failed && spec.endCard !== false) {
      await titleCard(page, spec.endText || 'Done', label || spec.subtitle, 1400);
    }
    const video = page.video();
    await ctx.close();
    const raw = await video.path();

    // 3. Convert to MP4 (H.264, plays in QuickTime, browsers, Slack, GitHub).
    const base = label ? `walkthrough-${slugify(label)}` : 'walkthrough';
    const mp4 = path.join(outDir, `${base}.mp4`);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(startOffset), '-i', raw,
      '-vf', 'fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4]);
    fs.rmSync(rawDir, { recursive: true, force: true });
    fs.rmSync(path.join(outDir, '.session.json'), { force: true });
    fs.copyFileSync(specPath, path.join(outDir, 'steps.json'));

    const result = { video: mp4, screenshots: run.screenshots, outDir, seconds: Math.round((Date.now() - t0) / 1000), failed };
    console.log(JSON.stringify(result, null, 2));
    if (failed) process.exitCode = 2;
  } finally {
    await browser.close();
  }
}

function stack(before, after, out) {
  // Record both runs with --label Before / --label After; the overlay draws the badge.
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', before, '-i', after, '-filter_complex',
    '[0:v][1:v]hstack=inputs=2,scale=trunc(iw/4)*2:trunc(ih/4)*2[v]', '-map', '[v]', '-c:v', 'libx264', '-crf', '20',
    '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out]);
  console.log(JSON.stringify({ video: path.resolve(out) }, null, 2));
}

const args = parseArgs(process.argv.slice(2));
if (args._[0] === 'stack') {
  stack(args._[1], args._[2], args._[3]);
} else if (args._[0]) {
  record(args._[0], args).catch((e) => {
    console.error(e.stack || e.message);
    process.exit(1);
  });
} else {
  console.error('Usage: walkthrough.mjs <steps.json> [--base-url URL] [--label TEXT] [--out DIR] [--headed true]\n       walkthrough.mjs stack <before.mp4> <after.mp4> <out.mp4>');
  process.exit(1);
}
