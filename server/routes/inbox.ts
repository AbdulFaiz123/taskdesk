// The Inbox (server/inbox.ts, docs/inbox.md). The person's page and their Inbox agent use the same calls.
//   GET    /api/inbox                          { agent, sources, threads } (each thread without its older messages)
//   POST   /api/inbox/agent                    { task } → this task is the Inbox agent
//   POST   /api/inbox/sources                  { channel, account, label?, connector?, level? } → a new channel; the agent studies the style
//   POST   /api/inbox/sources/:id              { label?, level?, style? } (style: the person's own edit of the profile)
//   DELETE /api/inbox/sources/:id              the channel and its threads
//   POST   /api/inbox/sources/:id/study        study the writing style again
//   POST   /api/inbox/sources/:id/style        { style, samples } | { error } (the agent's result)
//   POST   /api/inbox/threads                  { source, ext, subject?, url?, people?, summary?, state?, draft?, messages? } → upsert
//   GET    /api/inbox/threads/:id              the whole thread
//   POST   /api/inbox/threads/:id              { state?, draft?, unread?, snoozeUntil?, summary? }
//   POST   /api/inbox/threads/:id/send         { text? } → the agent sends the draft
//   POST   /api/inbox/threads/:id/sent         { messageId?, url? } | { error } (the agent's report)
//   DELETE /api/inbox/threads/:id
import type { Router } from './router.ts';
import { json, readBody, route } from './router.ts';
import { addSource, findThread, inboxAgent, markSent, markStudying, readInbox, removeSource, removeThread, requestSend, setAgent, setStyle, updateSource, updateThread, upsertThread, wakeSnoozed, type InboxSource, type InboxThread } from '../inbox.ts';
import { channelName, styleStudyPrompt } from '../../web/inbox-rules.ts';
import { send } from '../runner.ts';
import { userName } from '../settings.ts';
import { isMultiplayer, listPeople } from '../people.ts';

/** The list leaves out all but the newest message of each thread (a thread opens with GET /api/inbox/threads/:id). */
const brief = (t: InboxThread) => ({ ...t, messages: t.messages.slice(-1), count: t.messages.length });

function study(person: string | null, s: InboxSource): boolean {
  const agent = inboxAgent(person);
  if (!agent) return false;
  markStudying(person, s.id);
  void send(agent, styleStudyPrompt(s, userName(person) || 'the person'), 'continue', 'system').catch(() => {});
  return true;
}

/** What the agent is told when the person presses Send: send exactly this text, then report. */
export function sendNote(t: InboxThread, s: InboxSource, name: string): string {
  const d = t.draft!;
  return [
    `[Taskdesk Inbox: ${name} pressed Send on thread ${t.id} (${channelName(s.channel)} · ${s.account}${s.connector ? `, connector ${s.connector}` : ''}; conversation ${t.ext}${t.subject ? `, "${t.subject}"` : ''}${d.to ? `; to ${d.to}` : ''}).]`,
    `Send exactly the text between the lines as ${name}, as a reply in that same conversation (in a mail thread a reply to its newest message; in Slack in the same channel or sub-thread). Do not change a word.`,
    '-----',
    d.text,
    '-----',
    `Then report it: api POST /api/inbox/threads/${t.id}/sent with {"messageId": "<the sent message's id>", "url": "<its link, if any>"}, or {"error": "<why it failed>"}. No card.`,
  ].join('\n');
}

export function register(router: Router) {
  router.add(async (ctx, req, res, url) => {
    const { parts, method } = route(req, url);
    if (parts[0] !== 'api' || parts[1] !== 'inbox') return false;
    const person = ctx.person;
    const by = ctx.actor.kind === 'agent' || ctx.via ? 'agent' : 'person';
    try {
      if (parts.length === 2 && method === 'GET') {
        const d = readInbox(person);
        return json(res, 200, { agent: inboxAgent(person), sources: d.sources, threads: d.threads.map(brief) });
      }
      if (parts[2] === 'agent' && parts.length === 3 && method === 'POST') {
        const want = (await readBody(req)).task;
        // "self": the task whose agent makes the call (its INBOX_SETUP_PROMPT).
        const self = ctx.via ?? (ctx.actor.kind === 'agent' ? ctx.actor.taskId : undefined);
        const d = setAgent(person, want === 'self' ? self : want);
        return json(res, 200, { agent: d.agent });
      }
      if (parts[2] === 'sources') {
        if (parts.length === 3 && method === 'POST') {
          const { source, created } = addSource(person, await readBody(req));
          const studying = created && study(person, source);
          return json(res, 200, { source: readInbox(person).sources.find((s) => s.id === source.id) ?? source, created, studying });
        }
        const id = parts[3];
        if (parts.length === 4 && method === 'POST') return json(res, 200, updateSource(person, id, await readBody(req)));
        if (parts.length === 4 && method === 'DELETE') {
          removeSource(person, id);
          return json(res, 200, { ok: true });
        }
        if (parts[4] === 'study' && method === 'POST') {
          const s = readInbox(person).sources.find((x) => x.id === id);
          if (!s) return json(res, 404, { error: 'No such channel' });
          if (!study(person, s)) return json(res, 409, { error: 'Set up the Inbox agent first' });
          return json(res, 200, { ok: true });
        }
        if (parts[4] === 'style' && method === 'POST') return json(res, 200, setStyle(person, id, await readBody(req)));
      }
      if (parts[2] === 'threads') {
        if (parts.length === 3 && method === 'POST') return json(res, 200, brief(upsertThread(person, await readBody(req))));
        const id = parts[3];
        if (parts.length === 4 && method === 'GET') {
          const t = findThread(person, id);
          return t ? json(res, 200, t) : json(res, 404, { error: 'No such thread' });
        }
        if (parts.length === 4 && method === 'POST') return json(res, 200, updateThread(person, id, await readBody(req), by));
        if (parts.length === 4 && method === 'DELETE') {
          removeThread(person, id);
          return json(res, 200, { ok: true });
        }
        if (parts[4] === 'send' && method === 'POST') {
          if (by === 'agent') return json(res, 403, { error: 'Only the person sends a draft (their Send). Send it yourself with the connector, then report it with /sent.' });
          const agent = inboxAgent(person);
          if (!agent) return json(res, 409, { error: 'Set up the Inbox agent first' });
          const { thread, source } = requestSend(person, id, (await readBody(req)).text);
          void send(agent, sendNote(thread, source, userName(person) || 'the person'), 'continue', 'system').catch(() => {});
          return json(res, 200, thread);
        }
        if (parts[4] === 'sent' && method === 'POST') return json(res, 200, markSent(person, id, await readBody(req)));
      }
    } catch (e) {
      return json(res, 400, { error: (e as Error).message });
    }
    return json(res, 404, { error: 'Not found' });
  });
}

/** Snoozed threads come back when their time is up (every minute, for every person). */
export function startInboxTimer() {
  const tick = () => {
    const people = isMultiplayer() ? listPeople().map((p) => p.id) : [null];
    for (const p of people) {
      try {
        wakeSnoozed(p);
      } catch {
        /* a file that does not read stays as it is */
      }
    }
  };
  setInterval(tick, 60_000).unref();
}
