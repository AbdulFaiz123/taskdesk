import { test } from "node:test";
import assert from "node:assert/strict";
import { workingText, WORKING_WORDS, WORKING_SLOT_MS } from "./working.ts";

test("without a Now line it walks through the words, one per slot", () => {
  const a = workingText("t1:1", 0);
  const b = workingText("t1:1", WORKING_SLOT_MS);
  assert.ok(WORKING_WORDS.includes(a.text) && WORKING_WORDS.includes(b.text));
  assert.notEqual(a.text, b.text);
  assert.equal(a.info, false);
});

test("with a Now line it takes turns: the step first, then a word", () => {
  const a = workingText("t1:1", 100, "Running the tests");
  assert.deepEqual([a.text, a.info], ["Running the tests", true]);
  const b = workingText("t1:1", WORKING_SLOT_MS + 1, "Running the tests");
  assert.equal(b.info, false);
  assert.ok(WORKING_WORDS.includes(b.text));
  assert.equal(workingText("t1:1", 2 * WORKING_SLOT_MS, "Running the tests").text, "Running the tests");
});

test("the same turn gives the same text; a blank Now line counts as none", () => {
  assert.equal(workingText("x", 9000).text, workingText("x", 9000).text);
  assert.equal(workingText("x", 0, "  ").info, false);
});
