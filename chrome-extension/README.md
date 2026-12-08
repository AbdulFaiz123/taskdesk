# Taskdesk Chrome Bridge

Lets agents on a Taskdesk server see and control **all tabs** of the person's own Chrome (also tabs the person opened),
in the background, with **several agents at once** and **per-tab claims** so two agents never drive or close the same tab.
Chrome stays in the background; new tabs open inactive; nothing steals focus.

```
agent (browser_mac) -> chrome-devtools-mcp -> Taskdesk server (/chromebridge, WSS) <- extension (chrome.debugger) -> tabs
```

## Built-in setup (recommended)

1. Open Taskdesk **Settings › Your computer (`⇧D`)**.
2. Click **Connect Chrome** in the **Your Chrome** row.
   - Taskdesk generates a per-person `0600` token, writes the preconfigured extension to `~/.taskdesk/chrome-extension/` on
     your computer, opens `chrome://extensions`, and reveals the folder in Finder.
   - Switch on **Developer mode** (top right) and drag `chrome-extension` onto the page (or click **Load unpacked**).
   - Without a paired computer online (or on Windows/Linux), click **Download extension** to get a preconfigured ZIP.
3. Once connected, every agent session gets `browser_mac` automatically over Taskdesk's existing HTTPS/WSS endpoint
   (`/chromebridge`, behind `tailscale serve` — no extra port or separate daemon needed).
4. Future updates happen silently via **Update & reload extension** (or `scripts/install.sh`) with zero clicks in Chrome.

## Per-tab claims

- **Read-only discovery** (`Target.getTargets`, `Target.setDiscoverTargets`, `Target.getTargetInfo`) is open to every agent.
- **Exclusive claim** happens when an agent creates a tab (`Target.createTarget`), attaches (`Target.attachToTarget`),
  sends a tab command, or closes a tab (`Target.closeTarget`). If another live agent holds the tab, the call is refused
  with a clear error naming the claiming task.
- Claims release automatically on `Target.detachFromTarget`, client disconnect, tab close, debugger detach, or 5 minutes idle.

## Standalone bridge (manual / testing)

`bridge.mjs` is kept for standalone testing outside Taskdesk: `pnpm add ws`, run `node bridge.mjs`, expose `5710` on the
tailnet, copy `extension/` with a `config.js`, then Chrome › Extensions › Developer mode › Load unpacked.
