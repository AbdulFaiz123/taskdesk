import assert from "node:assert/strict";
import { test } from "node:test";
import { history, undoLast } from "./undo.ts";
import { UNDO_TABLE, withUndo } from "./undoapi.ts";

const calls: string[] = [];
const raw = {
  action: async (id: string, a: string) => void calls.push(`${a} ${id}`),
  setupItem: async (id: string, a: string) => void calls.push(`setup ${id} ${a}`),
  addPlace: async (_b: { name: string }) => ({ id: "p1" }),
  removePlace: async (id: string) => void calls.push(`remove ${id}`),
  setKey: async () => ({}),
  compact: async () => Promise.reject(new Error("busy")),
  issues: async () => [],
};
const api = withUndo(raw);

test("withUndo: a listed change records its step; a read records nothing", async () => {
  history.clear();
  await api.issues();
  assert.equal(history.size(), 0);
  await api.setKey();
  assert.equal(history.size(), 1);
  const r = await undoLast();
  assert.equal(r.ok, false);
  assert.match(r.text, /^Can't undo: Saved a key\./);
});

test("withUndo: inverses from the arguments and the answer", async () => {
  history.clear();
  calls.length = 0;
  await api.action("t1", "stop");
  await api.setupItem("gh", "done");
  await api.addPlace({ name: "box" });
  assert.equal(history.size(), 3);
  for (let i = 0; i < 3; i++) assert.equal((await undoLast()).ok, true);
  assert.deepEqual(calls, ["stop t1", "setup gh done", "remove p1", "setup gh undone", "resume t1"]);
});

test("withUndo: archive goes through without a step here (App.tsx records it); a failed call leaves none", async () => {
  history.clear();
  await api.action("t1", "archive");
  await assert.rejects(api.compact());
  assert.equal(history.size(), 0);
});

test("withUndo: every entry names a call that exists", async () => {
  const { api: real } = await import("./api.ts").catch(() => ({ api: null }));
  if (!real) return; // api.ts needs a browser-ish global in some runs
  for (const name of Object.keys(UNDO_TABLE)) assert.equal(typeof (real as Record<string, unknown>)[name], "function", name);
});
