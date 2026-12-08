# Chrome and the agents

Agents check their work in the person's real Chrome (their logins, their tabs). They use the Chrome DevTools MCP with `--autoConnect`, the kit's pinned `chrome-devtools` recipe: add it with `taskdesk add chrome-devtools`. Chrome asks "Allow" when a session connects; turn it on once at `chrome://inspect/#remote-debugging` (Chrome 144 or newer). The agent prompt (`server/prompts.ts`) tells agents to use the `chrome-devtools` tools first and the **Claude in Chrome** extension only as a fallback.

https://github.com/ChromeDevTools/chrome-devtools-mcp · https://developer.chrome.com/docs/devtools/agents/use-cases/auto-connect

`--remote-debugging-port` on the default profile does not work: Chrome 136 and newer block it.

Maintainers: why this replaced the Claude in Chrome extension is in [maintainers/chrome.md](maintainers/chrome.md).
