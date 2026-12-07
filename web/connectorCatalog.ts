// The common services, ready to connect with one click (web/ConnectorCatalog.tsx on the Connectors page, and the
// setup agent's list in server/setupitems.ts). `add` is what `taskdesk add` takes: a kit id from `taskdesk search`
// (a tested recipe or the official MCP registry) or the https address of the vendor's own MCP server.
// `how`: login = a browser sign-in, key = an API key into a hidden field, account = a Google/Microsoft account.

export type CatalogGroup = "work" | "tasks" | "code" | "cloud" | "sales" | "money" | "data" | "design" | "web" | "auto";
export type CatalogEntry = { id: string; title: string; about: string; add: string; how: "login" | "key" | "account" | "none"; group: CatalogGroup; popular?: boolean; color: string; logo?: string };

export const CATALOG_GROUPS: { id: CatalogGroup; title: string }[] = [
  { id: "work", title: "Mail, chat and files" },
  { id: "tasks", title: "Projects and docs" },
  { id: "code", title: "Code and dev tools" },
  { id: "cloud", title: "Hosting and databases" },
  { id: "sales", title: "Sales, marketing and support" },
  { id: "money", title: "Payments" },
  { id: "data", title: "Analytics and monitoring" },
  { id: "design", title: "Design, sites and media" },
  { id: "web", title: "Search and web" },
  { id: "auto", title: "Automation" },
];

// Only services with an official connector (the vendor's own MCP server, or our tested recipe), so every Connect works.
export const CATALOG: CatalogEntry[] = [
  { id: "google", title: "Google Workspace", about: "Gmail, Calendar, Drive, Docs, Sheets", add: "google", how: "account", group: "work", popular: true, color: "#4285f4" },
  { id: "ms365", title: "Microsoft 365", about: "Outlook mail and calendar, OneDrive, To Do", add: "ms365", how: "account", group: "work", popular: true, color: "#0078d4" },
  { id: "slack", title: "Slack", about: "Read, search and post messages as you", add: "slack", how: "key", group: "work", popular: true, color: "#4a154b" },
  { id: "zoom", title: "Zoom", about: "Meetings and recordings", add: "io.github.zoom/zoom-meetings", how: "login", group: "work", color: "#0b5cff" },
  { id: "calcom", title: "Cal.com", about: "Bookings and event types", add: "calcom", how: "key", group: "work", color: "#292929" },
  { id: "dropbox", title: "Dropbox", about: "Files and shared folders", add: "https://mcp.dropbox.com/mcp", how: "login", group: "work", color: "#0061ff" },
  { id: "box", title: "Box", about: "Files, folders and metadata", add: "https://mcp.box.com/mcp", how: "login", group: "work", color: "#0061d5" },
  { id: "notion", title: "Notion", about: "Search, read and edit pages and databases", add: "com.notion/mcp", how: "login", group: "tasks", popular: true, color: "#191919" },
  { id: "atlassian", title: "Jira and Confluence", about: "Issues, pages and Loom (Atlassian)", add: "com.atlassian/atlassian-mcp-server", how: "login", group: "tasks", color: "#0052cc" },
  { id: "asana", title: "Asana", about: "Projects, tasks and goals", add: "https://mcp.asana.com/v2/mcp", how: "login", group: "tasks", color: "#f06a6a" },
  { id: "clickup", title: "ClickUp", about: "Tasks, docs and goals", add: "https://mcp.clickup.com/mcp", how: "login", group: "tasks", color: "#7b68ee" },
  { id: "monday", title: "monday.com", about: "Boards, items and updates", add: "com.monday/monday.com", how: "key", group: "tasks", color: "#ff3d57" },
  { id: "todoist", title: "Todoist", about: "Tasks and projects", add: "net.todoist/mcp", how: "login", group: "tasks", color: "#e44332" },
  { id: "airtable", title: "Airtable", about: "Bases, tables and records", add: "com.airtable/mcp", how: "login", group: "tasks", color: "#18bfff" },
  { id: "github", title: "GitHub", about: "Repos, issues, pull requests and Actions", add: "io.github.github/github-mcp-server", how: "key", group: "code", popular: true, color: "#24292f" },
  { id: "linear", title: "Linear", about: "Issues, projects and cycles", add: "linear", how: "key", group: "code", popular: true, color: "#5e6ad2" },
  { id: "gitlab", title: "GitLab", about: "Projects, issues and merge requests", add: "com.gitlab/mcp", how: "login", group: "code", color: "#fc6d26" },
  { id: "sentry", title: "Sentry", about: "Errors, traces and releases", add: "https://mcp.sentry.dev/mcp", how: "login", group: "code", color: "#362d59" },
  { id: "circleci", title: "CircleCI", about: "Pipelines and test results", add: "com.circleci/mcp", how: "key", group: "code", color: "#343434" },
  { id: "postman", title: "Postman", about: "Collections and API tests", add: "com.postman/postman-mcp-server", how: "key", group: "code", color: "#ff6c37" },
  { id: "context7", title: "Context7", about: "Up-to-date docs for libraries", add: "https://mcp.context7.com/mcp", how: "none", group: "code", color: "#059669", logo: "context7.png" },
  { id: "vercel", title: "Vercel", about: "Deployments, logs and domains", add: "com.vercel/vercel-mcp", how: "login", group: "cloud", color: "#000000" },
  { id: "cloudflare", title: "Cloudflare", about: "Workers, DNS and zones", add: "com.cloudflare.mcp/mcp", how: "login", group: "cloud", color: "#f38020" },
  { id: "netlify", title: "Netlify", about: "Sites, deploys and forms", add: "https://netlify-mcp.netlify.app/mcp", how: "login", group: "cloud", color: "#00ad9f" },
  { id: "railway", title: "Railway", about: "Services, deploys and logs", add: "com.railway/mcp", how: "login", group: "cloud", color: "#0b0d0e" },
  { id: "supabase", title: "Supabase", about: "Databases, auth and storage", add: "com.supabase/mcp", how: "login", group: "cloud", color: "#3ecf8e" },
  { id: "neon", title: "Neon", about: "Serverless Postgres", add: "https://mcp.neon.tech/mcp", how: "login", group: "cloud", color: "#00e599" },
  { id: "mongodb", title: "MongoDB", about: "Atlas clusters and data", add: "https://mcp.mongodb.com/mcp", how: "login", group: "cloud", color: "#47a248" },
  { id: "prisma", title: "Prisma", about: "Postgres databases and schema", add: "io.prisma/mcp", how: "key", group: "cloud", color: "#2d3748" },
  { id: "upstash", title: "Upstash", about: "Redis, queues and vectors", add: "io.github.upstash/upstash-mcp-server", how: "login", group: "cloud", color: "#00e9a3" },
  { id: "hubspot", title: "HubSpot", about: "Contacts, deals and companies", add: "hubspot", how: "key", group: "sales", popular: true, color: "#ff7a59" },
  { id: "attio", title: "Attio", about: "Records, lists and notes", add: "https://mcp.attio.com/mcp", how: "login", group: "sales", color: "#0e0e10" },
  { id: "intercom", title: "Intercom", about: "Conversations and contacts", add: "https://mcp.intercom.com/mcp", how: "login", group: "sales", color: "#1f8ded" },
  { id: "mailchimp", title: "Mailchimp", about: "Audiences and campaigns", add: "https://mcp.mailchimp.com/mcp", how: "login", group: "sales", color: "#ffe01b" },
  { id: "resend", title: "Resend", about: "Send and track emails", add: "com.resend/mcp", how: "login", group: "sales", color: "#000000" },
  { id: "stripe", title: "Stripe", about: "Customers, payments and invoices", add: "com.stripe/mcp", how: "login", group: "money", color: "#635bff" },
  { id: "paypal", title: "PayPal", about: "Orders, invoices and disputes", add: "https://mcp.paypal.com/mcp", how: "login", group: "money", color: "#003087" },
  { id: "square", title: "Square", about: "Payments, orders and catalog", add: "https://mcp.squareup.com/mcp", how: "login", group: "money", color: "#3e4348" },
  { id: "posthog", title: "PostHog", about: "Analytics, feature flags and experiments", add: "com.posthog/mcp", how: "login", group: "data", color: "#f54e00" },
  { id: "mixpanel", title: "Mixpanel", about: "Events, funnels and reports", add: "https://mcp.mixpanel.com/mcp", how: "login", group: "data", color: "#7856ff" },
  { id: "datadog", title: "Datadog", about: "Metrics, logs and monitors", add: "https://mcp.datadoghq.com/api/unstable/mcp-server/mcp", how: "login", group: "data", color: "#632ca6" },
  { id: "pagerduty", title: "PagerDuty", about: "Incidents and on-call", add: "io.github.PagerDuty/pagerduty-mcp", how: "login", group: "data", color: "#06ac38" },
  { id: "figma", title: "Figma", about: "Design files and components", add: "com.figma.mcp/mcp", how: "login", group: "design", color: "#a259ff" },
  { id: "canva", title: "Canva", about: "Create, edit and export designs", add: "com.canva.mcp/mcp", how: "login", group: "design", color: "#00c4cc" },
  { id: "miro", title: "Miro", about: "Boards and sticky notes", add: "https://mcp.miro.com/mcp", how: "login", group: "design", color: "#ffd02f" },
  { id: "webflow", title: "Webflow", about: "Sites, pages and CMS", add: "com.webflow/mcp", how: "login", group: "design", color: "#146ef5" },
  { id: "wix", title: "Wix", about: "Sites, stores and bookings", add: "https://mcp.wix.com/mcp", how: "login", group: "design", color: "#0c6efc" },
  { id: "framer", title: "Framer", about: "Sites and CMS", add: "https://mcp.framer.com/mcp", how: "login", group: "design", color: "#0055ff" },
  { id: "elevenlabs", title: "ElevenLabs", about: "Voices and speech", add: "io.elevenlabs/mcp", how: "login", group: "design", color: "#000000" },
  { id: "exa", title: "Exa", about: "Web search for agents", add: "ai.exa/exa", how: "none", group: "web", color: "#1818eb" },
  { id: "tavily", title: "Tavily", about: "Search and extract pages", add: "https://mcp.tavily.com/mcp", how: "login", group: "web", color: "#2b2d42" },
  { id: "brave", title: "Brave Search", about: "Web, news and images", add: "io.github.brave/brave-search-mcp-server", how: "key", group: "web", color: "#fb542b" },
  { id: "firecrawl", title: "Firecrawl", about: "Crawl and scrape pages", add: "io.github.firecrawl/firecrawl-mcp-server", how: "key", group: "web", color: "#fa5d19" },
  { id: "apify", title: "Apify", about: "Ready-made scrapers", add: "com.apify/apify-mcp-server", how: "key", group: "web", color: "#246dff" },
  { id: "zapier", title: "Zapier", about: "Actions in 8,000+ other apps", add: "com.zapier/mcp", how: "login", group: "auto", color: "#ff4f00" },
  { id: "make", title: "Make", about: "Your scenarios as tools", add: "com.make/mcp-server", how: "login", group: "auto", color: "#6d00cc" },
];

/** The entry's logo under web/public/connectors (SOURCES.md there): `<id>.svg` unless the entry names its own file. */
export const logoOf = (e: CatalogEntry) => `/connectors/${e.logo ?? `${e.id}.svg`}`;

export const HOW_TEXT: Record<CatalogEntry["how"], string> = {
  login: "Sign in in the browser",
  key: "Paste an API key (hidden)",
  account: "Sign in with the account",
  none: "No sign-in needed",
};

// Parts of an address or registry name that say nothing about the service.
const GENERIC = ["mcp", "com", "io", "net", "ai", "app", "dev", "api", "v1", "v2", "server", "github", "www"];

/** Is an entry already connected? A connector named like the entry, or one whose name starts with it (google-work). */
export function connectedAs(e: CatalogEntry, names: string[]): string | null {
  const id = e.id.toLowerCase();
  const last = e.add.replace(/^https?:\/\//, "").split(/[/.]/).filter((w) => w && !GENERIC.includes(w));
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

1. \`taskdesk add ${e.add}\` (it is ${e.how === "key" ? "a service with an API key" : e.how === "account" ? "a Google/Microsoft account connector" : e.how === "none" ? "a service without a sign-in" : "a service with a browser sign-in"}).
2. ${e.how === "none" ? "Nothing to sign in; go on." : e.how === "key" ? "Get the key into the key store only through a hidden prompt: a command card with `taskdesk secret set <NAME>` and `secret: true`. Tell me in one line where I find the key." : "Do the sign-in with me: open the sign-in link for me and wait until I am done. Never ask for a password."}
3. Check it with \`taskdesk doctor\` (or one real call of a read-only tool), then tell me in one line that it works.

Ask me only for what only I can do.`;
}
