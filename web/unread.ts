// Unread tasks (like WhatsApp's bold chats), each person's own: `Task.seen[person]` is when they last looked at the task,
// or -1 when they marked it unread. A task is unread while it has news (it came into its list after that) and its
// agent is not working. Tasks from before this existed count as read (UNREAD_FROM). Pure, tested in unread.test.ts.

export type Seeable = { seen?: Record<string, number> | null; viewAt?: number; updatedAt?: number; busy?: boolean; status?: string; channel?: string };

/** Tasks whose news is older than this were read before the feature existed. */
export const UNREAD_FROM = Date.UTC(2026, 11, 8, 15, 0, 0);

/** Whether `who` has not seen the task's latest news (bold title). */
export function isUnread(t: Seeable, who: string): boolean {
  if (t.busy || t.status === 'archived' || t.channel) return false;
  const seen = t.seen?.[who];
  if (seen === -1) return true;
  const news = t.viewAt ?? t.updatedAt ?? 0;
  return news > (seen ?? UNREAD_FROM);
}
