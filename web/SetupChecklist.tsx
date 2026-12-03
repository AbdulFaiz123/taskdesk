// The setup checklist (⇧S, ⌘K "Setup checklist", the sidebar entry while items are open): the coded setup items
// (server/setupitems.ts) with their states. Each item: a manual path (the Settings section that does it, and short
// steps), Skip, and "Let the agent do it"; "Set up the rest with the agent" starts one setup task for every open,
// not skipped item. The setup agent ticks items with the API, so the list updates live (WebSocket + a short poll).
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type SetupAction, type SetupChecklist as Checklist, type SetupItemView } from "./api.ts";
import { I } from "./icons.tsx";
import { SETUP_ITEMS_EVENT, nextOpen, progress, progressLine, stateLine, withBrowser } from "./setupItems.ts";

const permission = () => (typeof Notification === "undefined" ? null : Notification.permission);

/** The checklist, kept fresh: on the server's "setup-items" message, and every `pollMs`. */
export function useSetupChecklist(pollMs: number): [Checklist | null, (c: Checklist) => void, () => void] {
  const [data, setData] = useState<Checklist | null>(null);
  const load = useCallback(() => {
    api.setupItems().then(setData).catch(() => {});
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, pollMs);
    window.addEventListener(SETUP_ITEMS_EVENT, load);
    return () => {
      clearInterval(t);
      window.removeEventListener(SETUP_ITEMS_EVENT, load);
    };
  }, [load, pollMs]);
  const items = data ? withBrowser(data.items, permission()) : [];
  return [data ? { ...data, items } : null, setData, load];
}

function Mark({ i }: { i: SetupItemView }) {
  if (i.state === "done")
    return (
      <span className={`sc-mark ok ${i.by === "agent" ? "agent" : ""}`}>
        <I.check />
      </span>
    );
  if (i.state === "skipped") return <span className="sc-mark skip">–</span>;
  if (i.state === "declined") return <span className="sc-mark no">×</span>;
  return <span className="mark ring" />;
}

export function SetupChecklist({
  onClose,
  onOpenSection,
  onOpenTask,
  onStarted,
  flash,
}: {
  onClose: () => void;
  /** Opens a Settings section; false when this app has no such section (then the steps stay the manual path). */
  onOpenSection: (id: string) => boolean;
  onOpenTask: (id: string) => void;
  /** The setup task started: shown behind the checklist, which stays open so the ticks show. */
  onStarted: (id: string) => void;
  flash: (text: string) => void;
}) {
  const [data, setData] = useSetupChecklist(3000);
  const [sel, setSel] = useState(0);
  const [busy, setBusy] = useState(false);
  const picked = useRef(false);
  // Items whose prerequisite is missing here ("na") are not shown at all.
  const items = (data?.items ?? []).filter((i) => i.state !== "na");
  const p = progress(items);
  // Start on the first open item.
  useEffect(() => {
    if (picked.current || !items.length) return;
    picked.current = true;
    const first = items.findIndex((i) => i.state === "todo");
    if (first > 0) setSel(first);
  }, [items]);
  const cur = items[sel];

  const act = useCallback(
    (i: SetupItemView, action: SetupAction) => {
      api
        .setupItem(i.id, action)
        .then((c) => {
          setData(c);
          if (action === "done" || action === "skip" || action === "decline") setSel((s) => nextOpen(withBrowser(c.items, permission()).filter((x) => x.state !== "na"), s));
        })
        .catch((e) => flash(String((e as Error).message ?? e)));
    },
    [setData, flash],
  );
  const agent = useCallback(
    (ids?: string[]) => {
      if (data?.agentTask) return onOpenTask(data.agentTask);
      setBusy(true);
      api
        .setupAgent(ids)
        .then((t) => {
          flash(ids ? `The setup agent works on ${items.find((x) => x.id === ids[0])?.title ?? ids[0]}.` : "The setup agent works on the open items.");
          window.dispatchEvent(new Event(SETUP_ITEMS_EVENT));
          onStarted(t.id);
        })
        .catch((e) => flash(String((e as Error).message ?? e)))
        .finally(() => setBusy(false));
    },
    [data?.agentTask, flash, items, onOpenTask, onStarted],
  );
  const openManual = useCallback(
    (i: SetupItemView) => {
      if (i.manual.open && onOpenSection(i.manual.open)) return;
      flash(`${i.title}: follow the steps below.`);
    },
    [onOpenSection, flash],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const k = e.key.toLowerCase();
      const stop = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (e.key === "Escape") return stop(), onClose();
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") return stop(), agent();
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (k === "j" || e.key === "ArrowDown") return stop(), setSel((s) => Math.min(items.length - 1, s + 1));
      if (k === "k" || e.key === "ArrowUp") return stop(), setSel((s) => Math.max(0, s - 1));
      if (!cur) return;
      if (k === "o" || e.key === "Enter") return stop(), openManual(cur);
      if (k === "a" && cur.state === "todo") return stop(), agent([cur.id]);
      if (k === "d" && cur.state === "todo") return stop(), act(cur, "done");
      if (k === "s" && (cur.state === "todo" || cur.state === "skipped")) return stop(), act(cur, cur.state === "skipped" ? "unskip" : "skip");
      if (k === "n" && (cur.state === "todo" || cur.state === "declined")) return stop(), act(cur, cur.state === "declined" ? "unskip" : "decline");
      if (k === "u" && cur.state === "done" && cur.by !== "detected") return stop(), act(cur, "undone");
      if (k === "t" && data?.agentTask) return stop(), onOpenTask(data.agentTask);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [items.length, cur, act, agent, openManual, onClose, onOpenTask, data?.agentTask]);

  const openTitles = items.filter((i) => i.state === "todo").map((i) => i.title);
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog sc" role="dialog" aria-label="Setup checklist">
        <div className="sc-head">
          <div>
            <h2>Set up Taskdesk</h2>
            <div className="sc-count">
              {progressLine(p)}
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} data-tip="Close · Esc" aria-label="Close">
            <I.close />
          </button>
        </div>
        <div className="sc-bar">
          <span style={{ width: `${p.total ? (100 * p.done) / p.total : 0}%` }} />
        </div>

        {data?.agentTask ? (
          <button type="button" className="sc-agent running" onClick={() => onOpenTask(data.agentTask!)} data-tip="Open the setup task · T">
            <span className="spin" />
            <span className="sc-agent-text">
              <b>The setup agent is working</b>
              <span>Items tick here as it checks them.</span>
            </span>
            <span className="sc-agent-go">
              Open task <kbd>T</kbd>
            </span>
          </button>
        ) : (
          <button type="button" className="sc-agent" disabled={!p.open || busy} onClick={() => agent()} data-tip="Starts one setup task for every open item · ⌘↵">
            <I.orchestrator />
            <span className="sc-agent-text">
              <b>{p.open ? "Set up the rest with the agent" : "Nothing open"}</b>
              <span>{p.open ? `${openTitles.slice(0, 3).join(", ")}${openTitles.length > 3 ? ` and ${openTitles.length - 3} more` : ""}. You only do what needs you.` : "Every item is done or skipped."}</span>
            </span>
            {p.open > 0 && (
              <span className="sc-agent-go">
                {busy ? <span className="spin light" /> : <kbd>⌘↵</kbd>}
              </span>
            )}
          </button>
        )}

        <ul className="sc-list">
          {items.map((i, n) => (
            <li key={i.id} className={`sc-item st-${i.state} ${n === sel ? "sel" : ""}`}>
              <button type="button" className="sc-row" onClick={() => setSel(n)} aria-expanded={n === sel}>
                <span className="sc-sm">
                  <Mark i={i} />
                </span>
                <span className="sc-title">{i.title}</span>
                {i.optional && i.state === "todo" && <span className="sc-tag">Optional</span>}
                <span className={`sc-state ${i.by === "agent" ? "agent" : ""}`}>{stateLine(i)}</span>
              </button>
              {n === sel && (
                <div className="sc-body">
                  <p className="sc-about">{i.about}</p>
                  {i.state === "todo" && (
                    <>
                      <ol className="sc-steps">
                        {i.manual.steps.map((s) => (
                          <li key={s}>{s}</li>
                        ))}
                      </ol>
                      <div className="sc-actions">
                        <button type="button" className="btn sm primary" disabled={busy || !!data?.agentTask} onClick={() => agent([i.id])} data-tip={`You: ${i.you} · A`}>
                          Let the agent do it <kbd>A</kbd>
                        </button>
                        {i.manual.open && (
                          <button type="button" className="btn sm" onClick={() => openManual(i)} data-tip="The manual way · O">
                            {i.manual.label} <kbd>O</kbd>
                          </button>
                        )}
                        <button type="button" className="btn sm" onClick={() => act(i, "done")} data-tip="Mark it done · D">
                          I did it <kbd>D</kbd>
                        </button>
                        <button type="button" className="btn sm ghost" onClick={() => act(i, "skip")} data-tip="Not now; it stays on the list as later · S">
                          Later <kbd>S</kbd>
                        </button>
                        <button type="button" className="btn sm ghost" onClick={() => act(i, "decline")} data-tip="I don't need it; the agent will not offer it again · N">
                          No <kbd>N</kbd>
                        </button>
                      </div>
                    </>
                  )}
                  {(i.state === "skipped" || i.state === "declined") && (
                    <div className="sc-actions">
                      <button type="button" className="btn sm" onClick={() => act(i, "unskip")} data-tip={`Put it back on the list · ${i.state === "skipped" ? "S" : "N"}`}>
                        Put it back <kbd>{i.state === "skipped" ? "S" : "N"}</kbd>
                      </button>
                    </div>
                  )}
                  {i.state === "done" && i.by !== "detected" && (
                    <div className="sc-actions">
                      <button type="button" className="btn sm ghost" onClick={() => act(i, "undone")} data-tip="Back to To do · U">
                        Not done <kbd>U</kbd>
                      </button>
                    </div>
                  )}
                  {i.state === "done" && i.by === "detected" && <p className="sc-checked">Taskdesk checked this itself.</p>}
                </div>
              )}
            </li>
          ))}
        </ul>
        <div className="sc-foot">
          <kbd>↑</kbd>
          <kbd>↓</kbd> choose · <kbd>A</kbd> agent · <kbd>O</kbd> open · <kbd>D</kbd> done · <kbd>S</kbd> later · <kbd>N</kbd> no · <kbd>⌘↵</kbd> all open items · <kbd>Esc</kbd> close
        </div>
      </div>
    </div>
  );
}

/**
 * The checklist next to the setup task (in the details panel's place): what the setup agent did and what is still
 * open, ticking live. Skip leaves an item out (the agent reads the list again before each item); the full checklist
 * (⇧S) has the manual paths.
 */
export function SetupRail({ onOpen, flash }: { onOpen: () => void; flash: (text: string) => void }) {
  const [data, setData] = useSetupChecklist(4000);
  const [open, setOpen] = useState<string | null>(null);
  const items = (data?.items ?? []).filter((i) => i.state !== "na");
  const p = progress(items);
  const act = (i: SetupItemView, action: SetupAction) =>
    api
      .setupItem(i.id, action)
      .then(setData)
      .catch((e) => flash(String((e as Error).message ?? e)));
  return (
    <aside className="panel setup-rail" aria-label="Setup checklist">
      <div>
        <h3>
          Setup
          <span className="sr-info" data-tip="The agent goes through these with you, one by one. Click an item for more.">
            <I.info />
          </span>
        </h3>
        <div className="sc-count">
          {progressLine(p)}
        </div>
        <div className="sc-bar">
          <span style={{ width: `${p.total ? (100 * p.done) / p.total : 0}%` }} />
        </div>
      </div>
      <ul className="sr-list">
        {items.map((i) => {
          const shown = open === i.id;
          return (
            <li key={i.id} className={`sr-item st-${i.state}${shown ? " open" : ""}`}>
              <div className="sr-row">
                <button type="button" className="sr-head" aria-expanded={shown} onClick={() => setOpen(shown ? null : i.id)}>
                  <span className="sc-sm">
                    <Mark i={i} />
                  </span>
                  <b>{i.title}</b>
                  {i.optional && i.state === "todo" && <span className="sr-opt">optional</span>}
                  {i.state === "skipped" && <span className="sr-opt">later</span>}
                  {i.state === "declined" && <span className="sr-opt">not wanted</span>}
                </button>
                {i.state === "todo" ? (
                  <span className="sr-quick">
                    <button type="button" onClick={() => void act(i, "skip")} data-tip="Later: skip for now">
                      Later
                    </button>
                    <button type="button" onClick={() => void act(i, "decline")} data-tip="No: I don't need it">
                      No
                    </button>
                  </span>
                ) : (
                  (i.state === "skipped" || i.state === "declined") && (
                    <span className="sr-quick">
                      <button type="button" onClick={() => void act(i, "unskip")} data-tip="Put it back on the list">
                        Undo
                      </button>
                    </span>
                  )
                )}
              </div>
              {shown && (
                <div className="sr-more">
                  <p>{i.about}</p>
                  {i.state !== "todo" && <p className={i.by === "agent" ? "agent" : ""}>{stateLine(i)}</p>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <button type="button" className="btn sm" onClick={onOpen} data-tip="The full checklist with the manual steps · ⇧S">
        Open checklist <kbd>⇧S</kbd>
      </button>
    </aside>
  );
}
