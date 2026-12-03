// Cua Driver on the person's Mac (`cua_mac`) must never take their mouse or keyboard focus while they work.
// Its only routes that do are `delivery_mode: "foreground"` (fronts the window, drives the real pointer) and
// desktop-scoped pointer actions (`scope: "desktop"` or a desktop `target`, which move the real OS pointer).
// The proxy refuses these calls before they reach the Mac (pure, tested in macpointer.test.ts).

/** Pointer actions whose desktop scope moves the real pointer (reads such as get_desktop_state stay allowed). */
const POINTER = new Set(['click', 'double_click', 'right_click', 'move_cursor', 'drag', 'scroll']);

/** Why this cua_mac tool call would take the person's real pointer or focus, or null when it stays in the background. */
export function realPointerUse(tool: string, args: unknown): string | null {
  if (!args || typeof args !== 'object') return null;
  const a = args as Record<string, unknown>;
  if (a.delivery_mode === 'foreground') return `${tool} with delivery_mode "foreground"`;
  const t = a.target as { kind?: unknown } | undefined;
  if (POINTER.has(tool) && (a.scope === 'desktop' || t?.kind === 'desktop')) return `${tool} on the desktop scope`;
  if (tool === 'run_steps' && Array.isArray(a.steps)) {
    for (const s of a.steps as { tool?: unknown; args?: unknown }[]) {
      const why = typeof s?.tool === 'string' ? realPointerUse(s.tool, s.args) : null;
      if (why) return `run_steps: ${why}`;
    }
  }
  if (tool === 'run_script') {
    const src = JSON.stringify(a);
    if (/delivery_mode\W{0,6}foreground/.test(src)) return 'run_script with delivery_mode "foreground"';
    if (/scope\W{0,6}desktop/.test(src)) return 'run_script with a desktop-scoped action';
  }
  return null;
}

/** The tool result the agent gets instead. */
export function realPointerRefusal(why: string, who: string) {
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: `Refused by Taskdesk: ${why} would move ${who}'s real mouse pointer or take their focus on the Mac while they work. Stay in the background: use element tokens (AX), background pixel clicks, browser_* tools with their default delivery, set_value, or browser_pointer. For a web page use the server browser (\`browser\`) or \`browser_mac\`. If a step truly needs the front window, ask ${who} with ask_user to do that one step.`,
      },
    ],
  };
}
