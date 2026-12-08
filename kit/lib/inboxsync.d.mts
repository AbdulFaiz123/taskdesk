export type SyncSource = { id: string; channel: string; connector?: string; account?: string; cursor?: string; since?: number };
export type SyncMessage = { id: string; from: string; fromMe: boolean; at: number; text: string; to?: string; reply?: string };
export type SyncThread = { ext: string; subject?: string; url?: string; people: string[]; messages: SyncMessage[]; auto?: boolean };
export type SyncResult = { id: string; ok: boolean; cursor?: string; threads?: SyncThread[]; error?: string; unsupported?: boolean; /** first run, expired cursor or more than one run can read: history, no sessions */ catchup?: boolean };
export type Readable = { connector: string; channel: 'email' | 'slack'; account: string; label: string };
export function readable(opts?: { fetcher?: typeof fetch; dir?: string }): Promise<{ connectors: Readable[] }>;
export function runSync(input: { sources: SyncSource[] }, opts?: { fetcher?: typeof fetch; dir?: string; now?: number }): Promise<{ results: SyncResult[] }>;
export function adapterOf(src: { channel: string }, c: { recipe?: string } | null | undefined): 'gmail' | 'slack' | null;
export function inboxSyncCommand(): Promise<void>;
