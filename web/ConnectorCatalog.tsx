// The common services with one Connect button each (web/connectorCatalog.ts), on the Connectors page (⇧L on a
// shared server) and on Connectors per folder (⇧M on a Mac). The page decides what Connect does (`onConnect`): on a
// shared server a sign-in runs right there in a small window, and a key, an own OAuth app or an account goes to a
// Taskdesk task that does it for the person (`byAgent`); on a computer on its own a short task does every one.
// How it went shows under the service's own row (`rowNote`), with "Let an agent do it" when it failed.
import { useState, type RefObject } from "react";
import { CATALOG, CATALOG_GROUPS, HOW_TEXT, connectedAs, logoOf, type CatalogEntry, type CatalogGroup } from "./connectorCatalog.ts";
import { I } from "./icons.tsx";
import { Select } from "./ui.tsx";

/** A key the page asks for right after Connect (a connector that waits for its API key). */
export type KeyAsk = { entry: string; key: string; help?: string };
/** How a Connect went, right under its row (a line far above a long list looked like nothing happened). */
export type RowNote = { entry: string; ok: boolean; text: string; agent?: () => void };

/** The service's own logo on a white tile (dark marks stay visible in the dark theme); its first letter on its brand
 *  colour while the file is missing. */
function Logo({ e }: { e: CatalogEntry }) {
  const [broken, setBroken] = useState(false);
  if (broken)
    return (
      <span className="cc-logo" style={{ background: e.color }} aria-hidden="true">
        {e.title.replace(/^[^A-Za-z]*/, "").charAt(0).toUpperCase()}
      </span>
    );
  return (
    <span className="cc-logo img" aria-hidden="true">
      <img src={logoOf(e)} alt="" loading="lazy" draggable={false} onError={() => setBroken(true)} />
    </span>
  );
}

const SHORT_HOW: Record<CatalogEntry["how"], string> = { login: "Sign-in", key: "API key", app: "Own app", account: "Account", none: "No sign-in" };

export function ConnectorCatalog({
  connected,
  busy,
  onConnect,
  keyAsk,
  onKey,
  onKeyCancel,
  onSearchAll,
  searchRef,
  rowNote,
}: {
  connected: string[];
  busy: string | null;
  onConnect: (e: CatalogEntry) => void;
  keyAsk?: KeyAsk | null;
  onKey?: (value: string) => void;
  onKeyCancel?: () => void;
  /** Search every connector (the kit's search), or add a pasted URL: the page's own search; without it the box only filters. */
  onSearchAll?: (q: string) => void;
  searchRef?: RefObject<HTMLInputElement | null>;
  rowNote?: RowNote | null;
}) {
  const [q, setQ] = useState("");
  const [group, setGroup] = useState<"all" | "popular" | CatalogGroup>("all");
  const [value, setValue] = useState("");
  const query = q.trim().toLowerCase();
  const isUrl = /^https?:\/\//i.test(q.trim());
  const match = (e: CatalogEntry) => !query || `${e.title} ${e.about}`.toLowerCase().includes(query);
  const inGroup = (e: CatalogEntry) => group === "all" || (group === "popular" ? !!e.popular : e.group === group);
  const isOn = (e: CatalogEntry) => !!connectedAs(e, connected);
  const shown = CATALOG.filter((e) => match(e) && inGroup(e));
  const mine = CATALOG.filter(isOn);
  const button = (e: CatalogEntry) => {
    if (isOn(e))
      return (
        <span className="cc-on">
          <I.check /> Connected
        </span>
      );
    return (
      <button type="button" className="btn sm primary cc-connect" disabled={!!busy} onClick={() => onConnect(e)} data-tip={HOW_TEXT[e.how]}>
        {busy === e.id ? (e.how === "login" ? "Signing in…" : "Connecting…") : "Connect"}
      </button>
    );
  };
  const keyRow = (e: CatalogEntry) =>
    keyAsk?.entry === e.id && (
      <div className="cc-key">
        <span>
          {keyAsk.help ?? `Paste the ${e.title} API key.`} It goes into your key store; it never shows again.
        </span>
        <span className="cc-key-row">
          <input
            type="password"
            className="plain"
            autoFocus
            value={value}
            onChange={(ev) => setValue(ev.target.value)}
            onKeyDown={(ev) => ev.key === "Enter" && value && (ev.preventDefault(), onKey?.(value), setValue(""))}
            placeholder={keyAsk.key}
            autoComplete="off"
            aria-label={keyAsk.key}
          />
          <button type="button" className="btn sm ghost" onClick={onKeyCancel}>
            Later
          </button>
          <button type="button" className="btn sm primary" disabled={!value} onClick={() => (onKey?.(value), setValue(""))}>
            Save <kbd>↵</kbd>
          </button>
        </span>
      </div>
    );
  const row = (e: CatalogEntry) => (
    <div className="mrow" key={e.id}>
      <div className="mrow-main">
        <Logo e={e} />
        <span className="cc-text">
          <b>{e.title}</b>
          <span>{e.about}</span>
        </span>
        <span className="badge cc-how" data-tip={HOW_TEXT[e.how]}>
          {SHORT_HOW[e.how]}
        </span>
        {button(e)}
      </div>
      {keyRow(e)}
      {rowNote?.entry === e.id && (
        <div className={`cc-note ${rowNote.ok ? "ok" : "bad"}`} role="status">
          <span>{rowNote.text}</span>
          {rowNote.agent && (
            <button type="button" className="btn sm" onClick={rowNote.agent} data-tip="A Taskdesk task connects it for you">
              Let an agent do it
            </button>
          )}
        </div>
      )}
    </div>
  );
  // One list: grouped while nothing narrows it, else one block of results.
  const blocks: [string, CatalogEntry[]][] =
    group === "all" && !query
      ? CATALOG_GROUPS.map((g) => [g.title, shown.filter((e) => e.group === g.id)])
      : [[query ? `Results for “${q.trim()}”` : group === "popular" ? "Popular" : (CATALOG_GROUPS.find((g) => g.id === group)?.title ?? ""), shown]];
  const searchAll = () => q.trim() && onSearchAll?.(q.trim());

  return (
    <div className="cc cc-list">
      <div className="cc-head">
        <div className="mgroup-head">Connect a service</div>
      </div>
      <div className="cc-bar">
        <label className="cc-search">
          <I.search />
          <input
            ref={searchRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && q) (e.preventDefault(), e.stopPropagation(), setQ(""));
              if (e.key === "Enter" && onSearchAll) (e.preventDefault(), searchAll());
            }}
            placeholder={onSearchAll ? `Search ${CATALOG.length} services, or paste a connector URL` : `Search ${CATALOG.length} services`}
            aria-label="Search services"
            spellCheck={false}
          />
        </label>
        <Select
          className="cc-group-pick"
          value={group}
          onChange={(v) => setGroup(v as typeof group)}
          ariaLabel="Group"
          tip="Show one group"
          options={[
            { value: "all", label: "All groups" },
            { value: "popular", label: "Popular" },
            ...CATALOG_GROUPS.map((g) => ({ value: g.id, label: `${g.title} (${CATALOG.filter((e) => e.group === g.id).length})`, short: g.title })),
          ]}
        />
      </div>
      {mine.length > 0 && !query && group === "all" && (
        <div className="cc-mine" aria-label="Connected">
          <span className="cc-mine-label">Connected</span>
          {mine.map((e) => (
            <span className="cc-pill" key={e.id}>
              <Logo e={e} />
              {e.title}
            </span>
          ))}
        </div>
      )}
      {blocks
        .filter(([, l]) => l.length)
        .map(([title, l]) => (
          <div className="mgroup" key={title}>
            <div className="cc-group">
              {title} <span className="cc-n">{l.length}</span>
            </div>
            {l.map(row)}
          </div>
        ))}
      {(query || isUrl) && (
        <div className="cc-more">
          {!shown.length && <span>No service in the list matches.</span>}
          {onSearchAll && (
            <button type="button" className="btn sm" onClick={searchAll}>
              {isUrl ? "Add this URL" : `Search all connectors for “${q.trim()}”`} <kbd>↵</kbd>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
