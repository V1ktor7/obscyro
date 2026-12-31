/**
 * Platform information architecture (spec Part 3.2).
 *
 * Only sections backed by working code appear here. The specification's rail
 * has ~20 sections; inventing the ones we have not built would produce a maze
 * of dead links, and §3.2 is explicit that inaccessible entries are hidden
 * rather than shown disabled.
 *
 * `capability` matches the strings returned by GET /v1/identity so the
 * rail is role-filtered: a section by its own, a group inside it by the one
 * it names. Server-side checks remain the actual access control.
 */

export interface NavItem {
  label: string;
  href: string;
  /** Marks the item active when the current URL carries this ?view= value. */
  view?: string;
}

/**
 * Whether a sub-navigation entry is the one the reader is looking at.
 *
 * The rule has to read the query string, not only the path. The entries under
 * Ontology all point at `/studio/manager` and differ only by `?view=`, so a
 * path-prefix test lit them all at once — a sub-navigation whose highlight
 * says "you are in all of these" tells the reader nothing about where they are.
 *
 * Every parameter the entry names must match. An entry that names none is the
 * section's landing page, and it yields to any sibling whose parameters do
 * match, so `/studio/manager?view=rules` highlights Rules rather than both.
 */
export function navItemActive(
  item: NavItem,
  pathname: string,
  params: URLSearchParams | null,
  siblings: NavItem[] = [],
): boolean {
  const wanted = itemParams(item);
  if (!pathname.startsWith(path(item))) return false;
  for (const [key, value] of wanted) {
    if ((params?.get(key) ?? null) !== value) return false;
  }
  if (wanted.length > 0) return true;
  return !siblings.some(
    (other) =>
      other !== item && itemParams(other).length > 0 && navItemActive(other, pathname, params),
  );
}

function path(item: NavItem): string {
  return item.href.split("?")[0]!;
}

/**
 * The parameters an entry claims — from its own href, plus the legacy `view`
 * field, so entries written either way behave the same.
 */
function itemParams(item: NavItem): [string, string][] {
  const query = item.href.split("?")[1];
  const out: [string, string][] = query
    ? Array.from(new URLSearchParams(query).entries())
    : [];
  if (item.view && !out.some(([k]) => k === "view")) out.push(["view", item.view]);
  return out;
}

export interface NavGroup {
  title?: string;
  /**
   * What a person needs to see this group, when it is not what the section
   * asks for. A section gathers pages that different roles reach: somebody who
   * reads the health of the data without owning the datasets still finds
   * "Data flux" under Data, and nothing else there.
   */
  capability?: string;
  items: NavItem[];
}

export interface NavSection {
  id: string;
  label: string;
  /** Lucide icon name, resolved in the left panel. */
  icon: string;
  capability: string;
  href: string;
  groups: NavGroup[];
}

/**
 * Five sections, each one idea a person can say in a few words: what comes in
 * (Data), what exists and what may be done about it (Ontology), what is
 * forecast (Models), where one sees and decides (Twin), who may do what and
 * what was done (Govern).
 *
 * There were ten. Home listed the projects one enters to see their data: it is
 * the first page of Data. Lineage and Health said things about the data, Dashboard was
 * one more place to read the network, and Admin was the other half of Govern:
 * four icons that each made a person ask which one a page was under. Every page
 * kept its address; only where it is listed changed.
 */
export const NAV_SECTIONS: NavSection[] = [
  {
    id: "data",
    label: "Data",
    icon: "Database",
    capability: "data",
    href: "/studio/data",
    // A page is read in a tab, without its section or its group beside it:
    // its name has to say on its own what it is.
    groups: [
      {
        // The first page of the Studio: the sources, and the agent that connects them. Always visible.
        capability: "*",
        items: [{ label: "Workspace", href: "/studio/data" }],
      },
      {
        items: [
          // What a model can be shown of the past: the twin's measures, and the datasets kept as series.
          { label: "Kept series", href: "/studio/data?view=series", view: "series" },
        ],
      },
      {
        title: "Connect",
        items: [
          { label: "Connections", href: "/studio/sources?view=sources", view: "sources" },
          { label: "Syncs", href: "/studio/sources?view=syncs", view: "syncs" },
        ],
      },
      {
        // Where a dataset comes from and what is built on it. It was a section of its own.
        capability: "pipelines",
        items: [
          { label: "Lineage", href: "/studio/lineage" },
          { label: "Pipelines", href: "/studio/pipelines" },
        ],
      },
      {
        // Whether the data still arrives. It was a section of its own, "Health".
        capability: "health",
        items: [{ label: "Data health", href: "/studio/flux" }],
      },
    ],
  },
  {
    id: "ontology",
    label: "Ontology",
    icon: "Box",
    capability: "ontology",
    href: "/studio/manager",
    groups: [
      {
        // What exists: the types, what they carry, how they are linked, and the objects themselves.
        title: "Objects",
        items: [
          { label: "Discover", href: "/studio/manager?view=discover", view: "discover" },
          { label: "Object types", href: "/studio/manager?view=objectTypes", view: "objectTypes" },
          { label: "Link types", href: "/studio/manager?view=linkTypes", view: "linkTypes" },
          { label: "Properties", href: "/studio/manager?view=properties", view: "properties" },
          { label: "Schema graph", href: "/studio/manager?view=schema", view: "schema" },
          { label: "Instances", href: "/studio/manager?view=instances", view: "instances" },
        ],
      },
      {
        // What may be done, how a figure is read, and when an alert is raised.
        title: "Actions, functions and rules",
        items: [
          { label: "Action types", href: "/studio/manager?view=actionTypes", view: "actionTypes" },
          { label: "Functions", href: "/studio/manager?view=functions", view: "functions" },
          // The alert rules: they were set from a dialog of the Units page.
          { label: "Rules", href: "/studio/manager?view=rules", view: "rules" },
        ],
      },
      {
        // What one opens to look after the ontology, not to describe the network.
        title: "More",
        items: [{ label: "Configuration", href: "/studio/manager?view=config", view: "config" }],
      },
    ],
  },
  {
    id: "models",
    label: "Models",
    icon: "LineChart",
    capability: "models",
    href: "/studio/lab",
    groups: [
      // One page: the list of the project's models, where one trained elsewhere is plugged in and tried on the past.
      { items: [{ label: "Models", href: "/studio/lab" }] },
    ],
  },
  {
    id: "twin",
    label: "Twin",
    icon: "Map",
    capability: "twin",
    // The section opens on the map: it is where the work is done. The alerts,
    // the units, the analyst and the series of a unit are all read from it.
    href: "/studio/command",
    groups: [
      // The map one works from with what is built in calm time to be used on it,
      // the page that looks into the past, and the two that list what the map
      // already shows.
      {
        items: [
          // Named for what each page shows. They were the other way round:
          // "Units" opened the globe of the network's sites, and "Network" the
          // tree of its units.
          { label: "Network", href: "/studio/command" },
        ],
      },
      {
        // Whoever can read a project's datasets or its ontology can look into
        // its series, the twin or not. The right kept the name it had when the
        // boards were a page.
        capability: "dashboards",
        items: [{ label: "Analysis", href: "/studio/analysis" }],
      },
      {
        title: "Setup",
        items: [
          { label: "Response", href: "/studio/response" },
          { label: "Units", href: "/studio/live" },
        ],
      },
    ],
  },
  {
    id: "govern",
    label: "Govern",
    icon: "ShieldCheck",
    capability: "govern",
    href: "/studio/govern",
    groups: [
      {
        items: [
          { label: "Audit log", href: "/studio/govern?view=audit", view: "audit" },
          { label: "Review queue", href: "/studio/govern?view=review", view: "review" },
        ],
      },
      {
        // Who may do what. It was a section of its own.
        title: "Admin",
        capability: "admin",
        items: [
          { label: "Users & roles", href: "/studio/admin?view=members", view: "members" },
          { label: "Environments", href: "/studio/admin?view=environments", view: "environments" },
          { label: "API keys", href: "/studio/admin?view=keys", view: "keys" },
        ],
      },
      {
        // For whoever it was shared with, whatever their role: the page says so to the others.
        capability: "*",
        items: [{ label: "Desktop app", href: "/studio/admin?view=app", view: "app" }],
      },
    ],
  },
];

/** `null` is "not known yet": everything is shown until identity resolves, and the server rejects what the role cannot reach. */
function allowed(capability: string, capabilities: string[] | null): boolean {
  return capabilities === null || capability === "*" || capabilities.includes(capability);
}

/**
 * A section as one person sees it: the groups they may reach, and nothing
 * else. Null when none is left, so the section is hidden rather than shown
 * empty.
 *
 * The section opens on its own landing page when the person has it, and on
 * the first page they do have otherwise: somebody who reads the series and not
 * the twin opens Twin on Analysis, not on a map the server would refuse.
 */
export function sectionFor(section: NavSection, capabilities: string[] | null): NavSection | null {
  const groups = section.groups.filter((g) => allowed(g.capability ?? section.capability, capabilities));
  const items = groups.flatMap((g) => g.items);
  if (items.length === 0) return null;
  const landing = section.href.split("?")[0]!;
  const reachable = items.some((i) => path(i) === landing);
  return { ...section, groups, href: reachable ? section.href : items[0]!.href };
}

/** The sections one person sees, in the rail's order. */
export function sectionsFor(capabilities: string[] | null): NavSection[] {
  return NAV_SECTIONS.flatMap((s) => sectionFor(s, capabilities) ?? []);
}

/**
 * Where the command palette can take one person: every page they may reach.
 *
 * A page is named with its section and its group. "Lineage" and "Admin" are
 * groups now, and somebody who types the word they knew still finds the page.
 */
export function destinationsFor(capabilities: string[] | null): { href: string; label: string }[] {
  return sectionsFor(capabilities).flatMap((s) =>
    s.groups.flatMap((g) =>
      g.items.map((item) => ({
        href: item.href,
        label: [s.label, g.title, item.label].filter(Boolean).join(" · "),
      })),
    ),
  );
}

/** Which section a pathname belongs to (longest prefix wins). */
export function sectionForPath(pathname: string): NavSection | null {
  const byPrefix: Record<string, string> = {
    "/studio/data": "data",
    "/studio/sources": "data",
    "/studio/lineage": "data",
    "/studio/pipelines": "data",
    "/studio/flux": "data",
    "/studio/manager": "ontology",
    "/studio/lab": "models",
    "/studio/response": "twin",
    "/studio/command": "twin",
    "/studio/live": "twin",
    "/studio/analysis": "twin",
    // Reached from an alert or a signal, never from the rail: it has no entry of its own.
    "/studio/situation": "twin",
    "/studio/govern": "govern",
    "/studio/admin": "govern",
  };
  const hit = Object.keys(byPrefix)
    .filter((p) => pathname.startsWith(p))
    .sort((a, b) => b.length - a.length)[0];
  return hit ? (NAV_SECTIONS.find((s) => s.id === byPrefix[hit]) ?? null) : null;
}

const PAGES = NAV_SECTIONS.flatMap((s) => s.groups.flatMap((g) => g.items));
/** Reached from an alert or a signal, never from the panel. */
const SITUATION = "/studio/situation";

/**
 * The tab an address belongs to: the address the page is listed under. One page
 * is one tab, whatever unit or signal its address names besides. Null outside
 * the Studio's pages.
 */
export function pageAt(pathname: string, params: URLSearchParams | null): string | null {
  const on = PAGES.find((i) => navItemActive(i, pathname, params, PAGES)) ?? PAGES.find((i) => path(i) === pathname);
  return on?.href ?? (pathname.startsWith(SITUATION) ? SITUATION : null);
}

/** What the tab of a page is called; undefined for a page that no longer exists. */
export const pageName = (id: string): string | undefined => (id === SITUATION ? "Situation" : PAGES.find((i) => i.href === id)?.label);
