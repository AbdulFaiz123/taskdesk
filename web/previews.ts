// Pure parts of the Previews rows (web/artifacts.ts, the Artifacts tab), tested in server/previews.test.ts.

/** What a preview row says: the agent's label, else the page's host and path. */
export function previewName(p: { url: string; label: string }): string {
  if (p.label.trim()) return p.label.trim();
  try {
    const u = new URL(p.url);
    return `${u.hostname.split('.')[0]}${u.port ? `:${u.port}` : ''}${u.pathname === '/' ? '' : u.pathname}`;
  } catch {
    return p.url;
  }
}

/** How long ago, short: now, 5 min, 2 h, 3 d. */
export function previewAgo(at: number, now: number): string {
  const m = Math.round((now - at) / 60_000);
  if (m < 1) return 'now';
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h` : `${Math.round(h / 24)} d`;
}
