// Settings › Voice (⌘K "Voice"): where your speech becomes text.  One
// "Transcribe with" choice (off, Apple's speech on a Mac, a model on this computer or server, a cloud service with your
// key), silence filtering, filler words and your dictionary. Everything else picks itself: the model for your languages
// (Recommended / Faster / More accurate from the catalog), the language, the hardware, and the clean-up on a cheap
// model of your main provider. Server side: server/routes/speech.ts; pure rules: web/speech.ts.
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { api, type SpeechCloudId, type SpeechPrefs, type SpeechStatus, type SpeechTestResult } from "./api.ts";
import { Recorder } from "./voice.ts";
import { langLocale, useLang, useT } from "./i18n.ts";
import { SetGroup, SetRow, SetSwitch, SetTitle } from "./Settings.tsx";
import { Badge, Button, IconButton, Notice, Select, Spinner, type SelectOption } from "./ui.tsx";
import { I } from "./icons.tsx";
import { Logo } from "./Logo.tsx";
import { record } from "./undo.ts";
import { VOICE_SETTING } from "./Voice.tsx";
import { downloadPercent, formatSize, speechLanguageChoices } from "./speech.ts";
import { DEFAULT_MIC, dropEntry, firstMic, loadOrder, mergeOrder, moveEntry, realInputs, saveOrder, type Mic } from "./mics.ts";

const XaiMark = () => (
  // design-lint: allow (the brand mark of xAI, another product)
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M4 4l16 16M20 4l-6.5 6.5M4 20l6.5-6.5" />
  </svg>
);
const CLOUD_ICON: Record<SpeechCloudId, () => React.ReactNode> = {
  openai: () => <Logo kind="codex" />,
  openrouter: () => <Logo kind="openrouter" />,
  xai: () => <XaiMark />,
  elevenlabs: () => <img src="/connectors/elevenlabs.svg" width={16} height={16} alt="" />,
  custom: () => <I.server />,
};

/** The desktop app's calls for this computer (electron/preload.cjs): Apple Speech on a Mac, the microphone order. */
type AppleOnMac = { available: boolean; why: "mac-only" | "needs-macos-26" | "not-in-build" | null; locales: string[]; on: boolean };
type DesktopVoice = { appleSpeech?: () => Promise<AppleOnMac>; setAppleSpeech?: (on: boolean) => Promise<boolean>; appleSpeechTest?: (wav: ArrayBuffer) => Promise<SpeechTestResult>; setMics?: (order: string[]) => Promise<boolean> };
const desktop = (window as Window & { taskdeskApp?: DesktopVoice }).taskdeskApp;
const APPLE = "Apple Speech"; // i18n-ignore (a product name)
const isMac = /Mac/.test(navigator.platform || navigator.userAgent);

export function VoicePage({ flash, server }: { flash: (text: string) => void; server: boolean }) {
  const tr = useT();
  const [s, setS] = useState<SpeechStatus | null>(null);
  // Apple Speech on the Mac the desktop app runs on, while Taskdesk runs on a server (a Mac's own service offers it
  // itself, `s.apple`). Its choice is this Mac's own; every other device keeps the server's.
  const [mac, setMac] = useState<AppleOnMac | null>(null);
  const loadMac = useCallback(() => (server && desktop?.appleSpeech ? desktop.appleSpeech().then(setMac, () => setMac(null)) : Promise.resolve()), [server]);
  useEffect(() => void loadMac(), [loadMac]);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(
    () =>
      api
        .speechStatus()
        .then((x) => {
          setS(x);
          setError(null);
          return x;
        })
        .catch((e) => {
          setError((e as Error).message);
          return null;
        }),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);
  // While a model downloads, look every second.
  const busy = !!s?.models.some((m) => m.state === "downloading" || m.state === "verifying");
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => void load(), 1000);
    return () => clearInterval(t);
  }, [busy, load]);
  // When a download ends the mic may show now (web/Voice.tsx asks again).
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !busy) window.dispatchEvent(new Event(VOICE_SETTING));
    wasBusy.current = busy;
  }, [busy]);

  const current = useRef(s);
  current.current = s;
  const save = async (patch: Partial<SpeechPrefs>) => {
    // Undo (Z): the same keys back to what they were before this click.
    const before = current.current?.prefs;
    if (before) {
      const back = Object.fromEntries(Object.keys(patch).map((k) => [k, before[k as keyof SpeechPrefs]])) as Partial<SpeechPrefs>;
      record(tr("Changed the voice settings"), () => api.speechPrefs(back).then(() => load()));
    }
    try {
      await api.speechPrefs(patch);
      await load();
      window.dispatchEvent(new Event(VOICE_SETTING));
    } catch (e) {
      flash((e as Error).message);
    }
  };
  const useModel = async (id: string) => {
    const before = current.current?.prefs;
    if (before) record(tr("Changed the speech model"), () => api.speechPrefs({ engine: before.engine, model: before.model }).then(() => load()));
    try {
      await api.speechModel(id, "use");
      await load();
      window.dispatchEvent(new Event(VOICE_SETTING));
    } catch (e) {
      flash((e as Error).message);
    }
  };

  if (error && !s) return <Notice tone="danger">{error}</Notice>;
  if (!s) return <Spinner label={tr("Loading")} />;
  const p = s.prefs;
  const here = server ? tr("On this server") : tr("On this computer");
  // The local models worth offering: the catalog's three picks for your languages, the downloaded ones and the one in use.
  const ROLE = { recommended: tr("Recommended"), faster: tr("Faster"), accurate: tr("More accurate") } as const;
  const local = s.models
    .filter((m) => m.role || m.state === "installed" || m.active)
    .sort((a, b) => (a.role ? Object.keys(ROLE).indexOf(a.role) : 9) - (b.role ? Object.keys(ROLE).indexOf(b.role) : 9));
  const serverValue = p.engine === "cloud" && p.cloud ? `cloud:${p.cloud.provider}` : p.engine === "local" && p.model ? `local:${p.model}` : p.engine === "apple" || p.engine === "off" ? p.engine : "";
  const value = mac?.on ? "mac:apple" : serverValue;
  const MAC_WHY = { "needs-macos-26": tr("Needs macOS 26"), "not-in-build": tr("Not in this version of the desktop app yet"), "mac-only": "" } as const;
  const appleOptions: SelectOption[] = mac
    ? [
        { value: "h:mac", label: tr("On this Mac"), heading: true, disabled: true },
        {
          value: "mac:apple",
          label: mac.why ? (
            <span className="speech-opt">
              {APPLE}
              <span className="speech-opt-sub">{MAC_WHY[mac.why]}</span>
            </span>
          ) : (
            APPLE
          ),
          short: APPLE,
          icon: <I.laptop />,
          disabled: !mac.available,
        },
      ]
    : s.apple.available
      ? [{ value: "h:apple", label: tr("On this Mac"), heading: true, disabled: true }, { value: "apple", label: APPLE, icon: <I.laptop /> }]
      : [];
  const options: SelectOption[] = [
    { value: "off", label: tr("Off"), icon: <I.micOff /> },
    ...appleOptions,
    ...(s.supported && local.length
      ? [
          { value: "h:local", label: here, heading: true, disabled: true },
          ...local.map((m) => ({
            value: `local:${m.id}`,
            label: (
              <span className="speech-opt">
                {m.name}
                <span className="speech-opt-sub">{[m.role && ROLE[m.role], formatSize(m.size)].filter(Boolean).join(" · ")}</span>
              </span>
            ),
            short: m.name,
            icon: server ? <I.server /> : <I.laptop />,
            disabled: m.state !== "installed" && !s.canDownload,
          })),
        ]
      : []),
    { value: "h:cloud", label: tr("Cloud"), heading: true, disabled: true },
    ...s.cloud.map((c) => ({ value: `cloud:${c.id}`, label: c.id === "xai" ? "Grok Voice Transcribe" : c.label, icon: CLOUD_ICON[c.id]() })), // i18n-ignore (a product name)
  ];
  const setOnMac = async (on: boolean) => {
    const was = !!mac?.on;
    record(tr("Changed the voice settings"), () => (desktop?.setAppleSpeech?.(was) ?? Promise.resolve()).then(() => loadMac()));
    await desktop?.setAppleSpeech?.(on);
    await loadMac();
  };
  const pick = (v: string) => {
    if (v === "mac:apple") return void setOnMac(true);
    // Another choice: this Mac follows the server's again.
    if (mac?.on) void setOnMac(false);
    if (v === serverValue) return;
    if (v.startsWith("local:")) return void useModel(v.slice(6));
    if (v.startsWith("cloud:")) {
      const provider = v.slice(6) as SpeechCloudId;
      return void save({ engine: "cloud", cloud: { provider, ...(p.cloud?.provider === provider ? { model: p.cloud.model, url: p.cloud.url } : {}) } });
    }
    void save({ engine: v as SpeechPrefs["engine"] });
  };
  const loading = s.models.find((m) => m.active && (m.state === "downloading" || m.state === "verifying"));
  const failed = s.models.find((m) => m.active && m.error);
  const cloud = p.engine === "cloud" && p.cloud ? s.cloud.find((c) => c.id === p.cloud?.provider) : undefined;
  const sub = mac?.on
    ? s.route.engine === "off" || s.route.engine === "none"
      ? tr("This Mac turns your speech into text; the audio stays on it. Your other devices have no speech to text.")
      : tr("This Mac turns your speech into text; the audio stays on it. Your other devices use {name}.", { name: s.route.label })
    : loading
    ? loading.state === "verifying"
      ? tr("Checking {name}…", { name: loading.name })
      : tr("Downloading {name}… {p}%", { name: loading.name, p: downloadPercent(loading.downloaded ?? 0, loading.size) })
    : failed
      ? failed.error
      : tr("Where your speech is turned into text.");

  const transcribe = (
    <>
      <SetRow label={tr("Transcribe with")} sub={sub}>
        <Select ariaLabel={tr("Transcribe with")} className="speech-engine" value={value} placeholder={tr("Not set")} options={options} onChange={pick} withIcon />
      </SetRow>
      {cloud && !mac?.on && <CloudRows s={s} p={p} cloud={cloud} save={save} reload={load} flash={flash} />}
      {(mac?.on || (s.route.engine !== "off" && s.route.engine !== "none")) && <TestRow onMac={!!mac?.on} cleanup={p.cleanup.on} />}
    </>
  );
  const everywhere = (
    <>
      <Languages s={s} save={save} />
      <SetRow label={tr("Silence filtering")} sub={tr("Skip silence and background noise before transcribing.")}>
        <Toggle on={p.filterSilence} label={tr("Silence filtering")} onChange={(on) => void save({ filterSilence: on })} />
      </SetRow>
      <SetRow label={tr("Remove filler words")} sub={tr("Drop “um” and “uh” from transcripts.")}>
        <Toggle on={p.removeFillers} label={tr("Remove filler words")} onChange={(on) => void save({ removeFillers: on })} />
      </SetRow>
      <SetRow label={tr("Clean up transcripts")} sub={tr("Fixes punctuation and spoken corrections with a fast model. Only text, never audio.")}>
        <Toggle on={p.cleanup.on} label={tr("Clean up transcripts")} onChange={(on) => void save({ cleanup: { ...p.cleanup, on } })} />
      </SetRow>
      {p.cleanup.on && <CleanupModel s={s} p={p} save={save} />}
    </>
  );
  const device = desktop?.setMics ? (isMac ? tr("This Mac") : tr("This computer")) : tr("This browser");

  // On a server: what belongs to this device (the engine in the desktop app on a Mac, the microphone) apart from what
  // the server keeps for all your devices. On your own computer everything is this computer's.
  return (
    <div className="speech-page">
      <SetTitle title={tr("Voice##settings section")} />
      {server ? (
        <>
          <h2 className="speech-section first">{device}</h2>
          {mac && <SetGroup>{transcribe}</SetGroup>}
          <Microphones />
          <h2 className="speech-section">{tr("Taskdesk server")}</h2>
          <p className="speech-section-sub">{tr("Kept on the server for all your devices.")}</p>
          <SetGroup>
            {!mac && transcribe}
            {everywhere}
          </SetGroup>
        </>
      ) : (
        <>
          <SetGroup>
            {transcribe}
            {everywhere}
          </SetGroup>
          <Microphones />
        </>
      )}
      <h2 className="speech-section">{tr("Dictionary")}</h2>
      <Dictionary p={p} save={save} />
    </div>
  );
}

/** Settings › Voice › Microphone: this device's microphones in your order; voice input uses the first
 *  one that is connected (web/mics.ts; the desktop app's dictation gets the same order). */
const modelName = (m: string) => (/^(sonnet|haiku|opus)$/.test(m) ? m[0].toUpperCase() + m.slice(1) : m);

/** The clean-up's model: every quick model of the person's providers, the recommended one (a cheap model of the main
 *  provider) preselected; picking it again goes back to automatic. */
function CleanupModel({ s, p, save }: { s: SpeechStatus; p: SpeechPrefs; save: (patch: Partial<SpeechPrefs>) => Promise<unknown> | void }) {
  const tr = useT();
  const rec = s.cleanupDefault ?? null;
  const key = (m: { provider: string; model: string }) => `${m.provider}\u0000${m.model}`;
  const options: SelectOption[] = s.cleanupChoices.flatMap((c) => [
    { value: `h:${c.provider}`, label: c.name, heading: true },
    ...c.models.map((m) => {
      const isRec = !!rec && rec.provider === c.provider && rec.model === m;
      const icon = c.kind === "anthropic" ? <I.server /> : <Logo kind={c.kind} />;
      return { value: key({ provider: c.provider, model: m }), label: isRec ? tr("{model} (Recommended)", { model: modelName(m) }) : modelName(m), short: modelName(m), icon };
    }),
  ]);
  if (!s.cleanupChoices.length) return null;
  const current = p.cleanup.model ?? rec;
  return (
    // Part of the switch above: no line between them (web/css/voice.css).
    <div className="speech-sub-row">
      <SetRow label={tr("Clean-up model")} sub={tr("Recommended: a cheap, fast model of your main AI provider.")}>
        <Select
        withIcon
        ariaLabel={tr("Clean-up model")}
        value={current ? key(current) : ""}
        placeholder={tr("Not set")}
        options={options}
        onChange={(v) => {
          const [provider, model] = v.split("\u0000");
          const auto = !!rec && rec.provider === provider && rec.model === model;
          void save({ cleanup: { ...p.cleanup, model: auto ? null : { provider, model } } });
        }}
      />
      </SetRow>
    </div>
  );
}

function Microphones() {
  const tr = useT();
  const [devices, setDevices] = useState<Mic[] | null>(null);
  const [order, setOrder] = useState(() => loadOrder());
  // Drag to reorder, like a native list: the row follows the pointer, the others slide out of its way, and the order
  // changes on release. Pointer events (mouse, touch, pen) instead of HTML drag and drop (its ghost image and gap line
  // felt clunky). `dy`: how far the row moved; `h`: a row's height, the step for the target place.
  const [drag, setDrag] = useState<{ from: number; startY: number; dy: number; h: number } | null>(null);
  const refresh = useCallback(async () => {
    try {
      setDevices(((await navigator.mediaDevices?.enumerateDevices()) ?? []) as Mic[]);
    } catch {
      setDevices([]);
    }
  }, []);
  useEffect(() => {
    void refresh();
    navigator.mediaDevices?.addEventListener?.("devicechange", refresh);
    return () => navigator.mediaDevices?.removeEventListener?.("devicechange", refresh);
  }, [refresh]);
  if (!devices) return null;
  const list = mergeOrder(order, devices);
  const connected = new Set([DEFAULT_MIC, ...realInputs(devices).map((d) => d.label)]);
  const inUse = firstMic(list, devices).entry;
  // Without the microphone permission the browser names no microphone.
  const unnamed = devices.some((d) => d.kind === "audioinput" && !d.label);
  const change = (next: string[]) => {
    const before = order;
    record(tr("Changed the microphone order"), () => {
      saveOrder(before);
      setOrder(before);
      void desktop?.setMics?.(before);
    });
    saveOrder(next);
    setOrder(next);
    void desktop?.setMics?.(next);
  };
  const targetOf = (d: { from: number; dy: number; h: number }) => Math.max(0, Math.min(list.length - 1, d.from + Math.round(d.dy / d.h)));
  // Where each row is drawn while a row is dragged: the dragged one under the pointer, the ones it passed one step back.
  const shiftOf = (i: number): CSSProperties | undefined => {
    if (!drag) return undefined;
    if (i === drag.from) return { transform: `translateY(${Math.max(-drag.from * drag.h, Math.min((list.length - 1 - drag.from) * drag.h, drag.dy))}px)` };
    const to = targetOf(drag);
    if (drag.from < i && i <= to) return { transform: `translateY(${-drag.h}px)` };
    if (to <= i && i < drag.from) return { transform: `translateY(${drag.h}px)` };
    return undefined;
  };
  const allow = async () => {
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: true });
      st.getTracks().forEach((t) => t.stop());
    } catch {}
    void refresh();
  };
  return (
    <SetGroup>
      <div className="speech-dict-head speech-mic-head">
        <span className="set-label set-label-2">
          <span>{tr("Microphone")}</span>
          <span className="set-sub">{tr("Voice input uses the first connected microphone in this list.")}</span>
        </span>
        <Button size="sm" variant="ghost" onClick={() => void refresh()} aria-label={tr("Look for microphones again")} data-tip={tr("Look for microphones again")}>
          <I.refresh />
        </Button>
      </div>
      <ol className={drag ? "speech-mics sorting" : "speech-mics"}>
        {list.map((m, i) => (
          <li
            key={m}
            className={[connected.has(m) ? "" : "gone", drag?.from === i ? "dragging" : ""].filter(Boolean).join(" ")}
            style={shiftOf(i)}
            onPointerDown={(e) => {
              if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              setDrag({ from: i, startY: e.clientY, dy: 0, h: e.currentTarget.getBoundingClientRect().height });
            }}
            onPointerMove={(e) => drag?.from === i && setDrag({ ...drag, dy: e.clientY - drag.startY })}
            onPointerUp={() => {
              if (drag?.from !== i) return;
              const to = targetOf(drag);
              setDrag(null);
              if (to !== drag.from) change(dropEntry(list, drag.from, to > drag.from ? to + 1 : to));
            }}
            onPointerCancel={() => setDrag(null)}
          >
            <span className="speech-mic-n">{i + 1}</span>
            <span className="speech-mic-name">
              <span className="speech-mic-label">{m === DEFAULT_MIC ? tr("System default") : m}</span>
              {m === inUse && <Badge tone="ok" size="sm">{tr("In use")}</Badge>}
              {!connected.has(m) && <Badge size="sm">{tr("Not connected")}</Badge>}
            </span>
            <span className="speech-mic-grip" aria-hidden="true" data-tip={tr("Drag to change the order")}>
              <I.grip />
            </span>
            <IconButton size="xs" className="speech-mic-btn" disabled={i === 0} label={tr("Move up")} onClick={() => change(moveEntry(list, i, -1))}>
              <I.arrowUp />
            </IconButton>
            <IconButton size="xs" className="speech-mic-btn down" disabled={i === list.length - 1} label={tr("Move down")} onClick={() => change(moveEntry(list, i, 1))}>
              <I.arrowUp />
            </IconButton>
            {m === DEFAULT_MIC ? (
              <span className="speech-mic-btn-space" />
            ) : (
              <IconButton size="xs" className="speech-mic-btn" label={tr("Remove {name}", { name: m })} onClick={() => change(list.filter((x) => x !== m))}>
                <I.close />
              </IconButton>
            )}
          </li>
        ))}
      </ol>
      {unnamed && (
        <div className="speech-mic-allow">
          <Button size="sm" variant="ghost" onClick={() => void allow()}>
            {tr("Allow the microphone to list them by name")}
          </Button>
        </div>
      )}
    </SetGroup>
  );
}

/** A switch on the right of a row with a description (SetSwitch has no description line). */
function Toggle({ on, label, onChange }: { on: boolean; label: string; onChange: (on: boolean) => void }) {
  return <input type="checkbox" role="switch" className="switch" aria-label={label} checked={on} onChange={(e) => onChange(e.target.checked)} />;
}

function CloudRows({ s, p, cloud, save, reload, flash }: { s: SpeechStatus; p: SpeechPrefs; cloud: SpeechStatus["cloud"][number]; save: (patch: Partial<SpeechPrefs>) => Promise<void>; reload: () => Promise<unknown>; flash: (t: string) => void }) {
  const tr = useT();
  const [key, setKey] = useState("");
  const [url, setUrl] = useState(p.cloud?.url ?? "");
  const saveKey = async () => {
    try {
      await api.speechKey(cloud.id, key);
      setKey("");
      await reload();
      window.dispatchEvent(new Event(VOICE_SETTING));
      flash(key.trim() ? tr("Key saved") : tr("Key removed"));
    } catch (e) {
      flash((e as Error).message);
    }
  };
  return (
    <>
      {cloud.id === "custom" && (
        <SetRow label={tr("Address")} sub={tr("An OpenAI-compatible speech-to-text server, e.g. http://localhost:8000/v1")}>
          <input className="set-input" value={url} placeholder="http://localhost:8000/v1" onChange={(e) => setUrl(e.target.value)} onBlur={() => url !== (p.cloud?.url ?? "") && void save({ cloud: { provider: cloud.id, url } })} aria-label={tr("Address")} />
        </SetRow>
      )}
      {s.keysHere ? (
        <SetRow label={tr("{name} key", { name: cloud.label })} sub={cloud.hasKey ? tr("Saved. Type a new one to replace it.") : cloud.id === "custom" ? tr("Only if your server needs one.") : tr("Needed to transcribe with {name}.", { name: cloud.label })}>
          <form
            className="row-form"
            onSubmit={(e) => {
              e.preventDefault();
              void saveKey();
            }}
          >
            <input className="set-input" type="password" autoComplete="off" value={key} placeholder={cloud.hasKey ? "••••••••" : cloud.key} onChange={(e) => setKey(e.target.value)} aria-label={tr("{name} key", { name: cloud.label })} />
            <Button type="submit" size="sm" disabled={!key.trim()}>
              {tr("Save")}
            </Button>
          </form>
        </SetRow>
      ) : (
        <SetRow label={tr("{name} key", { name: cloud.label })} sub={cloud.hasKey ? tr("Saved") : tr("On this server the key goes into /etc/taskdesk/env as TASKDESK_SECRET_{name}", { name: cloud.key })} />
      )}
    </>
  );
}

/** Test: record a few words and see what the engine and the clean-up make of them, and how long each took. On a Mac
 *  with Apple Speech on, the desktop app does it (electron/dictation.cjs `appleTest`), else the server. */
function TestRow({ onMac, cleanup }: { onMac: boolean; cleanup: boolean }) {
  const tr = useT();
  const [state, setState] = useState<"idle" | "recording" | "working">("idle");
  const [level, setLevel] = useState(0);
  const [result, setResult] = useState<SpeechTestResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Recorder | null>(null);
  useEffect(() => () => rec.current?.cancel(), []);
  const start = async () => {
    setResult(null);
    setError(null);
    const r = new Recorder(setLevel);
    try {
      await r.start();
    } catch (e) {
      return setError((e as Error).message || tr("The microphone is not allowed."));
    }
    rec.current = r;
    setState("recording");
  };
  const stop = async () => {
    const r = rec.current;
    rec.current = null;
    if (!r) return;
    setState("working");
    try {
      const { wav, heard } = await r.stop();
      if (!heard) throw new Error(tr("Nothing heard. Speak a little louder or check the microphone."));
      setResult(onMac && desktop?.appleSpeechTest ? await desktop.appleSpeechTest(await wav.arrayBuffer()) : await api.speechTest(wav));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setState("idle");
      setLevel(0);
    }
  };
  const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
  const changed = !!result && cleanup && result.text.trim() !== result.raw.trim();
  return (
    <div className="speech-test">
      <SetRow label={tr("Test it")} sub={state === "recording" ? tr("Speak now, then press Stop.") : tr("Record a few words and see the text.")}>
        {state === "recording" ? (
          <Button size="sm" onClick={() => void stop()}>
            <span className="speech-test-level" style={{ "--level": level } as CSSProperties} />
            {tr("Stop")}
          </Button>
        ) : (
          <Button size="sm" disabled={state === "working"} onClick={() => void start()}>
            {state === "working" ? <Spinner /> : <I.mic />}
            {state === "working" ? tr("Transcribing…") : tr("Record")}
          </Button>
        )}
      </SetRow>
      {error && <p className="speech-test-out speech-test-error">{error}</p>}
      {result && (
        <div className="speech-test-out">
          <p className="speech-test-text">{result.text || result.raw || tr("(no text)")}</p>
          {changed && (
            <p className="speech-test-raw">
              {tr("Before the clean-up:")} {result.raw}
            </p>
          )}
          <p className="speech-test-meta">
            {[result.engine, result.language, tr("{s} to text", { s: secs(result.ms) }), cleanup && result.raw ? tr("{s} clean-up", { s: secs(result.cleanupMs) }) : ""].filter(Boolean).join(" · ")}
          </p>
        </div>
      )}
    </div>
  );
}

/** The languages you speak. None picked: only the app's language. One: always transcribed as that language. Several:
 *  the engine detects which of them you speak. */
function Languages({ s, save }: { s: SpeechStatus; save: (patch: Partial<SpeechPrefs>) => Promise<void> }) {
  const tr = useT();
  const [lang] = useLang();
  const names = new Intl.DisplayNames([langLocale(lang)], { type: "language" });
  const nameOf = (code: string) => {
    try {
      return names.of(code) ?? code;
    } catch {
      return code;
    }
  };
  const app = s.appLanguage ?? lang;
  const mine = s.prefs.languages.length ? s.prefs.languages : [app];
  const setLanguages = (next: string[]) => void save({ languages: next.length === 1 && next[0] === app ? [] : next, language: "auto" });
  const options: SelectOption[] = speechLanguageChoices(s.models, mine)
    .map((code) => ({ value: code, label: nameOf(code) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const sub =
    mine.length === 1
      ? tr("Always transcribed as {lang}. Add a language if you also speak another one.", { lang: nameOf(mine[0]) })
      : tr("Taskdesk detects which of these languages you speak.");
  return (
    <div className="speech-langs">
      <SetRow label={tr("Languages")} sub={sub}>
        <Select ariaLabel={tr("Add a language")} value="" placeholder={tr("Add a language")} options={options} onChange={(v) => setLanguages([...mine, v])} />
      </SetRow>
      <div className="speech-words">
        {mine.map((code) => (
          <span className="speech-word" key={code}>
            {nameOf(code)}
            {mine.length > 1 && (
              <IconButton size="xs" className="speech-word-x" label={tr("Remove {name}", { name: nameOf(code) })} onClick={() => setLanguages(mine.filter((x) => x !== code))}>
                <I.close />
              </IconButton>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}

function Dictionary({ p, save }: { p: SpeechPrefs; save: (patch: Partial<SpeechPrefs>) => Promise<void> }) {
  const tr = useT();
  const [term, setTerm] = useState("");
  const add = () => {
    const t = term.trim();
    if (!t || p.words.some((w) => w.term.toLowerCase() === t.toLowerCase())) return setTerm("");
    setTerm("");
    void save({ words: [...p.words, { term: t, aliases: [] }] });
  };
  return (
    <SetGroup>
      <div className="speech-dict-head">
        <span className="set-label set-label-2">
          <span>{tr("Your dictionary")}</span>
          <span className="set-sub">{tr("Names and terms to spell your way.")}</span>
        </span>
      </div>
      <form
        className="speech-dict-add"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input className="set-input" value={term} placeholder={tr("Add a word or name")} aria-label={tr("Add a word or name")} onChange={(e) => setTerm(e.target.value)} />
        <Button type="submit" size="sm" disabled={!term.trim()}>
          {tr("Add")}
        </Button>
      </form>
      {p.words.length > 0 && (
        <div className="speech-words">
          {p.words.map((w) => (
            <span className="speech-word" key={w.term}>
              {w.term}
              <IconButton size="xs" className="speech-word-x" label={tr("Remove {name}", { name: w.term })} onClick={() => void save({ words: p.words.filter((x) => x.term !== w.term) })}>
                <I.close />
              </IconButton>
            </span>
          ))}
        </div>
      )}
    </SetGroup>
  );
}
