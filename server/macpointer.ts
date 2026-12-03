// Cua Driver on the person's Mac (`cua_mac`) must never take their mouse, keyboard focus or windows while they work.
// The rule lives in kit/lib/cuabackground.mjs, shared with the kit hook `cua-background` that guards sessions
// on the Mac itself. The proxy refuses these calls before they reach the Mac (tested in macpointer.test.ts).
import { realPointerUse as rule, refusalText } from '../kit/lib/cuabackground.mjs';

/** Why this cua_mac tool call would take the person's real pointer, focus or windows, or null when it stays in the background. */
export function realPointerUse(tool: string, args: unknown): string | null {
  return rule(tool, args);
}

/** The tool result the agent gets instead. */
export function realPointerRefusal(why: string, who: string) {
  const text = `${refusalText(why, who)} For a web page use the server browser (\`browser\`) or \`browser_mac\`; ask with ask_user.`;
  return { isError: true, content: [{ type: 'text', text: text.replace(/^Refused:/, 'Refused by Taskdesk:') }] };
}
