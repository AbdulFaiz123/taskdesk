// Approval cards (server/approval.ts): a passkey OK on a page of another site. The passkey belongs to that page's
// origin, so the page opens in a window of its own on this device: in the Mac app a small Chrome app window
// (electron/approval.cjs), in a browser a popup. When the card is answered (Taskdesk saw the approval, or the person
// tapped Approved), the window closes again.
import type { ChatEvent } from "./api.ts";

type Approval = { url: string; label?: string; check?: string; done?: number };
type DesktopApp = { openApproval?: (url: string) => Promise<boolean>; closeApproval?: (url: string) => Promise<boolean> };

const desktop = () => (window as Window & { taskdeskApp?: DesktopApp }).taskdeskApp;
const popups = new Map<string, Window | null>();

export const approvalOf = (ev: ChatEvent): Approval | undefined => (ev.kind === "ask" ? (ev as { approval?: Approval }).approval : undefined);

/** The popup's place: right half of the screen, at the top, like a browser's sign-in window. */
export function popupFeatures(screen: { availLeft?: number; availTop?: number; availWidth: number; availHeight: number }): string {
  const w = 460;
  const h = Math.min(720, screen.availHeight);
  const left = (screen.availLeft ?? 0) + Math.max(0, screen.availWidth - w - 40);
  const top = (screen.availTop ?? 0) + 60;
  return `popup=yes,width=${w},height=${h},left=${left},top=${top}`;
}

/** Opens the approval page on this device. */
export function openApproval(url: string) {
  const app = desktop();
  if (app?.openApproval) {
    popups.set(url, null);
    void app.openApproval(url);
    return;
  }
  // A popup keeps Taskdesk open behind it; a blocked popup falls back to a tab.
  const w = window.open(url, "taskdesk-approval", popupFeatures(window.screen as Screen & { availLeft?: number; availTop?: number })) ?? window.open(url, "_blank");
  popups.set(url, w);
}

/** Closes the windows this device opened for approval cards that are no longer open. */
export function closeAnswered(events: ChatEvent[]) {
  if (!popups.size) return;
  for (const ev of events) {
    const a = approvalOf(ev);
    if (!a || ev.kind !== "ask" || !(ev.answered || ev.closed) || !popups.has(a.url)) continue;
    const w = popups.get(a.url);
    popups.delete(a.url);
    if (w && !w.closed) w.close();
    else if (w === null) void desktop()?.closeApproval?.(a.url);
  }
}
