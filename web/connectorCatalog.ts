// The common services, ready to connect with one click (web/ConnectorCatalog.tsx on the Connectors page, and the
// setup agent's list in server/setupitems.ts). `add` is what `taskdesk add` takes: a kit id from `taskdesk search`
// (a tested recipe or the official MCP registry) or the https address of the vendor's own MCP server.
// `how`: login = a browser sign-in, key = an API key into a hidden field, account = a Google/Microsoft account.

export type CatalogGroup = "work" | "code" | "business";
export type CatalogEntry = { id: string; title: string; about: string; add: string; how: "login" | "key" | "account"; group: CatalogGroup; popular?: boolean; color: string; logo?: string };

export const CATALOG_GROUPS: { id: CatalogGroup; title: string }[] = [
  { id: "work", title: "Mail, docs and tasks" },
  { id: "code", title: "Code and hosting" },
  { id: "business", title: "Sales, payments and support" },
];

export const CATALOG: CatalogEntry[] = [
  { id: "google", title: "Google Workspace", about: "Gmail, Calendar, Drive, Docs, Sheets", add: "google", how: "account", group: "work", popular: true, color: "#4285f4" },
  { id: "ms365", title: "Microsoft 365", about: "Outlook mail and calendar, OneDrive, To Do", add: "ms365", how: "account", group: "work", popular: true, color: "#0078d4" },
  { id: "slack", title: "Slack", about: "Read, search and post messages as you", add: "slack", how: "key", group: "work", popular: true, color: "#4a154b" },
  { id: "notion", title: "Notion", about: "Search, read and edit pages and databases", add: "com.notion/mcp", how: "login", group: "work", popular: true, color: "#191919" },
  { id: "atlassian", title: "Jira and Confluence", about: "Issues, pages and Loom (Atlassian)", add: "com.atlassian/atlassian-mcp-server", how: "login", group: "work", color: "#0052cc" },
  { id: "todoist", title: "Todoist", about: "Tasks and projects", add: "net.todoist/mcp", how: "login", group: "work", color: "#e44332" },
  { id: "airtable", title: "Airtable", about: "Bases, tables and records", add: "com.airtable/mcp", how: "login", group: "work", color: "#18bfff" },
  { id: "monday", title: "monday.com", about: "Boards, items and updates", add: "com.monday/monday.com", how: "key", group: "work", color: "#ff3d57" },
  { id: "calcom", title: "Cal.com", about: "Bookings and event types", add: "calcom", how: "key", group: "work", color: "#292929" },
  { id: "figma", title: "Figma", about: "Design files and components", add: "com.figma.mcp/mcp", how: "login", group: "work", color: "#a259ff" },
  { id: "canva", title: "Canva", about: "Create, edit and export designs", add: "com.canva.mcp/mcp", how: "login", group: "work", color: "#00c4cc" },
  { id: "github", title: "GitHub", about: "Repos, issues, pull requests and Actions", add: "io.github.github/github-mcp-server", how: "key", group: "code", popular: true, color: "#24292f" },
  { id: "linear", title: "Linear", about: "Issues, projects and cycles", add: "linear", how: "key", group: "code", popular: true, color: "#5e6ad2" },
  { id: "gitlab", title: "GitLab", about: "Projects, issues and merge requests", add: "com.gitlab/mcp", how: "login", group: "code", color: "#fc6d26" },
  { id: "sentry", title: "Sentry", about: "Errors, traces and releases", add: "https://mcp.sentry.dev/mcp", how: "login", group: "code", color: "#362d59" },
  { id: "vercel", title: "Vercel", about: "Deployments, logs and domains", add: "com.vercel/vercel-mcp", how: "login", group: "code", color: "#000000" },
  { id: "cloudflare", title: "Cloudflare", about: "Workers, DNS and zones", add: "com.cloudflare.mcp/mcp", how: "login", group: "code", color: "#f38020" },
  { id: "supabase", title: "Supabase", about: "Databases, auth and storage", add: "com.supabase/mcp", how: "login", group: "code", color: "#3ecf8e" },
  { id: "context7", title: "Context7", about: "Up-to-date docs for libraries", add: "https://mcp.context7.com/mcp", how: "login", group: "code", color: "#059669", logo: "context7.png" },
  { id: "hubspot", title: "HubSpot", about: "Contacts, deals and companies", add: "hubspot", how: "key", group: "business", popular: true, color: "#ff7a59" },
  { id: "stripe", title: "Stripe", about: "Customers, payments and invoices", add: "com.stripe/mcp", how: "login", group: "business", color: "#635bff" },
  { id: "intercom", title: "Intercom", about: "Conversations and contacts", add: "https://mcp.intercom.com/mcp", how: "login", group: "business", color: "#1f8ded" },
  { id: "posthog", title: "PostHog", about: "Analytics, feature flags and experiments", add: "com.posthog/mcp", how: "login", group: "business", color: "#f54e00" },
  { id: "zapier", title: "Zapier", about: "Actions in 8,000+ other apps", add: "com.zapier/mcp", how: "login", group: "business", color: "#ff4f00" },
];

/** The entry's logo under web/public/connectors (SOURCES.md there): `<id>.svg` unless the entry names its own file. */
export const logoOf = (e: CatalogEntry) => `/connectors/${e.logo ?? `${e.id}.svg`}`;

export const HOW_TEXT: Record<CatalogEntry["how"], string> = {
  login: "Sign in in the browser",
  key: "Paste an API key (hidden)",
  account: "Sign in with the account",
};

/** Is an entry already connected? A connector named like the entry, or one whose name starts with it (google-work). */
export function connectedAs(e: CatalogEntry, names: string[]): string | null {
  const id = e.id.toLowerCase();
  const last = e.add.replace(/^https?:\/\//, "").split(/[/.]/).filter(Boolean);
  return names.find((n) => {
    const x = n.toLowerCase();
    return x === id || x.startsWith(`${id}-`) || last.includes(x);
  }) ?? null;
}

/** The name a new connector got: the one in `after` that was not in `before`. */
export const newName = (before: string[], after: string[]) => after.find((n) => !before.includes(n)) ?? null;

/** The prompt of the small task that connects one service where Taskdesk cannot do it in place (a Mac on its own). */
export function connectPrompt(e: CatalogEntry): string {
  return `Connect ${e.title} for me as a connector for every agent.

1. \`taskdesk add ${e.add}\` (it is ${e.how === "key" ? "a service with an API key" : e.how === "account" ? "a Google/Microsoft account connector" : "a service with a browser sign-in"}).
2. ${e.how === "key" ? "Get the key into the key store only through a hidden prompt: a command card with `taskdesk secret set <NAME>` and `secret: true`. Tell me in one line where I find the key." : "Do the sign-in with me: open the sign-in link for me and wait until I am done. Never ask for a password."}
3. Check it with \`taskdesk doctor\` (or one real call of a read-only tool), then tell me in one line that it works.

Ask me only for what only I can do.`;
}
