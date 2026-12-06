// Settings › Usage (⇧U): where the Claude capacity went, from the service's usage ledger (GET /api/usage).
// Shares per person (admins only), per kind (task turns, workflow runs, subagents, orchestrator, …), per category
// (coding, ops, …: a small model on OpenRouter sorts each task) and per model, the reasons the limits fill fast, and
// the tasks that cost most. Cost is the list price of the tokens (a price list the service fetches every 12 hours,
// server/prices.ts): for Claude accounts it measures how fast the limits fill, not money. "Actually paid" is the money:
// the calls paid per use (OpenRouter, an API key, a custom endpoint) plus the Claude accounts' monthly fees, spread over
// the days shown (server/fees.ts; the fees are set in the Subscriptions group).
import { useEffect, useState } from "react";
import { api, type UsageShare, type UsageSummary } from "./api.ts";
import { SetGroup, SetTitle } from "./Settings.tsx";
import { personColor } from "./team.ts";

const money = (x: number) => (x >= 100 ? `$${Math.round(x).toLocaleString("en")}` : `$${x.toFixed(x >= 10 ? 0 : 2)}`);
const pct = (x: number) => `${Math.round(x * 100)} %`;
const kTok = (x: number) => `${Math.round(x / 1000)}k`;
const ago = (t: number) => {
  const h = (Date.now() - t) / 3_600_000;
  return h < 1 ? "less than an hour ago" : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`;
};
const priceNote = (s: UsageSummary) => (s.prices.fetched ? `Prices from OpenRouter's model list, updated ${ago(s.prices.fetched)} (every 12 h).` : "Built-in Claude prices: the price list was not fetched yet.");

function Bars({ rows, color, tip }: { rows: UsageShare[]; color?: (id: string) => string | undefined; tip?: (r: UsageShare) => string }) {
  const max = Math.max(...rows.map((r) => r.cost), 0) || 1;
  return (
    <>
      {rows.map((r) => (
        <div key={r.id} className="mrow ubar-row" data-tip={tip ? tip(r) : `${r.calls.toLocaleString("en")} calls · ${money(r.cost)}`}>
          <span className="ubar-label">{r.label}</span>
          <span className="ubar-line">
            <span style={{ width: `${(r.cost / max) * 100}%`, background: color?.(r.id) }} />
          </span>
          <span className="ubar-val">
            {pct(r.share)} <span className="muted">· {money(r.cost)}</span>
          </span>
        </div>
      ))}
    </>
  );
}

/** The cost split the page shows (the parts add up to the total cost); the order is the one a reader expects. */
const COST_PARTS: { id: keyof UsageSummary["stats"]["parts"]; label: string }[] = [
  { id: "cacheRead", label: "Reading the prompt cache" },
  { id: "cacheWrite", label: "Writing the prompt cache" },
  { id: "output", label: "The answers" },
  { id: "input", label: "New input" },
];

function Daily({ s }: { s: UsageSummary }) {
  const max = Math.max(...s.daily.map((d) => d.cost), 0) || 1;
  const people = [...new Set(s.daily.flatMap((d) => Object.keys(d.byPerson)))];
  const changeDay = s.change ? new Date(s.change.at).toISOString().slice(0, 10) : null;
  return (
    <div className="udaily">
      {s.daily.map((d) => (
        <div key={d.day} className={`udaily-col ${d.day === changeDay ? "change" : ""}`} data-tip={`${d.day}: ${money(d.cost)} list price${d.paid ? `, ${money(d.paid)} paid` : ""}${people.length > 1 ? " · " + people.map((p) => `${s.people.find((x) => x.id === p)?.label ?? p} ${money(d.byPerson[p] ?? 0)}`).join(", ") : ""}`}>
          <span className="udaily-stack" style={{ height: `${(d.cost / max) * 100}%` }}>
            {people.map((p) => (
              <span key={p} style={{ flex: d.byPerson[p] ?? 0, background: people.length > 1 ? personColor(p) : undefined }} />
            ))}
          </span>
          <span className="udaily-day">{d.day.slice(8)}</span>
        </div>
      ))}
    </div>
  );
}

/** The Claude accounts with their fee a month: what the subscriptions add to "actually paid" in the days shown. */
function Subscriptions({ s, onChange }: { s: UsageSummary; onChange: () => void }) {
  const total = s.fees.reduce((x, f) => x + (f.monthly ?? 0), 0);
  return (
    <SetGroup
      title="Subscriptions"
      tip={`What each Claude account costs a month. It counts into "actually paid", spread over the ${s.days} days shown.`}
      note={s.fees.some((f) => f.monthly === null) ? (s.feesEditable ? "Enter what each account costs a month (e.g. 200 for Max 20x)." : "An admin enters what each account costs a month.") : `${money(total)} a month in total.`}
    >
      {s.fees.map((f) => (
        <div key={f.id} className="mrow ubar-row">
          <span className="ubar-label">{f.label}</span>
          <span className="mrow-fill" />
          {s.feesEditable ? <FeeInput id={f.id} monthly={f.monthly} onSaved={onChange} /> : <span className="ubar-val">{f.monthly === null ? "not set" : `${money(f.monthly)} a month`}</span>}
          <span className="ubar-val" data-tip={`Its part of the ${s.days} days`}>
            {money(f.inPeriod)}
          </span>
        </div>
      ))}
    </SetGroup>
  );
}

function FeeInput({ id, monthly, onSaved }: { id: string; monthly: number | null; onSaved: () => void }) {
  const [v, setV] = useState(monthly === null ? "" : String(monthly));
  const [err, setErr] = useState("");
  useEffect(() => setV(monthly === null ? "" : String(monthly)), [monthly]);
  const save = () => {
    if (v.trim() === (monthly === null ? "" : String(monthly))) return;
    api
      .usageFee(id, v.trim() || null)
      .then(() => (setErr(""), onSaved()))
      .catch((e: Error) => setErr(e.message));
  };
  return (
    <span className="ufee" data-tip={err || "Dollars a month. Enter saves."}>
      $
      <input
        className="set-input ufee-input"
        inputMode="decimal"
        value={v}
        placeholder="a month"
        onChange={(e) => setV(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
        aria-label="Fee a month in dollars"
        aria-invalid={!!err}
      />
    </span>
  );
}

export function UsagePage({ onOpenTask }: { onOpenTask?: (id: string) => void }) {
  const [days, setDays] = useState(7);
  const [s, setS] = useState<UsageSummary | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const costParts: UsageShare[] = s
    ? COST_PARTS.map((p) => {
        const cost = s.stats.parts[p.id];
        return { id: p.id, label: p.label, cost, share: s.total.cost ? cost / s.total.cost : 0, calls: 0 };
      })
    : [];
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      api
        .usage(days)
        .then((r) => {
          if (!live) return;
          setS(r);
          setError("");
          // The classifier sorts new tasks in the background: look again shortly.
          if (r.classifying) timer = setTimeout(load, 5000);
        })
        .catch((e: Error) => live && setError(e.message));
    void load();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [days, reload]);
  return (
    <>
      <SetTitle title="Usage">
        <span className="seg">
          {[7, 14, 30].map((d) => (
            <button key={d} className={d === days ? "on" : ""} onClick={() => setDays(d)}>
              {d} days
            </button>
          ))}
        </span>
      </SetTitle>
      {error && <p className="muted">{error}</p>}
      {!s && !error && <p className="muted">Loading…</p>}
      {s && (
        <>
          <div className="usum">
            <div data-tip={`What all these tokens cost at list price. For Claude accounts it shows how fast the limits fill, not money. ${priceNote(s)}`}>
              <b>{money(s.total.cost)}</b>
              <span className="muted">list price · {s.scope === "all" ? "everyone" : "your tasks"}</span>
            </div>
            <div data-tip={`Money really spent in these ${s.days} days: the subscriptions of the Claude accounts (their fee a month, spread over the days) ${money(s.total.subscriptions)} + calls paid per use (OpenRouter, an API key, a custom endpoint) ${money(s.total.perUse)}. Local models are free. ${priceNote(s)}`}>
              <b>{money(s.total.paid)}</b>
              <span className="muted">actually paid{s.fees.some((f) => f.monthly === null) ? " · fees missing" : ""}</span>
            </div>
            <div>
              <b>{s.total.calls.toLocaleString("en")}</b>
              <span className="muted">model calls</span>
            </div>
            {s.change && s.change.afterHours >= 6 && (
              <div data-tip="Compaction at 400k, cache-stable workflow runs and the Opus/Sonnet router went live on 3 Dec.">
                <b>
                  {money(s.change.beforePerDay)} → {money(s.change.afterPerDay)}
                </b>
                <span className="muted">a day, before → since 3 Dec</span>
              </div>
            )}
          </div>
          <SetGroup title="Per day">
            <Daily s={s} />
          </SetGroup>
          {s.scope === "all" && s.people.length > 1 && (
            <SetGroup title="Per person">
              <Bars rows={s.people} color={(id) => personColor(id)} />
            </SetGroup>
          )}
          {s.fees.length > 0 && <Subscriptions s={s} onChange={() => setReload((n) => n + 1)} />}
          {s.paid.length > 0 && (
            <SetGroup title="Paid per use" tip={`What the calls paid per use cost, per model. ${priceNote(s)}`}>
              <Bars rows={s.paid} />
            </SetGroup>
          )}
          <SetGroup title="Per kind" tip="Task turns: your tasks' own sessions. Workflow runs: scheduled runs. Orchestrator and router calls are recorded from 3 Dec on.">
            <Bars rows={s.kinds} />
          </SetGroup>
          <SetGroup title="Per category" note={s.classifying ? "Sorting new tasks…" : undefined} tip="A small model on OpenRouter sorts each task once.">
            <Bars rows={s.categories} />
          </SetGroup>
          <SetGroup title="Why the limits fill fast">
            <div className="mrow ubar-row">
              <span className="ubar-label">Opus and Fable</span>
              <span className="ubar-val">{pct(s.stats.opusShare)} of cost</span>
            </div>
            <div className="mrow ubar-row" data-tip="Every call sends the whole context again; above 400k a call costs 2–3× a 100k call.">
              <span className="ubar-label">Calls above 400k context</span>
              <span className="ubar-val">
                {pct(s.stats.over400kCalls)} of calls · {pct(s.stats.over400k)} of cost
              </span>
            </div>
            <div className="mrow ubar-row">
              <span className="ubar-label">Average context per call</span>
              <span className="ubar-val">{kTok(s.stats.avgContext)}</span>
            </div>
            <div className="mrow ubar-row" data-tip="Share of input tokens read from the prompt cache (cheap). The rest is written to the cache or sent new.">
              <span className="ubar-label">Cache hits</span>
              <span className="ubar-val">{pct(s.stats.cacheHit)}</span>
            </div>
            <Bars rows={s.stats.contexts.filter((c) => c.calls).map((c) => ({ id: c.label, label: `${c.label} · ${money(c.perCall)}/call`, cost: c.cost, share: s.total.cost ? c.cost / s.total.cost : 0, calls: c.calls }))} />
          </SetGroup>
          <SetGroup title="What the cost pays for" tip="The list price split by what a call paid for. A long session pays mostly for reading and writing its prompt cache, not for the answers.">
            <Bars rows={costParts} tip={(r) => `${money(r.cost)} of ${money(s.total.cost)}`} />
            <div className="mrow ubar-row" data-tip="Scheduled runs and long agents between 00:00 and 07:00: they fill the limits while nobody watches.">
              <span className="ubar-label">Night work (00:00–07:00)</span>
              <span className="ubar-val">{pct(s.stats.night)}</span>
            </div>
          </SetGroup>
          <SetGroup title="Top tasks">
            {s.top.map((t) => (
              <div key={t.id} className={`mrow utop ${onOpenTask && !t.id.includes(":") ? "link" : ""}`} onClick={() => onOpenTask && !t.id.includes(":") && onOpenTask(t.id)}>
                <div className="mrow-main">
                  {s.scope === "all" && t.person && <span className="udot" style={{ background: personColor(t.person) }} data-tip={s.people.find((p) => p.id === t.person)?.label} />}
                  <span className="mrow-name">{t.title}</span>
                  <span className="mrow-fill" />
                  <span className="badge">{s.categories.find((c) => c.id === t.category)?.label ?? t.category}</span>
                  <b className="utop-cost">{money(t.cost)}</b>
                </div>
                <div className="utop-why muted">
                  {t.why} · {t.calls.toLocaleString("en")} calls · {kTok(t.avgContext)} avg · {pct(t.cacheHit)} cache hits
                </div>
              </div>
            ))}
          </SetGroup>
        </>
      )}
    </>
  );
}
