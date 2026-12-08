import { test } from "node:test";
import assert from "node:assert/strict";
import { CHAT_MIN, KEY_STEP, PANES, clampWidth, dragWidth, keyWidth, readWidth } from "./panes.ts";

test("a drag on the sidebar's right edge widens it to the right, the panel and pane edges to the left", () => {
  assert.equal(dragWidth("side", 268, 268, 300, 900), 300);
  assert.equal(dragWidth("panel", 280, 1000, 950, 900), 330);
  assert.equal(dragWidth("pane", 600, 700, 800, 900), 500);
});

test("limits: own minimum and maximum, and the chat keeps its minimum", () => {
  assert.equal(dragWidth("side", 268, 268, 0, 900), PANES.side.min);
  assert.equal(dragWidth("side", 268, 268, 2000, 2000), PANES.side.max);
  // the chat is 500 wide: the pane may take only 500 - CHAT_MIN more
  assert.equal(dragWidth("pane", 600, 700, 0, 500), 600 + 500 - CHAT_MIN);
  // a chat already below the minimum gives nothing, but a pane never goes below its own minimum
  assert.equal(dragWidth("pane", 600, 700, 0, 300), 600);
  assert.equal(clampWidth("pane", 100, 50), PANES.pane.min);
});

test("arrow keys move the divider the way the arrow points; Shift is ten steps; Home is the minimum", () => {
  assert.equal(keyWidth("side", 268, "ArrowRight", false, 900), 268 + KEY_STEP);
  assert.equal(keyWidth("panel", 280, "ArrowRight", false, 900), 280 - KEY_STEP);
  assert.equal(keyWidth("pane", 600, "ArrowLeft", true, 2000), 600 + 10 * KEY_STEP);
  assert.equal(keyWidth("panel", 400, "Home", false, 900), PANES.panel.min);
  assert.equal(keyWidth("side", 268, "a", false, 900), null);
});

test("kept widths: only sane numbers, clamped", () => {
  assert.equal(readWidth("side", null), null);
  assert.equal(readWidth("side", "abc"), null);
  assert.equal(readWidth("side", "0"), null);
  assert.equal(readWidth("side", "9999"), PANES.side.max);
  assert.equal(readWidth("panel", "300"), 300);
});
