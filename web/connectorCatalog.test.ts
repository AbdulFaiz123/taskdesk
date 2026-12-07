import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { CATALOG, connectedAs, connectPrompt, logoOf, newName } from "./connectorCatalog.ts";

const e = (id: string) => CATALOG.find((x) => x.id === id)!;

test("connected: same name, name-account, or the last part of the id", () => {
  assert.equal(connectedAs(e("google"), ["google-work"]), "google-work");
  assert.equal(connectedAs(e("github"), ["github"]), "github");
  assert.equal(connectedAs(e("notion"), ["notion"]), "notion");
  assert.equal(connectedAs(e("linear"), ["linearb"]), null);
  assert.equal(connectedAs(e("slack"), []), null);
});

test("the new connector's name, and a prompt without secrets", () => {
  assert.equal(newName(["a"], ["a", "b"]), "b");
  assert.equal(newName(["a"], ["a"]), null);
  const p = connectPrompt(e("hubspot"));
  assert.match(p, /taskdesk add hubspot/);
  assert.match(p, /secret: true/);
});

test("every entry has a unique id and an add input", () => {
  assert.equal(new Set(CATALOG.map((x) => x.id)).size, CATALOG.length);
  for (const x of CATALOG) assert.ok(x.add && x.title && x.about);
});

test("every service has its logo file", () => {
  for (const e of CATALOG) assert.ok(existsSync(new URL(`./public${logoOf(e)}`, import.meta.url)), `${e.id}: web/public${logoOf(e)}`);
});
