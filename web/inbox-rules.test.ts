import { test } from "node:test";
import assert from "node:assert/strict";
import { avatarHue, channelLogo, initials, readable } from "./inbox-rules.ts";

test("channelLogo: brand logos, mail by connector or address", () => {
  assert.equal(channelLogo("slack"), "slack");
  assert.equal(channelLogo("whatsapp"), "whatsapp");
  assert.equal(channelLogo("email", "google-work"), "gmail");
  assert.equal(channelLogo("email", undefined, "me@gmail.com"), "gmail"); // private-scan: allow placeholder address on the public gmail domain
  assert.equal(channelLogo("email", "ms365"), "outlook");
  assert.equal(channelLogo("email", undefined, "me@example.com"), null);
  assert.equal(channelLogo("sms"), null);
});

test("initials and a steady colour", () => {
  assert.equal(initials("Jane Weber"), "JW");
  assert.equal(initials("support@example.com"), "SU");
  assert.equal(initials("Search Console Team <no-reply@example.com>"), "ST");
  assert.equal(initials(""), "?");
  assert.equal(avatarHue("Mara"), avatarHue("mara"));
});

import { cheapModelOf } from "./inbox-rules.ts";
test("cheapModelOf: Sonnet on Claude, a small model elsewhere", () => {
  assert.equal(cheapModelOf("claude", []), "sonnet");
  assert.equal(cheapModelOf("openrouter", ["a/b"], "qwen/cheap"), "qwen/cheap");
  assert.equal(cheapModelOf("codex", ["gpt-6", "gpt-6-mini"]), "gpt-6-mini");
  assert.equal(cheapModelOf("antigravity", ["gemini-3-pro", "gemini-3-flash"]), "gemini-3-flash");
  assert.equal(cheapModelOf("ollama", ["llama"]), "llama");
  assert.equal(cheapModelOf("ollama", []), null);
});

test("slackReplyTarget: always a thread reply, under the newest message from someone else", async () => {
  const { slackReplyTarget } = await import("./inbox-rules.ts");
  const m = (id: string, at: number, extra: Record<string, unknown> = {}) => ({ id, from: "Jane", at, text: "x", ...extra });
  // A DM message without a thread: the reply opens a thread under it.
  assert.deepEqual(slackReplyTarget({ ext: "D1", messages: [m("1.1", 1), m("2.2", 2)] }), { channel: "D1", threadTs: "2.2" });
  // The newest one is a reply in a thread: answer in that thread (its root).
  assert.deepEqual(slackReplyTarget({ ext: "C1:1.1", messages: [m("1.1", 1), m("3.3", 3, { reply: "1.1" })] }), { channel: "C1", threadTs: "1.1" });
  // Own messages do not count; nothing from others: the newest message.
  assert.deepEqual(slackReplyTarget({ ext: "D1", messages: [m("1.1", 1), m("4.4", 4, { fromMe: true })] }), { channel: "D1", threadTs: "1.1" });
  assert.deepEqual(slackReplyTarget({ ext: "C1:9.9", messages: [] }), { channel: "C1", threadTs: "9.9" });
});

test("readable: mail text without entities, invisible filler or blank runs", () => {
  assert.equal(readable("Hallo &#x1F44B;, &zwnj;&zwnj; es gibt &amp; mehr"), "Hallo 👋, es gibt & mehr");
  assert.equal(readable("  Hi \n \u00a0\u200c\u00a0\u200c\n\n\n\n   Ende  "), "Hi\n\nEnde");
  assert.equal(readable("&bogus; stays"), "&bogus; stays");
});
