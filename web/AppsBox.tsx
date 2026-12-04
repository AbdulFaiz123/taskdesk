// Bottom left of the sidebar: the Taskdesk apps the person does not use yet (the Mac app, the iPhone app), from the
// setup checklist's own checks (`desktop`: Taskdesk saw the Mac app; `iphone`: a phone is paired). One folded line that
// opens in place; Install starts a setup session that installs and opens the Mac app, Pair shows the iPhone's QR code
// (⇧I). Closing it hides it for good (`appsBoxClosed` in the person's settings).
import { useState } from 'react';
import type { SetupChecklist } from './api.ts';
import { I } from './icons.tsx';

export type AppRow = 'desktop' | 'iphone';

/** The apps still to show: not done and not unavailable here; the Mac app never inside the Mac app itself. */
export function appsToShow(list: SetupChecklist | null, inMacApp: boolean): AppRow[] {
  if (!list) return [];
  const open = (id: AppRow) => {
    const it = list.items.find((i) => i.id === id);
    return !!it && it.state !== 'done' && it.state !== 'na';
  };
  return (['desktop', 'iphone'] as const).filter((id) => open(id) && !(id === 'desktop' && inMacApp));
}

const LABEL = { desktop: 'Mac app', iphone: 'iPhone app' } as const;
const SUB = { desktop: 'Own window, keys, dictation', iphone: 'Answer cards, push, Face ID' } as const;

type Props = { rows: AppRow[]; onClose: () => void; onPair: () => void; onInstall: () => void };

export function AppsBox({ rows, onClose, onPair, onInstall }: Props) {
  const [open, setOpen] = useState(false);
  if (!rows.length) return null;
  return (
    <div className={`apps-box${open ? ' open' : ''}`}>
      <div className="apps-head">
        <button type="button" className="apps-toggle" onClick={() => setOpen((v) => !v)} aria-expanded={open} data-tip={open ? 'Fold' : 'Show the apps'}>
          <span className="apps-icon">
            <I.laptop />
          </span>
          <strong>Get the Taskdesk apps</strong>
          <span className="apps-count">{rows.length}</span>
        </button>
        <button type="button" className="apps-x" onClick={onClose} aria-label="Hide for good" data-tip="Hide for good (⌘K: Install the Mac app, Pair the iPhone app)">
          <I.close />
        </button>
      </div>
      {open &&
        rows.map((r) => (
          <div key={r} className="apps-row">
            <span className="apps-icon">{r === 'desktop' ? <I.laptop /> : <I.phone />}</span>
            <span className="apps-text">
              <span className="apps-name">{LABEL[r]}</span>
              <span className="apps-sub">{SUB[r]}</span>
            </span>
            {r === 'desktop' ? (
              <button type="button" className="apps-act" onClick={onInstall} data-tip="Starts a setup session: an agent installs the Mac app and opens it">
                Install
              </button>
            ) : (
              <button type="button" className="apps-act" onClick={onPair} data-tip="Shows the QR code for the iPhone · ⇧I">
                Pair <kbd>⇧I</kbd>
              </button>
            )}
          </div>
        ))}
    </div>
  );
}
