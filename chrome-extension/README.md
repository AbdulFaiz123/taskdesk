# Taskdesk Chrome bridge (prototype)

Lets agents on the server see and control **all tabs** of the person's own Chrome (also tabs the person opened), in the
background, with **several agents at once**. Chrome stays in the background; new tabs open inactive; nothing is raised.

```
agent -> chrome-devtools-mcp / puppeteer -> 127.0.0.1:9333 (bridge.mjs) <- wss <- extension (chrome.debugger) -> tabs
```

- `bridge.mjs` (server): serves `/json/version` and a browser-level CDP websocket on `127.0.0.1:9333` (same contract as a
  Chrome debug port, so existing tools work unchanged) and an extension websocket on `:5710` (token, expose on the tailnet only).
  Every client gets its own id; sessions are per client, so agents do not mix up their tabs.
- `extension/` (Chrome, MV3): emulates `Target.*` on top of `chrome.debugger`. Tabs are attached lazily; Chrome's own pages
  (`chrome://`, other extensions) are not offered. `Page.bringToFront` and `Target.activateTarget` are no-ops, focus
  emulation keeps hidden tabs running.
- `GET 127.0.0.1:9333/reload` makes the extension reload itself (after its files changed on disk).

Install by hand for now: `pnpm add ws`, run `node bridge.mjs`, expose `5710` on the tailnet, copy `extension/` to the Mac with a
`config.js`, then Chrome > Extensions > Developer mode > Load unpacked.

Known limits: Chrome shows its "debugging this browser" bar on controlled tabs; no per-tab claims between agents yet (agents
share a tab if both ask for it); not yet wired into the Mac app installer or the `browser_mac` tool.
