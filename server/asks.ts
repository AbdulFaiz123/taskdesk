// The commands on a question card: which ran, which are left, and what the agent hears about them.
// Pure functions over a task's events, so the state survives a service restart.
import type { ChatEvent, Command } from './store.ts';

type Ev<K extends ChatEvent['kind']> = Extract<ChatEvent, { kind: K }>;
export type AskEv = Ev<'ask'>;
export type CommandEv = Ev<'command'>;

/** The last run of each command of the card (by index), or undefined when it has not run yet. */
export function cardRuns(events: ChatEvent[], askId: string): (CommandEv | undefined)[] {
  const ask = events.find((e): e is AskEv => e.kind === 'ask' && e.id === askId);
  if (!ask) return [];
  const runs: (CommandEv | undefined)[] = ask.commands.map(() => undefined);
  for (const e of events) if (e.kind === 'command' && e.askId === askId && e.index !== undefined && e.index < runs.length) runs[e.index] = e;
  return runs;
}

/** Commands of the card that have not succeeded yet (never ran, or the last run failed). */
export function commandsLeft(events: ChatEvent[], ask: AskEv): Command[] {
  const runs = cardRuns(events, ask.id);
  return ask.commands.filter((_, i) => runs[i]?.exitCode !== 0);
}

/** One line per command of the card for the agent. The output of a secret command never goes in. */
export function commandReport(events: ChatEvent[], ask: AskEv, who: string): string {
  const runs = cardRuns(events, ask.id);
  return ask.commands
    .map((c, i) => {
      const r = runs[i];
      if (!r) return `- \`${c.command}\`: not run yet.`;
      const head = `- \`${c.command}\`: ${who} ran it, exit code ${r.exitCode}.`;
      if (c.secret || r.secret) return `${head} (Output not shown: the command takes a secret.)`;
      const out = r.output?.trim();
      return out ? `${head} Output (last lines):\n\`\`\`\n${out}\n\`\`\`` : head;
    })
    .join('\n');
}

export type CommandDone =
  /** Nothing for the agent yet: other commands of the card are left, or this run failed. The card stays. */
  | { action: 'none' }
  /** All commands ran and the card has no options: the card is answered, the agent continues. */
  | { action: 'answer'; text: string }
  /** All commands ran, but the card still waits for an option: the agent gets the results, the card stays. */
  | { action: 'inform'; text: string };

/** What happens after a command of a card exited. `events` already holds the command event. */
export function afterCardCommand(events: ChatEvent[], askId: string, exitCode: number, who: string): CommandDone {
  const ask = events.find((e): e is AskEv => e.kind === 'ask' && e.id === askId);
  if (!ask || ask.answered || exitCode !== 0 || commandsLeft(events, ask).length) return { action: 'none' };
  const n = ask.commands.length;
  const report = commandReport(events, ask, who);
  const head = n === 1 ? `${who} ran the command of your question "${ask.question}":` : `${who} ran all ${n} commands of your question "${ask.question}":`;
  if (!ask.options.length) return { action: 'answer', text: `${head}\n${report}\nContinue.` };
  return {
    action: 'inform',
    text: `${head}\n${report}\nThe card stays open for its options (${ask.options.map((o) => o.label).join(' | ')}); ${who}'s choice comes as the next message. Check the results now if that helps, but do not ask the question again.`,
  };
}

/**
 * Added to every message that answered a card, so the agent knows the card is gone (it tends to assume its last card
 * is still up). An option click is a plain answer: one line. A written message (the card's field or the reply box,
 * which answers the open card) may be about something else: the agent asks again when it still needs the answer.
 * A side question on a choice card never gets here: it keeps the card open (`sideQuestion`, `keptOpenNote`).
 * `forNow`: a message without the card's id (runner.ts `reopen`): an answer-only turn opens the card again.
 */
export function closedNote(ask: Pick<AskEv, 'question' | 'options'>, text: string, who: string, forNow = false): string {
  const t = text.trim();
  const picked = ask.options.some((o) => o.kind !== 'remind' && [o.reply, o.label].some((r) => r && (t === r.trim() || t.startsWith(`${r.trim()}\n`))));
  if (picked) return `\n\n[Taskdesk: ${who} answered your card "${ask.question}" with this pick; that card is closed now.]`;
  if (forNow) return `\n\n[Taskdesk: ${who} wrote this while your card "${ask.question}" was open. The card is off the screen while you work: it comes back by itself only when you just answer and end your turn without a new card. If you go on working instead, it stays closed; when you still need its answer then, put it up again with ask_user.]`;
  return `\n\n[Taskdesk: ${who} wrote this while your card "${ask.question}" was open, so it counts as the answer and the card is closed now; nothing is open for ${who} to click. If this message did not settle it (a side question, something else) and you still need it, reply first, then put the card up again with ask_user. Never write that the card is still open.]`;
}

/**
 * Added to a side question the person typed while a choice card was open (`sideQuestion`): the card stays open with
 * its options, so the agent only answers and ends its turn. Without this the message closed the card and the agent,
 * busy with the answer, rarely put it up again: the person had to ask for the card.
 */
export function keptOpenNote(ask: Pick<AskEv, 'question'>, who: string): string {
  return `\n\n[Taskdesk: ${who} asked this while your card "${ask.question}" is open. A question is not an answer: the card stays open with its options, and ${who} picks there after your answer. Answer in plain text and end your turn; do not put the card up again with ask_user (it is still there) and do not act on an option yet. Only when this message clearly settles the card after all, act on it and close the card with close_question.]`;
}

/** Added to an answer to a card whose commands did not all run: the agent learns what ran and what did not. */
export function answerNote(events: ChatEvent[], ask: AskEv, who: string): string {
  if (!ask.commands.length) return '';
  const runs = cardRuns(events, ask.id);
  if (!runs.some(Boolean) || !commandsLeft(events, ask).length) return '';
  return `\n\n[Taskdesk: the commands of the question "${ask.question}":\n${commandReport(events, ask, who)}]`;
}

/** For the "still open" note: the commands of an open card that are left. */
export function leftNote(events: ChatEvent[], ask: AskEv): string {
  const left = commandsLeft(events, ask);
  if (!left.length) return '';
  return left.length === ask.commands.length
    ? ` (commands not run yet: ${left.map((c) => `\`${c.command}\``).join(', ')})`
    : ` (${ask.commands.length - left.length} of ${ask.commands.length} commands ran; left: ${left.map((c) => `\`${c.command}\``).join(', ')})`;
}

// ---- sudo on a server card ----

/** A command that runs sudo: at its start, at the start of a later line, or after ;, &, |, ( (so also after &&, || and
 *  inside $(…)). A guard, not a security boundary: backticks or `bash -c "sudo …"` stay out of scope. */
export const usesSudo = (command: string) => /(^|[;&|(\n])\s*sudo\b/.test(command);

/**
 * ask_user, when sudo cannot work in the server's terminal (sudoBlocked in mode.ts): the error for a card with a
 * terminal command that uses sudo (null when none does). Such a card could only fail at the person's click and the
 * task would stall. Commands for the Mac (where "mac") run there and are fine.
 */
export function sudoCardError(commands: { command: string; where?: string }[], who: string): string | null {
  const bad = commands.filter((c) => c.where !== 'mac' && usesSudo(c.command));
  if (!bad.length) return null;
  return `sudo does not work in this server's terminal: the agents and the embedded terminal run with the "no new privileges" flag, so ${bad.map((c) => `\`${c.command}\``).join(', ')} would only fail with "sudo: The "no new privileges" flag is set". No card was shown. Do it without root if you can (a user service with \`systemctl --user\`, a tool in your home folder). Else it needs an admin of this server: call ask_user again without that command, and write the exact command into the question for ${who} to run as root in an SSH session of their own (Taskdesk's own scripts: \`sudo /opt/taskdesk-deploy/scripts/…\`); ${who} replies when it ran.`;
}

// ---- The person's questions (answered in plain chat text) ----

type State = { status: 'working' | 'input' | 'archived'; pending: 'ask' | 'done' | 'reply' | 'stopped' | 'error' | 'limit' | null };

/** Where a task goes back to after a turn that only answered the person's question: its state before the message.
 *  A task that looked like working (after a restart) waits for a reply. */
export function stateBefore(before: State): State {
  if (before.status === 'working') return { status: 'input', pending: 'reply' };
  return { status: before.status, pending: before.pending };
}

/** A question mark outside code and links: the message asks something. `sideQuestion`: a typed question while a
 *  choice card is open, which answers nothing (the card stays open). Shared with the clients (web/dock.ts). */
export { asksSomething, sideQuestion } from '../web/dock.ts';

/**
 * "Explain this option": the person wants more on one option of a question card or one next step of a done card
 * before they decide. The message the agent gets; it picks nothing, and every card stays open (`send` with `explain`).
 * Null when the card or the option is gone.
 */
export function explainText(events: ChatEvent[], cardId: string, index: number, who: string): { text: string; note: string } | null {
  const card = events.find((e) => e.id === cardId);
  const item = card?.kind === 'ask' ? card.options[index] : card?.kind === 'done' ? card.nextSteps?.[index] : undefined;
  if (!item || !Number.isInteger(index)) return null;
  const label = item.label.trim();
  const desc = item.description?.trim();
  const kind = card?.kind === 'done' ? 'next step' : 'option';
  return {
    // What the person sees in the chat.
    text: `Explain this ${kind} further before I decide: "${label}"${desc ? ` (${desc})` : ''}. What it does, why you suggest it, trade-offs, what happens if I don't.`,
    // Only for the agent, after the text.
    note: `\n\n[Taskdesk: ${who} clicked "Explain" on this ${kind}. It is a question, not a choice. Answer in plain text and end your turn. Do not pick it or do it, and do not ask the question again: the card keeps its buttons and ${who} picks afterwards.]`,
  };
}

/** "Option + note": the reply of a picked option (or next step) with the person's own text along. The note goes after
 *  the reply on its own paragraph, so the agent reads the choice first and the condition right after it. */
export function withNote(reply: string, note: string): string {
  const n = note.trim();
  return n ? `${reply.trim()}\n\n${n}` : reply.trim();
}
