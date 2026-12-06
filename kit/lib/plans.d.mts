export function readAgyToken(home: string, now?: number): { token: string; fresh: boolean } | null;
export function tierOf(j: unknown): { id: string; name: string } | null;
export function googlePlan(opts?: { home?: string; fetcher?: typeof fetch; renew?: () => void }): Promise<{ id: string; name: string } | null>;
export function plansCommand(): Promise<void>;
