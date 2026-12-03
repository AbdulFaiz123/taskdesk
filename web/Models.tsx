// Model picker for every provider: grouped by provider, with search and a typed model id (any OpenRouter or local model).
import { Logo } from './Logo.tsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, type Model, type ProviderStatus, type Task } from './api.ts';
import { I } from './icons.tsx';

export type Pick = { provider: string; model: string };

const key = (p: Pick) => `${p.provider}\u0000${p.model}`;

/** "Automatic" (server/modelroute.ts): Taskdesk picks Opus or Sonnet per task. */
export const AUTO_PICK: Pick = { provider: 'auto', model: 'auto' };
export const isAutoPick = (p: Pick | null | undefined) => !!p && (p.provider === 'auto' || p.model === 'auto');
const AUTO_ROW = { provider: 'auto', id: 'auto', label: 'Automatic', typed: false };

/** "Opus 5.5", "qwen3-coder · OpenRouter": what a task runs on, short. */
export function modelName(models: Model[], providers: ProviderStatus[], p: Pick) {
  if (isAutoPick(p)) return 'Automatic';
  const m = models.find((x) => x.provider === (p.provider || 'claude') && x.id === p.model);
  const prov = providers.find((x) => x.id === (p.provider || 'claude'));
  const raw = m?.label ?? (p.model || 'Default model');
  const name = raw.includes('/') ? raw.split('/').slice(1).join('/') : raw;
  return !p.provider || p.provider === 'claude' ? name : `${name} · ${prov?.name ?? p.provider}`;
}

export function ModelPicker({
  models,
  providers,
  current,
  onPick,
  onClose,
  only,
  auto,
  className = 'pick right',
}: {
  models: Model[];
  providers: ProviderStatus[];
  current: Pick;
  onPick: (p: Pick) => void;
  onClose: () => void;
  /** Show only this provider. */
  only?: string;
  /** Offer "Automatic" first (New task, New tasks use). */
  auto?: boolean;
  className?: string;
}) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const name = (id: string) => providers.find((p) => p.id === id)?.name ?? id;
  const ready = (id: string) => providers.find((p) => p.id === id)?.ready !== false;

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = models.filter((m) => (!only || m.provider === only) && (!needle || `${m.label} ${m.id} ${name(m.provider)}`.toLowerCase().includes(needle)));
    // Only the first models of a big list (OpenRouter has hundreds) until the person searches.
    const per = new Map<string, number>();
    const shown = needle ? list.slice(0, 80) : list.filter((m) => (per.set(m.provider, (per.get(m.provider) ?? 0) + 1), per.get(m.provider)! <= (only ? 60 : 8)));
    // A typed id the lists do not have: use it on the provider in view (or the one of the current model).
    const target = only ?? (current.provider && current.provider !== 'claude' ? current.provider : providers.find((p) => p.id !== 'claude')?.id);
    const typed =
      q.trim() && target && target !== 'claude' && !models.some((m) => m.provider === target && m.id === q.trim()) && /^[\w.:/@-]+$/.test(q.trim())
        ? [{ provider: target, id: q.trim(), label: `Use “${q.trim()}”`, typed: true }]
        : [];
    const listed = [...(auto && !only && (!needle || 'automatic auto'.includes(needle)) ? [AUTO_ROW] : []), ...shown.map((m) => ({ ...m, typed: false }))];
    // The typed id first only when the lists have nothing like it.
    return listed.length ? [...listed, ...typed] : typed;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [models, providers, q, only, auto, current.provider]);

  useEffect(() => {
    const i = rows.findIndex((r) => key({ provider: r.provider, model: r.id }) === key(current));
    setActive(q ? 0 : Math.max(0, i));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, rows.length]);
  useEffect(() => {
    listRef.current?.querySelector('.pick-row.on')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  let last = '';
  return (
    <div className={className} role="dialog" aria-label="Choose a model" onMouseDown={(e) => e.stopPropagation()}>
      <input
        autoFocus
        className="pick-search"
        placeholder={only && only !== 'claude' ? 'Search models, or type a model id' : 'Search models'}
        value={q}
        spellCheck={false}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setActive((a) => Math.min(rows.length - 1, a + 1));
          else if (e.key === 'ArrowUp') setActive((a) => Math.max(0, a - 1));
          else if (e.key === 'Enter') {
            const r = rows[active];
            if (r) onPick({ provider: r.provider, model: r.id });
          } else if (e.key === 'Escape') onClose();
          else return;
          e.preventDefault();
          e.stopPropagation();
          e.nativeEvent.stopImmediatePropagation();
        }}
      />
      <div className="pick-list" ref={listRef}>
        {rows.length === 0 && <div className="pick-empty">No model matches.</div>}
        {rows.map((r, i) => {
          const head = !only && !r.typed && r.provider !== 'auto' && r.provider !== last ? name(r.provider) : null;
          if (!r.typed) last = r.provider;
          return (
            <div key={`${r.typed ? 't' : ''}${r.provider}/${r.id}`}>
              {head && (
                <div className="pick-section">
                  <Logo kind={providers.find((x) => x.id === r.provider)?.kind ?? 'claude'} size={13} />
                  {head}
                  {!ready(r.provider) && <span className="pick-warn"> · not ready</span>}
                </div>
              )}
              <button type="button" className={`pick-row ${i === active ? 'on' : ''}`} onMouseEnter={() => setActive(i)} onClick={() => onPick({ provider: r.provider, model: r.id })}>
                <span className="pick-name">{r.label}</span>
                {r.provider === 'auto' && <span className="pick-path">Opus or Sonnet, per task</span>}
                {!r.typed && r.label !== r.id && r.id && r.provider !== 'claude' && r.provider !== 'auto' && <span className="pick-path">{r.id}</span>}
                {key({ provider: r.provider, model: r.id }) === key(current) && (
                  <span className="pick-check">
                    <I.check />
                  </span>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Models and providers, loaded once for the labels in the chat, the panel and the footer (refresh() after a change).
let cache: { models: Model[]; providers: ProviderStatus[]; use: { provider: string; model: string } | null } = { models: [], providers: [], use: null };
let loading: Promise<void> | null = null;
const subs = new Set<() => void>();
export function refreshModels() {
  loading = Promise.all([api.models(), api.providers()])
    .then(([models, r]) => {
      cache = { models, providers: r.providers, use: r.use };
      subs.forEach((f) => f());
    })
    .catch(() => {
      loading = null;
    });
  return loading;
}

/** The label of what a task runs on, and the default for new tasks (null = Claude). */
export function useModels() {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((n) => n + 1);
    subs.add(f);
    if (!loading) void refreshModels();
    return () => void subs.delete(f);
  }, []);
  return {
    use: cache.use,
    label: (p: Pick) => modelName(cache.models, cache.providers, p),
    taskLabel: (t: { provider?: string; model: string; route?: { pick: string } | null }) => {
      const name = modelName(cache.models, cache.providers, { provider: t.provider || 'claude', model: t.model });
      // Automatic: the model it runs on now, always ("Sonnet 5.5 · Auto"); "Automatic · picking…" for the 2 s before.
      if (!t.route || (t.provider && t.provider !== 'claude')) return name;
      return t.route.pick === 'pending' ? 'Automatic · picking…' : `${name} · Auto`;
    },
  };
}

/** What the task runs on; a click opens "Model of this task" (⌘K → Model). */
export function ModelLabel({ task, button }: { task: Task; button?: boolean }) {
  const { taskLabel } = useModels();
  const text = taskLabel(task);
  if (!button) return <>{text}</>;
  return (
    <button type="button" className="link-btn model-btn" data-tip="Change the model of this task · ⌘K → Model" onClick={() => window.dispatchEvent(new CustomEvent('taskdesk:cmd', { detail: 'model' }))}>
      {text}
    </button>
  );
}
