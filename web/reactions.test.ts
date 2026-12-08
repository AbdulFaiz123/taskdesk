import { test } from "node:test";
import assert from "node:assert/strict";
import { isEmoji, toggleReaction, reactionChips, reactTarget } from "./reactions.ts";

test("isEmoji takes one emoji and refuses text", () => {
  for (const e of ["👍", "❤️", "👍🏽", "🇩🇪", "👨‍👩‍👧", "1️⃣", "✅"]) assert.ok(isEmoji(e), e);
  for (const e of ["", "ok", "a", "1", "👍👍", "👍 ok", "<b>"]) assert.ok(!isEmoji(e), e);
});

test("toggleReaction adds once and removes only the reactor's own", () => {
  let l = toggleReaction(undefined, { emoji: "👍", by: "person" }, true, 1);
  l = toggleReaction(l, { emoji: "👍", by: "person" }, true, 2);
  assert.equal(l.length, 1);
  l = toggleReaction(l, { emoji: "👍", by: "agent" }, true, 3);
  assert.equal(l.length, 2);
  l = toggleReaction(l, { emoji: "👍", by: "person" }, false, 4);
  assert.deepEqual(l.map((r) => r.by), ["agent"]);
});

test("reactionChips groups by emoji and marks mine and the agent's", () => {
  const chips = reactionChips(
    [
      { emoji: "👍", by: "agent", at: 1 },
      { emoji: "🎉", by: "person", who: "bob", at: 2 },
      { emoji: "👍", by: "person", who: "alice", at: 3 },
    ],
    "alice",
  );
  assert.deepEqual(chips, [
    { emoji: "👍", count: 2, mine: true, agent: true },
    { emoji: "🎉", count: 1, mine: false, agent: false },
  ]);
});

test("reactTarget picks the newest person message, or the one the hint names", () => {
  const ev = [
    { id: "a", kind: "user", text: "Fix the login", by: "person" },
    { id: "b", kind: "assistant", text: "On it" },
    { id: "c", kind: "user", text: "Also the footer", by: "person" },
    { id: "d", kind: "user", text: "restart note", by: "system" },
    { id: "e", kind: "user", text: "gone", by: "person", hidden: "rewound" },
  ];
  assert.equal(reactTarget(ev)?.id, "c");
  assert.equal(reactTarget(ev, "fix the LOGIN")?.id, "a");
  assert.equal(reactTarget(ev, "nothing like this"), null);
});
