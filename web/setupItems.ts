// The setup checklist's rules on the client (web/SetupChecklist.tsx): what only the browser knows (notifications),
// the counts, and when the sidebar shows the checklist. The items themselves are coded in server/setupitems.ts.
import type { SetupChecklist, SetupItemView } from "./api.ts";

export const SETUP_ITEMS_EVENT = "taskdesk:setup-items";

/** Notifications: the server cannot see this browser's permission; granted here counts as done. */
export function withBrowser(items: SetupItemView[], permission: string | null): SetupItemView[] {
  return items.map((i) => (i.id === "notify" && i.state !== "done" && permission === "granted" ? { ...i, state: "done", by: "detected", detail: "Allowed in this browser" } : i));
}

/** Done / all counted items (not-available and not-wanted ones do not count). */
export function progress(items: SetupItemView[]): { done: number; total: number; open: number; skipped: number; declined: number } {
  const counted = items.filter((i) => i.state !== "na" && i.state !== "declined");
  return {
    done: counted.filter((i) => i.state === "done").length,
    total: counted.length,
    open: counted.filter((i) => i.state === "todo").length,
    skipped: counted.filter((i) => i.state === "skipped").length,
    declined: items.filter((i) => i.state === "declined").length,
  };
}

/** "3 of 8 done · 2 later · 1 not wanted" */
export function progressLine(p: ReturnType<typeof progress>): string {
  return `${p.done} of ${p.total} done${p.skipped ? ` · ${p.skipped} later` : ""}${p.declined ? ` · ${p.declined} not wanted` : ""}`;
}

/** The sidebar entry and the first-run open: only while items are open; gone when all are done, skipped or not wanted. */
export const showSetup = (c: SetupChecklist | null, items = c?.items ?? []) => !!c && progress(items).open > 0;

/** The line under an item's title. */
export function stateLine(i: SetupItemView): string {
  const d = i.detail ? ` · ${i.detail}` : "";
  if (i.state === "done") return `${i.by === "agent" ? "Done by the setup agent" : i.by === "person" ? "Done by you" : "Done"}${d}`;
  if (i.state === "skipped") return "Later: skipped for now";
  if (i.state === "declined") return "Not wanted";
  if (i.state === "na") return `Not available here${d}`;
  return i.optional ? "Optional" : "To do";
}

/** The next item to look at after a change: the first open one after `from`, else the first open one. */
export function nextOpen(items: SetupItemView[], from: number): number {
  for (let k = 1; k <= items.length; k++) {
    const j = (from + k) % items.length;
    if (items[j].state === "todo") return j;
  }
  return from;
}
