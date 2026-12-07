// A Bot's folder (docs/bots.md): one rule for the server (bots.ts botFrom) and the web (Hire a Bot's first message
// names it), so the agent knows where its folder is from its first turn, not only from a later wake-up note.

export const slugOf = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'bot';

/** The folder a new Bot gets, under the person's home ("~/..."). It stays when the Bot is renamed. The name is cut
 *  like botFrom cuts it, so Hire a Bot names the same folder before the Bot is saved. */
export const botDirOf = (name: string, taskId: string) => `~/.claude/bots/${slugOf(name.trim().slice(0, 40))}-${taskId.slice(0, 6)}`;

/** The setup steps after the Bot has its name (both ways of hiring): bot.md, wake-ups, one look around, one card. */
const setupSteps = (id: string, dir: string, wake: string, first: number) => [
  `${first}. Write your bot.md in your Bot folder ${dir} (make it if it is missing; GET /api/tasks/${id}/bot gives your settings with the folder as \`dir\`): the outcome you own, how you measure it, your routines, what needs a card first, and your style. Start memory.md, threads.md and journal.md there.`,
  `${first + 1}. Schedule your wake-ups with the schedule tool: ${wake}, fresh runs, a gate where a shell command can tell whether there is anything new (it remembers the last item it saw and prints only newer ones), a short title for each, model sonnet or haiku for routine checks, and only the connectors you need.`,
  `${first + 2}. Look around once: the current state of what you own, the biggest gaps, quick wins.`,
  `${first + 3}. Set your status line (POST /api/tasks/${id}/bot with {"metric": "…"}) and end with one card: what you found, your plan for the first week, and questions only I can answer.`,
];

/** The first message of a new Bot's task (made by hand): set itself up in its folder, schedule its wake-ups, look around once, then one card. */
export function hirePrompt(id: string, name: string, job: string, wake: string): string {
  return [`You are the new Bot "${name}". Your job: ${job}`, '', 'Set yourself up now, then work:', ...setupSteps(id, botDirOf(name, id), wake, 1)].join('\n');
}

/** A start for the agent (a template picked in Hire a Bot): what it was, so the draft can keep what fits. */
export type HireStart = { name: string; face: string; job: string; wake: string; budget: number; level: number };

/** The first message of a Bot made by its agent (Hire a Bot's default, like a GPT builder): the person says in their
 *  own words what they want; the agent drafts name, face, job, company, team, level, budget and wake-ups itself, makes the
 *  task a Bot at once (so it shows in Bots and Bot settings can change anything), asks only what it cannot decide,
 *  then sets itself up like a Bot made by hand. */
export function builderPrompt(id: string, want: string, companies: string[], start?: HireStart, units: string[] = [], voice = false): string {
  const words = want.trim() ? [want.trim().split('\n').map((l) => `> ${l}`).join('\n'), ''] : [];
  return [
    `I want a new Bot: a standing teammate with a job that does not end, in this task. In my words:`,
    '',
    ...words,
    ...(voice ? [`${words.length ? 'More in' : 'I said it in'} my voice message: its transcript is at the end of this message.`, ''] : []),
    ...(start ? [`I started from the template "${start.face} ${start.name}" (job: ${start.job} · wakes up ${start.wake} · level ${start.level} · $${start.budget} a month). Keep what fits my words.`, ''] : []),
    'Build the Bot yourself, like a GPT builder; I should not have to fill in a form:',
    `1. Draft it now from my words: a short name (2-3 words), one emoji as its face that fits the job, the job as the outcome it owns (1-3 sentences, concrete), a company only when clear${companies.length ? ` (mine: ${companies.join(', ')}, or "Personal" for my own matters)` : ' ("Personal" for my own matters)'}, a team in my org only when clear${units.length ? ` (teams in use: ${units.join(', ')}; "Team / Subteam" for a subteam)` : ' ("Team / Subteam" for a subteam)'}, a level (0 watch and tell, 1 propose: PRs and drafts I approve, 2 merge on green, 3 deploy; 1 unless my words say otherwise), a monthly budget for real company spend (0 unless the job clearly needs paid tools), and when it wakes up. Make this task the Bot at once: POST /api/tasks/${id}/bot with {"name", "face", "job", "level", "budget", "company", "unit"} ("unit" is its team). It then shows in my Bots; I can change anything later in its settings or by telling you here.`,
    '2. Find out yourself what you can (repos, folders under ~/Source, connectors, accounts, memory). Only what you cannot decide well (which account or inbox, how much it may do alone, a missing login): one ask_user card with at most 3 short questions, each with a good default as the first option, then go on with my answers. Nothing essential open: no card here.',
    '3. Your folder is the `dir` of GET /api/tasks/self/bot (it comes from the name you gave it). Then set yourself up and work:',
    ...setupSteps(id, '(the `dir` above)', 'the rhythm you chose', 4),
  ].join('\n');
}
