import test from "node:test";
import assert from "node:assert/strict";
import { firstName, linkify, parseAddrs, recipientsLine, replyRecipients, styledHtml, trimText } from "./mailview.ts";

test("parseAddrs keeps quoted commas and bare addresses", () => {
  assert.deepEqual(parseAddrs('"Stecher, Stefanie - LBV" <s@example.com>, jakob@example.com'), [
    { name: "Stecher, Stefanie - LBV", email: "s@example.com" },
    { name: "", email: "jakob@example.com" },
  ]);
});

test("recipientsLine: first names, me last, like Superhuman", () => {
  const to = '"Stecher, Stefanie - LBV-Unternehmensberatungsdienste" <s@example.com>, Reiner Oslislo <r@example.com>';
  assert.equal(recipientsLine(to, "Me Person <me@example.com>", ["me@example.com"], "Me"), "Stefanie, Reiner & Me");
  assert.equal(recipientsLine("jane.doe@example.com", undefined, [], "Me"), "Jane");
  assert.equal(firstName({ name: "", email: "support@example.com" }), "Support");
});

test("trimText folds the tail after the sign-off and drops cid lines", () => {
  const t = "Guten Morgen,\n\nbitte prüfen.\n\nViele Grüße\n\n*Jakob*Founding Engineer, Example GmbH\nStraße 1\n[cid:image007.png@01DD]";
  assert.deepEqual(trimText(t), { body: "Guten Morgen,\n\nbitte prüfen.\n\nViele Grüße", rest: "*Jakob*Founding Engineer, Example GmbH\nStraße 1" });
  assert.deepEqual(trimText("Danke\nGruß Reiner\n\nReiner Example | Example AG\nTel. +49 30 0"), { body: "Danke\nGruß Reiner", rest: "Reiner Example | Example AG\nTel. +49 30 0" });
  assert.equal(trimText("Hi\nThanks for everything here\nok\nx").rest, "");
  assert.deepEqual(trimText("Just a line"), { body: "Just a line", rest: "" });
  // A sign-off as the very last line folds nothing; "-- " starts a signature.
  assert.equal(trimText("Hello there, all good.\nThanks!").rest, "");
  assert.equal(trimText("Hi\nok\n-- \nJane\n+49 1").rest, "-- \nJane\n+49 1");
});

test("linkify: Outlook mailto mentions become names, URLs and addresses links", () => {
  const s = linkify("Hallo @Jakob Hölterhoff<mailto:j@example.com> und see https://example.com/x. or a@example.com");
  assert.deepEqual(s.filter((x) => x.href).map((x) => [x.text, x.href]), [
    ["Jakob Hölterhoff", "mailto:j@example.com"],
    ["https://example.com/x", "https://example.com/x"],
    ["a@example.com", "mailto:a@example.com"],
  ]);
  assert.equal(s.map((x) => x.text).join(""), "Hallo @Jakob Hölterhoff und see https://example.com/x. or a@example.com");
  assert.deepEqual(linkify("Click here<https://example.com>").map((x) => x.text), ["Click ", "here"]);
});

test("replyRecipients: Reply goes to the sender, Reply all adds the others, never me", () => {
  const r = replyRecipients("Jane <jane@example.com>", "me@example.com, Max <max@example.com>", "team@example.com", ["me@example.com"], true);
  assert.deepEqual(r, { to: "Jane <jane@example.com>", cc: "Max <max@example.com>, team@example.com" });
  assert.equal(replyRecipients("a@example.com", '"Doe, Max" <max@example.com>', undefined, [], true).cc, '"Doe, Max" <max@example.com>');
  assert.deepEqual(replyRecipients("Jane <jane@example.com>", "me@example.com, max@example.com", undefined, ["me@example.com"], false), { to: "Jane <jane@example.com>", cc: "" });
  assert.equal(replyRecipients("Me <me@example.com>", "jane@example.com", undefined, ["me@example.com"], false).to, "jane@example.com");
});

test("styledHtml tells newsletters from plain mail", () => {
  assert.equal(styledHtml('<table width="600" bgcolor="#fff">'), true);
  assert.equal(styledHtml("<div dir=ltr>Hi<br>there</div>"), false);
});
