// Bottom left of the sidebar: the Taskdesk apps the person does not use yet (the desktop app, the phone app), from the
// setup checklist's own checks (`desktop`: Taskdesk saw the Mac app; `iphone`: a phone is paired). A small card with one row
// per app; Install starts a setup session that installs and opens the Mac app, Pair shows the phone app's QR code
// (⇧I). Closing it hides it for good (`appsBoxClosed` in the person's settings).
import type { SetupChecklist } from './api.ts';
import { t as tr } from './i18n.ts';
import { I } from './icons.tsx';

export type AppRow = 'desktop' | 'iphone';

/** The apps still to show: not done and not unavailable here; the desktop app never inside the desktop app itself. */
export function appsToShow(list: SetupChecklist | null, inDesktopApp: boolean): AppRow[] {
  if (!list) return [];
  const open = (id: AppRow) => {
    const it = list.items.find((i) => i.id === id);
    return !!it && it.state !== 'done' && it.state !== 'na';
  };
  return (['desktop', 'iphone'] as const).filter((id) => open(id) && !(id === 'desktop' && inDesktopApp));
}

const LABEL = { desktop: 'desktop app', iphone: 'phone app' } as const;

type Props = { rows: AppRow[]; onClose: () => void; onPair: () => void; onInstall: () => void };

export function AppsBox({ rows, onClose, onPair, onInstall }: Props) {
  if (!rows.length) return null;
  return (
    <div className="apps-box">
      <div className="apps-head">
        <strong>{tr("Get the Taskdesk apps")}</strong>
        <button type="button" className="apps-x" onClick={onClose} aria-label="Hide for good" data-tip="Hide for good (⌘K: Install the desktop app, Connect phone)">
          <I.close />
        </button>
      </div>
      {rows.map((r) => (
        <div key={r} className="apps-row">
          <span className="apps-icon">{r === 'desktop' ? <I.laptop /> : <I.phone />}</span>
          <span className="apps-name">{tr(LABEL[r])}</span>
          {r === 'desktop' ? (
            <button type="button" className="apps-act" onClick={onInstall} data-tip="Starts a setup session: an agent installs the desktop app and opens it">
              {tr("Install")}
            </button>
          ) : (
            <button type="button" className="apps-act" onClick={onPair} data-tip="Shows the QR code for the phone · ⇧I">
              {tr("Connect")} <kbd>⇧I</kbd>
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
