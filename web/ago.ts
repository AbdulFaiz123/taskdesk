// Relative-time formatting shared by Bots, Browser, and Issues.
// Pure, tested in ago.test.ts.

/**
 * Formats how long ago `at` was relative to `now` (both epoch ms) in one of three modes:
 * - default: "just now", "5 min ago", "2 h ago" (< 48 h), "3 d ago".
 * - `seconds`: "now" (< 5 s, clamped at 0), "12 s ago", "3 min ago", "2 h ago".
 * - `date`: "just now" (< 60 s), "3 min ago", "2 h ago" (< 24 h), else locale short date (day + short month).
 */
export function agoText(at: number, now: number, opts?: { seconds?: boolean; date?: boolean }): string {
  if (opts?.seconds) {
    const s = Math.max(0, Math.round((now - at) / 1000));
    return s < 5 ? "now" : s < 60 ? `${s} s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`;
  }
  if (opts?.date) {
    const s = Math.round((now - at) / 1000);
    if (s < 60) return "just now";
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    return new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  }
  const m = Math.round((now - at) / 60_000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
}
