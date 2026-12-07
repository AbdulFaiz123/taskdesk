import { test } from "node:test";
import assert from "node:assert/strict";
import { avatarHue, channelLogo, initials } from "./inbox-rules.ts";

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
