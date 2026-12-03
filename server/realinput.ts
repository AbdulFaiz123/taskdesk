// Real mouse input for the server browser (Chrome with a window on its own Xvfb screen, xdisplay.ts). Bot checks
// (Cloudflare's "Verify you are human") reject clicks that come over DevTools: their screen and page coordinates are
// the same, and more. So a click of an agent or of the live view on a tab is done as a real X11 event instead: the tab
// comes to the front of its window (Target.activateTarget also raises the window), the pointer moves there over a
// short path, and xdotool presses and releases the button. Hover moves, wheel, touch and keys stay on DevTools.
// One pointer per screen: presses run one after another (a press holds the pointer until its release, at most 10 s).
// A tab that the live view sizes for a phone (Fit) or that is zoomed falls back to DevTools: its page coordinates do
// not map to the screen 1:1.
import { execFile } from 'node:child_process';
import type { CdpCaller, CdpMux, ClientKind, MuxClient } from './cdpmux.ts';

/** Page geometry read in the tab: [screenX, screenY, outerWidth - innerWidth, outerHeight - innerHeight, devicePixelRatio, visual viewport scale]. */
export type Geometry = [number, number, number, number, number, number];

/** Screen point for a point in the page (CSS px), or null when the page does not map 1:1 to the screen. */
export function toScreen(g: Geometry, x: number, y: number): { x: number; y: number } | null {
  const [sx, sy, bw, bh, dpr, scale] = g;
  if (![sx, sy, bw, bh, dpr, scale, x, y].every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  // An emulated viewport (Fit on a phone) makes innerWidth differ from the window's width: no 1:1 mapping.
  if (dpr !== 1 || Math.abs(scale - 1) > 0.001 || bw < 0 || bw > 16 || bh < 0 || bh > 200) return null;
  return { x: Math.round(sx + bw / 2 + x), y: Math.round(sy + bh + y) };
}

/** A few points from a spot near the target to the target: a pointer that travels instead of jumping. */
export function pathTo(to: { x: number; y: number }, from: { x: number; y: number } | null): { x: number; y: number }[] {
  const start = from ?? { x: to.x - 70, y: to.y + 35 };
  const out: { x: number; y: number }[] = [];
  for (const f of [0.35, 0.7, 0.92]) out.push({ x: Math.round(start.x + (to.x - start.x) * f), y: Math.round(start.y + (to.y - start.y) * f) });
  out.push(to);
  return out;
}

const BUTTONS: Record<string, string> = { left: '1', middle: '2', right: '3' };
const HOLD_MS = 10_000;

export class RealInput {
  private readonly display: () => string | null;
  private readonly getMux: () => CdpMux | null;
  private caller: { client: MuxClient; cdp: CdpCaller; mux: CdpMux } | null = null;
  private readonly sessions = new Map<string, string>(); // targetId → our session on it
  private line: Promise<void> = Promise.resolve(); // one pointer: presses one after another
  private held: { target: string; button: string; release: () => void; timer: NodeJS.Timeout } | null = null;
  private last: { x: number; y: number } | null = null;
  /** Presses done as real X11 input (tests, status). */
  realPresses = 0;

  constructor(display: string | (() => string | null), getMux: () => CdpMux | null) {
    this.display = typeof display === 'string' ? () => display : display;
    this.getMux = getMux;
  }

  /** The mux hook (cdpmux.ts realInput): true when the event was done as real input. */
  handle = async (target: string, p: Record<string, unknown>, kind: ClientKind = 'agent'): Promise<boolean> => {
    const type = p.type;
    const button = typeof p.button === 'string' ? p.button : 'none';
    if (type === 'mousePressed' && BUTTONS[button]) return this.press(target, button, p);
    if (type === 'mouseReleased' && this.held?.target === target) return this.release(target, p);
    // A drag: moves while the button is held go as real moves too.
    if (type === 'mouseMoved' && this.held?.target === target) return this.moveHeld(target, p);
    // An agent's hover (its move before a click): a real move too. Over DevTools, a move to a tab in the background
    // waits seconds for a frame that never comes. The live view's moves (many per second, on the tab in front) stay
    // on DevTools.
    if (type === 'mouseMoved' && kind === 'agent' && !this.held) return this.hover(target, p);
    return false;
  };

  private async hover(target: string, p: Record<string, unknown>): Promise<boolean> {
    let release!: () => void;
    const mine = new Promise<void>((r) => (release = r));
    const before = this.line;
    this.line = before.then(() => mine);
    await before;
    try {
      const at = await this.screenPoint(target, p, true);
      if (!at) return false;
      const args: string[] = [];
      for (const s of pathTo(at, this.last)) args.push('mousemove', String(s.x), String(s.y), 'sleep', '0.02');
      await this.xdotool(args);
      this.last = at;
      return true;
    } catch (e) {
      this.sessions.delete(target);
      this.warn(`hover: ${(e as Error).message}`);
      return false;
    } finally {
      release();
    }
  }

  private warned = 0;
  /** A real input that fell back to DevTools: at most one line a minute in the service log. */
  private warn(msg: string) {
    if (Date.now() - this.warned < 60_000) return;
    this.warned = Date.now();
    console.error(`[browser] real input fell back to DevTools: ${msg.slice(0, 200)}`);
  }

  private async press(target: string, button: string, p: Record<string, unknown>): Promise<boolean> {
    if (!this.display()) return false;
    // Wait for the pointer (another tab's press); then hold it until this press is released.
    let release!: () => void;
    const mine = new Promise<void>((r) => (release = r));
    const before = this.line;
    this.line = before.then(() => mine);
    await before;
    let ok = false;
    try {
      const at = await this.screenPoint(target, p, true);
      if (!at) {
        this.warn('press: no 1:1 mapping (phone Fit, zoom) or the tab did not come to the front');
        return false;
      }
      const steps = pathTo(at, this.last);
      const args: string[] = [];
      for (const s of steps.slice(0, -1)) args.push('mousemove', String(s.x), String(s.y), 'sleep', '0.03');
      args.push('mousemove', String(at.x), String(at.y), 'sleep', '0.06', 'mousedown', BUTTONS[button]);
      await this.xdotool(args);
      this.last = at;
      const timer = setTimeout(() => void this.release(target, null), HOLD_MS);
      this.held = { target, button, release, timer };
      this.realPresses++;
      ok = true;
      return true;
    } catch (e) {
      this.sessions.delete(target); // a stale session (tab gone or crashed): attach again next time
      this.warn(`press: ${(e as Error).message}`);
      return false;
    } finally {
      if (!ok) release();
    }
  }

  private async release(target: string, p: Record<string, unknown> | null): Promise<boolean> {
    const h = this.held;
    if (!h || h.target !== target) return false;
    this.held = null;
    clearTimeout(h.timer);
    try {
      const at = p ? await this.screenPoint(target, p, false).catch(() => null) : null;
      const args = at && this.last && (at.x !== this.last.x || at.y !== this.last.y) ? ['mousemove', String(at.x), String(at.y)] : [];
      if (at) this.last = at;
      await this.xdotool([...args, 'mouseup', BUTTONS[h.button]]);
      return true;
    } catch {
      return true; // the press was real: never send a lone DevTools release after it
    } finally {
      h.release();
    }
  }

  private async moveHeld(target: string, p: Record<string, unknown>): Promise<boolean> {
    const at = await this.screenPoint(target, p, false).catch(() => null);
    if (!at) return true; // keep the drag on one route
    await this.xdotool(['mousemove', String(at.x), String(at.y)]).catch(() => {});
    this.last = at;
    return true;
  }

  /** Where a page point of the tab is on the screen; front = bring the tab (and its window) to the front first. */
  private async screenPoint(target: string, p: Record<string, unknown>, front: boolean): Promise<{ x: number; y: number } | null> {
    if (typeof p.x !== 'number' || typeof p.y !== 'number') return null;
    const c = await this.cdp();
    if (!c) return null;
    const sid = await this.session(c.cdp, target);
    const geom = async () => {
      const r = await c.cdp.call<{ result?: { value?: string } }>('Runtime.evaluate', { expression: 'JSON.stringify([screenX, screenY, outerWidth - innerWidth, outerHeight - innerHeight, devicePixelRatio, visualViewport ? visualViewport.scale : 1, document.visibilityState])', returnByValue: true }, sid, 5_000);
      return JSON.parse(r.result?.value ?? 'null') as [...Geometry, string] | null;
    };
    let g = await geom();
    if (!g) return null;
    if (front || g[6] !== 'visible') {
      await c.cdp.call('Target.activateTarget', { targetId: target }, undefined, 5_000);
      for (let i = 0; i < 20 && g && g[6] !== 'visible'; i++) {
        await new Promise((r) => setTimeout(r, 50));
        g = await geom();
      }
      if (!g || g[6] !== 'visible') return null;
      await new Promise((r) => setTimeout(r, 80)); // one frame for the raised window
    }
    return toScreen(g.slice(0, 6) as Geometry, p.x, p.y);
  }

  private async cdp() {
    const mux = this.getMux();
    if (!mux || mux.dead) return null;
    if (this.caller && this.caller.mux === mux && !this.caller.client.closed) return this.caller;
    this.sessions.clear();
    const { client, cdp } = await mux.caller('internal');
    this.caller = { client, cdp, mux };
    return this.caller;
  }

  private async session(cdp: CdpCaller, target: string): Promise<string> {
    const known = this.sessions.get(target);
    if (known) return known;
    const { sessionId } = await cdp.call<{ sessionId: string }>('Target.attachToTarget', { targetId: target, flatten: true }, undefined, 5_000);
    this.sessions.set(target, sessionId);
    if (this.sessions.size > 64) this.sessions.delete(this.sessions.keys().next().value as string);
    return sessionId;
  }

  /** A tab is gone: forget our session on it. */
  forget(target: string) {
    this.sessions.delete(target);
  }

  private xdotool(args: string[]) {
    const display = this.display();
    if (!display) return Promise.reject(new Error('no X display'));
    return new Promise<void>((resolve, reject) =>
      execFile('xdotool', args, { env: { ...process.env, DISPLAY: display }, timeout: 10_000 }, (e) => (e ? reject(e) : resolve())),
    );
  }
}
