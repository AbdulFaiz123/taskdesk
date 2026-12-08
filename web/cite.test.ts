import { test } from "node:test";
import assert from "node:assert/strict";
import { citedEvent, repliesTo, splitCite } from "./cite.ts";

test("splitCite reads the label, the quote and the rest", () => {
  assert.deepEqual(splitCite("Plain text"), { on: null, quote: null, body: "Plain text" });
  const a = splitCite("[On: Fix the offline start]\n[Replying to Alice's message]\n> my local mac app should …\n\nDone, it works.");
  assert.equal(a.on, "Fix the offline start");
  assert.deepEqual(a.quote, { who: "Alice's message", excerpt: "my local mac app should …" });
  assert.equal(a.body, "Done, it works.");
  assert.deepEqual(splitCite("[On: Docs]\n\nWrote the guide."), { on: "Docs", quote: null, body: "Wrote the guide." });
});

const ev = [
  { id: "u1", kind: "user", by: "person", text: "Fix the login" },
  { id: "u2", kind: "user", by: "person", text: "And then: my local **Mac app** should also work without the server, please" },
  { id: "a1", kind: "assistant", text: "[Replying to my message]\n> my local Mac app should also work without …\n\nOn it." },
  { id: "a2", kind: "assistant", text: "[Replying to my message]\n> Fix the login\n\nFixed." },
  { id: "a3", kind: "assistant", text: "[Replying to my message]\n> nothing like that\n\nHm." },
];

test("citedEvent finds the newest person message with the quote's first words", () => {
  assert.equal(citedEvent(ev, { who: "my message", excerpt: "my local Mac app should also work without …" })?.id, "u2");
  assert.equal(citedEvent(ev, { who: "x", excerpt: "fix the LOGIN" })?.id, "u1");
  assert.equal(citedEvent(ev, { who: "x", excerpt: "nothing like that" }), undefined);
  assert.equal(citedEvent(ev, { who: "x", excerpt: "Fix the login" }, 0), undefined, "only messages before it");
});

test("repliesTo counts the agent messages that cite each person message", () => {
  assert.deepEqual(repliesTo(ev), { u2: ["a1"], u1: ["a2"] });
});
