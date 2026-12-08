import { useEffect, useRef } from "react";
import type { Slash } from "./slash.ts";

/** A slash command picked or sent: App runs Taskdesk's own (a ⌘K command, the details panel, /clear). */
export const SLASH_RUN = "taskdesk:slash-run";
export type SlashRunDetail = { slash: Slash; args: string };

/** The "/" menu above the reply box (rules in slash.ts): ↑ ↓ choose, ↵ runs, ⇥ completes, esc closes. */
export function SlashMenu({ items, selected, onPick, onHover }: { items: Slash[]; selected: number; onPick: (s: Slash) => void; onHover: (i: number) => void }) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${selected}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  if (!items.length) return <div className="slash-menu empty">No command with that name. ↵ sends it as a message.</div>;
  return (
    <div className="slash-menu" role="listbox" aria-label="Slash commands" ref={list}>
      {items.map((s, i) => (
        <button
          key={s.name}
          type="button"
          data-i={i}
          role="option"
          aria-selected={i === selected}
          className={`slash-row${i === selected ? " on" : ""}`}
          // Keep the focus in the reply box.
          onMouseDown={(e) => e.preventDefault()}
          onMouseMove={() => i !== selected && onHover(i)}
          onClick={() => onPick(s)}
        >
          <span className="slash-name">
            /{s.name}
            {s.argumentHint && <span className="slash-arg"> {s.argumentHint}</span>}
          </span>
          <span className="slash-desc">{s.description}</span>
          {!s.own && <span className="slash-tag" title="Runs in the agent's Claude Code">agent</span>}
        </button>
      ))}
      <div className="slash-foot">↑ ↓ choose · ↵ run · ⇥ complete · esc close</div>
    </div>
  );
}
