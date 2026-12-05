// The app's addresses: the big screens are pages with their own address in the hash, so a reload keeps them and
// Back (the browser's, the Mac app's ⌘[, Esc) goes back. No router library: one pure parse and one format, tested
// in route.test.ts; App holds the route in state and follows `hashchange`.
//
//   #/settings/<section>     Settings, one section (⌘,)
//   #/welcome                the welcome tour
//   #/todos                  To-dos (G T)
//   #/later                  Later: tasks put away until a time (G R)
//   #/workflows              Workflows: tasks that run again and again (G F)
//   #/bots                   All Bots (G B)
//   #/bots/new[/<template>]  Hire a Bot (⇧N)
//   #/bots/<task id>         a Bot's settings (⇧G)
//
// Old links (#settings=iphone) still open their section.

export type Route =
  | { page: "home" }
  | { page: "settings"; section: string }
  | { page: "welcome" }
  | { page: "todos" }
  | { page: "later" }
  | { page: "workflows" }
  | { page: "bots" }
  | { page: "hire"; template?: string }
  | { page: "bot"; id: string };

const HOME: Route = { page: "home" };
const word = /^[A-Za-z0-9_-]+$/;

export function parseRoute(hash: string): Route {
  const old = /^#settings=([a-z]+)$/.exec(hash);
  if (old) return { page: "settings", section: old[1] };
  if (!hash.startsWith("#/")) return HOME;
  const parts = hash.slice(2).split("/").map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return "\0"; // not a word: the whole address is home
    }
  });
  if (parts.some((p) => p && !word.test(p))) return HOME;
  const [a, b, c] = parts;
  if (a === "settings") return { page: "settings", section: b || "general" };
  if (a === "welcome" && !b) return { page: "welcome" };
  if (a === "todos" && !b) return { page: "todos" };
  if (a === "later" && !b) return { page: "later" };
  if (a === "workflows" && !b) return { page: "workflows" };
  if (a === "bots") {
    if (!b) return { page: "bots" };
    if (b === "new") return c ? { page: "hire", template: c } : { page: "hire" };
    if (!c) return { page: "bot", id: b };
  }
  return HOME;
}

export function routeHash(r: Route): string {
  switch (r.page) {
    case "home":
      return "";
    case "settings":
      return `#/settings/${r.section}`;
    case "welcome":
      return "#/welcome";
    case "todos":
      return "#/todos";
    case "later":
      return "#/later";
    case "workflows":
      return "#/workflows";
    case "bots":
      return "#/bots";
    case "hire":
      return r.template ? `#/bots/new/${r.template}` : "#/bots/new";
    case "bot":
      return `#/bots/${r.id}`;
  }
}

export const sameRoute = (a: Route, b: Route) => routeHash(a) === routeHash(b);

/** The page's title in the window's title bar and history. */
export function routeTitle(r: Route): string | null {
  switch (r.page) {
    case "settings":
      return "Settings";
    case "welcome":
      return "Welcome";
    case "todos":
      return "To-dos";
    case "later":
      return "Later";
    case "workflows":
      return "Workflows";
    case "bots":
      return "All Bots";
    case "hire":
      return "Hire a Bot";
    case "bot":
      return "Bot settings";
    default:
      return null;
  }
}
