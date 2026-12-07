// Settings › Telegram (and the other messengers besides WhatsApp): talk to your Taskdesk agent from a messenger
// (server/channels.ts, one adapter per messenger). Three steps on one page: connect the bot (its key), link your own
// account (a one-time code you send to the bot once), and who may write. docs/channels.md.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type ChannelId, type ChannelStatus } from "./api.ts";
import { SetGroup, SetRow, SetTitle } from "./Settings.tsx";

/** What differs per messenger: the words, the key field and the steps to get it. */
type Spec = {
  label: string;
  intro: string;
  /** The key field of step 1 (the bot token). */
  key: { name: string; label: string; placeholder: string };
  /** How to get the key, one step per line. */
  keySteps: React.ReactNode[];
  /** The account Taskdesk writes as, for the "Connected as" row. */
  botWord: (bot: string) => string;
  /** One allowed sender as shown, and the hint for adding one by hand. */
  idWord: string;
  idPlaceholder: string;
};

export const MESSENGERS: Partial<Record<ChannelId, Spec>> = {
  telegram: {
    label: "Telegram",
    intro: "Talk to your Taskdesk agent from Telegram, like to an assistant in a chat. You make a Telegram bot of your own (free, one minute with @BotFather), connect it here, and link your Telegram account to it. The agent answers there, with the same access as your tasks.",
    key: { name: "token", label: "Bot token", placeholder: "123456789:AA…" },
    keySteps: [
      <>
        In Telegram, open{" "}
        <a href="https://t.me/BotFather" target="_blank" rel="noreferrer">
          @BotFather
        </a>{" "}
        and send <b>/newbot</b>.
      </>,
      "Give it a name and a username that ends in “bot”.",
      "Copy the token BotFather sends and paste it here.",
    ],
    botWord: (b) => `@${b}`,
    idWord: "Telegram user ID",
    idPlaceholder: "123456789",
  },
};

/** The words for a messenger's state. */
export function channelStateText(s: Pick<ChannelStatus, "state" | "bot" | "linked">): { text: string; tone: "ok" | "bad" | "" } {
  if (!s.bot) return { text: "Not set up", tone: "" };
  if (s.state === "error") return { text: "Problem", tone: "bad" };
  if (s.state !== "connected") return { text: "Connecting…", tone: "" };
  return s.linked ? { text: "Linked", tone: "ok" } : { text: "Not linked yet", tone: "" };
}

export function MessengerPage({ id, onChanged, flash }: { id: ChannelId; onChanged: () => void; flash: (m: string) => void }) {
  const spec = MESSENGERS[id]!;
  const [st, setSt] = useState<ChannelStatus | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState("");
  const [add, setAdd] = useState("");
  const live = useRef(true);

  const load = useCallback(
    () =>
      api
        .channel(id)
        .then((s) => {
          if (!live.current) return;
          setSt((old) => {
            // The code was used: the account is linked now.
            if (old?.code && s.allow.length > old.allow.length) {
              onChanged();
              flash(`${spec.label} linked.`);
              return s;
            }
            // The code is only in the answer to the link request: keep showing it while it is valid.
            return old?.code && (old.until ?? 0) > Date.now() ? { ...s, code: old.code, link: old.link, until: old.until } : s;
          });
        })
        .catch((e) => live.current && setError((e as Error).message)),
    [id, onChanged, flash, spec.label],
  );
  useEffect(() => {
    live.current = true;
    setSt(null);
    void load();
    return () => {
      live.current = false;
    };
  }, [load]);
  // While a link code waits (or the bot connects), look again every 2 s.
  useEffect(() => {
    if (!st || !(st.code || (st.bot && st.state === "connecting"))) return;
    const t = setInterval(() => void load(), 2000);
    return () => clearInterval(t);
  }, [st, load]);

  const run = (p: Promise<ChannelStatus>, done?: string) => {
    setBusy(true);
    setError("");
    return p
      .then((s) => {
        setSt(s);
        onChanged();
        if (done) flash(done);
        return true;
      })
      .catch((e) => {
        setError((e as Error).message);
        return false;
      })
      .finally(() => setBusy(false));
  };
  const connect = async () => {
    if (await run(api.channelSetup(id, { [spec.key.name]: key.trim() }), `${spec.label} bot connected.`)) setKey("");
  };
  const unlink = () => {
    if (!window.confirm(`Disconnect ${spec.label}? Taskdesk forgets the bot's token and who may write. Connect it again any time.`)) return;
    void run(api.channelUnlink(id), `${spec.label} disconnected.`);
  };
  const saveAllow = (list: string[]) => run(api.channelAllow(id, list), "Saved who may write to your agent.");

  if (!st) {
    return (
      <>
        <SetTitle title={spec.label} />
        {error ? <p className="mrow field-error">{error}</p> : <span className="skel-line w40" />}
      </>
    );
  }
  const state = channelStateText(st);
  const minutes = st.until ? Math.max(1, Math.round((st.until - Date.now()) / 60000)) : 0;
  return (
    <>
      <SetTitle title={spec.label}>
        <span className={`badge ${state.tone}`} data-testid="ch-state">
          {state.text}
        </span>
      </SetTitle>
      <SetGroup>
        <p className="wa-intro">{spec.intro}</p>
        <ul className="wa-points">
          <li>Only the accounts you link or allow below reach your agent. Every other chat is ignored.</li>
          <li>Voice notes work (Taskdesk writes them down), and so do photos and files. Questions come with buttons.</li>
          <li>
            Commands: <b>/new</b> starts a fresh chat, <b>/stop</b> stops the agent, <b>/help</b> lists them.
          </li>
        </ul>
      </SetGroup>

      {!st.bot ? (
        <SetGroup title="Connect a bot">
          <div className="mrow">
            <ol className="wa-steps">
              {spec.keySteps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          </div>
          <SetRow label={spec.key.label} tip="It stays on this server, readable only by Taskdesk">
            <input
              className="set-input mono"
              type="password"
              autoComplete="off"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && key.trim() && void connect()}
              placeholder={spec.key.placeholder}
              aria-label={spec.key.label}
              spellCheck={false}
              data-testid="ch-key"
            />
            <button type="button" className="btn sm primary" onClick={() => void connect()} disabled={busy || !key.trim()} data-testid="ch-connect">
              {busy ? "Connecting…" : "Connect"}
            </button>
          </SetRow>
        </SetGroup>
      ) : (
        <SetGroup title="Bot">
          <SetRow label={<span className="mono">{spec.botWord(st.bot)}</span>} tip={`The ${spec.label} bot Taskdesk answers as`}>
            <span className={`badge ${st.state === "connected" ? "ok" : st.state === "error" ? "bad" : ""}`}>{st.state === "connected" ? "Connected" : st.state === "error" ? "Problem" : "Connecting…"}</span>
            <button type="button" className="btn sm" onClick={unlink} disabled={busy} data-tip="Forget the bot's token and who may write">
              Disconnect
            </button>
          </SetRow>
          {st.error && <p className="mrow field-error">{st.error}</p>}
        </SetGroup>
      )}

      {st.bot && (
        <SetGroup title="Link your account" note={st.code ? undefined : `Links the ${spec.label} account you send the code from. Do it once per account.`}>
          {st.code ? (
            <div className="mrow wa-code-box">
              <ol className="wa-steps">
                <li>
                  {st.link ? (
                    <>
                      Open{" "}
                      <a href={st.link} target="_blank" rel="noreferrer" data-testid="ch-open">
                        {spec.botWord(st.bot)}
                      </a>{" "}
                      in {spec.label} and tap Start,
                    </>
                  ) : (
                    <>Send this code to {spec.botWord(st.bot)},</>
                  )}{" "}
                  or send it this code:
                </li>
                <li>This page shows “Linked” by itself. The code works for {minutes} min.</li>
              </ol>
              <span className="wa-code mono" data-testid="ch-code">
                {st.code}
              </span>
            </div>
          ) : (
            <SetRow label="">
              <button type="button" className={`btn sm ${st.allow.length ? "" : "primary"}`} onClick={() => void run(api.channelLink(id))} disabled={busy || st.state !== "connected"} data-testid="ch-link">
                {st.allow.length ? "Link another account" : `Link my ${spec.label}`}
              </button>
            </SetRow>
          )}
        </SetGroup>
      )}

      {st.bot && (
        <SetGroup title="Who may write to your agent" note={st.allow.length ? undefined : "Nobody yet: link your account above."}>
          {st.allow.map((n) => (
            <SetRow
              key={n}
              label={
                <span>
                  {st.names?.[n] ? <>{st.names[n]} </> : null}
                  <span className="mono ch-id">{n}</span>
                </span>
              }
              tip={spec.idWord}
            >
              <button type="button" className="btn sm ghost" onClick={() => void saveAllow(st.allow.filter((x) => x !== n))} disabled={busy} data-tip="Remove this account">
                Remove
              </button>
            </SetRow>
          ))}
          <SetRow label="Add an account by ID" tip={`A ${spec.idWord}; linking with a code is easier`}>
            <input
              className="set-input mono"
              value={add}
              onChange={(e) => setAdd(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && add.trim()) void saveAllow([...st.allow, add.trim()]).then((ok) => ok && setAdd(""));
              }}
              placeholder={spec.idPlaceholder}
              aria-label="Add an account by ID"
              spellCheck={false}
            />
            <button type="button" className="btn sm" onClick={() => void saveAllow([...st.allow, add.trim()]).then((ok) => ok && setAdd(""))} disabled={busy || !add.trim()}>
              Add
            </button>
          </SetRow>
        </SetGroup>
      )}
      {error && <p className="mrow field-error">{error}</p>}

      <SetGroup title="Privacy">
        <p className="wa-intro wa-privacy">
            Messages go through {spec.label}'s servers to your bot, and from there to this server; the bot's token and the chat log stay in Taskdesk's data folder here. Use one chat: the messengers share one assistant chat, which answers where you wrote last. An
            admin turns {spec.label} off for the whole server with <span className="mono">TASKDESK_{id.toUpperCase()}=off</span>.
        </p>
      </SetGroup>
    </>
  );
}
