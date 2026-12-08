// An inline widget in the chat (the agent's `widget` tool): title row with fold and full screen, the agent's HTML in
// a sandboxed frame (widget.ts). A button in it that calls taskdesk.prompt() puts its text into the reply box.
import { useEffect, useMemo, useRef, useState } from "react";
import { I } from "./icons.tsx";
import { readWidgetMsg, widgetDoc, type WidgetTheme } from "./widget.ts";

function theme(): WidgetTheme {
  const cs = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
  return {
    ink: v("--ink", "#1c1917"),
    muted: v("--ink-muted", "#5c554f"),
    line: v("--line", "#e7e4de"),
    surface: v("--surface", "#fff"),
    soft: v("--sidebar", "#f4f3ef"),
    accent: v("--info", "#4a5f7a"),
    add: v("--add", "#15803d"),
    del: v("--del", "#b42318"),
    font: getComputedStyle(document.body).fontFamily || "system-ui, sans-serif",
    dark: matchMedia("(prefers-color-scheme: dark)").matches,
  };
}

function Frame({ html, id, taskId, full }: { html: string; id: string; taskId: string; full?: boolean }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(120);
  const doc = useMemo(() => widgetDoc(html, id, theme()), [html, id]);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== ref.current?.contentWindow) return;
      const m = readWidgetMsg(e.data, id);
      if (!m) return;
      if ("height" in m) setHeight(m.height);
      // Into the reply box (in front of what is typed), never sent by itself.
      else window.dispatchEvent(new CustomEvent("taskdesk:draft", { detail: { taskId, text: m.prompt } }));
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, [id, taskId]);
  return (
    <iframe
      ref={ref}
      className="wdg-frame"
      title="Widget"
      sandbox="allow-scripts"
      srcDoc={doc}
      style={full ? undefined : { height }}
      referrerPolicy="no-referrer"
    />
  );
}

export function WidgetCard({ id, taskId, title, html, folded }: { id: string; taskId: string; title: string; html: string; folded?: boolean }) {
  const [open, setOpen] = useState(!folded);
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!full) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setFull(false);
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [full]);
  return (
    <div className="wdg">
      <div className="wdg-head">
        <span className="wdg-title">{title}</span>
        <button type="button" className="icon-btn sm" onClick={() => setFull(true)} data-tip="Full screen" aria-label="Full screen">
          <I.expand />
        </button>
        <button type="button" className={`icon-btn sm wdg-fold${open ? " open" : ""}`} onClick={() => setOpen((o) => !o)} aria-expanded={open} data-tip={open ? "Fold" : "Show"} aria-label={open ? "Fold" : "Show"}>
          <I.chevron />
        </button>
      </div>
      {open && !full && (
        <div className="wdg-body">
          <Frame html={html} id={id} taskId={taskId} />
        </div>
      )}
      {full && (
        <div className="wdg-full" role="dialog" aria-label={title}>
          <div className="wdg-full-head">
            <span className="wdg-title">{title}</span>
            <button type="button" className="icon-btn" onClick={() => setFull(false)} data-tip="Close · Esc" aria-label="Close">
              <I.close />
            </button>
          </div>
          <Frame html={html} id={id} taskId={taskId} full />
        </div>
      )}
    </div>
  );
}
