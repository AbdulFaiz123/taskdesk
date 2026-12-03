// Embedded terminal pane (xterm.js on a node-pty in the service).
import { useEffect, useRef, useState } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { wsUrl } from './api.ts';

/** id "": the service is still starting it (the pane shows at once). token: which start this pane waits for. */
export type TermSpec = { id: string; label: string; autoClose?: boolean; token?: string };

export function TerminalPane({ spec, onClose }: { spec: TermSpec; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [exit, setExit] = useState<number | null>(null);

  useEffect(() => {
    if (!spec.id) return;
    const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const term = new XTerm({
      fontFamily: '"Geist Mono", ui-monospace, "SF Mono", Menlo, monospace',
      fontSize: 12.5,
      lineHeight: 1.25,
      cursorBlink: true,
      theme: dark
        ? { background: '#161412', foreground: '#ece9e4', cursor: '#ece9e4', selectionBackground: '#3a3632' }
        : { background: '#1c1917', foreground: '#f3f2ee', cursor: '#f3f2ee', selectionBackground: '#44403c' },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(ref.current!);
    const ws = new WebSocket(wsUrl(`/pty/${spec.id}`));
    const sendSize = () => {
      try {
        fit.fit();
      } catch {
        return;
      }
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }));
    };
    ws.onopen = () => {
      sendSize();
      term.focus();
    };
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.data) term.write(msg.data);
      if (msg.type === 'exit') setExit(msg.code);
    };
    const sub = term.onData((d) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: 'input', data: d })));
    const ro = new ResizeObserver(sendSize);
    ro.observe(ref.current!);
    return () => {
      ro.disconnect();
      sub.dispose();
      ws.close();
      term.dispose();
    };
  }, [spec.id]);

  useEffect(() => {
    if (exit === 0 && spec.autoClose) {
      const t = setTimeout(onClose, 1600);
      return () => clearTimeout(t);
    }
  }, [exit, spec.autoClose, onClose]);

  return (
    <div className="term">
      <div className="term-head">
        <span className="term-title">{spec.label}</span>
        {!spec.id && <span className="term-starting">Starting…</span>}
        {exit !== null && (
          <span className={exit === 0 ? 'term-ok' : 'term-bad'}>
            {exit === 0 ? (spec.autoClose ? 'Done. The agent continues.' : 'Done.') : `Failed (exit ${exit})`}
          </span>
        )}
        <button type="button" className="btn ghost sm" onClick={onClose} data-tip="Close terminal · ⌃`">
          Close
        </button>
      </div>
      <div className="term-body" ref={ref} />
    </div>
  );
}
