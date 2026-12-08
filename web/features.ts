// Side products as modules (Settings › Features): the Inbox, the personal assistant on the messengers and Taskdesk's own
// passwords. Each is off by default, so the core app (tasks, cards, Bots, phone) stays small for new people, and shows by
// itself once it is in use (the Inbox: at least one conversation or a connected channel; the assistant: a linked messenger
// or its chat; passwords: a vault). The person's own switch wins either way (`features` in their settings).
// Developer is the same kind of switch for the coding parts (folders and branches on New task, the terminal, changes,
// places, model details): off for everyday use, on by itself once a task ran in a git folder (`gitSeen` in the settings),
// and the first-start question "How will you use Taskdesk?" sets it.
export type Feature = 'developer' | 'inbox' | 'assistant' | 'passwords';
export type FeatureSettings = Partial<Record<Feature, boolean>>;
export type FeatureUse = Partial<Record<Feature, boolean>>;

export const FEATURES: { id: Feature; label: string; about: string }[] = [
  { id: 'developer', label: 'Developer', about: 'Folders and branches on New task, the terminal, code changes, places and model details' },
  { id: 'inbox', label: 'Inbox', about: 'Mail and chats other people send you, sorted and drafted by agents (G M)' },
  { id: 'assistant', label: 'Personal assistant', about: 'Talk to your agent from WhatsApp, Telegram, Slack, Discord or email' },
  { id: 'passwords', label: 'Passwords', about: "Taskdesk's own vaults: logins, cards and passkeys for agents and your phone" },
];

/** Shown: the person's own switch, else on while it is in use. */
export function featureOn(f: Feature, set: FeatureSettings | undefined, use: FeatureUse): boolean {
  const own = set?.[f];
  return typeof own === 'boolean' ? own : !!use[f];
}

/** Only known features with a boolean; anything else drops (back to automatic). */
export function featuresOf(v: unknown): FeatureSettings {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const out: FeatureSettings = {};
  for (const { id } of FEATURES) if (typeof o[id] === 'boolean') out[id] = o[id] as boolean;
  return out;
}
