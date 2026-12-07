// Cua Driver on the person's Mac (`cua_mac`) must never take their mouse, keyboard focus or windows while they work.
// The rule lives in kit/lib/cuabackground.mjs, shared with the kit hook `cua-background` that guards sessions
// on the Mac itself. The proxy refuses these calls before they reach the Mac (tested in macpointer.test.ts).
import { realPointerUse as rule, refusalText, frontingCommand as fronting } from '../kit/lib/cuabackground.mjs';

/** Why this cua_mac tool call would take the person's real pointer, focus or windows, or null when it stays in the background. */
export function realPointerUse(tool: string, args: unknown): string | null {
  return rule(tool, args);
}

/** The tool result the agent gets instead. */
export function realPointerRefusal(why: string, who: string) {
  const text = `${refusalText(why, who)} For a web page use the server browser (\`browser\`) or \`browser_mac\`; ask with ask_user.`;
  return { isError: true, content: [{ type: 'text', text: text.replace(/^Refused:/, 'Refused by Taskdesk:') }] };
}

/** Why a run_on_mac command would bring a browser or app to the front on the person's Mac, or null (cuabackground.mjs). */
export function frontingCommand(command: string): string | null {
  return fronting(command);
}

/** What the agent reads instead when run_on_mac refuses such a command. */
export function frontingRefusal(why: string, n: string): string {
  return (
    `Refused by Taskdesk: ${why} would take ${n}'s screen while they work. Open a page in the background instead: ` +
    'cua_mac `launch_app` with `bundle_id` "com.google.Chrome" and `urls` ["https://…"] (Chrome stays behind the app in front); ' +
    'a Chrome with its own profile: `launch_app` with `creates_new_application_instance: true` and `additional_arguments` ' +
    '["--user-data-dir=…", "--new-window", "https://…"]. Then work in it through cua_mac (element tokens, browser_* tools). ' +
    `Only when ${n} asked to see it on their screen right now, call run_on_mac again with front: true.`
  );
}

/**
 * How agents get through macOS Open and Save panels (file pickers) in the background. Tested on macOS 26 with Cua Driver
 * 0.70–0.73: AXOpen on the panel's rows works (in list view), but the driver reports it as failed (-25205); some apps'
 * panels (1Password) ignore AXOpen on files, there selecting the AXRow by token and pressing the panel's Open button works.
 * Pixel clicks, Cmd+Shift+G and typed paths never reach a panel that is not in front. Sent with the cua_mac server's instructions
 * and after such a result.
 */
export const PANEL_NOTE =
  'Open and Save panels (file pickers) work in the background only through AXOpen: click with action "open" (or double_click) by element_token ' +
  'on a sidebar place (AXCell, e.g. the home folder) or on a row of the file list (AXTextField): a folder opens, a file is picked and the panel closes. ' +
  'First switch the panel to list view: press its view menu button (AXMenuButton, help "…Symbole, Liste oder Spalten…" / "icons, list or columns"), then its "Liste"/"List" item; ' +
  'in column view AXOpen on a folder row does nothing. The panel keeps list view for the next time. ' +
  'Rows below the visible part are in the tree too: act on them by token, no scroll. ' +
  'Cua Driver then says "AXOpen returned -25205" although the action ran: re-read the window (or list_windows: the panel is gone) before you retry. ' +
  'If the panel is still open with the file not picked (some apps, e.g. 1Password): click the file\'s AXRow by element_token (a plain click, it selects the row), ' +
  'then press the panel\'s default button ("Öffnen"/"Open"/"OK", enabled once a row is selected). ' +
  'Pixel clicks on rows, Cmd+Shift+G (Go to folder) and typed paths do not reach a panel in the background. ' +
  'A Save panel: set_value on its name field, then press its Save button. ' +
  'No panel at all is better: a web page\'s <input type=file> in Chrome takes browser_set_input_files; a password export on the computer goes in with the api call passwordImportFromComputer.';

const AXOPEN_FAILED = /AXOpen\)? returned -25205/;

/** The call's result with the panel note added when Cua Driver reports AXOpen's -25205 (the action ran anyway). */
export function withPanelNote<R>(tool: string, result: R): R {
  if (!['click', 'double_click', 'run_steps', 'run_script'].includes(tool)) return result;
  const r = result as { content?: { type: string; text?: string }[] } | null;
  if (!r || !Array.isArray(r.content) || !r.content.some((c) => c?.type === 'text' && AXOPEN_FAILED.test(c.text ?? ''))) return result;
  const note = 'Taskdesk: AXOpen usually ran despite -25205 (Open/Save panels, Finder-like lists). Re-read the window before you retry. ' + PANEL_NOTE;
  return { ...r, content: [...r.content, { type: 'text', text: note }] } as R;
}
