// The server browser can show itself as a Mac (TASKDESK_BROWSER_OS=mac). The --user-agent flag changes the header
// and navigator.userAgent, but Chrome still reports Linux in navigator.platform and the client hints
// (Sec-CH-UA-Platform, navigator.userAgentData). A user agent that says Mac while the hints say Linux is itself a bot
// signal, so one internal connection per profile auto-attaches to every page and frame and sets the full override.
import type { CdpCaller, CdpMux } from './cdpmux.ts';

const ATTACH_TYPES = ['page', 'iframe'];

/** navigator.platform: Chrome keeps the real one ("Linux x86_64") despite the override's platform field, so a
 * script on every new document sets it from the override (same value Chrome would give on that system). */
export function platformScript(platform: string): string {
  return `(() => { try { Object.defineProperty(Navigator.prototype, 'platform', { get: function platform() { return ${JSON.stringify(platform)}; }, configurable: true, enumerable: true }); } catch {} })();`;
}

/** Sets the persona on one session: user agent, client hints and navigator.platform (pages, frames, the helper). */
export async function applyPersona(cdp: CdpCaller, sessionId: string, o: Record<string, unknown>) {
  await cdp.call('Emulation.setUserAgentOverride', o, sessionId).catch(() => {});
  const platform = typeof o.platform === 'string' ? o.platform : null;
  if (!platform) return;
  const source = platformScript(platform);
  // The script only sticks with the Page domain on for this session (checked on the server: without it the page kept
  // "Linux x86_64"). Never Runtime.enable: bot checks can see that.
  await cdp.call('Page.enable', {}, sessionId).catch(() => {});
  await cdp.call('Page.addScriptToEvaluateOnNewDocument', { source, runImmediately: true }, sessionId).catch(() => {});
  await cdp.call('Runtime.evaluate', { expression: source }, sessionId).catch(() => {});
}

export class UaPersona {
  private override: () => Record<string, unknown> | null;
  constructor(override: () => Record<string, unknown> | null) {
    this.override = override;
  }

  /** Watches one Chrome (called at every Chrome start). */
  async watch(mux: CdpMux) {
    if (!this.override()) return;
    const { client, cdp } = await mux.caller('internal');
    client.on('close', () => {});
    cdp.on('event', (method: string, params: any) => {
      if (method === 'Target.attachedToTarget') void this.apply(cdp, params.sessionId, params.targetInfo?.type);
    });
    await cdp.call('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true, filter: ATTACH_TYPES.map((type) => ({ type })) });
  }

  private async apply(cdp: CdpCaller, sessionId: string, type: string | undefined) {
    const o = this.override();
    if (!o || !sessionId || !type || !ATTACH_TYPES.includes(type)) return;
    await applyPersona(cdp, sessionId, o);
    await cdp.call('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true, filter: [{ type: 'iframe' }] }, sessionId).catch(() => {});
  }
}
