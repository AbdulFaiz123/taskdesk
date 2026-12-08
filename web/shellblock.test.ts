import { test } from "node:test";
import assert from "node:assert/strict";
import { commandOf, langOf, shellTokens } from "./shellblock.ts";

test("langOf reads marked's class", () => {
  assert.equal(langOf("language-bash"), "bash");
  assert.equal(langOf("hljs language-Shell"), "shell");
  assert.equal(langOf(""), "");
});

test("commandOf drops prompts and console output", () => {
  assert.equal(commandOf("npm test\n", "bash"), "npm test");
  assert.equal(commandOf("$ ls -la\nfile.txt\n$ pwd\n/home", "console"), "ls -la\npwd");
  assert.equal(commandOf("$ git status", "bash"), "git status");
  assert.equal(commandOf("only output", "console"), "only output");
});

test("shellTokens colors program, sudo, flags, strings, operators and comments", () => {
  const k = (l: string) => shellTokens(l).filter((t) => t.k).map((t) => `${t.k}:${t.t}`);
  assert.deepEqual(k("sudo xcode-select -s /Applications/Xcode.app"), ["sudo:sudo", "cmd:xcode-select", "flag:-s"]);
  assert.deepEqual(k('FOO=1 git commit -m "fix it" && npm test # run'), ["var:FOO=1", "cmd:git", "flag:-m", 'str:"fix it"', "op:&&", "cmd:npm", "com:# run"]);
  assert.equal(shellTokens("a  b").map((t) => t.t).join(""), "a  b");
});
