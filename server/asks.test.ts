import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatEvent } from './store.ts';
import { afterCardCommand, answerNote, closedNote, commandsLeft, keptOpenNote, leftNote } from './asks.ts';

const ask = (over: Partial<Extract<ChatEvent, { kind: 'ask' }>> = {}): ChatEvent => ({
  id: 'a1',
  at: 1,
  kind: 'ask',
  question: 'Set the keys',
  options: [],
  links: [],
  commands: [
    { label: 'Show', command: 'cat .env' },
    { label: 'Key A', command: 'claude-kit secret set A', secret: true },
    { label: 'Key B', command: 'claude-kit secret set B', secret: true },
  ],
  ...over,
});
const run = (index: number, exitCode: number, output = 'out'): ChatEvent => ({
  id: `c${index}-${exitCode}-${Math.random()}`,
  at: 2,
  kind: 'command',
  label: '',
  command: '',
  exitCode,
  askId: 'a1',
  index,
  ...(index === 0 ? { output } : { secret: true }),
});

test('one of three commands ran: nothing for the agent, the card stays', () => {
  const evs = [ask(), run(0, 0)];
  assert.deepEqual(afterCardCommand(evs, 'a1', 0, 'Alex'), { action: 'none' });
  assert.equal(commandsLeft(evs, evs[0] as never).length, 2);
  assert.match(leftNote(evs, evs[0] as never), /1 of 3 commands ran/);
});

test('a failed run does not count, a rerun does', () => {
  const evs = [ask(), run(0, 0), run(1, 1), run(2, 0)];
  assert.equal(afterCardCommand(evs, 'a1', 0, 'Alex').action, 'none');
  evs.push(run(1, 0));
  const r = afterCardCommand(evs, 'a1', 0, 'Alex');
  assert.equal(r.action, 'answer');
  assert.ok('text' in r && r.text.includes('all 3 commands'));
});

test('secret output never goes to the agent', () => {
  const evs = [ask(), run(0, 0, 'visible'), { ...run(1, 0), output: 'SECRET' } as ChatEvent, run(2, 0)];
  const r = afterCardCommand(evs, 'a1', 0, 'Alex');
  assert.ok(r.action === 'answer');
  assert.ok(r.text.includes('visible'));
  assert.ok(!r.text.includes('SECRET'));
});

test('with options the card stays open; the agent is only informed', () => {
  const evs = [ask({ options: [{ label: 'Done' }] }), run(0, 0), run(1, 0), run(2, 0)];
  assert.equal(afterCardCommand(evs, 'a1', 0, 'Alex').action, 'inform');
});

test('an answered card gets no more messages', () => {
  const evs = [ask({ answered: true }), run(0, 0), run(1, 0), run(2, 0)];
  assert.equal(afterCardCommand(evs, 'a1', 0, 'Alex').action, 'none');
});

test('an answer to a half-run card tells the agent what ran', () => {
  const evs = [ask(), run(0, 0)];
  const note = answerNote(evs, evs[0] as never, 'Alex');
  assert.match(note, /cat .env`: Alex ran it, exit code 0/);
  assert.match(note, /secret set A`: not run yet/);
  assert.equal(answerNote([ask()], ask() as never, 'Alex'), '');
});

test('the agent learns that the person closed its card: a pick in one line, a written message with the way back', () => {
  const card = { question: 'Send it?', options: [{ label: 'Send (Recommended)', reply: 'Send it' }, { label: 'Later', kind: 'remind' as const, at: '+2h' }] };
  assert.match(closedNote(card, 'Send it', 'Alex'), /Alex answered your card "Send it\?" with this pick; that card is closed now/);
  assert.match(closedNote(card, 'Send it\n\nbut without the PS', 'Alex'), /with this pick/, 'option + note is a pick');
  const written = closedNote(card, 'Why not tomorrow?', 'Alex');
  assert.match(written, /counts as the answer and the card is closed now; nothing is open for Alex to click/);
  assert.match(written, /put the card up again with ask_user\. Never write that the card is still open/);
  assert.match(closedNote(card, 'Later', 'Alex'), /wrote this/, 'a reminder chip is no answer pick');
  assert.match(closedNote(card, 'Why?', 'Alex', true), /comes back by itself only when you just answer/);
});

test('a side question keeps the card: the agent answers in text and puts up no new card', () => {
  const note = keptOpenNote({ question: 'Send it?' }, 'Alex');
  assert.match(note, /Alex asked this while your card "Send it\?" is open/);
  assert.match(note, /the card stays open with its options/);
  assert.match(note, /Answer in plain text and end your turn; do not put the card up again with ask_user/);
  assert.match(note, /close the card with close_question/);
});

