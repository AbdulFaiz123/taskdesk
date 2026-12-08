import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyNav, visit, step, canBack, canForward, NAV_MAX } from "./navstack.ts";

const t = (task: string | null, page = "home") => ({ task, page });

test("visit adds places and never the same one twice in a row", () => {
  let s = visit(emptyNav, t("a"));
  s = visit(s, t("a"));
  s = visit(s, t("b"));
  assert.deepEqual(s.list, [t("a"), t("b")]);
  assert.equal(s.at, 1);
  assert.ok(canBack(s));
  assert.ok(!canForward(s));
});

test("back then a new place drops what lay ahead", () => {
  let s = visit(visit(visit(emptyNav, t("a")), t("b")), t("c"));
  const r = step(s, -1)!;
  assert.deepEqual(r.place, t("b"));
  s = r.stack;
  assert.ok(canForward(s));
  s = visit(s, t("d"));
  assert.deepEqual(s.list, [t("a"), t("b"), t("d")]);
  assert.ok(!canForward(s));
});

test("step skips places that are gone and stops at the ends", () => {
  const s = visit(visit(visit(emptyNav, t("a")), t("gone")), t("c"));
  const r = step(s, -1, (p) => p.task !== "gone")!;
  assert.deepEqual(r.place, t("a"));
  assert.equal(step(r.stack, -1), null);
  assert.deepEqual(step(r.stack, 1, (p) => p.task !== "gone")!.place, t("c"));
});

test("pages count as places and the list is capped", () => {
  let s = visit(emptyNav, t("a"));
  s = visit(s, t("a", "settings"));
  assert.equal(s.list.length, 2);
  for (let i = 0; i < NAV_MAX + 10; i++) s = visit(s, t(String(i)));
  assert.equal(s.list.length, NAV_MAX);
  assert.equal(s.at, NAV_MAX - 1);
});
