import assert from "node:assert/strict";
import { test } from "node:test";
import { asList } from "./lists.ts";

test("asList: a real list passes through", () => {
  const evs = [{ id: "a" }, { id: "b" }];
  assert.equal(asList(evs, "chat events"), evs);
  assert.deepEqual(asList([], "chat events"), []);
});

test("asList: what a restarting service sends throws instead of crashing later", () => {
  // `call` turns an empty or HTML 200 body into {}; older servers and errors send objects.
  for (const bad of [{}, undefined, null, "<html></html>", 3, { error: "x" }, { events: [] }]) {
    assert.throws(() => asList(bad, "chat events"), /no chat events/);
  }
});
