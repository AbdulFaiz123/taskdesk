export type MicrosoftClient = { phone: string | null; desktop: string | null };
export const PACKAGE_CLIENT: string;
export function microsoftClient(env?: Record<string, string | undefined>): MicrosoftClient | null;
export function ms365Pin(
  c: { recipe?: string; protected?: unknown; env?: Record<string, string> } | null | undefined,
  env: Record<string, string | undefined>,
  opts?: { fresh?: boolean; exists?: (file: string) => boolean; base?: Record<string, string | undefined> },
): string | null;
