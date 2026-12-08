/** Emoji reactions on chat messages (like Claude's and WhatsApp's): the person reacts to any message from its hover
 *  bar, the agent reacts to the person's messages with the `react` tool (a thumbs up instead of a short reply).
 *  Reactions live on the message event itself (`ChatEvent.reactions`, written with patchEvent). Pure, shared by the
 *  server and the web; tested in reactions.test.ts. */

export type Reaction = { emoji: string; by: "person" | "agent"; /** multiplayer: the person's id */ who?: string; at: number };

/** The quick picks of the hover bar's smiley. */
export const QUICK_EMOJI = ["👍", "❤️", "😂", "🎉", "👀", "🙏", "✅"];

/** One emoji: a short grapheme with at least one pictographic or keycap/flag part, no letters or digits alone. */
export function isEmoji(s: string): boolean {
  const t = s.trim();
  if (!t || t.length > 16) return false;
  const seg = typeof Intl !== "undefined" && "Segmenter" in Intl ? [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(t)] : [t];
  if (seg.length !== 1) return false;
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u.test(t);
}

/** Toggles one reactor's emoji: on adds it (once), off takes it away. */
export function toggleReaction(list: Reaction[] | undefined, r: Omit<Reaction, "at">, on: boolean, at: number): Reaction[] {
  const mine = (x: Reaction) => x.emoji === r.emoji && x.by === r.by && (x.who ?? "") === (r.who ?? "");
  const rest = (list ?? []).filter((x) => !mine(x));
  return on ? [...rest, { ...r, at }] : rest;
}

export type ReactionChip = { emoji: string; count: number; mine: boolean; agent: boolean };

/** The chips under a message: one per emoji in the order first used, with its count, whether I reacted and whether
 *  the agent did. `me`: my person id in multiplayer (else every person reaction is mine). */
export function reactionChips(list: Reaction[] | undefined, me?: string): ReactionChip[] {
  const out: ReactionChip[] = [];
  for (const r of list ?? []) {
    let c = out.find((x) => x.emoji === r.emoji);
    if (!c) out.push((c = { emoji: r.emoji, count: 0, mine: false, agent: false }));
    c.count++;
    if (r.by === "agent") c.agent = true;
    else if (!me || !r.who || r.who === me) c.mine = true;
  }
  return out;
}

/** The message the agent's `react` call means: the newest person message, or the newest whose text starts with or
 *  contains `hint` (case and spacing ignored). */
export function reactTarget<E extends { id: string; kind: string; text?: string; by?: string; hidden?: unknown }>(events: E[], hint?: string): E | null {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const h = hint ? norm(hint) : "";
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.kind !== "user" || e.hidden || (e.by && e.by !== "person")) continue;
    if (!h || norm(e.text ?? "").includes(h)) return e;
  }
  return null;
}
