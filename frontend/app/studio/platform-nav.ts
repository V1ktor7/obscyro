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
 * The rule has to read the query string, not only the path. Three entries under
 * Models all point at `/studio/lab` and differ only by `?tab=`, so a
 * path-prefix test lit all three at once — a sub-navigation whose highlight
 * says "you are in all of these" tells the reader nothing about where they are.
 *
 * Every parameter the entry names must match. An entry that names none is the
 * section's landing page, and it yields to any sibling whose parameters do
 * match, so `/studio/lab?tab=forecast` highlights Forecast rather than both.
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
  /** Tabler-style lucide icon name resolved in PlatformRail. */
  icon: string;
  capability: string;
  href: string;
  groups: NavGroup[];
}

/**
 * Six sections, each one idea a person can say in a few words: what comes in
 * (Data), what exists and what may be done about it (Ontology), what is
 * forecast (Models), where one sees and decides (Twin), who may do what and
 * what was done (Govern).
 *
 * There were ten. Lineage and Health said things about the data, Dashboard was
 * one more place to read the network, and Admin was the other half of Govern:
 * four icons that each made a person ask which one a page was under. Every page
 * kept its address; only where it is listed changed.
 */
export const NAV_SECTIONS: NavSection[] = [
  {
    id: "home",
    label: "Home",
    icon: "Home",
    // Always visible: it is how you reach a project without a dropdown.
    capability: "*",
    href: "/studio/home",
    groups: [{ items: [{ label: "Overview", href: "/studio/home" }] }],
  },
  {
    id: "data",
    label: "Data",
    icon: "Database",
    capability: "data",
    href: "/studio/data",
    // Five groups in one row: a title is spent only where it says something
    // the page names do not. The row has to fit beside the rail on a laptop.
    groups: [
      {
        items: [
          { label: "Projects & datasets", href: "/studio/data" },
          // What a model can be shown of the past: the twin's measures, and the datasets kept as series.
          { label: "Kept series", href: "/studio/data?view=series", view: "series" },
        ],
      },
      {
        title: "Connect",
        items: [
          { label: "Sources", href: "/studio/sources?view=sources", view: "sources" },
          { label: "Syncs", href: "/studio/sources?view=syncs", view: "syncs" },
        ],
      },
      {
        // Where a dataset comes from and what is built on it. It was a section of its own.
        title: "Lineage",
        capability: "pipelines",
        items: [
          { label: "Graph", href: "/studio/lineage" },
          { label: "Builder", href: "/studio/pipelines" },
        ],
      },
      {
        // Whether the data still arrives. It was a section of its own, "Health",
        // with this one page: the tab keeps the name people clicked on the rail.
        capability: "health",
        items: [{ label: "Health", href: "/studio/flux" }],
      },
      {
        title: "Legacy",
        items: [
          { label: "Channels", href: "/studio/parser" },
        ],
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
          { label: "Type groups", href: "/studio/manager?view=typeGroups", view: "typeGroups" },
          { label: "Value sets", href: "/studio/manager?view=valueSets", view: "valueSets" },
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
        items: [
          { label: "Proposals", href: "/studio/manager?view=proposals", view: "proposals" },
          { label: "History", href: "/studio/manager?view=history", view: "history" },
          { label: "Health issues", href: "/studio/manager?view=health", view: "health" },
          { label: "Cleanup", href: "/studio/manager?view=cleanup", view: "cleanup" },
          { label: "Configuration", href: "/studio/manager?view=config", view: "config" },
        ],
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
      {
        // One entry per tab the lab has, in the lab's own order: the page
        // has no row of tabs of its own, so an entry missing here is a tab
        // nothing leads to (`lab/lab-tabs.test.ts` holds the two together).
        // First what forecasts for the project: the one list of its models,
        // then the record of its forecast loops.
        items: [
          { label: "Models", href: "/studio/lab?tab=imported" },
          { label: "Live forecasts", href: "/studio/lab?tab=live" },
        ],
      },
      {
        // Where something is trained or tried by hand.
        title: "Workbench",
        items: [
          { label: "Train", href: "/studio/lab?tab=models" },
          { label: "Forecast", href: "/studio/lab?tab=forecast" },
          { label: "Notebook", href: "/studio/lab?tab=notebook" },
        ],
      },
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
      // Pages in a row said nothing of how they relate. They are four things:
      // the map one works from, what is built in calm time to be used on it,
      // the boards one reads the same network on, and the two pages that list
      // what the map already shows.
      {
        items: [
          // Named for what each page shows. They were the other way round:
          // "Units" opened the globe of the network's sites, and "Network" the
          // tree of its units.
          { label: "Network", href: "/studio/command" },
        ],
      },
      {
        title: "Library",
        items: [
          { label: "Scenarios", href: "/studio/simulation" },
          { label: "Events", href: "/studio/events" },
          { label: "Profiles", href: "/studio/profiles" },
        ],
      },
      {
        // It was a section of its own. A board is reachable by whoever can
        // reach a project's datasets or its ontology, the twin or not.
        title: "Dashboards",
        capability: "dashboards",
        items: [{ label: "Boards", href: "/studio/dashboards" }],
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
 * the first page they do have otherwise: somebody with the dashboards and not
 * the twin opens Twin on the boards, not on a map the server would refuse.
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
    "/studio/home": "home",
    "/studio/parser": "data",
    "/studio/data": "data",
    "/studio/sources": "data",
    "/studio/workspace": "data",
    "/studio/lineage": "data",
    "/studio/pipelines": "data",
    "/studio/flux": "data",
    "/studio/manager": "ontology",
    "/studio/lab": "models",
    "/studio/response": "twin",
    "/studio/command": "twin",
    "/studio/live": "twin",
    "/studio/events": "twin",
    "/studio/profiles": "twin",
    "/studio/simulation": "twin",
    "/studio/dashboards": "twin",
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
