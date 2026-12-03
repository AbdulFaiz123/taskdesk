// Server mode: the live view as real video (WebRTC). Chrome itself captures the viewed tab (chrome.tabCapture in the
// small extension in ./livevideo, allowlisted with --allowlisted-extension-id so no click is needed) and sends it to
// each viewer over its own peer connection: Chrome's encoder (H.264 first), bandwidth estimation and adaptation, about
// 30 frames per second at the screen's full resolution. Taskdesk only passes the offer, answer and ICE candidates over
// the live view's WebSocket. The JPEG frames stay as the fallback for viewers without video.
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CdpCaller } from './cdpmux.ts';

export const LIVE_VIDEO_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'livevideo');

/** The id Chrome gives an unpacked extension: from its absolute path (needed before Chrome starts, for the allowlist). */
export function unpackedExtensionId(dir: string): string {
  return [...crypto.createHash('sha256').update(path.resolve(dir)).digest('hex').slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}

export const LIVE_VIDEO_ID = unpackedExtensionId(LIVE_VIDEO_DIR);

/** Chrome switches for the live video: the capture without a click. */
export const liveVideoArgs = () => [`--allowlisted-extension-id=${LIVE_VIDEO_ID}`];

type Signal = { vid: string; sdp?: unknown; candidate?: unknown; state?: string };
const CALL_MS = 15_000;

export class LiveVideo {
  private cdp: CdpCaller | null = null;
  private sw: string | null = null;
  private off: string | null = null;
  private ready: Promise<void> | null = null;
  private viewers = new Map<string, (m: Signal) => void>();
  /** What is captured now (a new tab or size starts a new capture). */
  private current: { key: string; w: number; h: number } | null = null;

  private readonly getCdp: () => CdpCaller | null;
  constructor(getCdp: () => CdpCaller | null) {
    this.getCdp = getCdp;
  }

  get active() {
    return this.viewers.size > 0;
  }

  /** A new Chrome: everything is gone. */
  reset() {
    this.cdp = null;
    this.sw = null;
    this.off = null;
    this.ready = null;
    this.current = null;
  }

  private async evalIn(session: string, expression: string): Promise<any> {
    const r = await this.cdp!.call<{ result?: { value?: unknown }; exceptionDetails?: { exception?: { description?: string }; text?: string } }>(
      'Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true },
      session,
      CALL_MS,
    );
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split('\n')[0] ?? r.exceptionDetails.text ?? 'live video failed');
    return r.result?.value;
  }

  /** Loads the extension (once per Chrome), starts its offscreen document and listens to its messages. */
  private ensure(): Promise<void> {
    const cdp = this.getCdp();
    if (!cdp) return Promise.reject(new Error('The server browser is not running.'));
    if (cdp !== this.cdp) this.reset();
    this.cdp = cdp;
    this.ready ??= (async () => {
      const { id } = await cdp.call<{ id: string }>('Extensions.loadUnpacked', { path: LIVE_VIDEO_DIR }, undefined, CALL_MS);
      if (id !== LIVE_VIDEO_ID) throw new Error('The live video extension has an unexpected id.');
      const find = async (pred: (t: { type: string; url: string }) => boolean) => {
        for (let i = 0; i < 50; i++) {
          const { targetInfos } = await cdp.call<{ targetInfos: { targetId: string; type: string; url: string }[] }>('Target.getTargets');
          const t = targetInfos.find((x) => x.url.startsWith(`chrome-extension://${id}/`) && pred(x));
          if (t) return t.targetId;
          await new Promise((r) => setTimeout(r, 100));
        }
        throw new Error('The live video extension did not start.');
      };
      const swId = await find((t) => t.type === 'service_worker');
      this.sw = (await cdp.call<{ sessionId: string }>('Target.attachToTarget', { targetId: swId, flatten: true })).sessionId;
      // Chrome lists the service worker before sw.js has run: wait until its functions exist.
      for (let i = 0; ; i++) {
        if ((await this.evalIn(this.sw, "typeof self.tdOffscreen === 'function'").catch(() => false)) === true) break;
        if (i >= 50) throw new Error('The live video extension did not load.');
        await new Promise((r) => setTimeout(r, 100));
      }
      await this.evalIn(this.sw, 'self.tdOffscreen()');
      const offId = await find((t) => t.url.endsWith('/offscreen.html'));
      const off = (await cdp.call<{ sessionId: string }>('Target.attachToTarget', { targetId: offId, flatten: true })).sessionId;
      await cdp.call('Runtime.enable', {}, off);
      await cdp.call('Runtime.addBinding', { name: 'taskdeskVideo' }, off);
      cdp.on('event', (method: string, params: any, sessionId?: string) => {
        if (method !== 'Runtime.bindingCalled' || sessionId !== this.off || params?.name !== 'taskdeskVideo') return;
        let m: Signal;
        try {
          m = JSON.parse(params.payload);
        } catch {
          return;
        }
        this.viewers.get(m.vid)?.(m);
      });
      this.off = off;
    })().catch((e) => {
      this.ready = null;
      throw e;
    });
    return this.ready;
  }

  /** One capture change at a time: two at once (a tab switch and a new viewer) captured the tab twice and failed. */
  private showing: Promise<void> = Promise.resolve();

  /** Captures the tab `key` (the live view's target id; the URL is the fallback to find it) at this pixel size. */
  show(key: string, url: string, w: number, h: number): Promise<void> {
    const run = this.showing.then(() => this.showNow(key, url, w, h));
    this.showing = run.catch(() => {});
    return run;
  }

  private async showNow(key: string, url: string, w: number, h: number) {
    await this.ensure();
    const W = Math.max(320, Math.min(3840, Math.round(w)));
    const H = Math.max(320, Math.min(3840, Math.round(h)));
    const c = this.current;
    if (c && c.key === key && c.w === W && c.h === H) return;
    // A new size is a new capture too: Chrome ignores new constraints on a running tab capture (the picture stayed a
    // cutout of the old size).
    // Always: a capture can outlive what this knows (Chrome kept through a service restart, a capture that failed
    // halfway), and Chrome refuses a second capture of a tab ("Cannot capture a tab with an active stream").
    await this.evalIn(this.off!, 'td.release()').catch(() => {});
    this.current = null;
    const tabId = await this.evalIn(this.sw!, `self.tdTab(${JSON.stringify(url)}, ${JSON.stringify(key)})`);
    if (typeof tabId !== 'number') throw new Error('The viewed tab was not found for the video.');
    const streamId = await this.evalIn(this.sw!, `self.tdStreamId(${tabId})`);
    await this.evalIn(this.off!, `td.capture(${JSON.stringify(streamId)}, ${W}, ${H})`);
    this.current = { key, w: W, h: H };
  }

  /** A viewer wants video: its peer connection; `send` gets the offer and ICE candidates for it. */
  async add(vid: string, send: (m: Signal) => void) {
    await this.ensure();
    this.viewers.set(vid, send);
    await this.evalIn(this.off!, `td.addViewer(${JSON.stringify(vid)})`);
  }

  /** The viewer's answer or ICE candidate. */
  async signal(vid: string, msg: { sdp?: unknown; candidate?: unknown }) {
    if (!this.off || !this.viewers.has(vid)) return;
    const clean = { sdp: msg.sdp ?? undefined, candidate: msg.candidate ?? undefined };
    await this.evalIn(this.off, `td.signal(${JSON.stringify(vid)}, ${JSON.stringify(clean)})`);
  }

  async remove(vid: string) {
    if (!this.viewers.delete(vid)) return;
    if (!this.viewers.size) this.current = null;
    if (this.off) await this.evalIn(this.off, `td.removeViewer(${JSON.stringify(vid)})`).catch(() => {});
  }

  async stats(vid: string) {
    if (!this.off) return null;
    return this.evalIn(this.off, `td.stats(${JSON.stringify(vid)})`);
  }
}
