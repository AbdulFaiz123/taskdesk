// Settings (⌘, · the gear in the sidebar · ⌘K "Settings"): every setting of Taskdesk on one screen, like the
// iPhone's Settings. Left the sections, right the open one. The heavy sections are the existing dialogs
// (accounts, connectors, Your Mac, places, iPhone pairing, Taskdesk Chrome), drawn inside <Embedded> so they keep
// their own state and calls; App passes them in `panes`. The small switches live here and call App's toggles.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "./api.ts";
import { forgetLinkChoice, linkChoice, rememberLinkChoice, type LinkHow } from "./links.ts";
import { canNotify } from "./notify.ts";
import { I } from "./icons.tsx";
import { Embedded } from "./surface.tsx";

export type SettingsId =
  | "accounts"
  | "providers"
  | "behavior"
  | "logins"
  | "passwords"
  | "connectors"
  | "folders"
  | "mac"
  | "places"
  | "usage"
  | "notifications"
  | "phone"
  | "network"
  | "whatsapp"
  | "browser"
  | "reports"
  | "general";

/** A section in the list: its title, which group it sits in, a short state on the right, and its key if it has one. */
export type SettingsSection = { id: SettingsId; label: string; group: string; state?: string; warn?: boolean; keys?: string };

export function Settings({
  sections,
  section,
  onSection,
  onClose,
  children,
}: {
  sections: SettingsSection[];
  section: SettingsId;
  onSection: (id: SettingsId) => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const navRef = useRef<HTMLElement>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  const current = sections.find((s) => s.id === section) ?? sections[0];
  // ↑ / ↓ move between sections while the list has the focus; Esc closes (App, and the dialogs' own Esc).
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!navRef.current?.contains(document.activeElement)) return;
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const i = sections.findIndex((s) => s.id === current.id);
      const next = sections[(i + (e.key === "ArrowDown" ? 1 : -1) + sections.length) % sections.length];
      onSection(next.id);
      navRef.current?.querySelector<HTMLButtonElement>(`[data-id="${next.id}"]`)?.focus();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [sections, current.id, onSection]);
  useEffect(() => {
    paneRef.current?.scrollTo(0, 0);
  }, [current.id]);
  useEffect(() => {
    navRef.current?.querySelector<HTMLButtonElement>(`[data-id="${current.id}"]`)?.focus({ preventScroll: true });
    // only when Settings opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const groups: { name: string; items: SettingsSection[] }[] = [];
  for (const s of sections) {
    const g = groups.find((x) => x.name === s.group);
    if (g) g.items.push(s);
    else groups.push({ name: s.group, items: [s] });
  }
  return (
    <div className="settings" role="dialog" aria-label="Settings">
      <div className="settings-top">
        <button type="button" className="page-back" onClick={onClose} data-tip="Back · esc">
          <I.back />
          <span>Back</span>
        </button>
        <h1>Settings</h1>
      </div>
      <div className="settings-body">
        <nav className="settings-nav" ref={navRef} aria-label="Sections">
          {groups.map((g) => (
            <div className="settings-group" key={g.name}>
              <div className="settings-group-name">{g.name}</div>
              {g.items.map((s) => (
                <button
                  type="button"
                  key={s.id}
                  data-id={s.id}
                  className={`settings-item ${s.id === current.id ? "sel" : ""}`}
                  aria-current={s.id === current.id ? "page" : undefined}
                  onClick={() => onSection(s.id)}
                >
                  <span className="settings-item-label">{s.label}</span>
                  {s.state && <span className={`settings-item-state ${s.warn ? "warn" : ""}`}>{s.state}</span>}
                  {s.keys && !s.state && <span className="settings-item-keys">{s.keys}</span>}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="settings-pane" ref={paneRef}>
          <div className="settings-pane-inner" key={current.id}>
            <Embedded.Provider value={true}>{children}</Embedded.Provider>
          </div>
        </div>
      </div>
    </div>
  );
}

/** A block of rows in one quiet box (the Models page's look): an optional head inside the box, an optional short
 *  note at its foot. `tip`: what the block is for, on hover of the head (no paragraphs on the page). */
export function SetGroup({ title, tip, note, children }: { title?: ReactNode; tip?: string; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="mgroup set-group">
      {title && (
        <div className="mgroup-head" data-tip={tip}>
          {title}
        </div>
      )}
      {children}
      {note && <p className="mgroup-note">{note}</p>}
    </div>
  );
}

/** One switch row: the label left, the switch right; the whole row toggles. `tip` says what it does. */
export function SetSwitch({ label, on, onChange, keys, disabled, tip }: { label: string; on: boolean; onChange: (on: boolean) => void; keys?: string; disabled?: boolean; tip?: string }) {
  return (
    <label className={`mrow set-row ${disabled ? "off" : ""}`} data-tip={tip ? `${tip}${keys ? ` · ${keys}` : ""}` : undefined}>
      <span className="set-label">
        {label}
        {keys && <kbd>{keys}</kbd>}
      </span>
      <input type="checkbox" role="switch" className="switch" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

/** A row with a value or a button on the right. */
export function SetRow({ label, tip, children }: { label: ReactNode; tip?: string; children?: ReactNode }) {
  return (
    <div className="mrow set-row" data-tip={tip}>
      <span className="set-label">{label}</span>
      <span className="set-value">{children}</span>
    </div>
  );
}

/** A section's head: its title, and the page's actions on the right (the one primary action last). */
export function SetTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mpage-head">
      <h2>{title}</h2>
      <span className="mrow-fill" />
      {children}
    </div>
  );
}

/** Server mode: where a link of a card opens. The same choice the link popup remembers (links.ts), kept for good here. */
export function LinkWhere() {
  const [how, setHow] = useState<LinkHow | null>(() => linkChoice());
  const pick = (h: LinkHow | null) => {
    if (h) rememberLinkChoice(h, "forever");
    else forgetLinkChoice();
    setHow(h);
  };
  const opts: [LinkHow | null, string][] = [
    [null, "Ask each time"],
    ["server", "Server browser"],
    ["here", "This device"],
  ];
  return (
    <div className="seg" role="radiogroup" aria-label="Open links">
      {opts.map(([h, label]) => (
        <button type="button" key={label} role="radio" aria-checked={how === h} className={how === h ? "on" : ""} onClick={() => pick(h)}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** Browser notifications of this browser (the Mac app has none; the iPhone has its own switch). */
export function BrowserNotify({ onChange }: { onChange: (on: boolean) => void }) {
  const [state, setState] = useState(() => canNotify());
  const ask = () =>
    void Notification.requestPermission().then((p) => {
      setState(canNotify());
      onChange(p === "granted");
    });
  // The browser says nothing when the person changes it in the site settings: read it again on demand and on return.
  const recheck = () => {
    const now = canNotify();
    setState(now);
    if (now === "on") onChange(true);
  };
  useEffect(() => {
    const on = () => setState(canNotify());
    window.addEventListener("focus", on);
    return () => window.removeEventListener("focus", on);
  }, []);
  return (
    <SetRow label="This browser" tip="A system notification when a task needs you and this tab is in the background">
      {state === "on" ? (
        <span className="badge ok">On</span>
      ) : state === "ask" ? (
        <button type="button" className="btn sm primary" onClick={ask}>
          Turn on
        </button>
      ) : typeof Notification === "undefined" || !window.isSecureContext ? (
        <span className="muted">Not possible on this page</span>
      ) : (
        <>
          <span className="badge bad" data-tip="To allow: the icon left of the address › Notifications › Allow, then reload">
            Blocked
          </span>
          <button type="button" className="btn sm ghost" onClick={recheck} data-tip="Read the browser's permission again">
            Check again
          </button>
        </>
      )}
    </SetRow>
  );
}

/** The name agents use for you (single user; with several people it comes from the team list). */
export function NameField({ onSaved }: { onSaved: (m: string) => void }) {
  const [name, setName] = useState<string | null>(null);
  const [saved, setSaved] = useState("");
  useEffect(() => {
    api
      .settings()
      .then((s) => {
        setName(s.name);
        setSaved(s.name);
      })
      .catch(() => setName(""));
  }, []);
  const save = () => {
    const n = (name ?? "").trim();
    if (!n || n === saved) return;
    api
      .saveSettings({ name: n })
      .then(() => {
        setSaved(n);
        onSaved(`Agents call you ${n} from their next turn.`);
      })
      .catch((e) => onSaved((e as Error).message));
  };
  return (
    <SetRow label="Your name">
      <input
        className="set-input"
        value={name ?? ""}
        disabled={name === null}
        onChange={(e) => setName(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
        spellCheck={false}
        aria-label="Your name"
      />
    </SetRow>
  );
}
