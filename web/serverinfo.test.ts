import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { behindLabel, connectionWord, serverSummary, updateLabel } from "./serverinfo.ts";

const cases = JSON.parse(fs.readFileSync(new URL("./serverinfo.cases.json", import.meta.url), "utf8"));

for (const c of cases.update) test(`updateLabel: ${c.name}`, () => assert.deepEqual(updateLabel(c.in), c.out));
for (const c of cases.behind) test(`behindLabel: ${c.name}`, () => assert.equal(behindLabel(c.in), c.out));
for (const c of cases.summary) test(`serverSummary: ${c.name}`, () => assert.equal(serverSummary(c.in), c.out));
for (const c of cases.connection) test(`connectionWord: ${c.name}`, () => assert.equal(connectionWord(c.in), c.out));
