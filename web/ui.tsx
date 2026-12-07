// Shared UI parts in the app's shadcn-style look (docs/ui.md). Plain React and CSS, no component library.
import type { ReactNode } from "react";
import { I } from "./icons.tsx";

/** An ⓘ next to a title: its help text shows in a small card on hover or keyboard focus, so the page keeps one short
 *  line. The card stays open while the pointer moves into it (links inside it can be clicked). */
export function InfoTip({ children, label = "More info", side = "start" }: { children: ReactNode; label?: string; side?: "start" | "end" }) {
  return (
    <span className={`infotip ${side}`}>
      <button type="button" className="infotip-btn" aria-label={label}>
        <I.info />
      </button>
      <span className="infotip-card" role="tooltip">
        {children}
      </span>
    </span>
  );
}

/** A note is short when it fits one line next to the title; longer ones go behind an ⓘ. */
export const shortNote = (note: ReactNode) => typeof note === "string" && note.length <= 90;
