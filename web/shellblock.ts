/** Shell command blocks in chat messages (like Claude's): a ```bash (sh, shell, zsh, console) block gets a Run button
 *  next to Copy that runs it in the app's terminal, and light colors (the program, flags, strings, comments). Pure;
 *  tested in shellblock.test.ts. */

export const SHELL_LANGS = new Set(["bash", "sh", "shell", "zsh", "console", "terminal"]);

/** The language of a `<code>` element's class ("language-bash" → "bash"). */
export const langOf = (cls: string | null | undefined) => /(?:^|\s)language-([\w-]+)/.exec(cls ?? "")?.[1]?.toLowerCase() ?? "";

/** The command to run from a block's text: `$ ` prompts dropped; when some lines have a prompt, only those count (the
 *  rest is output). Empty when nothing is left. */
export function commandOf(text: string, lang: string): string {
  const lines = text.replace(/\n$/, "").split("\n");
  const prompted = lines.filter((l) => /^\s*\$ /.test(l));
  void lang;
  return (prompted.length ? prompted : lines).map((l) => l.replace(/^\s*\$ /, "")).join("\n").trim();
}

export type ShellTok = { t: string; k?: "cmd" | "sudo" | "flag" | "str" | "var" | "com" | "op" };

/** Splits one line into colored parts: the first word of each command (after sudo/env), flags, quoted strings,
 *  $VARS, comments and the operators | && ; >. */
export function shellTokens(line: string): ShellTok[] {
  const out: ShellTok[] = [];
  const re = /(\s+)|(#.*$)|('(?:[^'\\]|\\.)*'?|"(?:[^"\\]|\\.)*"?)|(\|\||&&|[|;&]|>>?|<)|(\$\{?\w+\}?)|([^\s|;&<>'"]+)/g;
  let start = true;
  for (let m = re.exec(line); m; m = re.exec(line)) {
    const [s, ws, com, str, op, v, word] = m;
    if (ws) out.push({ t: s });
    else if (com) out.push({ t: s, k: "com" });
    else if (str) (out.push({ t: s, k: "str" }), (start = false));
    else if (op) (out.push({ t: s, k: "op" }), (start = true));
    else if (v) (out.push({ t: s, k: "var" }), (start = false));
    else if (word) {
      if (start && /^(sudo|env|time|exec|nohup)$/.test(word)) out.push({ t: s, k: "sudo" });
      else if (start && /^\w+=/.test(word)) out.push({ t: s, k: "var" });
      else if (start) (out.push({ t: s, k: "cmd" }), (start = false));
      else out.push({ t: s, k: /^--?[\w-]/.test(word) ? "flag" : undefined });
    }
  }
  return out;
}
