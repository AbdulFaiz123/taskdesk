# To-dos

The person's to-do list ("Your to-dos"): their own to-dos plus the open to-dos of their done cards, in one list.

- **Fields.** Text, notes (own to-dos), a group, a due date (`"YYYY-MM-DD"` or `"YYYY-MM-DDTHH:MM"`, local time; a day without a time is due at 09:00) and reminder steps (`remind`: minutes before the due time). The due time itself always reminds.
- **Order.** Overdue, Today, Next 7 days, Later, No date; inside a heading by due time. The rules are pure in `web/todos.ts` (tested in `server/todos.test.ts`), shared by the server and the web.
- **Groups.** Each person's own (for example Work, Side project, Private): add, rename, recolour, remove. Removing a group keeps its to-dos.
- **Reminders.** `server/todos.ts` checks every 30 s. A due reminder goes as a push to the person's phones (`notifyTodo` in `push.ts`, `open: "todos"`; the one at the due time is time-sensitive), and the open web app shows a note (`todo-due`). Each reminder fires once; ones already past when a due date is set never fire late; after a long downtime only the latest goes out.
- **Storage.** `<data>/todos.json`, in multiplayer `<data>/people/<id>/todos.json`. Card to-dos keep their fields on the done card (`todo` action with `due`, `remind`, `group`, `text`).
- **API.** `GET/POST /api/todos`, `POST/DELETE /api/todos/:id`, `POST /api/todos/groups`, `POST/DELETE /api/todos/groups/:id` (`server/routes/todos.ts`; also on the phone listener). Agents reach it with the `api` tool (`addTodo` etc. in `web/api.ts`); a group can be given by its name.
- **Let an agent do it.** A to-do an agent could do goes to a new task: the ▷ button on a row (on hover) or "Let an agent do it" in the editor (⌘⇧↵; the notes typed there go along). `POST /api/tasks` with `todo: { id }` (own) or `todo: { task, index }` (a done card's), the person's text as `prompt` (a note): the server writes the task's first message (`todoTaskPrompt` in `server/prompts.ts`: the to-do, its notes and due date, the task it came from, the `api` call that ticks it), runs it in the folder of the task it came from (else Auto) and marks the to-do with `agentTask`. The row then says "Agent on it" and its button opens that task; the agent ticks the to-do when it is done. The phone apps do the same: iPhone (`ios/Taskdesk/Todos.swift`, `handTodoToAgent`) and Android (`TodosScreen.kt`, `Store.todoToAgent`) show ▷ on a row and "Let an agent do it" in the editor, then open the new task; the phone listener already allows `POST /api/tasks`.
- **Web.** `web/Todos.tsx`: the To-dos page (`#/todos`, G T, the sidebar's To-dos row with the counts opens it) with group chips, the editor (click a row, or New to-do / + / ⇧T) and the groups dialog. The phone's To-dos tab shows the same list.

## What goes where (no new features: to-dos, Later, Workflows)

- **To-do**: only what the person must do themselves (pay, decide, sign, a personal message, an appointment in person). One-off, with a due date and reminders when there is a deadline.
- **Done by an agent at once**: anything an agent can do (check a mailbox, look up a status, draft or send a reply, fill a form). Drafts in the person's name go on one approval card, never into the to-dos.
- **Later**: an agent's task that must wait until a time (a reply, a payout, a date) gets a reminder (H, or a `remind` step with a `reply`), and the agent goes on by itself when it is due.
- **Workflow**: everything that repeats (the daily mail check, a weekly digest, a quarterly deadline). A workflow that needs the person creates the next to-do itself, with its due date; to-dos have no repeat of their own.
