// The sidebar's bottom row, like Claude Code's desktop app: the person's avatar, name and role in one line, a
// chevron at the right. A click opens a menu above it: Settings (⌘,), Usage (⇧A), Shortcuts (?), Help (a side
// menu: docs, welcome tour, report a bug) and, in the desktop app connected to a server, Sign out.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { I } from './icons.tsx';
import { Avatar } from './Team.tsx';
import { personColor } from './team.ts';

export const DOCS_URL = 'https://github.com/linedesk/taskdesk/tree/master/docs';

export function AccountRow({ person, name, admin, connected, onSettings, onUsage, onShortcuts, onTour, onReport, onSignOut }: {
  /** The person's id on a shared server; null for a single person (then the avatar shows the name's initial). */
  person: string | null;
  name: string;
  admin: boolean;
  connected: boolean;
  onSettings: () => void;
  onUsage: () => void;
  onShortcuts: () => void;
  onTour: () => void;
  onReport: () => void;
  /** Only where signing out exists: the desktop app connected to a server (it leaves that server). */
  onSignOut?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [sub, setSub] = useState<'help' | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return setSub(null);
    const off = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopImmediatePropagation(), setOpen(false));
    document.addEventListener('mousedown', off);
    window.addEventListener('keydown', esc, true);
    return () => (document.removeEventListener('mousedown', off), window.removeEventListener('keydown', esc, true));
  }, [open]);
  const go = (fn: () => void) => () => (setOpen(false), fn());
  const item = (icon: ReactNode, label: string, run: () => void, key?: string) => (
    <button type="button" role="menuitem" onClick={go(run)} onMouseEnter={() => setSub(null)}>
      <span className="acct-menu-icon">{icon}</span>
      <span className="acct-menu-label">{label}</span>
      {key && <kbd>{key}</kbd>}
    </button>
  );
  return (
    <div className="acct-row-wrap" ref={ref}>
      {open && (
        <div className="acct-menu" role="menu">
          {item(<I.gear />, 'Settings', onSettings, '⌘,')}
          {item(<I.gauge />, 'Usage', onUsage, '⇧A')}
          <button type="button" role="menuitem" onClick={go(onShortcuts)} onMouseEnter={() => setSub(null)} data-hint="help">
            <span className="acct-menu-icon"><I.keyboard /></span>
            <span className="acct-menu-label">Shortcuts</span>
            <kbd>?</kbd>
          </button>
          <div className="acct-menu-sub" onMouseEnter={() => setSub('help')} onMouseLeave={() => setSub(null)}>
            <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={sub === 'help'} className={sub === 'help' ? 'on' : ''} onClick={() => setSub('help')}>
              <span className="acct-menu-icon"><I.question /></span>
              <span className="acct-menu-label">Help</span>
              <span className="acct-menu-more"><I.chevron /></span>
            </button>
            {sub === 'help' && (
              <div className="acct-menu acct-menu-flyout" role="menu">
                <button type="button" role="menuitem" onClick={go(() => window.open(DOCS_URL, '_blank', 'noopener'))}>
                  <span className="acct-menu-label">Docs</span>
                  <span className="acct-menu-more"><I.external /></span>
                </button>
                <button type="button" role="menuitem" onClick={go(onTour)}>
                  <span className="acct-menu-label">Welcome tour</span>
                </button>
                <button type="button" role="menuitem" onClick={go(onReport)}>
                  <span className="acct-menu-label">Report a bug</span>
                  <kbd>⇧Q</kbd>
                </button>
              </div>
            )}
          </div>
          {onSignOut && (
            <>
              <div className="rowmenu-sep" />
              {item(<I.signOut />, 'Sign out', onSignOut)}
            </>
          )}
        </div>
      )}
      <button
        type="button"
        className={`side-acct-row ${open ? 'on' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        data-tip={open ? undefined : `${connected ? '' : 'Service offline · '}Settings, usage, shortcuts and help`}
      >
        <span className="acct-row-avatar">
          {person ? (
            <Avatar person={person} size={22} />
          ) : (
            <span className="avatar" style={{ width: 22, height: 22, fontSize: 12, background: personColor(name) }} aria-hidden>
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
