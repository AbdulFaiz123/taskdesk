// Hire a Bot (⇧N, #/bots/new[/<template>]; docs/bots.md "UI"). Two layouts of one page, by the width of the window:
// - wide (catalog): the templates as a searchable list on the left (Blank Bot first), the chosen Bot on the right.
// - narrow (two steps): first Blank Bot and the template cards, then one page for the chosen Bot.
// Either way the words are the Bot: its new task's agent drafts what is left (botdir.ts builderPrompt). Name, face,
// wake-ups, level, budget, company, team and folder are optional details; empty = the Bot picks it, set = it keeps it.
// A template is a ready-made Bot: it fills in the job and the details, and everything stays editable.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAttachments } from "./Attach.tsx";
import { useVoice, VoiceBar, VoiceMic, isVoiceKey } from "./Voice.tsx";
import type { Recording } from "./voice.ts";
import { api } from "./api.ts";
import { I } from "./icons.tsx";
import { Page } from "./Page.tsx";
import { AREAS, FACES, LEVELS, LEVEL_HINT, TEMPLATES, WAKES, type BotTemplate } from "./Bots.tsx";
import type { HireChosen } from "./botdir.ts";

type Level = 0 | 1 | 2 | 3;
/** The details; a field left out: the Bot picks it. */
export type Details = HireChosen & { level?: Level; cwd?: string };
/** What Hire a Bot's words come with: the attached files (`compose` lists them under the text), a voice message,
 *  the details the person set and the folder. */
export type BuildExtra = { compose: (text: string) => Promise<string>; rec?: Recording; chosen: HireChosen; cwd?: string };
type OnBuild = (want: string, start: BotTemplate | undefined, extra: BuildExtra) => Promise<void>;

const detOf = (t?: BotTemplate): Details => (t ? { name: t.name, face: t.face, wake: t.wake, level: t.level, budget: t.budget } : {});
/** The first clause of a template's job: its one-line promise. */
const tagline = (t: BotTemplate) => t.job.split(/[:.;]/)[0];
const meta = (t: BotTemplate) => `${LEVELS[t.level]} · ${t.wake}${t.budget ? ` · $${t.budget}/mo` : ""}`;
/** Wide enough for the list next to the editor. Narrow windows and the phone get the two steps. */
const WIDE = "(min-width: 1180px)";

function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches);
  useEffect(() => {
    const m = window.matchMedia(WIDE);
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}

export function HireBot({ start, companies, units, onClose, onBuild }: { start?: BotTemplate; companies: string[]; units: string[]; onClose: () => void; onBuild: OnBuild }) {
  const wide = useWide();
  const [tpl, setTpl] = useState<BotTemplate | undefined>(start);
  // Two steps (narrow): the list until something is chosen (Blank Bot or a template). A template from All Bots starts chosen.
  const [chosen, setChosen] = useState(!!start);
  const [want, setWant] = useState(start?.job ?? "");
  const [det, setDet] = useState<Details>(detOf(start));
  const [open, setOpen] = useState(!!start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const files = useAttachments();
  const voice = useVoice((rec) => rec && void go(rec));
  const pick = (t?: BotTemplate) => {
    setTpl(t);
    setWant(t?.job ?? "");
    setDet(detOf(t));
    setOpen(!!t);
    setChosen(true);
    setTimeout(() => {
      const el = document.querySelector<HTMLTextAreaElement>(".hire-job");
      el?.focus();
      el?.setSelectionRange(el.value.length, el.value.length);
    }, 0);
  };
  const go = async (rec?: Recording) => {
    if (!rec && voice.recording) return void voice.stop().then((r) => r && go(r));
    if (busy || (!want.trim() && !rec)) return;
    setBusy(true);
    setError(null);
    try {
      const { cwd, ...set } = det;
      // A template whose words were rewritten is no start any more: the agent goes by the words and the details.
      await onBuild(want.trim(), tpl && want.includes(tpl.job.slice(0, 40)) ? tpl : undefined, { compose: files.settled(), chosen: set, ...(cwd?.trim() ? { cwd: cwd.trim() } : {}), ...(rec ? { rec } : {}) });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  const list = useMemo(() => [undefined, ...TEMPLATES], []);
  // The first step's Blank Bot has the focus, so ↵ starts blank and Tab walks the templates.
  const blankRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!wide && !chosen) blankRef.current?.focus();
  }, [wide, chosen]);

  // Keys: Esc deletes a recording, else goes back a step (two steps), else closes. ⌃⌥R records; ↵ while recording sends.
  // ⌥↑ ⌥↓ pick the template above or below (wide), also while typing.
  const keys = useRef({ voice, wide, chosen, tpl, onClose, pick, list });
  keys.current = { voice, wide, chosen, tpl, onClose, pick, list };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const k = keys.current;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (k.voice.recording) k.voice.cancel();
        else if (!k.wide && k.chosen) setChosen(false);
        else k.onClose();
        return;
      }
      if (k.voice.recording && e.key === "Enter" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        k.voice.toggle();
        return;
      }
      if (isVoiceKey(e) && k.voice.available) {
        e.preventDefault();
        e.stopPropagation();
        k.voice.toggle();
        return;
      }
      if (k.wide && e.altKey && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        e.preventDefault();
        const i = k.list.findIndex((t) => t?.id === k.tpl?.id);
        const n = Math.max(0, Math.min(k.list.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)));
        k.pick(k.list[n]);
        setTimeout(() => document.querySelector(".hire-list .on")?.scrollIntoView({ block: "nearest" }), 0);
      }
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, []);

  const editor = (
    <div className="hire-editor" {...files.dropProps}>
      {files.overlay}
      <div className="hire-editor-head">
        <span className="hire-bigface">{det.face ?? (tpl ? tpl.face : "✨")}</span>
        <div>
          <b>{det.name?.trim() || (tpl ? tpl.name : "Blank Bot")}</b>
          <small>{tpl ? `Template · ${tpl.area} · change anything` : "Describe the job; the Bot picks the rest"}</small>
        </div>
      </div>
      <label className="hire-field">
        Job: the outcome it owns
        {files.chips}
        {files.picker}
        <textarea
          className="hire-job"
          autoFocus
          rows={5}
          value={want}
          onPaste={files.onPaste}
          onChange={(e) => setWant(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void go();
            }
          }}
          placeholder="e.g. Keep our CI green: when a build fails, find out why and open a fix PR"
          aria-label="What should the Bot do?"
        />
      </label>
      {voice.recording && <VoiceBar voice={voice} />}
      <DetailsBox det={det} setDet={setDet} open={open} setOpen={setOpen} companies={companies} units={units} />
      {error && <p className="bot-error">{error}</p>}
      <div className="bot-actions">
        <button type="button" className="icon-btn sm" onClick={files.pick} data-tip="Attach files (or drop or paste them)" aria-label="Attach files">
          <I.clip />
        </button>
        <VoiceMic voice={voice} />
        <span style={{ flex: 1 }} />
        <button type="button" className="btn primary" disabled={(!want.trim() && !voice.recording) || busy} onClick={() => void go()}>
          {busy ? "Starting…" : `Create ${det.name?.trim() ? `${det.face ?? ""} ${det.name.trim()}`.trim() : "Bot"}`} <kbd>↵</kbd>
        </button>
      </div>
    </div>
  );

  if (wide) return <Catalog tpl={tpl} pick={pick} onClose={onClose}>{editor}</Catalog>;
  if (!chosen)
    return (
      <Page title="Hire a Bot" lede="A Bot is a teammate with a standing job: it wakes up on its own and asks you only when it must. Start blank, or from a ready-made Bot you can adjust." onBack={onClose} className="bot-page hire-wide">
        <button type="button" ref={blankRef} className="hire-blank" onClick={() => pick()} data-tip="Start blank · ↵">
          <span className="hire-card-face">✨</span>
          <span className="hire-card-main">
            <b>Blank Bot</b>
            <span className="hire-card-tag">Describe any job in your own words. The Bot picks its name, schedule and trust level, and asks only what it can't find out.</span>
          </span>
          <span className="hire-blank-go">Start →</span>
        </button>
        <div className="hire-tplhead">
          <b>Templates</b>
          <span>Ready-made Bots. Pick one, then change anything before you create it.</span>
        </div>
        {AREAS.map((a) => (
          <section key={a} className="hire-area">
            <h3 className="hire-h3">{a}</h3>
            <div className="hire-grid">
              {TEMPLATES.filter((t) => t.area === a).map((t) => (
                <button type="button" key={t.id} className="hire-card" onClick={() => pick(t)}>
                  <span className="hire-card-face">{t.face}</span>
                  <span className="hire-card-main">
                    <b>{t.name}</b>
                    <span className="hire-card-tag">{tagline(t)}</span>
                    <span className="hire-card-meta">{meta(t)}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        ))}
      </Page>
    );
  return (
    <Page title="Hire a Bot" onBack={() => setChosen(false)} className="bot-page">
      <button type="button" className="hire-link hire-change" onClick={() => setChosen(false)} data-tip="Back to Blank Bot and the templates · esc">
        ← All templates
      </button>
      {editor}
    </Page>
  );
}

/** Wide: the template list on the left, the editor on the right. */
function Catalog({ tpl, pick, onClose, children }: { tpl?: BotTemplate; pick: (t?: BotTemplate) => void; onClose: () => void; children: ReactNode }) {
  const [q, setQ] = useState("");
  const shown = TEMPLATES.filter((t) => !q || `${t.name} ${t.area} ${t.job}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Page title="Hire a Bot" lede="A Bot is a teammate with a standing job: it wakes up on its own and asks you only when it must. Start blank, or pick a ready-made Bot on the left and change anything." onBack={onClose} className="bot-page hire-wider">
      <div className="hire-split">
        <aside className="hire-list" aria-label="Templates">
          <input className="hire-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search templates" aria-label="Search templates" />
          <button type="button" className={`hire-item${!tpl ? " on" : ""}`} onClick={() => pick()} data-tip="⌥↑ ⌥↓ move through the list">
            <span>✨</span> Blank Bot
          </button>
          <small className="hire-list-area">Templates</small>
          {AREAS.map((a) => {
            const ts = shown.filter((t) => t.area === a);
            if (!ts.length) return null;
            return (
              <div key={a} className="hire-list-group">
                <small className="hire-list-sub">{a}</small>
                {ts.map((t) => (
                  <button type="button" key={t.id} className={`hire-item${tpl?.id === t.id ? " on" : ""}`} onClick={() => pick(t)} title={tagline(t)}>
                    <span>{t.face}</span> {t.name}
                  </button>
                ))}
              </div>
            );
          })}
          {!shown.length && <p className="hire-none">No template fits. Start with Blank Bot and describe it.</p>}
        </aside>
        {children}
      </div>
    </Page>
  );
}

/** The optional details: empty = the Bot picks. Folded to one summary line until opened. */
function DetailsBox({ det, setDet, open, setOpen, companies, units }: { det: Details; setDet: (f: (d: Details) => Details) => void; open: boolean; setOpen: (o: boolean) => void; companies: string[]; units: string[] }) {
  const put = (d: Partial<Details>) => setDet((was) => ({ ...was, ...d }));
  const [folders, setFolders] = useState<string[]>([]);
  useEffect(() => {
    if (open) api.folders().then((f) => setFolders(f.map((x) => x.path)), () => {});
  }, [open]);
  const summary = [det.face && det.name ? `${det.face} ${det.name}` : det.name || det.face, det.wake, det.level !== undefined ? LEVELS[det.level] : "", det.budget ? `$${det.budget}/mo` : "", det.company, det.unit, det.cwd].filter(Boolean);
  return (
    <div className={`hire-details${open ? " open" : ""}`}>
      <button type="button" className="hire-details-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="hire-caret">{open ? "▾" : "▸"}</span>
        <b>Name, schedule and trust</b>
        <span className="hire-details-sum">{summary.length ? summary.join(" · ") : "Optional. Leave empty and the Bot picks them itself."}</span>
      </button>
      {open && (
        <div className="hire-details-body">
          <div className="hire-row">
            <label className="hire-field">
              Name
              <input value={det.name ?? ""} onChange={(e) => put({ name: e.target.value || undefined })} placeholder="The Bot picks one" />
            </label>
            <label className="hire-field narrow" title="Real company spend a month (domains, mailboxes, tools). Not its Claude use. Every payment still needs your OK on the phone.">
              Spend a month
              <span className="hire-money">
                $<input type="number" min={0} step={5} value={det.budget ?? ""} placeholder="0" onChange={(e) => put({ budget: e.target.value === "" ? undefined : Math.max(0, Number(e.target.value) || 0) })} />
              </span>
            </label>
          </div>
          <div className="hire-field">
            Face
            <div className="hire-chips">
              <Chip on={!det.face} onClick={() => put({ face: undefined })}>Bot picks</Chip>
              {FACES.map((f) => (
                <Chip key={f} on={det.face === f} onClick={() => put({ face: f })}>{f}</Chip>
              ))}
            </div>
          </div>
          <div className="hire-field">
            Wakes up
            <div className="hire-chips">
              <Chip on={!det.wake} onClick={() => put({ wake: undefined })}>Bot picks</Chip>
              {WAKES.map((w) => (
                <Chip key={w} on={det.wake === w} onClick={() => put({ wake: w })}>{w}</Chip>
              ))}
            </div>
          </div>
          <div className="hire-field">
            How much it does alone
            <div className="hire-chips">
              <Chip on={det.level === undefined} onClick={() => put({ level: undefined })}>Bot picks</Chip>
              {LEVELS.map((l, i) => (
                <Chip key={l} on={det.level === i} onClick={() => put({ level: i as Level })} title={LEVEL_HINT[i]}>{l}</Chip>
              ))}
            </div>
            <span className="hire-hint">{det.level !== undefined ? LEVEL_HINT[det.level] : "Usually Propose: it opens PRs and drafts, you approve."}</span>
          </div>
          <div className="hire-row">
            <label className="hire-field" title="Group Bots by company or area on All Bots and in the sidebar">
              Company
              <input list="hire-companies" value={det.company ?? ""} onChange={(e) => put({ company: e.target.value || undefined })} placeholder="The Bot picks when clear" />
              <datalist id="hire-companies">
                {[...companies, "Personal"].map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
            <label className="hire-field" title="Its team in your org. Use / for a subteam, e.g. Engineering / Platform.">
              Team
              <input list="hire-units" value={det.unit ?? ""} onChange={(e) => put({ unit: e.target.value || undefined })} placeholder="e.g. Engineering / Platform" />
              <datalist id="hire-units">
                {units.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </label>
            <label className="hire-field">
              Folder
              <input list="hire-folders" value={det.cwd ?? ""} onChange={(e) => put({ cwd: e.target.value || undefined })} placeholder="Automatic" />
              <datalist id="hire-folders">
                {folders.map((f) => (
                  <option key={f} value={f} />
                ))}
              </datalist>
            </label>
          </div>
        </div>
      )}
    </div>
  );
}

function Chip({ on, onClick, title, children }: { on?: boolean; onClick: () => void; title?: string; children: ReactNode }) {
  return (
    <button type="button" className={`hire-chip${on ? " on" : ""}`} onClick={onClick} title={title} aria-pressed={!!on}>
      {children}
    </button>
  );
}
