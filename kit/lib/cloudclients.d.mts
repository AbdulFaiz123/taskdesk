export const OAUTH_DIR: string;
export function oauthDir(env?: Record<string, string | undefined>): string;
export function cloudClient(provider: string, env?: Record<string, string | undefined>): Record<string, any> | null;
export function cloudProviders(env?: Record<string, string | undefined>): string[];
