---
paths:
  - "server/asks.ts"
---

The person's questions: the agent answers in plain chat text, like plain Claude Code; cards are only for Needs you (`ask_user`) and Done (`report_done`). There are no Answer cards and no "Lean mode" setting any more (it is the only mode); old `answer` events read as plain agent text (`normalizeEvent` in `store.ts`). A message that asked something (`asksSomething` in `asks.ts`) and got a plain answer puts the task back where it was (`stateBefore`), no orchestrator. A card the agent puts up in that turn with no chat text after its last tool call is refused once (`cardBeforeAnswer` in `asks.ts`, `askBeforeAnswer` in `runner.ts`): the answer goes into the chat first, not into a card's context. Any message typed while a question card is open closes it, a side question too: the agent decides whether to put it up again (`closedNote`; docs/cards.md "One open card").

See also (notes that name the same files; read them before you change shared rules): `taskdesk-tools`, `cards-iphone`.
