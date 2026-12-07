# Chrome and the agents

Agents check their work in the person's real Chrome (their logins, their tabs). They use the Chrome DevTools MCP with `--autoConnect`, the kit's pinned `chrome-devtools` recipe: add it with `taskdesk add chrome-devtools`. Chrome asks "Allow" when a session connects; turn it on once at `chrome://inspect/#remote-debugging` (Chrome 144 or newer). The agent prompt (`server/prompts.ts`) tells agents to use the `chrome-devtools` tools first and the **Claude in Chrome** extension only as a fallback. Taskdesk tiles its window on the left and Chrome on the right.

https://github.com/ChromeDevTools/chrome-devtools-mcp · https://developer.chrome.com/docs/devtools/agents/use-cases/auto-connect

`--remote-debugging-port` on the default profile does not work: Chrome 136 and newer block it.

## History

- November 2026: the Claude in Chrome extension had its own claude.ai login, separate from Claude Code, so a Claude account switch (`⇧A`) left the extension on the old account until the person signed in again. Taskdesk could only show the Chrome profile and a warning.
- To get rid of that, three ways were researched: Chrome DevTools MCP with `--autoConnect` (needs no account; chosen), Playwright MCP with `--extension`, and Browser MCP (least mature). The first is the default now. `--chrome` in `server/runner.ts` stays for the extension fallback.
