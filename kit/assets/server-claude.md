<!-- On the server, ~/.claude/CLAUDE.md (the Mac's, copied by taskdesk export-to) imports this file from /opt/taskdesk/kit, so a Taskdesk deploy reaches it. Edit it here (Taskdesk's kit/assets), not on the server. -->
## On the server (copied from the Mac)

The rules above come from the Mac (`taskdesk export-to` overwrites `~/.claude/CLAUDE.md`; change them there). Here:

- Linux server, usually inside Taskdesk. `/Users/<name>/Source` above means `~/Source`; clone a missing repo there with `gh repo clone`. No macOS: no Keychain, desktop app, `open` or launchd.
- Keys: `"$(taskdesk secret get A --service S)"` inside the command that needs it (`taskdesk secret list --all` for names). Never print or log a value.
- Browser: Taskdesk's server browser (`browser` tools). This replaces every rule above about the person's own Chrome, `chrome-devtools` or Claude in Chrome.
- Memory (`~/.claude/memory`) is the main copy and syncs with the Mac every 10 minutes; deleting a note here does not delete the Mac's copy.
- Connectors run in the kit's gateway on this server. One that needs a login or a new key: the person uses "Log in again" / "Replace key" on Taskdesk's Connectors page.
- Containers: Docker as installed on the server; the Colima rule above is for the Mac.
