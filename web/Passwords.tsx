// Settings › Passwords (server): website logins and payment cards from 1Password (docs/logins.md). The vaults the
// person set up, and the quickest start without a Mac: a free vault from a read-only service-account token, pasted
// into a hidden field (checked and stored on the server, never shown again). Vaults that ask each time, and cards,
// are set up on the phone or the Mac, where their tokens stay sealed.
import { useRef, useState } from "react";
import { api } from "./api.ts";
import { useSiteLogins } from "./Mac.tsx";
import { SetGroup, SetRow, SetTitle } from "./Settings.tsx";

const SA_DOCS = "https://developer.1password.com/docs/service-accounts/get-started";

export function PasswordsPage({ flash, onBrowser }: { flash: (text: string) => void; onBrowser: () => void }) {
  const [page, reload] = useSiteLogins();
  const [name, setName] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [drop, setDrop] = useState<string | null>(null);
  // Read from the fields when a button is pressed too (an agent's computer use may set a value without an input event).
  const nameRef = useRef<HTMLInputElement>(null);
  const tokenRef = useRef<HTMLInputElement>(null);

  if (!page) return <SetTitle title="Passwords" />;
  if (!page.available)
    return (
      <>
        <SetTitle title="Passwords" />
        <SetGroup note="Website logins from 1Password work when agents run on a server.">{null}</SetGroup>
      </>
    );

  const add = () => {
    const n = (nameRef.current?.value ?? name).trim();
    const t = (tokenRef.current?.value ?? token).trim();
    if (!n) return setError("Type the vault's name as it is in 1Password.");
    if (!t) return setError("Paste the service account's token.");
    setBusy(true);
    setError("");
    api
      .siteLoginsAddFree(n, t)
      .then((r) => {
        setName("");
        flash(`${r.vault.name} added: ${r.vault.items ?? 0} logins agents can use.`);
        reload();
      })
      .catch((e) => setError((e as Error).message))
      .finally(() => {
        // The token leaves the page either way: it is on the server now, or it has to be pasted again.
        setToken("");
        if (tokenRef.current) tokenRef.current.value = "";
        setBusy(false);
      });
  };
  const remove = (slug: string, vault: string) => {
    if (drop !== slug) return setDrop(slug);
    setDrop(null);
    api
      .siteLoginsRemove(slug)
      .then(() => (flash(`${vault} removed. Delete its service account in 1Password too.`), reload()))
      .catch((e) => flash((e as Error).message));
  };

  const tierText = (t: string) => (t === "free" ? "Fills at once" : t === "request" ? "Asks you each time" : "Asks you per item");
  return (
    <>
      <SetTitle title="Passwords" />
      <SetGroup
        title="Vaults"
        note="Agents never see a password or a card number: Taskdesk types them into the page. Payment cards only work from a vault that asks you."
      >
        {page.vaults.length === 0 && <SetRow label="No vault yet">Add one below</SetRow>}
        {page.vaults.map((v) => (
          <SetRow key={v.slug} label={v.name} tip={v.tier === "free" ? "Free: agents use these logins without asking you" : "On request: you approve on your phone or computer (fingerprint or face)"}>
            <span className="muted small">
              {tierText(v.tier)}
              {v.items !== null ? ` · ${v.items} logins` : ""}
            </span>
            <button type="button" className={`btn sm ${drop === v.slug ? "danger" : "ghost"}`} onClick={() => remove(v.slug, v.name)} onBlur={() => setDrop(null)}>
              {drop === v.slug ? "Click again to remove" : "Remove"}
            </button>
          </SetRow>
        ))}
      </SetGroup>

      <SetGroup
        title="Add a vault that fills at once"
        note={
          <>
            In 1Password: Developer › Service accounts › New, with “Read items” on one vault (
            <a href={SA_DOCS} target="_blank" rel="noreferrer">
              how
            </a>
            ). Put only logins there that agents may use without asking you. The token is checked, kept on this server only, and never shown again.
          </>
        }
      >
        <div className="team-keyform">
          <input
            ref={nameRef}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), tokenRef.current?.focus())}
            className="plain"
            placeholder="Vault name"
            spellCheck={false}
            autoComplete="off"
            aria-label="Vault name"
          />
          <input
            ref={tokenRef}
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())}
            className="plain"
            placeholder="Service account token (ops_…)"
            spellCheck={false}
            autoComplete="off"
            aria-label="Service account token"
          />
          <button type="button" className="btn sm primary" disabled={busy} onClick={add} aria-label="Add the vault">
            {busy ? "Checking…" : "Add"} <kbd>↵</kbd>
          </button>
        </div>
        {error && <div className="field-error">{error}</div>}
      </SetGroup>

      <SetGroup title="More">
        <SetRow label="Vaults that ask you each time, and cards" tip="Their tokens stay sealed to your phone (and your computer once paired): the server cannot open them alone">
          Mobile app › Settings › Protected › Website logins
        </SetRow>
        <SetRow label="Sites with “Sign in with Google”" tip="Agents click that button and use your Google, Microsoft or Apple login on the provider's page">
          <span className="muted small">Keep that account’s login in a vault, or sign in once in the server browser</span>
          <button type="button" className="btn sm" onClick={onBrowser} data-tip="Open the server browser · ⇧B">
            Server browser <kbd>⇧B</kbd>
          </button>
        </SetRow>
      </SetGroup>
    </>
  );
}
