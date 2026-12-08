// Inline widgets (the agent's `widget` tool, Widget.tsx): the HTML the agent wrote runs in a sandboxed iframe
// (scripts only: an opaque origin, no cookies, no Taskdesk API) with a CSP that blocks every network request. Its one
// way out is a message to this page: its height, or a prompt for the reply box (the person sends it). Pure, tested.

export const WIDGET_MAX_H = 640;

export type WidgetTheme = { ink: string; muted: string; line: string; surface: string; soft: string; accent: string; add: string; del: string; font: string; dark: boolean };

/** Nothing leaves the frame: no fetch, no external script, style, image, font or form target. */
export const WIDGET_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'";

// Inside the frame: taskdesk.prompt(text) and the height of the body (never of the page, which is as tall as the frame), posted to the parent with the frame's own id.
const bridge = (id: string) => `<script>(function(){var id=${JSON.stringify(id)};
window.taskdesk={prompt:function(t){parent.postMessage({taskdeskWidget:id,prompt:String(t).slice(0,4000)},'*');}};
function h(){if(document.body)parent.postMessage({taskdeskWidget:id,height:Math.ceil(document.body.getBoundingClientRect().height)},'*');}
addEventListener('DOMContentLoaded',function(){new ResizeObserver(h).observe(document.body);h();});addEventListener('load',h);})();</script>`;

/** The whole document of a widget's frame: CSP, the app's colors as CSS variables, the bridge, then the agent's HTML. */
export function widgetDoc(html: string, id: string, t: WidgetTheme): string {
  const vars = `--ink:${t.ink};--muted:${t.muted};--line:${t.line};--surface:${t.surface};--soft:${t.soft};--accent:${t.accent};--add:${t.add};--del:${t.del}`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${WIDGET_CSP}">
<style>:root{${vars};color-scheme:${t.dark ? 'dark' : 'light'}}html,body{margin:0;background:transparent}body{padding:16px;color:var(--ink);font:14px/1.5 ${t.font};}
button{font:inherit;color:var(--ink);background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:6px 12px;cursor:pointer}button:hover{background:var(--soft)}
input,select,textarea{font:inherit;color:var(--ink)}*{box-sizing:border-box}</style>${bridge(id)}</head><body>${html}</body></html>`;
}

export type WidgetMsg = { height: number } | { prompt: string };

/** A message from a widget frame, only from that frame's own window and id. */
export function readWidgetMsg(data: unknown, id: string): WidgetMsg | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (d.taskdeskWidget !== id) return null;
  if (typeof d.height === 'number' && Number.isFinite(d.height)) return { height: Math.max(40, Math.min(WIDGET_MAX_H, Math.round(d.height))) };
  if (typeof d.prompt === 'string' && d.prompt.trim()) return { prompt: d.prompt.trim().slice(0, 4000) };
  return null;
}
