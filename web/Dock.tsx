// The open cards (docs/cards.md §1): the questions, a proposal or the done card that wait for the person. They are the
// last thing in the chat's stream, whole, right above the reply box. web/dock.ts decides which show; this file draws them.

import type { ChatEvent, Command, RemindFrom, Task } from "./api.ts";
import { ArtifactCards, artifactsIn } from "./Artifact.tsx";
import { useEffect, useRef, useState } from "react";
import { archiveLabel } from "./view.ts";
import {
  ExplainBtn,
  LinkChips,
  MediaList,
  PickBox,
  PicksBar,
  cardRuns,
  combineReplies,
  mediaOf,
  remindTip,
  stepText,
  useExplainKey,
  useExplained,
  usePicks,
  type CardRef,
} from "./Chat.tsx";
import { doneSteps, proposalButtons, wantsText, withNoteLabel, type AskEv, type Dock, type DoneEv } from "./dock.ts";
import { openApproval } from "./approval.ts";
import { I } from "./icons.tsx";
import { MacCmd } from "./Mac.tsx";
import { Md } from "./md.tsx";
import { canDo, onlyText, type OwnerAction } from "./team.ts";
import { remindAtOf, whenText } from "./when.ts";

/** A number key (1–9) for the focused open card (App.tsx sends it). */
export const DOCK_KEY = "taskdesk:dock-key";
const hostOf = (url: string) => (URL.canParse(url) ? new URL(url).host : url);
const tipFor = (task: Task, action: OwnerAction, tip: string) => (canDo(task, action) ? tip : onlyText(task, action));

export type DockProps = {
  task: Task;
  events: ChatEvent[];
  dock: Dock;
  /** The reply box's text: options become "X + note" and a pick sends it along. */
  note: string;
  /** An option (or several, combined) of a question card, with the note. */
  onPick: (reply: string, askId: string, note: string) => void;
  /** A button of a proposal ("Taskdesk suggests"). */
  onProposal: (reply: string, askId: string) => void;
  onCommand: (c: Command, card: CardRef) => void;
  onExplain: (cardId: string, index: number) => void;
  onRemind: (until: number | null, from?: RemindFrom) => void;
  onArchive: () => void;
  onNext: (index: number, note: string) => void;
  onNextMany: (indices: number[], note: string) => void;
  onTodo: (index: number, done: boolean) => void;
  /** A card that wants a written answer: the reply box opens and focuses. */
  onWrite: () => void;
};

/** The open card, the last thing in the chat's stream: only ever one (web/dock.ts). The open question, else a
 *  proposal, else the done card. Nothing when nothing waits for the person. */
export function OpenCards(p: DockProps) {
  const { dock } = p;
  if (dock.asks.length) {
    const ask = dock.asks[0];
    return (
      <section className="dock" aria-label="Needs you">
        <DockAsk key={ask.id} p={p} ask={ask} />
      </section>
    );
  }
  const body = dock.proposal ? <DockProposal key={dock.proposal.id} p={p} ask={dock.proposal} /> : dock.done ? <DockDone key={dock.done.id} p={p} done={dock.done} /> : null;
  if (!body) return null;
  return (
    <section className="dock" aria-label={dock.done ? "Done" : "Taskdesk suggests"}>
      {body}
    </section>
  );
}

/** Calls `f(n)` for the number keys while `on` (the focused card). */
function useDockKey(on: boolean, f: (n: number) => void) {
  const ref = useRef(f);
  ref.current = f;
  useEffect(() => {
    if (!on) return;
    const h = (e: Event) => ref.current((e as CustomEvent<number>).detail);
    window.addEventListener(DOCK_KEY, h);
    return () => window.removeEventListener(DOCK_KEY, h);
  }, [on]);
}

/** A longer text of a card (the question's context, the Done summary): always whole, no "more". */
function CardText({ text, className }: { text: string; className?: string }) {
  return (
    <div className={`dock-text${className ? ` ${className}` : ""}`}>
      <Md text={text} />
    </div>
  );
}

/** The shown question: the keys and the reply box answer it. */
function DockAsk({ p, ask }: { p: DockProps; ask: AskEv }) {
  const on = true;
  const { task } = p;
  const note = p.note.trim();
  // Number keys follow the order on the card: the commands, then the options (no reminders).
  const opts = ask.options.flatMap((o, i) => (o.kind === "remind" ? [] : [{ o, i }]));
  const reminds = ask.options.flatMap((o, i) => (o.kind === "remind" && o.at ? [{ o, i }] : []));
  const multi = !!ask.multi && opts.length > 1;
  // An approval card: its page button is number 1 (after the commands); the options follow.
  const approval = ask.approval;
  const cmds = ask.commands.length + (approval ? 1 : 0);
  const picks = usePicks(multi && on, (idx) => p.onPick(combineReplies(idx.map((k) => opts[k]).filter(Boolean).map(({ o }) => o.reply || o.label)), ask.id, note), cmds);
  const explained = useExplained((k: number) => p.onExplain(ask.id, k));
  useExplainKey(on, (k) => k >= cmds && k - cmds < opts.length && explained.explain(opts[k - cmds].i));
  const runs = cardRuns(p.events, ask);
  const pick = (k: number) => {
    if (approval && k === ask.commands.length) return openApproval(approval.url);
    if (k < cmds) return p.onCommand(ask.commands[k], { askId: ask.id, index: k });
    const x = opts[k - cmds];
    if (x) p.onPick(x.o.reply || x.o.label, ask.id, note);
  };
  useDockKey(on, (n) => pick(n - 1));
  const text = wantsText(ask);
  // A card that wants text: the reply box is its answer field.
  const onWrite = p.onWrite;
  useEffect(() => {
    if (text && on) onWrite();
  }, [text, on, ask.id, onWrite]);
  const recommendedTag = !approval && opts.length > 1 && !/recommend/i.test(opts[0].o.label + (opts[0].o.description ?? ""));
  const an = ask.commands.length + 1;
  return (
    <div className={`dock-card ask${approval ? " approval" : ""}`}>
      {/* No "Needs you" head: the question is the head (the list already says it waits). A passkey card keeps its lock. */}
      {approval && (
        <div className="dock-head">
          <span className="dock-title">
            <span className="card-icon">
              <I.lock />
            </span>
            Needs your passkey
          </span>
        </div>
      )}
      <div className="dock-body">
        <Md text={ask.question} className="dock-q" />
        {ask.context && <CardText text={ask.context} className="dock-ctx" />}
        {ask.commands.length > 0 && (
          <div className="dock-cmds">
            {ask.commands.map((c, ci) => {
              const n = ci + 1;
              const run = runs[ci];
              if (c.where === "mac")
                return (
                  <MacCmd
                    key={c.command + ci}
                    c={c}
                    run={run}
                    state={ask.mac?.[ci]}
                    n={on && n <= 9 ? n : null}
                    live
                    can={canDo(task, "command")}
                    tip={tipFor(task, "command", "")}
                    onRun={() => p.onCommand(c, { askId: ask.id, index: ci })}
                  />
                );
              const ok = run?.exitCode === 0;
              return (
                <div className={`dock-cmd${run ? (ok ? " ok" : " failed") : ""}`} key={c.command + ci}>
                  <span className="dock-cmd-label">
                    {c.label}
                    {c.secret && <span className="badge">secret</span>}
                    {run && <span className={`cmd-state ${ok ? "ok" : "failed"}`}>{ok ? <I.check /> : "✗"} exit {run.exitCode}</span>}
                  </span>
                  <code title={c.command}>{c.command}</code>
                  <button type="button" className="icon-btn sm" onClick={() => navigator.clipboard.writeText(c.command)} data-tip="Copy" aria-label="Copy the command">
                    <I.copy />
                  </button>
                  <button
                    type="button"
                    className={`btn sm ${ok ? "" : "primary"}`}
                    disabled={!canDo(task, "command")}
                    onClick={() => p.onCommand(c, { askId: ask.id, index: ci })}
                    data-tip={tipFor(task, "command", `Runs in the terminal; the agent gets the result${on && n <= 9 ? ` · ${n}` : ""}`)}
                  >
                    {run ? <I.repeat /> : <I.play />} {run ? "Again" : "Run"} {on && n <= 9 && <kbd>{n}</kbd>}
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {approval && (
          <div className="approval-box">
            <div className="approval-what">
              <strong>{approval.label || "This approval"}</strong> waits for your passkey
            </div>
            <button
              type="button"
              className="btn primary approval-btn"
              disabled={!canDo(task, "command")}
              onClick={() => openApproval(approval.url)}
              data-tip={tipFor(task, "command", `Opens ${hostOf(approval.url)} in a small window on this device${on && an <= 9 ? ` · ${an}` : ""}`)}
            >
              <I.lock /> Approve with passkey {on && an <= 9 && <kbd>{an}</kbd>}
            </button>
            <div className="approval-hint">
              {hostOf(approval.url)} · {approval.check ? "this card closes by itself once you approved" : "tap Approved below when you are done"}
            </div>
          </div>
        )}
        {ask.browser && (
          <div className="row">
            <button
              type="button"
              className="btn sm primary"
              disabled={!canDo(task, "browser")}
              onClick={() => window.dispatchEvent(new CustomEvent("taskdesk:browser", { detail: ask.browser }))}
              data-tip={tipFor(task, "browser", "Sign in in the server browser · ⇧B")}
            >
              Open the server browser <kbd>⇧B</kbd>
            </button>
          </div>
        )}
        <MediaList paths={mediaOf(ask)} />
        <ArtifactCards items={artifactsIn(ask.links, ask.question, ask.context)} />
        {opts.length > 0 && (
          <div className="dock-opts">
            {opts.map(({ o, i }, k) => (
              <div className={`dock-opt-wrap${picks.picked.includes(k) ? " picked" : ""}`} key={o.label + i}>
                <button
                  type="button"
                  className={`dock-opt${k === 0 && !approval ? " first" : ""}`}
                  onClick={() => pick(cmds + k)}
                  data-hint={on && cmds + k < 9 ? "option" : undefined}
                  data-hint-key={String(cmds + k + 1)}
                  data-tip={note ? "Sends this option with your text from the reply box as a note" : undefined}
                >
                  {on && cmds + k < 9 && <kbd>{cmds + k + 1}</kbd>}
                  <span className="opt-text">
                    <span className="opt-label">{withNoteLabel(o.label, note)}</span>
                    {o.description && <span className="opt-desc">{o.description}</span>}
                  </span>
                  {k === 0 && recommendedTag && <span className="dock-rec">Recommended</span>}
                </button>
                {multi && <PickBox on={picks.picked.includes(k)} n={cmds + k + 1} keys={on} onToggle={() => picks.toggle(k)} />}
                <ExplainBtn n={cmds + k + 1} keys={on} what="option" asked={explained.asked.includes(i)} onExplain={() => explained.explain(i)} />
              </div>
            ))}
            {multi && <PicksBar count={picks.picked.length} keys={on} onSend={picks.send} onClear={picks.clear} what="options" />}
          </div>
        )}
        {reminds.length > 0 && <RemindChips task={task} items={reminds.map(({ o, i }) => ({ at: o.at!, reply: o.reply, from: { askId: ask.id, option: i } }))} onRemind={p.onRemind} />}
        <LinkChips links={ask.links} />
        {text && (
          <button type="button" className="dock-write" onClick={p.onWrite}>
            <kbd>↵</kbd> Write your answer
          </button>
        )}
      </div>
    </div>
  );
}

/** The agent's suggested reminders: small bell chips ("🔔 Fri 9:35"). */
function RemindChips({ task, items, onRemind }: { task: Task; items: { at: string; reply?: string; from: RemindFrom }[]; onRemind: (until: number | null, from?: RemindFrom) => void }) {
  return (
    <div className="dock-reminds">
      {items.map((r, k) => {
        const until = remindAtOf(r.at);
        return (
          <button
            type="button"
            key={k}
            className="dock-remind"
            disabled={until === null || !canDo(task, "remind")}
            onClick={() => until !== null && onRemind(until, r.from)}
            data-tip={tipFor(task, "remind", remindTip(r.at, r.reply))}
          >
            <I.bell /> {until === null ? "Passed" : whenText(until)}
          </button>
        );
      })}
    </div>
  );
}

const PROPOSAL_ICON: Partial<Record<NonNullable<AskEv["proposal"]>["kind"], typeof I.merge>> = { merge: I.merge, split: I.split, move: I.server, mac: I.server, bug: I.bug };

/** "Taskdesk suggests": the icon, the question and its first line of context, then the main choice, the others as
 *  plain buttons, the last one (Not now, Keep separate, …) quiet on the right and rare ones (`more`) in a ⋯ menu.
 *  Every choice keeps its key 1–9 (proposalButtons in dock.ts). */
function DockProposal({ p, ask }: { p: DockProps; ask: AskEv }) {
  const Icon = PROPOSAL_ICON[ask.proposal!.kind] ?? I.split;
  // An approved Mac command waits or runs: its buttons are done.
  const opts = ask.proposal?.kind === "mac" && ask.mac?.[0] ? [] : ask.options;
  const pick = (o: (typeof opts)[number]) => p.onProposal(o.reply || o.label, ask.id);
  useDockKey(true, (n) => {
    const o = opts[n - 1];
    if (o) pick(o);
  });
  const b = proposalButtons(opts);
  const why = ask.proposal?.kind === "bug" && ask.context ? ask.context.split("\n\n")[0] : "";
  const btn = (x: { o: (typeof opts)[number]; key: number }, cls: string) => (
    <button type="button" key={x.o.label} className={`btn sm${cls}`} onClick={() => pick(x.o)} data-tip={x.o.description}>
      {x.o.label} {x.key <= 9 && <kbd>{x.key}</kbd>}
    </button>
  );
  return (
    <div className="dock-card proposal">
      <div className="dock-suggest">
        <span className="dock-suggest-icon">
          <Icon />
        </span>
        <span className="dock-suggest-text">
          <span className="dock-suggest-k">Taskdesk suggests</span>
          <span className="dock-suggest-q" title={ask.question}>
            {ask.question.replace(/\s+/g, " ")}
          </span>
        </span>
      </div>
      {why && <p className="dock-suggest-why" title={why}>{why}</p>}
      {ask.commands.length > 0 && (
        <div className="dock-suggest-cmd">
          {ask.commands.map((c, i) => (
            <code key={i} title={c.command}>
              {c.command}
            </code>
          ))}
        </div>
      )}
      {(opts.length > 0 || ask.mac?.[0]) && (
        <div className="dock-suggest-btns">
          {b.main.map((x, k) => btn(x, k === 0 ? " primary" : ""))}
          {ask.proposal?.kind === "mac" && ask.mac?.[0] && <span className="hint">{ask.mac[0].state === "queued" ? "Waits for your computer" : "Runs on your computer…"}</span>}
          <span className="dock-suggest-end">
            {b.decline && btn(b.decline, " ghost")}
            {b.more.length > 0 && <SuggestMore items={b.more} onPick={pick} />}
          </span>
        </div>
      )}
    </div>
  );
}

/** The ⋯ menu of a suggestion card: its rare choices, each with its key. Opens upward (the card sits above the reply box). */
function SuggestMore<O extends { label: string; description?: string }>({ items, onPick }: { items: { o: O; key: number }[]; onPick: (o: O) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && (e.stopImmediatePropagation(), setOpen(false));
    document.addEventListener("mousedown", off);
    window.addEventListener("keydown", esc, true);
    return () => (document.removeEventListener("mousedown", off), window.removeEventListener("keydown", esc, true));
  }, [open]);
  return (
    <span className="rowmenu" ref={ref}>
      <button type="button" className="btn sm ghost dock-suggest-more" aria-label="More choices" aria-haspopup="menu" aria-expanded={open} data-tip={`More: ${items.map((x) => x.o.label).join(", ")}`} onClick={() => setOpen((v) => !v)}>
        <I.more />
      </button>
      {open && (
        <span className="rowmenu-list up" role="menu">
          {items.map((x) => (
            <button key={x.o.label} type="button" role="menuitem" title={x.o.description} onClick={() => (setOpen(false), onPick(x.o))}>
              {x.o.label}
              {x.key <= 9 && <kbd className="rowmenu-key">{x.key}</kbd>}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

function DockDone({ p, done }: { p: DockProps; done: DoneEv }) {
  const { task } = p;
  const note = p.note.trim();
  const steps = done.nextSteps ?? [];
  const todos = done.todos ?? [];
  const openTodos = todos.filter((t) => !t.done).length;
  const s = doneSteps(steps);
  const picks = usePicks(true, (idx) => p.onNextMany(idx.map((k) => s.keys[k]).filter((i) => i !== undefined), note));
  const explained = useExplained((i: number) => p.onExplain(done.id, i));
  useExplainKey(true, (k) => k < s.keys.length && explained.explain(s.keys[k]));
  useDockKey(true, (n) => {
    const i = s.keys[n - 1];
    if (i !== undefined) p.onNext(i, note);
  });
  const kindTag = (kind: string) =>
    kind === "new" ? (
      <span className="step-kind kind-new">
        <I.plus /> New task
      </span>
    ) : null;
  const canArchive = canDo(task, "archive");
  return (
    <div className="dock-card done">
      <div className="dock-body">
        <CardText text={done.summary} className="dock-summary" />
        <MediaList paths={mediaOf(done)} />
        <ArtifactCards items={artifactsIn(done.links, done.summary)} />
        {todos.length > 0 && (
          <div className="dock-todos">
            {todos.map((t, i) => (
              <button type="button" key={t.text + i} className={`todo ${t.done ? "done" : ""}`} onClick={() => p.onTodo(i, !t.done)} data-tip={t.done ? "Mark as open" : "Mark as done"}>
                <span className="todo-box">{t.done && <I.check />}</span>
                <span className="todo-text">{t.text}</span>
              </button>
            ))}
          </div>
        )}
        {/* The steps as a list, the first (recommended) one dark, like the classic cards; several can be ticked. */}
        {s.keys.length > 0 && (
          <div className="dock-steps">
            {s.keys.map((i, k) => (
              <div className={`dock-opt-wrap${picks.picked.includes(k) ? " picked" : ""}`} key={steps[i].label + i}>
                <button
                  type="button"
                  className={`dock-opt${k === 0 ? " first" : ""}`}
                  onClick={() => p.onNext(i, note)}
                  data-tip={steps[i].kind === "new" ? `Archives this task and starts a new task in the same folder · ${k + 1}` : `The agent goes on with this here · ${k + 1}`}
                >
                  {k < 9 && <kbd>{k + 1}</kbd>}
                  <span className="opt-text">
                    <span className="opt-label">{withNoteLabel(steps[i].label, note)}</span>
                    {stepText(steps[i]) && <span className="opt-desc">{stepText(steps[i])}</span>}
                  </span>
                  {kindTag(steps[i].kind)}
                </button>
                {s.keys.length > 1 && <PickBox on={picks.picked.includes(k)} n={k + 1} keys onToggle={() => picks.toggle(k)} />}
                <ExplainBtn n={k + 1} keys what="next step" asked={explained.asked.includes(i)} onExplain={() => explained.explain(i)} />
              </div>
            ))}
            {s.keys.length > 1 && <PicksBar count={picks.picked.length} keys onSend={picks.send} onClear={picks.clear} what="next steps" />}
          </div>
        )}
        {/* One foot row: Archive, the agent's reminders and the links. No divider, no hint line (the to-dos note is in the tip). */}
        <div className="dock-foot">
          <button
            type="button"
            className={`dock-archive${s.keys.length === 0 ? " primary" : ""}`}
            disabled={!canArchive}
            onClick={p.onArchive}
            data-hint="archive"
            data-tip={tipFor(task, "archive", openTodos ? `${archiveLabel(task)}; the open to-dos stay in Your to-dos · E` : `${archiveLabel(task)} · E`)}
          >
            <I.archive /> {archiveLabel(task)} <kbd>E</kbd>
          </button>
          {s.remind.length > 0 && <RemindChips task={task} items={s.remind.map((i) => ({ at: steps[i].at ?? "", reply: steps[i].reply, from: { step: i } }))} onRemind={p.onRemind} />}
          <LinkChips links={done.links} />
        </div>
      </div>
    </div>
  );
}
