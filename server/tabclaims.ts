// Per-tab claims between agents sharing one Chrome bridge (server/chromebridge.ts, chrome-extension).
// Read-only discovery (listing tabs) is open to every agent; creating, attaching to, driving or closing a tab claims
// it exclusively for that client until it detaches, disconnects, closes the tab, or goes idle for CLAIM_IDLE_MS.
// Pure, tested in tabclaims.test.ts.

/** A claim held with no activity for this long yields if another agent asks for the tab. */
export const CLAIM_IDLE_MS = 5 * 60_000;

export type TabClaim = {
  tabKey: string;
  cid: number;
  label: string;
  since: number;
  lastAt: number;
  targetId?: string;
  title?: string;
  url?: string;
};

export type ClaimResult =
  | { ok: true; claim: TabClaim; created: boolean; expiredFrom?: number }
  | { ok: false; holder: TabClaim; message: string };

export class TabClaims {
  private readonly map = new Map<string, TabClaim>();
  private readonly idleMs: number;

  constructor(idleMs = CLAIM_IDLE_MS) {
    this.idleMs = idleMs;
  }

  /** Claims `tabKey` for `cid`, refreshes an existing own claim, or refuses when another live client holds it. */
  acquire(tabKey: string, cid: number, label = '', meta?: { targetId?: string; title?: string; url?: string }, now = Date.now()): ClaimResult {
    const existing = this.map.get(tabKey);
    if (existing) {
      if (existing.cid === cid) {
        existing.lastAt = now;
        if (label) existing.label = label;
        if (meta?.targetId !== undefined) existing.targetId = meta.targetId;
        if (meta?.title !== undefined) existing.title = meta.title;
        if (meta?.url !== undefined) existing.url = meta.url;
        return { ok: true, claim: { ...existing }, created: false };
      }
      if (now - existing.lastAt < this.idleMs) {
        const who = existing.label || `agent #${existing.cid}`;
        const tabDesc = meta?.title || existing.title || meta?.url || existing.url;
        const what = tabDesc ? `Tab "${tabDesc}"` : 'This tab';
        return {
          ok: false,
          holder: { ...existing },
          message: `${what} is currently claimed by another agent (${who}). Open a new tab or wait until it finishes.`,
        };
      }
      // Stale claim: yield to the new client.
      const prevCid = existing.cid;
      const next: TabClaim = {
        tabKey,
        cid,
        label,
        since: now,
        lastAt: now,
        ...(meta?.targetId !== undefined ? { targetId: meta.targetId } : {}),
        ...(meta?.title !== undefined ? { title: meta.title } : {}),
        ...(meta?.url !== undefined ? { url: meta.url } : {}),
      };
      this.map.set(tabKey, next);
      return { ok: true, claim: { ...next }, created: true, expiredFrom: prevCid };
    }
    const claim: TabClaim = {
      tabKey,
      cid,
      label,
      since: now,
      lastAt: now,
      ...(meta?.targetId !== undefined ? { targetId: meta.targetId } : {}),
      ...(meta?.title !== undefined ? { title: meta.title } : {}),
      ...(meta?.url !== undefined ? { url: meta.url } : {}),
    };
    this.map.set(tabKey, claim);
    return { ok: true, claim: { ...claim }, created: true };
  }

  /** Releases one tab's claim (when `cid` is given, only if owned by `cid`). Returns true if removed. */
  release(tabKey: string, cid?: number): boolean {
    const existing = this.map.get(tabKey);
    if (!existing) return false;
    if (cid !== undefined && existing.cid !== cid) return false;
    return this.map.delete(tabKey);
  }

  /** Releases every claim held by `cid` (on client disconnect). Returns the released tab keys. */
  releaseClient(cid: number): string[] {
    const released: string[] = [];
    for (const [k, v] of this.map) {
      if (v.cid === cid) {
        this.map.delete(k);
        released.push(k);
      }
    }
    return released;
  }

  /** The active owner of `tabKey`, or null when unclaimed or expired. */
  ownerOf(tabKey: string, now = Date.now()): TabClaim | null {
    const existing = this.map.get(tabKey);
    if (!existing) return null;
    if (now - existing.lastAt >= this.idleMs) {
      this.map.delete(tabKey);
      return null;
    }
    return { ...existing };
  }

  /** Drops expired claims and returns all currently active claims. */
  list(now = Date.now()): TabClaim[] {
    const out: TabClaim[] = [];
    for (const [k, v] of this.map) {
      if (now - v.lastAt >= this.idleMs) this.map.delete(k);
      else out.push({ ...v });
    }
    return out;
  }

  /** Clears all claims (e.g. when the extension disconnects). */
  clear() {
    this.map.clear();
  }
}
