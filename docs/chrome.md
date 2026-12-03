# Chrome and the agents

Agents check their work in the person's real Chrome (their logins, their tabs). Since November 2026 the default is option 1 below (Chrome DevTools MCP with `--autoConnect`, the kit's `chrome-devtools` recipe). Chrome asks "Allow" when a session connects. The agent prompt (`server/prompts.ts`) tells agents to use the `chrome-devtools` tools first and the **Claude in Chrome** extension only as a fallback. Taskdesk tiles its window on the left and Chrome on the right.

## The open problem: the extension login

The extension has its own claude.ai login, separate from Claude Code. When the person switches the Claude account in Taskdesk (`⇧A`), the agents run on the new account at once, but the extension stays on the old one. The person must sign in again in the extension once. Taskdesk shows the Chrome profile and a warning at the bottom left, but it cannot switch the extension login itself.

## Ways to fix it (researched November 2026)

1. **Chrome DevTools MCP with `--autoConnect`** (Google, best fit). It controls the real, running Chrome profile and needs no account at all.
   - Needs Chrome 144 or newer. Turn it on once at `chrome://inspect/#remote-debugging`; Chrome then asks to allow each connection.
   - Add it through claude-kit (or `.mcp.json`): `npx -y chrome-devtools-mcp@latest --autoConnect --no-usage-statistics --no-performance-crux`
   - Open questions: does the allow dialog come back for every session, and do several agents at once work?
   - https://github.com/ChromeDevTools/chrome-devtools-mcp · https://developer.chrome.com/docs/devtools/agents/use-cases/auto-connect
2. **Playwright MCP with `--extension`** (Microsoft): a bridge extension connects to the real profile, no account. Fallback if 1 does not work. https://github.com/microsoft/playwright-mcp
3. **Browser MCP**: same idea, least mature. https://github.com/BrowserMCP/mcp

Not an option: `--remote-debugging-port` on the default profile. Chrome 136+ blocks it.

Done: option 1 is the default (`claude-kit add chrome-devtools`); `--chrome` in `server/runner.ts` stays, for the fallback.
