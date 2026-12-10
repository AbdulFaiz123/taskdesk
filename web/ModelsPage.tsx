// ⇧A on a shared server: Models. The head (Add provider · A on the right), what new tasks use, then Providers: one
// section per vendor (Claude accounts, Google, OpenAI, open source; vendors.ts), all as equals: only sections with
// something in them, ready ones first, then by name (`vendorOrder`). Each provider and account is a ProviderCard, the
// same card as on a computer (AccountSwitch): its status badge, plan, status line and usage bars, and its ⋯ menu
// (order, cap, sharing, key, edit, remove). Your subscriptions below. One Add button adds any of them, Claude too.
import { I } from './icons.tsx';
import { Fragment, type KeyboardEvent, useCallback, useEffect, useRef, useState } from 'react';
import { record } from './undo.ts';
import { api, logoKey, signsIn, urlEditable, type Model, type ProviderKind, type ProviderStatus, type RouteMode, type TeamAccount, type Use } from './api.ts';
import { SubscriptionOrder, type OrderHandle } from './SubscriptionOrder.tsx';
import { KIND_INFO, UsageBars, WinBars, resetText } from './dialogs.tsx';
import { ProviderCard } from './ProviderCard.tsx';
import { ProviderWizard } from './ProviderWizard.tsx';
import { Logo } from './Logo.tsx';
import { ModelPicker } from './ModelPicker.tsx';
import { AUTO_PICK, isAutoPick, modelName, modelsUseRev, refreshModels, seedModels, setCachedUse, useModels } from './Models.tsx';
import { AddAccount, Sharing, typing, useKeys } from './Team.tsx';
import { amAdmin, moveInOrder, myId, sortByRank } from './team.ts';
import { CloseButton, Surface } from './surface.tsx';
import { rowMenuOpen, type Item } from './RowMenu.tsx';
import { t, useT } from './i18n.ts';
import { NO_PROVIDER, byVendor, providerGroups, providerLimit, providerWins, vendorOrder, type Section } from './vendors.ts';
import { Badge, Button, Notice, Segmented } from "./ui.tsx";
import { SetTitle } from './Settings.tsx';

/** Automatic's modes (server/modelroute.ts, RouteMode). */
const ROUTE_MODE_INFO: Record<RouteMode, { label: string; tip: string }> = {
  economy: { label: 'Economy', tip: 'More tasks on the fast model (Sonnet, the Codex default, Gemini Flash): only clearly hard work gets the strong one' }, // i18n-ignore: translated where shown
  balanced: { label: 'Balanced', tip: 'The fast model only when the router is sure the task is small; in doubt the strong one (Opus, the most capable GPT, Gemini Pro)' }, // i18n-ignore: translated where shown
  quality: { label: 'Quality', tip: 'Every task on the strong model (Opus, the most capable GPT, Gemini Pro)' }, // i18n-ignore: translated where shown
};

/** The text of an account's usage cap, e.g. "5 h 80 % · week 90 %"; empty when it has none. */
const capText = (cap: TeamAccount['cap']) =>
  [cap?.fiveHour ? `5 h ${cap.fiveHour} %` : '', cap?.sevenDay ? t('week {pct} %', { pct: cap.sevenDay }) : ''].filter(Boolean).join(' · ');

/** The usage cap of a Claude account: up to how much of each window its tasks use; then they go on with the next account. */
function CapForm({ a, onSave, onCancel }: { a: TeamAccount; onSave: (cap: { fiveHour: number | null; sevenDay: number | null }) => void; onCancel: () => void }) {
  const tr = useT();
  const [five, setFive] = useState(a.cap?.fiveHour ? String(a.cap.fiveHour) : '');
  const [week, setWeek] = useState(a.cap?.sevenDay ? String(a.cap.sevenDay) : '');
  const num = (v: string) => (v.trim() ? Number(v) : null);
  const bad = (v: string) => !!v.trim() && !(/^\d{1,2}$/.test(v.trim()) && Number(v) >= 1);
  const invalid = bad(five) || bad(week);
  const save = () => !invalid && onSave({ fiveHour: num(five), sevenDay: num(week) });
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Enter') (e.preventDefault(), save());
    if (e.key === 'Escape') (e.preventDefault(), e.stopPropagation(), onCancel());
  };
  return (
    <div className="mrow-form cap-form">
      <span className="muted small">{tr("Stop using this account at")}</span>
      <label>
        <input className="plain" inputMode="numeric" autoFocus value={five} onChange={(e) => setFive(e.target.value)} onKeyDown={keys} placeholder="–" aria-label={tr("5-hour cap in percent")} />
        {tr("% of 5 h")}
      </label>
      <label>
        <input className="plain" inputMode="numeric" value={week} onChange={(e) => setWeek(e.target.value)} onKeyDown={keys} placeholder="–" aria-label={tr("Weekly cap in percent")} />
        {tr("% of the week")}
      </label>
      <span className="mrow-fill" />
      <Button variant="ghost" size="sm" onClick={onCancel}>
        {tr("Cancel")}
      </Button>
      <Button variant="primary" size="sm" disabled={invalid} onClick={save} tip={tr("Empty: no cap, up to the limit")}>
        {tr("Save")}
      </Button>
    </div>
  );
}

function accountState(a: TeamAccount): { text: string; tone: '' | 'now' | 'bad' } | null {
  if (a.expired) return { text: t('Sign-in expired'), tone: 'bad' };
  if (!a.hasToken) return { text: t('No token'), tone: 'bad' };
  if (a.problem) return { text: t('Skipped'), tone: 'bad' };
  if (a.limitedUntil) return { text: t('Limited · {reset}', { reset: resetText(a.limitedUntil) }), tone: 'bad' };
  if (a.capped) return { text: a.capped.until ? t('At its cap · {reset}', { reset: resetText(a.capped.until) }) : t('At its cap'), tone: 'bad' };
  if (a.active) return { text: t('In use'), tone: 'now' };
  return null;
}

function providerState(p: ProviderStatus, limit: { resetsAt: number | null } | null): { text: string; tone: 'ok' | 'bad' } {
  if (!p.ready) return { text: t('Not ready'), tone: 'bad' };
  if (limit) return { text: limit.resetsAt ? t('Limited · {reset}', { reset: resetText(limit.resetsAt) }) : t('Limited'), tone: 'bad' };
  return { text: t('Ready'), tone: 'ok' };
}

/** `onSignIn`: opens a provider's own sign-in (Codex: ChatGPT, Antigravity: Google) in the app's terminal; it runs as
 * the person on a shared server. */
export function ModelsPage({ onClose, onSaved, onSignIn }: { onClose: () => void; onSaved: (message: string) => void; onSignIn?: (label: string, call: () => Promise<{ terminalId: string }>) => void }) {
  const tr = useT();
  const cached = useModels();
  const [accounts, setAccounts] = useState<TeamAccount[] | null>(null);
  const [providers, setProviders] = useState<ProviderStatus[]>(() => cached.providers);
  const [models, setModels] = useState<Model[]>(() => cached.models);
  const [use, setUse] = useState<Use>(() => cached.use);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [sharing, setSharing] = useState<string | null>(null);
  const [capFor, setCapFor] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ again?: TeamAccount } | null>(null);
  const [addKind, setAddKind] = useState<ProviderKind | 'any' | null>(null);
  const [picker, setPicker] = useState(false);
  const [keyFor, setKeyFor] = useState<string | null>(null);
  const [keyValue, setKeyValue] = useState('');
  const [edit, setEdit] = useState<{ id: string; name: string; baseUrl: string; key: string; keyless: boolean; models: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<RouteMode>('balanced');
  const admin = amAdmin();
  const me = myId();
  const orderRef = useRef<OrderHandle>(null);

  const loadProviders = useCallback(() => {
    const rev = modelsUseRev();
    Promise.all([api.providers(), api.models()])
      .then(([r, m]) => {
        setProviders(r.providers);
        setModels(m);
        if (rev === modelsUseRev()) setUse(r.use);
        seedModels(m, r.providers, r.use, rev);
      })
      .catch((e) => setError((e as Error).message));
  }, []);
  const load = useCallback(
    (refresh?: unknown) => {
      setLoading(true);
      api
        .teamAccounts(refresh === true)
        .then((a) => (setAccounts(a), setError('')))
        .catch((e) => setError((e as Error).message))
        .finally(() => setLoading(false));
      loadProviders();
    },
    [loadProviders],
  );
  useEffect(load, [load]);
  useEffect(() => {
    api.settings().then((s) => setMode(s.routeMode ?? 'balanced'), () => {});
  }, []);
  const pickMode = (m: RouteMode) => {
    if (m === mode) return;
    const was = mode;
    setMode(m);
    record(tr('Automatic: {mode}', { mode: tr(ROUTE_MODE_INFO[m].label) }), () => {
      setMode(was);
      return api.saveSettings({ routeMode: was });
    });
    api.saveSettings({ routeMode: m }).then(() => onSaved(tr('Automatic: {mode}.', { mode: tr(ROUTE_MODE_INFO[m].label) })), (e) => (setMode(was), fail(e)));
  };

  const usable = sortByRank((accounts ?? []).filter((a) => a.mayUse));
  const notShared = (accounts ?? []).filter((a) => !a.mayUse);
  const others = providers.filter((p) => p.id !== 'claude');
  // Every vendor as an equal (vendors.ts): the Claude accounts only once there is one, like any other section.
  type Shown = Section & { list: ProviderStatus[] };
  const sections: Shown[] = vendorOrder([
    ...((accounts ?? []).length ? [{ id: 'claude' as const, label: 'Claude', ready: usable.length > 0, list: [] }] : []),
    ...byVendor(others).map(({ vendor, providers: list }) => ({ id: vendor.id, label: tr(vendor.label), ready: list.some((p) => p.ready), list })),
  ]);
  const current = use ?? cached.use;
  const fail = (e: unknown) => setError((e as Error).message);
  const providersChanged = () => (loadProviders(), void refreshModels());
  const reorder = (id: string, delta: number) => {
    const ids = moveInOrder(
      usable.map((a) => a.id),
      id,
      delta,
    );
    if (ids.join() === usable.map((a) => a.id).join()) return;
    const before = usable.map((a) => a.id);
    record(tr('Changed the order of the Claude accounts'), () => api.accountOrder(before).then(() => load()));
    setAccounts((all) => all && all.map((a) => (ids.includes(a.id) ? { ...a, rank: ids.indexOf(a.id) } : a)));
    api.accountOrder(ids).then(() => load(), fail);
  };
  const removeAccount = (a: TeamAccount) => {
    // Instant: the row goes at once; a failure reloads the list with the error.
    setAccounts((l) => l?.filter((x) => x.id !== a.id) ?? l);
    api.accountRemove(a.id).then(() => onSaved(tr('{name} removed.', { name: a.name })), fail).finally(() => load());
  };
  const removeProvider = (p: ProviderStatus) => {
    setProviders((l) => l.filter((x) => x.id !== p.id));
    api.removeProvider(p.id).then(() => onSaved(tr('{name} removed.', { name: p.name })), fail).finally(providersChanged);
  };
  const pickDefault = (p: { provider: string; model: string }) => {
    setPicker(false);
    setUse(p);
    setCachedUse(p);
    api
      .use(p.provider, p.model)
      .then((r) => (void refreshModels(), onSaved(`${tr('New tasks run on {model}.', { model: modelName(models, providers, p) })}${r.resumed ? ` ${r.resumed > 1 ? tr('{n} waiting tasks go on.', { n: r.resumed }) : tr('{n} waiting task goes on.', { n: r.resumed })}` : ''}`)))
      .catch((e) => (void refreshModels(), fail(e)));
  };
  const saveKey = (p: ProviderStatus) => {
    if (!keyValue.trim() || busy) return;
    setBusy(true);
    api
      .setProviderKey(p.id, keyValue.trim())
      .then((st) => (setKeyFor(null), setKeyValue(''), st.ready ? onSaved(tr('{name}: key saved.', { name: st.name })) : setError(`${st.name}: ${st.status}`), providersChanged()))
      .catch(fail)
      .finally(() => setBusy(false));
  };
  const saveEdit = () => {
    if (!edit || busy) return;
    const p = providers.find((x) => x.id === edit.id);
    setBusy(true);
    api
      .updateProvider(edit.id, {
        name: edit.name.trim() || undefined,
        ...(p && urlEditable(p) ? { baseUrl: edit.baseUrl.trim() } : {}),
        // The key name only when it changed: the default one comes from the address and is not saved.
        ...(p?.kind === 'anthropic' ? { keyless: edit.keyless, ...(edit.keyless || edit.key.trim() === (p.key ?? '') ? {} : { key: edit.key.trim() }) } : {}),
        models: edit.models.split(/[\s,]+/).filter(Boolean),
      })
      .then(() => (setEdit(null), providersChanged()))
      .catch(fail)
      .finally(() => setBusy(false));
  };

  useKeys((e) => {
    if (adding || addKind || rowMenuOpen()) return false;
    if (e.key === 'Escape') return (typing() ? (document.activeElement as HTMLElement).blur() : onClose(), true);
    if (typing()) return false;
    // A (and N, its old key for a provider) opens the add-provider wizard (Claude among the others).
    if (e.key === 'a' || e.key === 'n') return (setAddKind('any'), true);
    if (e.key === 'm') return (setPicker(true), true);
    if (e.key === 'o') return (orderRef.current?.toggle(), true);
    if (e.key === 'r') return (load(true), true);
    return false;
  });

  const saveCap = (a: TeamAccount, cap: { fiveHour: number | null; sevenDay: number | null }) => {
    setCapFor(null);
    api
      .accountCap(a.id, cap)
      .then((r) => {
        load();
        onSaved(r.cap ? tr('{name}: tasks stop using it at {cap}', { name: a.name, cap: capText(r.cap) }) : tr('{name}: no usage cap', { name: a.name }));
      }, fail);
  };

  const accountRow = (a: TeamAccount, pos: number) => {
    const canManage = admin || a.owner === me;
    const st = accountState(a);
    const items: Item[] = [
      ...(pos >= 0 && usable.length > 1
        ? [
            { label: tr('Move up'), icon: '↑', disabled: pos === 0, run: () => reorder(a.id, -1) },
            { label: tr('Move down'), icon: '↓', disabled: pos === usable.length - 1, run: () => reorder(a.id, 1) },
          ]
        : []),
      ...(canManage && a.problem ? [{ label: tr('Check again'), run: () => api.accountCheck(a.id).then(() => load(), fail) }] : []),
      ...(canManage && (a.expired || !a.hasToken) ? [{ label: tr('Sign in again'), run: () => setAdding({ again: a }) }] : []),
      ...(canManage ? [{ label: a.cap ? tr('Usage cap ({cap})', { cap: capText(a.cap) }) : tr('Usage cap'), run: () => setCapFor((s) => (s === a.id ? null : a.id)) }] : []),
      ...(admin ? [{ label: tr('Sharing'), run: () => setSharing((s) => (s === a.id ? null : a.id)) }] : []),
      ...(canManage ? [{ label: tr('Remove'), danger: true, confirm: tr('Click again to remove'), run: () => removeAccount(a) }] : []),
    ];
    return (
      <ProviderCard
        key={a.id}
        off={!a.mayUse}
        current={!!a.active}
        logo={<Logo kind="claude" />}
        name={a.name}
        badges={st ? <Badge tone={st.tone || undefined}>{st.text}</Badge> : a.mayUse ? <Badge tone="ok">{tr('Ready')}</Badge> : null}
        sub={[a.org, a.plan, a.cap ? tr('Usage cap ({cap})', { cap: capText(a.cap) }) : ''].filter(Boolean).join(' · ')}
        note={a.problem ?? (a.mayUse && !a.usage && a.hasToken ? tr('not checked yet') : undefined)}
        noteBad={!!a.problem}
        bars={a.mayUse && !a.problem && a.usage ? <UsageBars usage={a.usage} /> : undefined}
        items={items}
      >
        {capFor === a.id && <CapForm a={a} onCancel={() => setCapFor(null)} onSave={(cap) => saveCap(a, cap)} />}
        {admin && sharing === a.id && <Sharing a={a} onSaved={() => load()} onError={setError} onChange={(c) => setAccounts((l) => l?.map((x) => (x.id === a.id ? { ...x, ...c } : x)) ?? l)} />}
      </ProviderCard>
    );
  };

  const signIn = (p: ProviderStatus) => onSignIn?.(p.signIn ? tr('{name}: sign in with {with}', { name: p.name, with: p.signIn }) : tr('{name}: sign in', { name: p.name }), () => api.providerLogin(p.id));

  const providerRow = (p: ProviderStatus) => {
    const kindLabel = KIND_INFO.find((k) => k.kind === p.kind)?.label;
    const editing = edit?.id === p.id;
    const groups = p.ready ? providerGroups(p.usage) : [];
    const limit = p.ready ? providerLimit(p) : null;
    const st = providerState(p, limit);
    // The providers are shared by everyone of a server: only an admin edits or removes one; each person's key is their own.
    const items: Item[] = [
      // A provider with a sign-in of its own (Codex, Antigravity): sign in with the person's own subscription, no key.
      ...(onSignIn && p.loginCommand && signsIn(p) ? [{ label: p.ready ? tr('Sign in again') : p.signIn ? tr('Sign in with {with}', { with: p.signIn }) : tr('Sign in'), run: () => signIn(p) }] : []),
      ...(admin ? [{ label: tr('Edit'), run: () => setEdit({ id: p.id, name: p.name, baseUrl: p.baseUrl ?? '', key: p.key ?? '', keyless: !!p.keyless, models: p.models.join(' ') }) }] : []),
      ...(p.key ? [{ label: p.ready ? tr('Replace key') : tr('Enter key'), run: () => (setKeyFor(p.id), setKeyValue('')) }] : []),
      ...(admin ? [{ label: tr('Remove'), danger: true, confirm: tr('Click again to remove'), run: () => removeProvider(p) }] : []),
    ];
    const count = models.filter((m) => m.provider === p.id).length;
    const statusLine = [p.status, count && !/\bmodels?\b/i.test(p.status) ? (count === 1 ? tr('1 model') : tr('{n} models', { n: count })) : ''].filter(Boolean).join(' · ');
    return (
      <ProviderCard
        key={p.id}
        current={use?.provider === p.id}
        logo={<Logo kind={logoKey(p)} />}
        name={p.name}
        badges={
          <>
            <Badge tone={st.tone}>{st.text}</Badge>
            {groups.length > 1 && groups.filter((g) => g.limited).map((g) => <Badge key={g.group} tone="bad">{g.group} · {g.limitedUntil ? tr('Limited · {reset}', { reset: resetText(g.limitedUntil) }) : tr('Limited')}</Badge>)}
          </>
        }
        sub={p.name !== kindLabel && kindLabel ? tr(kindLabel) : undefined}
        note={statusLine}
        noteBad={!p.ready}
        bars={p.ready ? <WinBars wins={providerWins(p.usage)} /> : undefined}
        items={items}
      >
        {keyFor === p.id && (
          <div className="mrow-form team-keyform">
            <input
              className="plain"
              type="password"
              autoFocus
              value={keyValue}
              onChange={(e) => setKeyValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.preventDefault(), saveKey(p));
                if (e.key === 'Escape') (e.preventDefault(), e.stopPropagation(), setKeyFor(null));
              }}
              placeholder={tr('Your {name} key', { name: p.name })}
              autoComplete="off"
              aria-label={tr('Your key for {name}', { name: p.name })}
            />
            <Button variant="ghost" size="sm" onClick={() => setKeyFor(null)}>
              {tr('Cancel')}
            </Button>
            <Button variant="primary" size="sm" disabled={!keyValue.trim() || busy} onClick={() => saveKey(p)}>
              {tr('Save')}
            </Button>
          </div>
        )}
        {editing && (
          <div className="mrow-form models-edit">
            <label>
              {tr('Name')}
              <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} spellCheck={false} />
            </label>
            {urlEditable(p) && (
              <label>
                {tr('Address')}
                <input value={edit.baseUrl} onChange={(e) => setEdit({ ...edit, baseUrl: e.target.value })} placeholder="https://…" spellCheck={false} />
              </label>
            )}
            {/* A custom endpoint's key name (issue #874): an address on the internet always gets one; Enter key then stores the key. */}
            {p.kind === 'anthropic' && !edit.keyless && (
              <label>
                {tr('Key name')}
                <input value={edit.key} onChange={(e) => setEdit({ ...edit, key: e.target.value.toUpperCase() })} placeholder="MY_GATEWAY_KEY" /* i18n-ignore */ spellCheck={false} />
              </label>
            )}
            {p.kind === 'anthropic' && (
              <label className="models-check">
                <input type="checkbox" checked={edit.keyless} onChange={(e) => setEdit({ ...edit, keyless: e.target.checked })} /> {tr('No key (keyless server)')}
              </label>
            )}
            <label>
              {tr('Models shown first in the model picker (space-separated)')}
              <textarea rows={3} value={edit.models} onChange={(e) => setEdit({ ...edit, models: e.target.value })} spellCheck={false} />
            </label>
            <div className="mrow-actions">
              <Button variant="ghost" size="sm" onClick={() => setEdit(null)}>
                {tr('Cancel')}
              </Button>
              <Button variant="primary" size="sm" disabled={busy} onClick={saveEdit}>
                {tr('Save')}
              </Button>
            </div>
          </div>
        )}
      </ProviderCard>
    );
  };

  return (
    <Surface onClose={onClose} className="acct-dialog models-page pcards-page">
      {/* The head like T3 Code's provider settings: title and what the page does on the left, Refresh and the one
          primary action, Add provider (A), on the right; it wraps under the text on a narrow window. */}
      <SetTitle title={tr('AI models')} sub={tr('New tasks run on the account or provider you pick.')}>
        <span className="pcards-head-acts">
          <Button variant="ghost" size="sm" className={loading ? 'busy' : undefined} icon={loading ? <span className="spin sm" /> : <I.refresh />} onClick={() => !loading && load(true)} tip={tr('Check the usage again · R')}>
            {tr('Refresh')}
          </Button>
          <Button variant="primary" size="sm" icon={<I.plus />} kbd="A" onClick={() => setAddKind('any')} tip={tr('Add an AI provider or agent · A')}>
            {tr('Add provider')}
          </Button>
        </span>
      </SetTitle>

      <div className="mrow mrow-default">
        <div className="mrow-main">
          <span className="mrow-name">{tr('New tasks use')}</span>
          <span className="mrow-fill" />
          <span className="rowmenu">
            <button type="button" className="models-select" onClick={() => setPicker((o) => !o)} data-tip={tr('The model new tasks start on · M')} aria-haspopup="dialog">
              {current && (() => {
                const prov = providers.find((p) => p.id === current.provider);
                const kind = prov ? logoKey(prov) : cached.providerKind(current.provider);
                return kind ? <Logo kind={kind} size={14} /> : null;
              })()}
              {current ? (models.length || providers.length ? modelName(models, providers, current) : cached.label(current)) : tr('Model')} <span className="muted">▾</span>
            </button>
            {picker && (
              <span className="mpicker">
                <ModelPicker className="pick" auto models={models} providers={providers.filter((p) => p.ready || p.id === 'claude')} current={current ?? AUTO_PICK} onClose={() => setPicker(false)} onPick={pickDefault} />
              </span>
            )}
          </span>
        </div>
        {isAutoPick(current) && (
          <div className="mrow-main mrow-mode">
            <span className="mrow-name muted">{tr('Automatic leans to')}</span>
            <span className="mrow-fill" />
            <Segmented as="span" label={tr('Automatic leans to')} value={mode} onChange={pickMode} options={(Object.keys(ROUTE_MODE_INFO) as RouteMode[]).map((m) => ({ value: m, label: tr(ROUTE_MODE_INFO[m].label), tip: tr(ROUTE_MODE_INFO[m].tip) }))} />
          </div>
        )}
      </div>

      {error && <Notice tone="danger" inline>{error}</Notice>}

      {!accounts && !error && (
        <div className="mgroup">
          <div className="mrow skel"><span className="skel-line w40" /></div>
        </div>
      )}
      <div className="pcards-title">{tr('Providers')}</div>
      <div className="pcards">
        {sections.map((sec) =>
          sec.id === 'claude' ? (
            <Fragment key="claude">
              <div className="acct-section pcards-vendor">
                <span>
                  Claude <span className="muted">· {tr('tasks use the first account with room')}</span>
                </span>
              </div>
              {usable.map((a, i) => accountRow(a, i))}
              {notShared.map((a) => accountRow(a, -1))}
            </Fragment>
          ) : (
            <Fragment key={sec.id}>
              <div className="acct-section pcards-vendor">{sec.label}</div>
              {sec.list.map(providerRow)}
              {sec.list.some((p) => p.kind === 'openrouter') && <p className="acct-note">{tr("Hosted open models run on other companies' servers. Keep customer data out of tasks on them.")}</p>}
            </Fragment>
          ),
        )}
        {accounts && !sections.length && (
          <div className="pcard pcard-empty">
            <span className="acct-note">{tr(NO_PROVIDER)}</span>
            <Button variant="primary" size="sm" icon={<I.plus />} kbd="A" onClick={() => setAddKind('any')}>
              {tr('Add provider')}
            </Button>
          </div>
        )}
      </div>

      <SubscriptionOrder section ref={orderRef} providers={providers} claudeReady={usable.length > 0} rev={providers} onSaved={onSaved} onError={fail} />

      {adding && (
        <AddAccount
          again={adding.again}
          onCancel={() => setAdding(null)}
          onDone={(m) => {
            setAdding(null);
            onSaved(m);
            load();
          }}
        />
      )}


      {addKind && (
        <ProviderWizard
          initialKind={addKind === 'any' ? undefined : addKind}
          onClose={() => {
            setAddKind(null);
            providersChanged();
          }}
          onAdded={providersChanged}
        />
      )}

      <div className="dialog-bar">
        <span className="composer-hint">
          <span className="hint-item"><kbd>A</kbd> {tr('add')}</span>
          <span className="hint-item"><kbd>M</kbd> {tr('default')}</span>
          <span className="hint-item"><kbd>O</kbd> {tr('next subscription')}</span>
        </span>
        <span className="mrow-fill" />
        <CloseButton onClose={onClose} />
      </div>
    </Surface>
  );
}
