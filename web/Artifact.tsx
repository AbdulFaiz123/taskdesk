// claude.ai artifacts: a card in the chat and a preview pane next to the chat.
// The pane is an Electron <webview> with its own persistent claude.ai session. The person signs in there once,
// or copies the claude.ai sign-in of a Chrome profile into it (desktop app, through window.taskdeskApp;
// only the Mac's Chrome profiles can be read: Chrome on Windows binds its cookies to Chrome itself).
// claude.ai blocks iframes (CSP frame-ancestors), so outside the desktop app "View" opens Chrome.
import { createElement, useEffect, useRef, useState } from "react";
import type { Link } from "./api.ts";
import { I } from "./icons.tsx";
import { linkTarget } from "./mode.ts";
import { openLink, PREVIEW_OK, previewNavKey } from "./links.ts";

export const inElectron = navigator.userAgent.includes("Electron");

type ChromeProfile = { dir: string; name: string; lastUsed: boolean };
type ChromeImport = {
  chromeProfiles: () => Promise<ChromeProfile[]>;
  useChromeSignIn: (dir: string) => Promise<{ ok: boolean; count?: number; error?: string }>;
};
// Only the desktop app on macOS has these two calls (electron/preload.cjs ONLY_ON): elsewhere the pane shows no Chrome row.
const app = (window as Window & { taskdeskApp?: Partial<ChromeImport> }).taskdeskApp;
const desktop: ChromeImport | undefined = app?.chromeProfiles && app.useChromeSignIn ? (app as ChromeImport) : undefined;

/** Copy the claude.ai sign-in of a Chrome profile into the preview session. */
function ChromeSignIn({ onDone }: { onDone: (profile: string) => void }) {
  const [profiles, setProfiles] = useState<ChromeProfile[] | null>(null);
  const [dir, setDir] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    desktop
      ?.chromeProfiles()
      .then((list) => {
        if (!live) return;
        setProfiles(list);
        setDir(list[0]?.dir ?? "");
      })
      .catch(() => live && setProfiles([]));
    return () => {
      live = false;
    };
  }, []);

  if (!desktop) return null;
  if (!profiles) return <span className="preview-signin muted">Looking for Chrome sign-ins…</span>;
  if (!profiles.length) return <span className="preview-signin muted">No Chrome profile is signed in to claude.ai.</span>;

  const go = async () => {
    setBusy(true);
    setError("");
    const r = await desktop.useChromeSignIn(dir).catch((e: unknown) => ({ ok: false, error: String(e) }));
    setBusy(false);
    if (r.ok) onDone(profiles.find((p) => p.dir === dir)?.name ?? dir);
    else setError(r.error || "The sign-in could not be copied.");
  };

  return (
    <span className="preview-signin">
      <span>Use the sign-in of Chrome profile</span>
      <select value={dir} onChange={(e) => setDir(e.target.value)} disabled={busy} aria-label="Chrome profile">
        {profiles.map((p) => (
          <option key={p.dir} value={p.dir}>
            {p.name}
            {p.lastUsed ? " (last used)" : ""}
          </option>
        ))}
      </select>
      <button type="button" className="btn sm primary" onClick={go} disabled={busy || !dir}>
        {busy ? "Copying…" : "Use Chrome sign-in"}
      </button>
      {busy && <span className="preview-hint">If macOS asks for Keychain access, click “Allow”, not “Always Allow”.</span>}
      {error && <span className="preview-error">{error}</span>}
    </span>
  );
}

const ARTIFACT_RE =
  /^https:\/\/(?:claude\.ai\/(?:artifact|artifacts|public\/artifacts)\/|(?:[\w-]+\.)?claude\.site\/artifacts?\/)[\w-]+/i;
const URL_RE =
  /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s)<>"'`\]]+)/g;

export const isArtifact = (url: string) => ARTIFACT_RE.test(url);

/** Outside the Mac app nothing loads in the pane (links.ts `PREVIEW_OK`). */
export const canPreview = (url: string) => inElectron && PREVIEW_OK.test(url);

const shortId = (url: string) =>
  url.replace(/[?#].*$/, "").split("/").filter(Boolean).pop() ?? "";

/** Artifact links of a message: card links first, then links in its text. One entry per artifact. */
export function artifactsIn(links: Link[], ...texts: (string | undefined)[]): Link[] {
  const out = new Map<string, Link>();
  for (const l of links) if (isArtifact(l.url) && !out.has(l.url)) out.set(l.url, l);
  for (const text of texts) {
    for (const m of (text ?? "").matchAll(URL_RE)) {
      const url = (m[2] ?? m[3]).replace(/[.,;:]+$/, "");
      if (isArtifact(url) && !out.has(url))
        out.set(url, { label: m[1] ?? "", url });
    }
  }
  return [...out.values()];
}

export type Preview = Link;

/** Opens the preview pane (App listens). Outside the Mac app the artifact opens in Chrome. */
export function viewArtifact(l: Link) {
  if (!inElectron) {
    openLink(l.url);
    return;
  }
  window.dispatchEvent(new CustomEvent("taskdesk:artifact", { detail: l }));
}

export function ArtifactCards({ items }: { items: Link[] }) {
  if (!items.length) return null;
  return (
    <div className="artifacts">
      {items.map((a) => (
        <div className="artifact-card" key={a.url}>
          <span className="artifact-icon">
            <I.artifact />
          </span>
          <button
            type="button"
            className="artifact-main"
            onClick={() => viewArtifact(a)}
            title={a.url}
          >
            <span className="artifact-title">
              {a.label && a.label !== a.url ? a.label : "Claude artifact"}
            </span>
            <span className="artifact-sub">claude.ai · {shortId(a.url)}</span>
          </button>
          <button
            type="button"
            className="btn primary sm"
            onClick={() => viewArtifact(a)}
            data-tip={inElectron ? "Show next to the chat" : `Open in ${linkTarget()}`}
          >
            View
          </button>
          <a
            className="icon-btn"
            href={a.url}
            target="_blank"
            rel="noreferrer"
            data-here=""
            data-tip={`Open in ${linkTarget()}`}
          >
            <I.external />
          </a>
        </div>
      ))}
    </div>
  );
}

type WebviewEl = HTMLElement & {
  reload: () => void;
  getURL: () => string;
  canGoBack: () => boolean;
  goBack: () => void;
  canGoForward: () => boolean;
  goForward: () => void;
  loadURL: (url: string) => Promise<void>;
};


/** `onFail`: whether the page failed to load (App forgets such a preview on close, so no chip points to a dead page). */
export function ArtifactPane({ preview, onClose, hidden, onFail }: { preview: Preview; onClose: () => void; hidden?: boolean; onFail?: (failed: boolean) => void }) {
  const ref = useRef<WebviewEl | null>(null);
  const [title, setTitle] = useState(preview.label || "Claude artifact");
  const shown = canPreview(preview.url);
  const [loading, setLoading] = useState(shown);
  const [signIn, setSignIn] = useState(false);
  const [account, setAccount] = useState(false);
  const [done, setDone] = useState("");
  // Where the page is: Back, Forward and Start page (the page the agent opened) are on only when they lead somewhere.
  const [nav, setNav] = useState({ back: false, forward: false, away: false });
  // The page did not load (its server is down, a wrong port): say so instead of a blank pane.
  const [failed, setFailed] = useState("");
  // Electron throws when reload() runs before the webview emitted dom-ready. Each new webview (a new address) starts
  // not ready; a Reload before then waits (only one) and runs at dom-ready, and the Reload button is off until then.
  const [ready, setReady] = useState(false);
  const pending = useRef(false);
  const reload = () => {
    const wv = ref.current;
    if (!wv) return;
    if (!ready) {
      pending.current = true;
      return;
    }
    try {
      wv.reload();
    } catch {
      pending.current = true;
    }
  };
  useEffect(() => {
    onFail?.(!!failed);
  }, [failed, onFail]);

  useEffect(() => {
    setTitle(preview.label || "Claude artifact");
    setLoading(canPreview(preview.url));
  }, [preview.url, preview.label]);

  useEffect(() => {
    setReady(false);
    pending.current = false;
    const wv = ref.current;
    if (!wv) return;
    const onReady = () => {
      setReady(true);
      if (!pending.current) return;
      pending.current = false;
      try {
        wv.reload();
      } catch {
        // detached again
      }
    };
    const onTitle = (e: Event) => {
      const t = String((e as Event & { title?: string }).title ?? "");
      const login = /anmeld|log ?in|sign ?in/i.test(t);
      setSignIn(login);
      if (t && !login && !/^claude( artifact)?$/i.test(t.trim())) setTitle(t.replace(/\s*[|–-]\s*Claude$/, ""));
    };
    const onStart = () => {
      setLoading(true);
      setFailed("");
    };
    const sync = () => {
      try {
        const url = wv.getURL();
        setNav({ back: wv.canGoBack(), forward: wv.canGoForward(), away: !!url && url !== preview.url });
      } catch {
        // not attached yet
      }
    };
    const onStop = () => {
      setLoading(false);
      sync();
    };
    // -3 is an aborted load (a redirect or a new navigation), not a failure.
    const onFail = (e: Event) => {
      const f = e as Event & { errorCode?: number; errorDescription?: string; isMainFrame?: boolean };
      if (f.isMainFrame === false || f.errorCode === -3) return;
      setFailed(f.errorDescription || "the page did not load");
    };
    wv.addEventListener("dom-ready", onReady);
    wv.addEventListener("page-title-updated", onTitle);
    wv.addEventListener("did-start-loading", onStart);
    wv.addEventListener("did-stop-loading", onStop);
    wv.addEventListener("did-fail-load", onFail);
    wv.addEventListener("did-navigate", sync);
    wv.addEventListener("did-navigate-in-page", sync);
    return () => {
      wv.removeEventListener("dom-ready", onReady);
      wv.removeEventListener("did-navigate", sync);
      wv.removeEventListener("did-navigate-in-page", sync);
      wv.removeEventListener("page-title-updated", onTitle);
      wv.removeEventListener("did-start-loading", onStart);
      wv.removeEventListener("did-stop-loading", onStop);
      wv.removeEventListener("did-fail-load", onFail);
    };
  }, [preview.url]);

  const go = (to: "back" | "forward" | "start") => {
    const wv = ref.current;
    if (!wv) return;
    try {
      if (to === "back" && wv.canGoBack()) wv.goBack();
      else if (to === "forward" && wv.canGoForward()) wv.goForward();
      else if (to === "start") void wv.loadURL(preview.url).catch(() => {});
    } catch {
      // not attached yet
    }
  };
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    if (hidden || !shown) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest?.("input, textarea, [contenteditable='true'], .xterm")) return;
      const to = previewNavKey(e);
      if (!to) return;
      e.preventDefault();
      goRef.current(to);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hidden, shown]);

  const current = () => {
    try {
      return ref.current?.getURL() || preview.url;
    } catch {
      return preview.url;
    }
  };

  return (
    <aside className="preview" hidden={hidden}>
      <div className="preview-head">
        <span className="artifact-icon sm">
          <I.artifact />
        </span>
        <span className="preview-title" title={preview.url}>
          {title}
        </span>
        {loading && <span className="spin sm" />}
        <button type="button" className="icon-btn" disabled={!nav.back} onClick={() => go("back")} data-tip="Back · ⌘[ or ⌘←" aria-label="Back">
          <I.back />
        </button>
        <button type="button" className="icon-btn" disabled={!nav.forward} onClick={() => go("forward")} data-tip="Forward · ⌘] or ⌘→" aria-label="Forward">
          <I.forward />
        </button>
        <button
          type="button"
          className="icon-btn"
          disabled={!nav.away}
          onClick={() => go("start")}
          data-tip="Back to the page the agent opened · ⌘↑"
          aria-label="Back to the page the agent opened"
        >
          <I.home />
        </button>
        {desktop && (
          <button
            type="button"
            className={`icon-btn${account ? " on" : ""}`}
            onClick={() => setAccount((a) => !a)}
            data-tip="Change claude.ai account"
            aria-label="Change claude.ai account"
          >
            <I.user />
          </button>
        )}
        <button type="button" className="icon-btn" disabled={!ready} onClick={() => reload()} data-tip="Reload" aria-label="Reload">
          <I.reload />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => window.open(current(), "_blank")}
          data-tip="Open in Chrome"
          aria-label="Open in Chrome"
        >
          <I.external />
        </button>
        <button type="button" className="icon-btn" onClick={onClose} data-tip="Close preview · V" aria-label="Close preview">
          <I.close />
        </button>
      </div>
      {(signIn || account) && (
        <div className="preview-note">
          {signIn && !desktop && "Sign in to claude.ai once here. Taskdesk keeps this sign-in for all artifacts."}
          {signIn && desktop && "This artifact needs a claude.ai sign-in. "}
          {account && !signIn && "Show the artifact with another claude.ai account. "}
          <ChromeSignIn
            onDone={(name) => {
              setDone(name);
              setAccount(false);
              setSignIn(false);
              reload();
            }}
          />
          {signIn && desktop && <span className="muted"> Or sign in on the page below.</span>}
        </div>
      )}
      {done && !signIn && !account && (
        <div className="preview-note ok" onAnimationEnd={() => setDone("")}>
          Signed in with Chrome profile “{done}”.
        </div>
      )}
      {shown && failed && (
        <div className="preview-note">
          {/^https?:\/\/(localhost|127\.0\.0\.1)/.test(preview.url)
            ? `This page on your computer does not answer (${failed}). Is its server still running? `
            : `This page did not load (${failed}). `}
          <button type="button" className="btn sm" onClick={() => reload()}>
            Reload
          </button>
        </div>
      )}
      {!shown && (
        <div className="preview-note">
          This page can't be shown here.{" "}
          <button type="button" className="btn sm primary" onClick={() => window.open(preview.url, "_blank")}>
            Open in Chrome
          </button>
        </div>
      )}
      {shown && createElement("webview", {
        ref,
        key: preview.url,
        src: preview.url,
        partition: "persist:claude",
        allowpopups: "true",
        className: "preview-view",
      })}
    </aside>
  );
}
