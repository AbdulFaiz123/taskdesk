// Cua Driver must never take the person's real mouse, keyboard focus or window order while they work.
// One rule for both guards: Taskdesk's proxy for `cua_mac` (server/macpointer.ts) and the kit hook
// `cua-background` (hooks/cua-background.mjs) for sessions on the Mac itself (`cua-driver`). Pure.
//
// Refused:
// - `delivery_mode: "foreground"` on any tool (fronts the window, drives the real pointer or HID keys)
// - pointer actions on the desktop scope (`scope: "desktop"` or a desktop `target`): they move the real pointer
// - keyboard actions on the desktop scope: they go to whatever app is in front, the person's app
// - `bring_to_front` (activates an app and leaves it in front) and `set_window_frame` (moves the person's windows)
// - the same inside `run_steps` and `run_script`

/** Pointer actions whose desktop scope moves the real pointer (reads such as get_desktop_state stay allowed). */
const POINTER = new Set(['click', 'double_click', 'right_click', 'move_cursor', 'drag', 'scroll'])
/** Keyboard actions whose desktop scope types into the frontmost app. */
const KEYS = new Set(['press_key', 'hotkey', 'type_text'])
/** Tools that always take the front or move the person's windows. */
const ALWAYS = new Map([
  ['bring_to_front', 'bring_to_front (it activates the app and leaves it in front)'],
  ['set_window_frame', 'set_window_frame (it moves and resizes the person\'s windows)'],
])

/** The tool name without an MCP prefix: `mcp__cua-driver__click` and `mcp__cua_mac__click` are `click`. */
export function bareTool(name) {
  const n = String(name ?? '')
  return n.startsWith('mcp__') ? n.slice(n.lastIndexOf('__') + 2) : n
}

/** Why this Cua Driver call would take the person's real pointer, focus or windows; null when it stays in the background. */
export function realPointerUse(tool, args) {
  const always = ALWAYS.get(tool)
  if (always) return always
  if (!args || typeof args !== 'object') return null
  if (args.delivery_mode === 'foreground') return `${tool} with delivery_mode "foreground"`
  const desktop = args.scope === 'desktop' || args.target?.kind === 'desktop'
  if (desktop && POINTER.has(tool)) return `${tool} on the desktop scope`
  if (desktop && KEYS.has(tool)) return `${tool} on the desktop scope (it types into the app in front)`
  if (tool === 'run_steps' && Array.isArray(args.steps)) {
    for (const s of args.steps) {
      const why = typeof s?.tool === 'string' ? realPointerUse(s.tool, s.args) : null
      if (why) return `run_steps: ${why}`
    }
  }
  if (tool === 'run_script') {
    const src = JSON.stringify(args)
    if (/delivery_mode\W{0,6}foreground/.test(src)) return 'run_script with delivery_mode "foreground"'
    if (/scope\W{0,6}desktop|kind\W{0,6}desktop/.test(src)) return 'run_script with a desktop-scoped action'
    const t = [...ALWAYS.keys()].find(k => new RegExp(`\\b${k}\\b`).test(src))
    if (t) return `run_script with ${t}`
  }
  return null
}

/** The text the agent reads instead of the call's result. */
export function refusalText(why, who = 'the person') {
  return (
    `Refused: ${why} would take ${who}'s real mouse pointer, keyboard focus or windows on the Mac while they work. ` +
    'Stay in the background: element tokens (AX), background pixel clicks, set_value, invoke_menu, browser_* tools ' +
    'with their default delivery, browser_pointer, launch_app (it launches in the background). ' +
    'Open/Save panels: click with action "open" on their rows by element_token (it works even when it reports -25205). ' +
    `If a step truly needs the front window, ask ${who} to do that one step.`
  )
}
