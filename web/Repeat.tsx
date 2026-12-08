// The Repeat picker (web/repeat.ts has the rules): New task's Repeat chip (⇧⌘E) and the Scheduled page's Edit
// schedule (S) use it. A small popover: how often (↑/↓ or 1-6), then the time, the weekday or the day of the month,
// or a cron of the person's own. ↵ or Done takes it, esc closes.
import { useEffect, useRef, useState } from "react";
import { I } from "./icons.tsx";
import { Select } from "./ui.tsx";
import { TimePick } from "./DatePick.tsx";
import { useT } from "./i18n.ts";
import { KIND_LABEL, WEEKDAYS, cronProblem, repeatWords, toCron, type Repeat, type RepeatKind } from "./repeat.ts";

const KINDS: RepeatKind[] = ["off", "day", "weekday", "week", "month", "cron"];

export function RepeatPicker({ value, onDone, onClose, edit = false, className = "" }: { value: Repeat; onDone: (r: Repeat) => void; onClose: () => void; /** Edit schedule: no Off (Pause or Delete do that) */ edit?: boolean; className?: string }) {
  const tr = useT();
  const kinds = edit ? KINDS.filter((k) => k !== "off") : KINDS;
  const [r, setR] = useState<Repeat>(value.kind === "off" && edit ? { ...value, kind: "weekday" } : value);
  const listRef = useRef<HTMLDivElement>(null);
  const problem = r.kind === "cron" ? cronProblem(r.cron) : r.kind !== "off" && !toCron(r) ? "Pick a time." : null;
  const done = () => {
    if (!problem) onDone(r);
  };
  const set = (p: Partial<Repeat>) => setR((x) => ({ ...x, ...p }));
  useEffect(() => {
    listRef.current?.querySelector<HTMLButtonElement>(".pick-row.on")?.focus();
  }, []);
  return (
    <div
      className={`pick rp ${className}`}
      role="dialog"
      aria-label={tr("Repeat")}
      onKeyDown={(e) => {
        // An open dropdown (ui.tsx Select) handles its own keys.
        if (e.target instanceof Element && e.target.closest(".select")) return void e.stopPropagation();
        const typing = e.target instanceof HTMLInputElement;
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        } else if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          done();
        } else if (!typing && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
          e.preventDefault();
          e.stopPropagation();
          const i = Math.max(0, kinds.indexOf(r.kind) + (e.key === "ArrowDown" ? 1 : -1));
          const k = kinds[Math.min(kinds.length - 1, i)];
          set({ kind: k });
          requestAnimationFrame(() => listRef.current?.querySelector<HTMLButtonElement>(`[data-kind="${k}"]`)?.focus());
        } else if (!typing && /^[1-6]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
          const k = kinds[Number(e.key) - 1];
          if (!k) return;
          e.preventDefault();
          e.stopPropagation();
          set({ kind: k });
          requestAnimationFrame(() => listRef.current?.querySelector<HTMLButtonElement>(`[data-kind="${k}"]`)?.focus());
        } else e.stopPropagation();
      }}
    >
      <div className="pick-list rp-kinds" ref={listRef} role="radiogroup">
        {kinds.map((k, i) => (
          <button key={k} type="button" role="radio" aria-checked={r.kind === k} data-kind={k} className={`pick-row ${r.kind === k ? "on" : ""}`} onClick={() => set({ kind: k })}>
            {k === "off" ? <I.close /> : k === "cron" ? <I.terminal /> : <I.repeat />}
            <span className="pick-name">{tr(KIND_LABEL[k])}</span>
            <kbd className="rp-key">{i + 1}</kbd>
            {r.kind === k && (
              <span className="pick-check">
                <I.check />
              </span>
            )}
          </button>
        ))}
      </div>
      {r.kind !== "off" && (
        <div className="rp-when">
          {r.kind === "cron" ? (
            <label className="rp-field rp-wide">
              <span>{tr("Cron, local time")}</span>
              <input className="plain mono" value={r.cron} spellCheck={false} placeholder="0 9 * * 1-5" onChange={(e) => set({ cron: e.target.value })} aria-label={tr("Cron, local time")} />
            </label>
          ) : (
            <>
              {r.kind === "week" && (
                <label className="rp-field">
                  <span>{tr("Day")}</span>
                  <Select value={String(r.weekday)} options={[1, 2, 3, 4, 5, 6, 0].map((d) => ({ value: String(d), label: tr(WEEKDAYS[d]) }))} onChange={(v) => set({ weekday: Number(v) })} ariaLabel={tr("Day")} />
                </label>
              )}
              {r.kind === "month" && (
                <label className="rp-field">
                  <span>{tr("Day of the month")}</span>
                  <Select value={String(r.date)} options={Array.from({ length: 28 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))} onChange={(v) => set({ date: Number(v) })} ariaLabel={tr("Day of the month")} />
                </label>
              )}
              <label className="rp-field">
                <span>{tr("Time")}</span>
                <TimePick value={r.time} empty="9:00" onChange={(v) => set({ time: v || "09:00" })} ariaLabel={tr("Time")} />
              </label>
            </>
          )}
        </div>
      )}
      <div className="rp-foot">
        <span className={`rp-sum ${problem ? "bad" : ""}`}>{problem ? tr(problem) : r.kind === "off" ? tr("Runs once, now") : edit ? repeatWords(r, tr) : `${repeatWords(r, tr)} · ${tr("first run now")}`}</span>
        <button type="button" className="btn primary sm" disabled={!!problem} onClick={done} data-tip="↵">
          {tr("Done")}
        </button>
      </div>
    </div>
  );
}
