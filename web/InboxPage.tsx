// The Inbox page (docs/inbox.md), like Superhuman: one list of every conversation from every channel (#/inbox, G I);
// a row opens the whole thread in the middle, with its draft under it, next to the Inbox agent's session (App.tsx puts
// the agent's chat on the right). Keys: J/K move, ↵ opens, E done, H snooze, Esc back; in a thread ↵ sends the draft,
// R edits it, A asks the agent about the thread, J/K the next and previous thread. The rules are in inbox-rules.ts.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api.ts";
import { I } from "./icons.tsx";
import { ago, Md } from "./md.tsx";
import {
  channelBadge,
  channelName,
  GROUPS,
  lastAt,
  neighbour,
  snoozeChoices,
  sourceName,
  STYLE_SECTIONS,
  threadOrder,
  viewThreads,
  type InboxData,
  type InboxSource,
  type InboxThread,
  type InboxView,
} from "./inbox-rules.ts";

export type InboxState = { agent: string | null; sources: InboxSource[]; threads: (InboxThread & { count?: number })[] };

/** The text a new task starts with when the person sets up their Inbox agent (they can change it before sending). */
export const INBOX_SETUP_PROMPT = [
  "Become my Inbox agent (Taskdesk's Inbox page, docs/inbox.md):",
  '1. Register this task as my Inbox agent: api POST /api/inbox/agent with {"task": "self"}.',
  '2. Make this task a Bot: api POST /api/tasks/self/bot with {"name": "Inbox", "face": "📥", "job": "Every message other people send me, from every connected channel, is in my Inbox with its whole thread, a one-line summary and a reply draft in my style; nothing important is missed.", "level": 1}.',
  "3. Look at my connectors and tell me which ones can read my mail and chats (Gmail, Outlook, Slack, Telegram, WhatsApp, …). Ask me which to connect, then add each one (POST /api/inbox/sources). Taskdesk then asks you to study my writing style in each one: do it.",
  "4. Fill the Inbox with the last 3 days of each channel.",
  "5. Set your wake-ups with schedule: every 20 minutes during the day, with a gate that passes only when a channel has something new.",
].join("\n");

const LEVELS = ["Read only", "Drafts", "Sends routine replies", "Sends replies"];
const ADD_CHANNELS = ["email", "slack", "telegram", "whatsapp", "linkedin", "discord", "teams", "sms"];

export function Badge({ channel, small }: { channel: string; small?: boolean }) {
  const b = channelBadge(channel);
  return (
    <span className={`ib-ch ib-ch-${b.key}${small ? " small" : ""}`} title={channelName(channel)} aria-hidden>
      {b.letter}
    </span>
  );
}

const time = (ts: number, now: number) => {
  const d = new Date(ts);
  const n = new Date(now);
  if (d.toDateString() === n.toDateString()) return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (now - ts < 6 * 86400e3) return d.toLocaleDateString([], { weekday: "short" });
  return d.toLocaleDateString([], { day: "numeric", month: "short" });
};

const STATE_TAG: Record<string, { cls: string; label: string }> = {
  needs: { cls: "need", label: "Needs you" },
  draft: { cls: "draft", label: "Draft" },
  handled: { cls: "auto", label: "Handled" },
  fyi: { cls: "fyi", label: "FYI" },
  done: { cls: "fyi", label: "Done" },
};

const typing = () => {
  const a = document.activeElement as HTMLElement | null;
  return !!a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.tagName === "SELECT" || a.isContentEditable);
};

/** Puts text into the agent's reply box (Chat.tsx listens) and focuses it. */
export function askAgent(agent: string, text: string) {
  window.dispatchEvent(new CustomEvent("taskdesk:draft", { detail: { taskId: agent, text } }));
}

export const threadRef = (t: Pick<InboxThread, "id" | "subject" | "people">) => `[Inbox thread ${t.id}: ${t.subject || t.people.join(", ") || "conversation"}] `;

// ---------------- The list ----------------

export function InboxList(props: {
  data: InboxState | null;
  now: number;
  onOpen: (id: string) => void;
  onBack: () => void;
  onSetup: () => void;
  onPickAgent: (taskId: string) => void;
  bots: { id: string; name: string }[];
  flash: (m: string) => void;
}) {
  const { data, now, flash } = props;
  const [view, setView] = useState<InboxView | "channels">("inbox");
  const [source, setSource] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [snoozing, setSnoozing] = useState<string | null>(null);
  const threads = data?.threads ?? [];
  const list = useMemo(() => (view === "channels" ? [] : viewThreads(threads, view, now, source)), [threads, view, now, source]);
  const sources = data?.sources ?? [];
  const byId = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources]);
  const cur = list.find((t) => t.id === cursor) ?? list[0];

  const done = useCallback(
    (t: InboxThread) => {
      setCursor(neighbour(list, t.id));
      api.inboxEditThread(t.id, { state: t.state === "done" ? "needs" : "done", unread: false }).then(
        () => flash(t.state === "done" ? "Back in the Inbox" : "Done"),
        (e: Error) => flash(e.message),
      );
    },
    [list, flash],
  );
  const snooze = useCallback(
    (t: InboxThread, until: number, label: string) => {
      setSnoozing(null);
      setCursor(neighbour(list, t.id));
      api.inboxEditThread(t.id, { snoozeUntil: until }).then(() => flash(`Snoozed: ${label.toLowerCase()}`), (e: Error) => flash(e.message));
    },
    [list, flash],
  );

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (typing() || e.metaKey || e.ctrlKey || e.altKey || document.querySelector(".scrim")) return;
      const take = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      const k = e.key;
      if (snoozing) {
        const t = list.find((x) => x.id === snoozing);
        const n = Number(k);
        const c = snoozeChoices(Date.now());
        if (t && n >= 1 && n <= c.length) return take(), snooze(t, c[n - 1].until, c[n - 1].label);
        if (k === "Escape") return take(), setSnoozing(null);
        return;
      }
      if (k === "Escape" && view !== "inbox") return take(), setView("inbox");
      if (view === "channels") return;
      const i = cur ? list.indexOf(cur) : -1;
      if (k === "j" || k === "ArrowDown") return take(), setCursor(list[Math.min(list.length - 1, i + 1)]?.id ?? null);
      if (k === "k" || k === "ArrowUp") return take(), setCursor(list[Math.max(0, i - 1)]?.id ?? null);
      if (!cur) return;
      if (k === "Enter" || k === "o") return take(), props.onOpen(cur.id);
      if (k === "e") return take(), done(cur);
      if (k === "h") return take(), setSnoozing(cur.id);
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, [list, cur, view, snoozing, done, snooze, props]);

  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const t of viewThreads(threads, "inbox", now)) c.set(t.source, (c.get(t.source) ?? 0) + (t.state === "needs" || t.state === "draft" ? 1 : 0));
    return c;
  }, [threads, now]);

  let lastGroup = "";
  return (
    <div className="ib-page">
      <header className="ib-head">
        <button type="button" className="icon-btn" onClick={props.onBack} data-tip="Back · Esc" aria-label="Back">
          <I.back />
        </button>
        <h1>Inbox</h1>
        <nav className="ib-views" role="tablist">
          {(["inbox", "done", "snoozed"] as const).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} className={view === v ? "on" : ""} onClick={() => setView(v)}>
              {v === "inbox" ? "Inbox" : v === "done" ? "Done" : "Snoozed"}
            </button>
          ))}
        </nav>
        <span className="ib-sp" />
        <button type="button" className={`btn sm ${view === "channels" ? "on" : ""}`} onClick={() => setView(view === "channels" ? "inbox" : "channels")}>
          <I.gear /> Channels and style
        </button>
      </header>
      {view !== "channels" && sources.length > 1 && (
        <div className="ib-filter">
          <button type="button" className={`ib-chip ${!source ? "on" : ""}`} onClick={() => setSource(null)}>
            All
          </button>
          {sources.map((s) => (
            <button key={s.id} type="button" className={`ib-chip ${source === s.id ? "on" : ""}`} onClick={() => setSource(source === s.id ? null : s.id)}>
              <Badge channel={s.channel} small /> {s.label || s.account}
              {!!counts.get(s.id) && <span className="ib-n">{counts.get(s.id)}</span>}
            </button>
          ))}
        </div>
      )}
      {!data ? (
        <div className="ib-empty muted">Loading…</div>
      ) : !data.agent ? (
        <SetupCard bots={props.bots} onSetup={props.onSetup} onPick={props.onPickAgent} />
      ) : view === "channels" ? (
        <Channels sources={sources} flash={flash} />
      ) : !list.length ? (
        <div className="ib-empty">
          <h2>{view === "inbox" ? (sources.length ? "Inbox zero" : "No channel yet") : view === "done" ? "Nothing done yet" : "Nothing snoozed"}</h2>
          <p className="muted">
            {view !== "inbox"
              ? ""
              : sources.length
                ? "Your Inbox agent adds new messages here as they come in."
                : "Ask your Inbox agent to connect your mail and chats, or add a channel under Channels and style."}
          </p>
        </div>
      ) : (
        <div className="ib-list" role="listbox" aria-label="Conversations">
          {list.map((t) => {
            const g = view === "inbox" ? GROUPS.find((x) => x.state === t.state)?.label ?? "" : "";
            const head = g && g !== lastGroup ? ((lastGroup = g), g) : null;
            const s = byId.get(t.source);
            const tag = STATE_TAG[t.state];
            const last = t.messages.at(-1);
            return (
              <div key={t.id}>
                {head && <div className="ib-group">{head}</div>}
                <div
                  role="option"
                  aria-selected={cur?.id === t.id}
                  className={`ib-row ${cur?.id === t.id ? "sel" : ""} ${t.unread ? "unread" : ""}`}
                  onClick={() => props.onOpen(t.id)}
                  onMouseMove={() => cur?.id !== t.id && setCursor(t.id)}
                >
                  <Badge channel={s?.channel ?? "other"} />
                  <span className="ib-who">{t.people.join(", ") || last?.from || "Unknown"}</span>
                  <span className="ib-text">
                    <span className="ib-subj">{t.subject || (s ? sourceName(s) : "")}</span>
                    <span className="ib-sum"> {t.summary || last?.text.replace(/\s+/g, " ").slice(0, 160)}</span>
                  </span>
                  {t.draft && t.state !== "draft" ? <span className="ib-tag draft">Draft</span> : view !== "inbox" && tag ? <span className={`ib-tag ${tag.cls}`}>{tag.label}</span> : null}
                  {t.draft?.state === "sending" && <span className="ib-tag draft">Sending…</span>}
                  {t.draft?.state === "failed" && <span className="ib-tag urg">Not sent</span>}
                  <span className="ib-time">{view === "snoozed" && t.snoozeUntil ? `until ${time(t.snoozeUntil, now)}` : time(lastAt(t), now)}</span>
                  <span className="ib-acts">
                    <button type="button" className="icon-btn" data-tip={t.state === "done" ? "Back to Inbox · E" : "Done · E"} aria-label="Done" onClick={(e) => (e.stopPropagation(), done(t))}>
                      <I.check />
                    </button>
                    <button type="button" className="icon-btn" data-tip="Snooze · H" aria-label="Snooze" onClick={(e) => (e.stopPropagation(), setSnoozing(t.id))}>
                      <I.clock />
                    </button>
                  </span>
                </div>
                {snoozing === t.id && <SnoozeMenu onPick={(until, label) => snooze(t, until, label)} onClose={() => setSnoozing(null)} />}
              </div>
            );
          })}
        </div>
      )}
      <footer className="ib-keys muted">
        <span><kbd>J</kbd><kbd>K</kbd> move</span>
        <span><kbd>↵</kbd> open</span>
        <span><kbd>E</kbd> done</span>
        <span><kbd>H</kbd> snooze</span>
        <span><kbd>Esc</kbd> back</span>
      </footer>
    </div>
  );
}

function SnoozeMenu({ onPick, onClose }: { onPick: (until: number, label: string) => void; onClose: () => void }) {
  const choices = snoozeChoices(Date.now());
  return (
    <div className="ib-snooze" role="menu">
      {choices.map((c, i) => (
        <button key={c.label} type="button" role="menuitem" onClick={() => onPick(c.until, c.label)}>
          <kbd>{i + 1}</kbd> {c.label}
        </button>
      ))}
      <button type="button" className="ghost" onClick={onClose}>
        Cancel <kbd>Esc</kbd>
      </button>
    </div>
  );
}

function SetupCard({ bots, onSetup, onPick }: { bots: { id: string; name: string }[]; onSetup: () => void; onPick: (id: string) => void }) {
  return (
    <div className="ib-setup">
      <h2>Set up your Inbox</h2>
      <p className="muted">
        One agent reads every channel you connect (mail, Slack, Telegram, WhatsApp, …), keeps each conversation here with its whole thread, and writes reply drafts in your own style for each channel. You
        read, edit and press Send.
      </p>
      <div className="ib-setup-acts">
        <button type="button" className="btn primary" onClick={onSetup}>
          <I.plus /> Start an Inbox agent
        </button>
        {bots.length > 0 && (
          <label className="ib-pick">
            or use a Bot you have:
            <select defaultValue="" onChange={(e) => e.target.value && onPick(e.target.value)}>
              <option value="" disabled>
                Pick a Bot…
              </option>
              {bots.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    </div>
  );
}

// ---------------- Channels and their writing style ----------------

function Channels({ sources, flash }: { sources: InboxSource[]; flash: (m: string) => void }) {
  const [adding, setAdding] = useState({ channel: "email", account: "", connector: "" });
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const add = () => {
    if (!adding.account.trim()) return flash("Name the account: the address, workspace or number.");
    api.inboxAddSource({ channel: adding.channel, account: adding.account.trim(), connector: adding.connector.trim() || undefined }).then(
      (r) => {
        setAdding({ ...adding, account: "", connector: "" });
        flash(r.created ? (r.studying ? "Added. The agent studies your writing style there now." : "Added.") : "That channel is there already.");
      },
      (e: Error) => flash(e.message),
    );
  };
  return (
    <div className="ib-channels">
      <p className="muted ib-lead">
        Each channel has its own writing style: people write differently in mail and in Slack. When a channel is added, the agent reads your own sent messages there and writes a profile; every draft
        for that channel follows it. Read it, change it, or let the agent study again.
      </p>
      {sources.map((s) => (
        <section key={s.id} className="ib-src">
          <div className="ib-src-head">
            <Badge channel={s.channel} />
            <div className="ib-src-name">
              <b>{s.label || `${channelName(s.channel)}`}</b>
              <span className="muted">
                {s.account}
                {s.connector ? ` · ${s.connector}` : ""}
              </span>
            </div>
            <span className="ib-sp" />
            <label className="ib-level" data-tip="What the agent may do in this channel">
              <select
                value={s.level}
                onChange={(e) => api.inboxEditSource(s.id, { level: Number(e.target.value) }).catch((er: Error) => flash(er.message))}
              >
                {LEVELS.map((l, i) => (
                  <option key={l} value={i}>
                    {i} · {l}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className={`btn sm ${removing === s.id ? "danger" : "ghost"}`}
              onClick={() => {
                if (removing !== s.id) return setRemoving(s.id);
                setRemoving(null);
                api.inboxRemoveSource(s.id).then(() => flash("Channel removed with its threads"), (e: Error) => flash(e.message));
              }}
              onBlur={() => setRemoving(null)}
            >
              {removing === s.id ? "Click again to remove" : "Remove"}
            </button>
          </div>
          <div className="ib-style">
            <div className="ib-style-head">
              <span className={`ib-tag ${s.styleState === "ready" ? "auto" : s.styleState === "failed" ? "urg" : s.styleState === "studying" ? "draft" : "need"}`}>
                {s.styleState === "ready" ? "Style ready" : s.styleState === "studying" ? "Studying your style…" : s.styleState === "failed" ? "Could not study" : "Style not studied"}
              </span>
              {s.style && (
                <span className="muted">
                  {s.style.by === "person" ? "edited by you" : `from ${s.style.samples} of your messages`} · {ago(s.style.at)}
                </span>
              )}
              {s.styleError && <span className="muted">{s.styleError}</span>}
              <span className="ib-sp" />
              {s.style && editing !== s.id && (
                <button type="button" className="btn sm ghost" onClick={() => (setEditing(s.id), setText(s.style?.text ?? ""))}>
                  <I.pencil /> Edit
                </button>
              )}
              <button
                type="button"
                className="btn sm"
                disabled={s.styleState === "studying"}
                onClick={() => api.inboxStudyStyle(s.id).then(() => flash("The agent studies your writing style now."), (e: Error) => flash(e.message))}
              >
                <I.refresh /> {s.style ? "Study again" : "Study my style"}
              </button>
            </div>
            {editing === s.id ? (
              <div className="ib-style-edit">
                <textarea value={text} onChange={(e) => setText(e.target.value)} rows={14} autoFocus />
                <div className="row">
                  <button
                    type="button"
                    className="btn primary sm"
                    onClick={() =>
                      api.inboxEditSource(s.id, { style: text }).then(
                        () => (setEditing(null), flash("Style saved")),
                        (e: Error) => flash(e.message),
                      )
                    }
                  >
                    Save
                  </button>
                  <button type="button" className="btn sm ghost" onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : s.style ? (
              <details className="ib-style-text">
                <summary>Show the profile</summary>
                <Md className="ib-profile" text={s.style.text} />
              </details>
            ) : (
              <p className="muted ib-style-what">The profile covers: {STYLE_SECTIONS.map((x) => x.split(" (")[0].toLowerCase().replace("the person uses", "you use")).join(", ")}.</p>
            )}
          </div>
        </section>
      ))}
      <section className="ib-src ib-add">
        <b>Add a channel</b>
        <div className="row">
          <select value={adding.channel} onChange={(e) => setAdding({ ...adding, channel: e.target.value })} aria-label="Channel">
            {ADD_CHANNELS.map((c) => (
              <option key={c} value={c}>
                {channelName(c)}
              </option>
            ))}
          </select>
          <input placeholder="Account (address, workspace, number)" value={adding.account} onChange={(e) => setAdding({ ...adding, account: e.target.value })} onKeyDown={(e) => e.key === "Enter" && add()} />
          <input placeholder="Connector (optional)" value={adding.connector} onChange={(e) => setAdding({ ...adding, connector: e.target.value })} onKeyDown={(e) => e.key === "Enter" && add()} />
          <button type="button" className="btn primary sm" onClick={add}>
            Add
          </button>
        </div>
        <p className="muted">Easier: tell the Inbox agent "connect my work mail". It finds the connector and adds the channel.</p>
      </section>
    </div>
  );
}

// ---------------- One thread ----------------

export function InboxThreadPane(props: {
  id: string;
  data: InboxState;
  now: number;
  onBack: () => void;
  onOpen: (id: string) => void;
  flash: (m: string) => void;
}) {
  const { id, data, now, flash } = props;
  const brief = data.threads.find((t) => t.id === id);
  const [full, setFull] = useState<InboxThread | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [dirty, setDirty] = useState(false);
  const [snoozing, setSnoozing] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const list = useMemo(() => viewThreads(data.threads, "inbox", now), [data.threads, now]);
  const source = data.sources.find((s) => s.id === (full ?? brief)?.source);

  useEffect(() => {
    setDirty(false);
    setFull(null);
    setError(null);
  }, [id]);
  // The agent's reply box focuses itself when its chat opens; in the Inbox the keys belong to the thread first
  // (J/K, E, H, ⌘↵). A click into the agent's box still types there.
  useEffect(() => {
    const free = () => {
      const a = document.activeElement as HTMLElement | null;
      if (a?.closest(".ib-agent")) a.blur();
    };
    const ts = [0, 150, 500].map((ms) => window.setTimeout(free, ms));
    return () => ts.forEach((x) => window.clearTimeout(x));
  }, [id]);
  // Read the whole thread when it opens and whenever it changed.
  useEffect(() => {
    let live = true;
    api.inboxThread(id).then(
      (t) => live && setFull(t),
      (e: Error) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [id, brief?.updatedAt]);
  useEffect(() => {
    if (!dirty) setDraft(full?.draft?.text ?? "");
  }, [full?.draft?.text, full?.draft?.at, dirty]);
  // Opening marks it read.
  useEffect(() => {
    if (brief?.unread) void api.inboxEditThread(id, { unread: false }).catch(() => {});
  }, [id, brief?.unread]);
  useEffect(() => {
    if (full) bottom.current?.scrollIntoView({ block: "end" });
  }, [full?.id, full?.messages.length]);

  const t = full ?? (brief as InboxThread | undefined);
  const goNext = useCallback(() => {
    const n = neighbour(list, id);
    if (n && n !== id) props.onOpen(n);
    else props.onBack();
  }, [list, id, props]);
  const sendIt = useCallback(() => {
    if (!t) return;
    const text = draft.trim();
    if (!text) return flash("Nothing to send: write a reply or ask the agent for a draft.");
    if (!data.agent) return flash("Set up the Inbox agent first");
    setDirty(false);
    api.inboxSend(t.id, text).then(
      () => {
        flash(`Sending via ${source ? channelName(source.channel) : "the channel"}…`);
        goNext();
      },
      (e: Error) => flash(e.message),
    );
  }, [t, draft, data.agent, source, flash, goNext]);
  const saveDraft = useCallback(() => {
    if (!t || !dirty) return;
    api.inboxEditThread(t.id, { draft: draft.trim() ? draft : null }).then(() => setDirty(false), (e: Error) => flash(e.message));
  }, [t, dirty, draft, flash]);
  const done = useCallback(() => {
    if (!t) return;
    api.inboxEditThread(t.id, { state: "done", unread: false }).then(() => flash("Done"), (e: Error) => flash(e.message));
    goNext();
  }, [t, flash, goNext]);
  const ask = useCallback(
    (what = "") => {
      if (!t || !data.agent) return;
      askAgent(data.agent, threadRef(t) + what);
    },
    [t, data.agent],
  );

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (document.querySelector(".scrim")) return;
      const take = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      // In the draft: ⌘↵ sends, Esc leaves the box (and saves).
      if (document.activeElement === box.current) {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) return take(), sendIt();
        if (e.key === "Escape") return take(), saveDraft(), box.current?.blur();
        return;
      }
      // ⌘↵ sends from anywhere in the thread; a plain ↵ never sends (one ↵ opens the thread, a second must not send it).
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !typing() && t?.draft && t.draft.state !== "sending") return take(), sendIt();
      if (typing() || e.metaKey || e.ctrlKey || e.altKey) return;
      if (snoozing) {
        const n = Number(e.key);
        const c = snoozeChoices(Date.now());
        if (t && n >= 1 && n <= c.length) {
          take();
          setSnoozing(false);
          api.inboxEditThread(t.id, { snoozeUntil: c[n - 1].until }).then(() => flash(`Snoozed: ${c[n - 1].label.toLowerCase()}`), (er: Error) => flash(er.message));
          return goNext();
        }
        if (e.key === "Escape") return take(), setSnoozing(false);
        return;
      }
      const k = e.key;
      if (k === "Escape") return take(), props.onBack();
      const i = list.findIndex((x) => x.id === id);
      if (k === "j") return take(), list[i + 1] && props.onOpen(list[i + 1].id);
      if (k === "k") return take(), i > 0 && props.onOpen(list[i - 1].id);
      if (k === "r") return take(), box.current?.focus();
      if (k === "e") return take(), done();
      if (k === "h") return take(), setSnoozing(true);
      if (k === "a") return take(), ask();
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, [list, id, t, snoozing, sendIt, saveDraft, done, ask, goNext, flash, props]);

  if (!t) {
    return (
      <section className="ib-thread">
        <div className="ib-empty">
          <h2>{error ? "This conversation is gone" : "Loading…"}</h2>
          <button type="button" className="btn" onClick={props.onBack}>
            Back to the Inbox <kbd>Esc</kbd>
          </button>
        </div>
      </section>
    );
  }
  const shown = threadOrder(full?.messages ?? t.messages);
  const sending = t.draft?.state === "sending";
  return (
    <section className="ib-thread" aria-label="Conversation">
      <header className="ib-thread-head">
        <button type="button" className="icon-btn" onClick={props.onBack} data-tip="Back to the Inbox · Esc" aria-label="Back">
          <I.back />
        </button>
        <Badge channel={source?.channel ?? "other"} />
        <div className="ib-thread-title">
          <h2>{t.subject || t.people.join(", ") || "Conversation"}</h2>
          <span className="muted">
            {source ? sourceName(source) : ""}
            {t.people.length ? ` · ${t.people.join(", ")}` : ""}
          </span>
        </div>
        <span className="ib-sp" />
        {t.url && (
          <a className="icon-btn" href={t.url} target="_blank" rel="noreferrer" data-tip="Open the original" aria-label="Open the original">
            <I.external />
          </a>
        )}
        <button type="button" className="btn sm" onClick={() => setSnoozing((x) => !x)} data-tip="Snooze · H">
          <I.clock /> Snooze
        </button>
        <button type="button" className="btn sm" onClick={done} data-tip="Done · E">
          <I.check /> Done
        </button>
      </header>
      {snoozing && (
        <SnoozeMenu
          onPick={(until, label) => {
            setSnoozing(false);
            api.inboxEditThread(t.id, { snoozeUntil: until }).then(() => flash(`Snoozed: ${label.toLowerCase()}`), (e: Error) => flash(e.message));
            goNext();
          }}
          onClose={() => setSnoozing(false)}
        />
      )}
      <div className="ib-msgs">
        {t.summary && (
          <div className="ib-summary">
            <I.info /> {t.summary}
          </div>
        )}
        {!full && <p className="muted">Loading the whole conversation…</p>}
        {full && (full.messages.length ?? 0) > 0 && (
          <p className="ib-known muted">
            {full.messages.length} message{full.messages.length === 1 ? "" : "s"} known · since {time(full.messages[0].at, now)}
          </p>
        )}
        {shown.map((m) => (
          <article key={m.id} className={`ib-msg ${m.fromMe ? "me" : ""} ${m.depth ? "reply" : ""}`}>
            <header>
              <b>{m.fromMe ? "You" : m.from}</b>
              {m.to && <span className="muted"> to {m.to}</span>}
              <span className="ib-sp" />
              {m.url ? (
                <a className="muted" href={m.url} target="_blank" rel="noreferrer">
                  {time(m.at, now)}
                </a>
              ) : (
                <span className="muted" title={new Date(m.at).toLocaleString()}>
                  {time(m.at, now)}
                </span>
              )}
            </header>
            <div className="ib-body">{m.text}</div>
            {m.files?.length ? <div className="muted ib-files">📎 {m.files.join(", ")}</div> : null}
          </article>
        ))}
        <div className={`ib-draft ${t.draft?.state === "failed" ? "failed" : ""}`}>
          <div className="ib-draft-head">
            <span className="ib-tag draft">{t.draft ? (t.draft.by === "person" ? "Your draft" : "Draft") : "Reply"}</span>
            {t.draft?.by === "agent" && <span className="muted">by the Inbox agent{source?.styleState === "ready" ? ` · your ${channelName(source.channel)} style` : ""}</span>}
            {t.draft?.state === "failed" && <span className="ib-err">Not sent: {t.draft.error}</span>}
          </div>
          {t.draft?.note && <div className="muted ib-draft-note">{t.draft.note}</div>}
          <textarea
            ref={box}
            value={draft}
            disabled={sending}
            placeholder={t.draft ? "" : "Write a reply, or ask the agent for a draft (A)…"}
            onChange={(e) => (setDraft(e.target.value), setDirty(true))}
            onBlur={saveDraft}
            rows={Math.min(14, Math.max(4, draft.split("\n").length + 1))}
          />
          <div className="ib-draft-acts">
            <button type="button" className="btn primary sm" disabled={sending || !draft.trim()} onClick={sendIt} data-tip="⌘↵">
              {sending ? "Sending…" : t.draft?.state === "failed" ? "Send again" : "Send"} <kbd>⌘↵</kbd>
            </button>
            <button type="button" className="btn sm" onClick={() => box.current?.focus()}>
              Edit <kbd>R</kbd>
            </button>
            <button type="button" className="btn sm ghost" onClick={() => ask(t.draft ? "Rewrite the draft: " : "Write a reply draft: ")}>
              {t.draft ? "Ask for changes" : "Draft it for me"} <kbd>A</kbd>
            </button>
            {t.draft && (
              <button
                type="button"
                className="btn sm ghost"
                onClick={() => {
                  setDirty(false);
                  api.inboxEditThread(t.id, { draft: null }).catch((e: Error) => flash(e.message));
                }}
              >
                Discard
              </button>
            )}
          </div>
        </div>
        <div ref={bottom} />
      </div>
    </section>
  );
}

/** The sidebar's count and the page's data, kept fresh by the `inbox` live message. */
export function useInbox(on: boolean): [InboxState | null, () => void] {
  const [data, setData] = useState<InboxState | null>(null);
  const load = useCallback(() => {
    api.inbox().then(setData, () => {});
  }, []);
  useEffect(() => {
    if (!on) return;
    load();
    const h = () => load();
    window.addEventListener(INBOX_EVENT, h);
    const iv = setInterval(load, 120_000);
    return () => {
      window.removeEventListener(INBOX_EVENT, h);
      clearInterval(iv);
    };
  }, [on, load]);
  return [data, load];
}
export const INBOX_EVENT = "taskdesk:inbox";
export type { InboxData };
