import { test } from "node:test";
import assert from "node:assert/strict";
import { answerText, answered, emptyPage, pagesOf, pickOn } from "./multiask.ts";

const ask = {
  question: "Which fruit?",
  options: [{ label: "Apple", reply: "Apple, please" }, { label: "Banana" }, { label: "Later", kind: "remind" as const }],
  more: [{ question: "Which toppings?", multi: true, options: [{ label: "Cream" }, { label: "Nuts" }, { label: "Honey" }] }],
};

test("pagesOf: the card's own question first, reminders left out", () => {
  const p = pagesOf(ask);
  assert.equal(p.length, 2);
  assert.deepEqual(p[0].options.map((o) => o.label), ["Apple", "Banana"]);
  assert.equal(p[1].multi, true);
});

test("pickOn: single choice keeps one, multi toggles, Other opens a field", () => {
  const [one, many] = pagesOf(ask);
  let s = pickOn(one, emptyPage(), 0);
  s = pickOn(one, s, 1);
  assert.deepEqual(s.picked, [1]);
  s = pickOn(one, s, -1);
  assert.deepEqual([s.picked, s.other], [[], ""]);
  assert.equal(answered(s), false);
  let m = pickOn(many, emptyPage(), 2);
  m = pickOn(many, m, 0);
  m = pickOn(many, m, 2);
  assert.deepEqual(m.picked, [0]);
  m = pickOn(many, m, -1);
  assert.equal(m.other, "");
  assert.deepEqual(m.picked, [0]);
});

test("answerText: each question with its answer, Other text and skipped", () => {
  const pages = pagesOf(ask);
  const a = pickOn(pages[0], emptyPage(), 0);
  const b = { ...pickOn(pages[1], emptyPage(), 2), other: "Chocolate" };
  assert.equal(answerText(pages, [a, b]), "1. Which fruit?\n→ Apple, please\n\n2. Which toppings?\n→ Honey; Chocolate");
  assert.equal(answerText(pages, [a, { ...emptyPage(), skipped: true }]).split("\n").pop(), "→ (skipped)");
});
