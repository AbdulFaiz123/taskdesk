// The common services with one Connect button each (web/connectorCatalog.ts), on the Connectors page (⇧L on a
// shared server) and on Connectors per folder (⇧M on a Mac). The page decides what Connect does (`onConnect`): on a
// server the kit adds it and the sign-in or the key field follows at once; on a Mac a short agent task does it.
import { useState } from "react";
import { CATALOG, CATALOG_GROUPS, HOW_TEXT, connectedAs, logoOf, type CatalogEntry } from "./connectorCatalog.ts";
import { I } from "./icons.tsx";

/** A key the page asks for right after Connect (a connector that waits for its API key). */
export type KeyAsk = { entry: string; key: string; help?: string };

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

export function ConnectorCatalog({
  connected,
  busy,
  onConnect,
  keyAsk,
  onKey,
  onKeyCancel,
}: {
  connected: string[];
  busy: string | null;
  onConnect: (e: CatalogEntry) => void;
  keyAsk?: KeyAsk | null;
  onKey?: (value: string) => void;
  onKeyCancel?: () => void;
}) {
  const [q, setQ] = useState("");
  const [value, setValue] = useState("");
  const match = (e: CatalogEntry) => !q.trim() || `${e.title} ${e.about}`.toLowerCase().includes(q.trim().toLowerCase());
  const state = (e: CatalogEntry) => (busy === e.id ? "busy" : connectedAs(e, connected) ? "on" : "off");
  const button = (e: CatalogEntry) => {
    const s = state(e);
    if (s === "on")
      return (
        <span className="cc-on">
          <I.check /> Connected
        </span>
      );
    return (
      <button type="button" className="btn sm primary cc-connect" disabled={!!busy} onClick={() => onConnect(e)} data-tip={HOW_TEXT[e.how]}>
        {s === "busy" ? "Connecting…" : "Connect"}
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

  const search = (
    <div className="cc-search">
      <I.search />
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter services" aria-label="Filter services" spellCheck={false} />
    </div>
  );

  return (
    <div className="cc cc-list">
      <div className="cc-head">
        <div className="mgroup-head">Connect a service</div>
        {search}
      </div>
      {CATALOG_GROUPS.map((g) => {
        const items = CATALOG.filter((e) => e.group === g.id && match(e));
        if (!items.length) return null;
        return (
          <div className="mgroup" key={g.id}>
            <div className="cc-group">{g.title}</div>
            {items.map((e) => (
              <div className="mrow" key={e.id}>
                <div className="mrow-main">
                  <Logo e={e} />
                  <span className="cc-text">
                    <b>{e.title}</b>
                    <span>{e.about}</span>
                  </span>
                  {button(e)}
                </div>
                {keyRow(e)}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
