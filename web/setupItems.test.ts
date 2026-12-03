import { test } from "node:test";
import assert from "node:assert/strict";
import type { SetupChecklist, SetupItemView } from "./api.ts";
import { nextOpen, progress, progressLine, showSetup, stateLine, withBrowser } from "./setupItems.ts";

const item = (id: string, state: SetupItemView["state"], extra: Partial<SetupItemView> = {}): SetupItemView => ({ id, title: id, about: "", optional: false, manual: { label: "", steps: [] }, you: "", state, ...extra });

test("counts and the sidebar: hidden when everything is done or skipped", () => {
  const items = [item("model", "done"), item("whatsapp", "skipped"), item("x", "na"), item("iphone", "todo"), item("mail", "declined")];
  assert.deepEqual(progress(items), { done: 1, total: 3, open: 1, skipped: 1, declined: 1 });
  assert.equal(progressLine(progress(items)), "1 of 3 done · 1 later · 1 not wanted");
  const c: SetupChecklist = { platform: "mac", items, open: 1, agentTask: null };
  assert.equal(showSetup(c), true);
  assert.equal(showSetup(c, items.map((i) => (i.state === "todo" ? { ...i, state: "skipped" } : i))), false);
  assert.equal(showSetup(null), false);
});

test("notifications granted in this browser count as done", () => {
  assert.equal(withBrowser([item("notify", "todo")], "granted")[0].state, "done");
  assert.equal(withBrowser([item("notify", "todo")], "default")[0].state, "todo");
});

test("state lines say who did it", () => {
  assert.equal(stateLine(item("a", "done", { by: "agent", detail: "3 repos" })), "Done by the setup agent · 3 repos");
  assert.equal(stateLine(item("a", "done", { by: "person" })), "Done by you");
  assert.equal(stateLine(item("a", "todo", { optional: true })), "Optional");
  assert.equal(nextOpen([item("a", "todo"), item("b", "done"), item("c", "todo")], 0), 2);
});
