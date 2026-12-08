import { test } from "node:test";
import assert from "node:assert/strict";
import { newMarkIndex, seenNow } from "./newmark.ts";

const items = [
  { type: "event", ev: { id: "a", kind: "user", by: "person", at: 10 } },
  { type: "event", ev: { id: "b", kind: "assistant", at: 20 } },
  { type: "event", ev: { id: "c", kind: "user", by: "person", at: 30 } },
  { type: "tools", tools: [{ id: "d", kind: "tool", at: 40 }] },
  { type: "event", ev: { id: "e", kind: "assistant", at: 50 } },
];

test("no divider on a first visit or when nothing is new", () => {
  assert.equal(newMarkIndex(items, null), -1);
  assert.equal(newMarkIndex(items, 50), -1);
});

test("the divider sits above the first item after the time that is not the person's own", () => {
  assert.equal(newMarkIndex(items, 15), 1);
  assert.equal(newMarkIndex(items, 25), 3);
  assert.equal(newMarkIndex(items.slice(0, 3), 25), -1);
});

test("seenNow keeps the newest event time", () => {
  assert.equal(seenNow([{ id: "x", kind: "assistant", at: 5 }, { id: "y", kind: "assistant", at: 9 }], 3), 9);
  assert.equal(seenNow([], 7), 7);
  assert.equal(seenNow(undefined, null), null);
});
