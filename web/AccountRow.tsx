// The sidebar's bottom row, like Claude Code's desktop app: the person's avatar, name and role in one line, a
// chevron at the right. A click opens a menu above it with the accounts in use (Code, Chrome, Tasks) and the
// ways on: AI models and providers (⇧A), Settings (⌘,), Keyboard shortcuts (?).
import { useEffect, useRef, useState } from 'react';
import { I } from './icons.tsx';
import { Avatar } from './Team.tsx';
import { personColor } from './team.ts';

export type AccountLine = { k: string; v: string; warn?: string; strong?: boolean };

export function AccountRow({ person, name, admin, connected, lines, onAccounts, onSettings, onHelp }: {
  /** The person's id on a shared server; null for a single person (then the avatar shows the name's initial). */
  person: string | null;
  name: string;
  admin: boolean;
  connected: boolean;
  lines: AccountLine[];
  onAccounts: () => void;
  onSettings: () => void;
  onHelp: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopImmediatePropagation(), setOpen(false));
    document.addEventListener('mousedown', off);
    window.addEventListener('keydown', esc, true);
    return () => (document.removeEventListener('mousedown', off), window.removeEventListener('keydown', esc, true));
  }, [open]);
  const go = (fn: () => void) => () => (setOpen(false), fn());
  return (
    <div className="acct-row-wrap" ref={ref}>
      {open && (
        <div className="acct-menu" role="menu">
          {connected ? (
            <div className="acct-menu-lines">
              {lines.map((l) => (
                <div key={l.k} className="acct-menu-line">
                  <span className="acct-menu-k">{l.k}</span>
                  <span className={`acct-menu-v ${l.strong ? 'strong' : ''}`}>
                    {l.v}
                    {l.warn && <span className="acct-foot-warn"> · {l.warn}</span>}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="acct-menu-lines"><span className="acct-menu-off">Service offline</span></div>
          )}
          <div className="rowmenu-sep" />
          <button type="button" role="menuitem" onClick={go(onAccounts)}>
            AI models and providers <kbd>⇧A</kbd>
          </button>
          <button type="button" role="menuitem" onClick={go(onSettings)}>
            Settings <kbd>⌘,</kbd>
          </button>
          <button type="button" role="menuitem" onClick={go(onHelp)} data-hint="help">
            Keyboard shortcuts <kbd>?</kbd>
          </button>
        </div>
      )}
      <button
        type="button"
        className={`side-acct-row ${open ? 'on' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        data-tip={open ? undefined : `${connected ? '' : 'Service offline · '}Your account, settings and keys`}
      >
        <span className="acct-row-avatar">
          {person ? (
            <Avatar person={person} size={28} />
          ) : (
            <span className="avatar" style={{ width: 28, height: 28, fontSize: 15, background: personColor(name) }} aria-hidden>
              {(name.trim()[0] ?? '?').toUpperCase()}
            </span>
          )}
          {!connected && <span className="acct-row-off" />}
        </span>
        <span className="acct-row-name">{name}</span>
        {connected ? admin && <span className="acct-row-role">· admin</span> : <span className="acct-row-role bad">· offline</span>}
        <span className="acct-row-chev"><I.chevron /></span>
      </button>
    </div>
  );
}
