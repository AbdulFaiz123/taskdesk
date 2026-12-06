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

/** The first message of a new Bot's task: set itself up in its folder, schedule its wake-ups, look around once, then one card. */
export function hirePrompt(id: string, name: string, job: string, wake: string): string {
  return [
    `You are the new Bot "${name}". Your job: ${job}`,
    '',
    'Set yourself up now, then work:',
    `1. Write your bot.md in your Bot folder ${botDirOf(name, id)} (make it if it is missing; GET /api/tasks/${id}/bot gives your settings with the folder as \`dir\`): the outcome you own, how you measure it, your routines, what needs a card first, and your style. Start memory.md, threads.md and journal.md there.`,
    `2. Schedule your wake-ups with the schedule tool: ${wake}, fresh runs, a gate where a shell command can tell whether there is anything new (it remembers the last item it saw and prints only newer ones), a short title for each, model sonnet or haiku for routine checks, and only the connectors you need.`,
    '3. Look around once: the current state of what you own, the biggest gaps, quick wins.',
    `4. Set your status line (POST /api/tasks/${id}/bot with {"metric": "…"}) and end with one card: what you found, your plan for the first week, and questions only I can answer.`,
  ].join('\n');
}
