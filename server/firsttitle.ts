// A new task's first title, like Claude Code's session titles: the task shows the start of its first message at once,
// then one small-model call (summarize in runner.ts, together with the one-sentence brief) gives it a short name.
// Only a title that is still the automatic one is replaced: a title the person, the agent (set_title), a to-do or a
// next step gave stays. Pure, tested in firsttitle.test.ts.

/** The title a task gets from its text before the model's: the first line, at most 80 characters. */
export function promptTitle(prompt: string): string {
  const first = prompt.trim().split('\n')[0]?.trim() ?? '';
  return (first.length > 80 ? `${first.slice(0, 77)}…` : first) || 'New task';
}

/** The small model's instructions: one title line and one summary line. */
export const BRIEF_TITLE_SYSTEM = 'You name and summarize task requests for a task list. Reply with exactly two lines and nothing else.';

/** `lang`: the language to write both lines in (the person's setting "Task names in the app's language"); without it
 *  both follow the language the task is written in, like an agent's answer. */
export function briefTitlePrompt(owner: string, prompt: string, lang?: string): string {
  const inLang = lang ? `Write it in ${lang}.` : 'Write it in the language the task is written in.';
  return `Task as ${owner} wrote it:\n${prompt.slice(0, 6000)}\n\nReply with exactly two lines:
Title: a short title for the task list, 3 to 5 words, at most 38 characters so it fits the sidebar in one line, sentence case (only the first word and names capitalized), no quotes, no emoji, no period at the end. Say what the task does, starting with a verb when it fits (e.g. "Fix login redirect on mobile", "Explain task naming", "Plan trip to Lisbon"). ${inLang}
Summary: one short sentence (max 25 words) that says what the task is. ${inLang}`;
}

/** A model title cleaned for the list; '' when it is not usable. */
export function cleanTitle(raw: string): string {
  const t = raw
    .replace(/^\s*(title|titel)\s*:\s*/i, '')
    .replace(/[*_`#]/g, '')
    .trim()
    .replace(/^["'“„«]+|["'”“»]+$/g, '')
    .replace(/[.。]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!t || t.length > 60) return '';
  return t;
}

/** Reads the model's two lines. A reply without the labels counts as a summary only (the older format). */
export function parseBriefTitle(text: string): { title: string; brief: string } {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const titleLine = lines.find((l) => /^(\*\*)?\s*(title|titel)\s*:/i.test(l));
  const briefLine = lines.find((l) => /^(\*\*)?\s*(summary)\s*:/i.test(l));
  const title = titleLine ? cleanTitle(titleLine.replace(/^\*\*/, '').replace(/\*\*/g, '')) : '';
  const brief = (briefLine ? briefLine.replace(/^(\*\*)?\s*summary\s*:\s*(\*\*)?/i, '') : titleLine ? '' : text)
    .trim()
    .replace(/^["']|["']$/g, '')
    .slice(0, 300);
  return { title, brief };
}

/** Whether the model's title may replace the task's: only while the title is still the one made from the text. */
export function mayRetitle(task: { title: string; prompt: string }): boolean {
  return task.title === promptTitle(task.prompt);
}
