import { describe, expect, it } from "vitest";

import {
  NAV_SECTIONS,
  UNLISTED,
  destinationsFor,
  navItemActive,
  pageAt,
  pageName,
  sectionFor,
  sectionForPath,
  sectionsFor,
  type NavItem,
} from "./platform-nav";

/**
 * Which sub-navigation entry is lit.
 *
 * A highlight that says "you are in all three of these" is worse than none: it
 * is the one part of the screen whose whole job is to answer "where am I".
 * Entries of one section often point at one page and differ only by a parameter,
 * and a path-prefix test lit every one of them.
 */

const item = (href: string, label = "x"): NavItem => ({ label, href });
const q = (s: string) => new URLSearchParams(s);

describe("only one entry is the one you are looking at", () => {
  const lab = [
    item("/studio/lab?tab=models", "Models"),
    item("/studio/lab?tab=forecast", "Forecast"),
    item("/studio/lab?tab=live", "Live forecasts"),
  ];

  it("lights exactly the tab in the URL", () => {
    const on = lab.filter((i) => navItemActive(i, "/studio/lab", q("tab=forecast"), lab));
    expect(on.map((i) => i.label)).toEqual(["Forecast"]);
  });

  it("lights none of them when the URL names a tab they do not have", () => {
    const on = lab.filter((i) => navItemActive(i, "/studio/lab", q("tab=notebook"), lab));
    expect(on).toEqual([]);
  });

  it("lights none of them on the bare page rather than all of them", () => {
    // This was the bug: every entry matched on path alone.
    const on = lab.filter((i) => navItemActive(i, "/studio/lab", q(""), lab));
    expect(on).toEqual([]);
  });

  it("does not leak across sections that share a prefix", () => {
    expect(navItemActive(item("/studio/lab?tab=models"), "/studio/twin", q("tab=models"), [])).toBe(
      false,
    );
  });
});

describe("entries that name no parameter", () => {
  const manager = [
    item("/studio/manager", "Overview"),
    item("/studio/manager?view=health", "Health"),
  ];

  it("stands in for the section's landing page", () => {
    expect(navItemActive(manager[0]!, "/studio/manager", q(""), manager)).toBe(true);
  });

  it("yields to a sibling whose parameters match", () => {
    // Otherwise both the landing entry and the real one are lit at once.
    expect(navItemActive(manager[0]!, "/studio/manager", q("view=health"), manager)).toBe(false);
    expect(navItemActive(manager[1]!, "/studio/manager", q("view=health"), manager)).toBe(true);
  });
});

describe("the legacy view field still behaves", () => {
  const items: NavItem[] = [
    { label: "Health issues", href: "/studio/manager?view=health", view: "health" },
    { label: "Cleanup", href: "/studio/manager?view=cleanup", view: "cleanup" },
  ];

  it("matches on the value it declares", () => {
    expect(navItemActive(items[0]!, "/studio/manager", q("view=health"), items)).toBe(true);
    expect(navItemActive(items[1]!, "/studio/manager", q("view=health"), items)).toBe(false);
  });
});

describe("the Models section", () => {
  it("is one page, lit from its own address and from one kept from before", () => {
    const models = NAV_SECTIONS.find((s) => s.id === "models")!;
    const items = models.groups.flatMap((g) => g.items);
    expect(items.map((i) => [i.label, i.href])).toEqual([["Models", "/studio/lab"]]);
    // Train, Forecast, Notebook and Live forecasts were tabs of it: their addresses open the list.
    for (const kept of ["", "tab=imported", "tab=live", "tab=models"]) expect(navItemActive(items[0]!, "/studio/lab", q(kept), items)).toBe(true);
  });
});

describe("a page is named for what it shows", () => {
  const twin = NAV_SECTIONS.find((s) => s.capability === "twin")!.groups.flatMap((g) => g.items);
  const hrefOf = (label: string) => twin.find((i) => i.label === label)?.href;

  it("opens the tree of units under Units, and the globe of sites under Network", () => {
    // They were the other way round: "Units" opened the network globe.
    expect(hrefOf("Units")).toBe("/studio/live");
    expect(hrefOf("Network")).toBe("/studio/command");
  });

  it("has four pages in three groups: the map, the past, the setup", () => {
    const section = NAV_SECTIONS.find((s) => s.capability === "twin")!;
    expect(section.groups.map((g) => [g.title ?? null, g.items.map((i) => i.label)])).toEqual([
      [null, ["Network"]],
      [null, ["Analysis"]],
      ["Setup", ["Response", "Units"]],
    ]);
    // The section opens on the map, where the work is done.
    expect(section.href).toBe("/studio/command");
  });

  it("still lights Units when an alert's link carries a unit in the address", () => {
    const on = twin.filter((i) => navItemActive(i, "/studio/live", q("env=mtl&unit=u1"), twin));
    expect(on.map((i) => i.label)).toEqual(["Units"]);
  });
});

/**
 * Ten sections became six, then five: Home is the first page of Data. Lineage and Health are groups of Data, Admin a group
 * of Govern. No page changed its address, and nobody sees a page they did not
 * see before.
 */
describe("five sections instead of ten", () => {
  it("are the rail, in this order", () => {
    expect(NAV_SECTIONS.map((s) => s.label)).toEqual(["Data", "Ontology", "Models", "Twin", "Govern"]);
  });

  it("still list every page the ten listed, each one once and at the same address, but those that were taken out", () => {
    const before = [
      "/studio/home",
      "/studio/data",
      "/studio/data?view=series",
      "/studio/sources?view=sources",
      "/studio/sources?view=syncs",
      "/studio/parser",
      "/studio/dashboards",
      "/studio/lineage",
      "/studio/pipelines",
      "/studio/manager?view=discover",
      "/studio/manager?view=objectTypes",
      "/studio/manager?view=linkTypes",
      "/studio/manager?view=properties",
      "/studio/manager?view=schema",
      "/studio/manager?view=instances",
      "/studio/manager?view=proposals",
      "/studio/manager?view=history",
      "/studio/manager?view=actionTypes",
      "/studio/manager?view=typeGroups",
      "/studio/manager?view=valueSets",
      "/studio/manager?view=functions",
      "/studio/manager?view=health",
      "/studio/manager?view=cleanup",
      "/studio/manager?view=config",
      "/studio/lab?tab=imported",
      "/studio/lab?tab=live",
      "/studio/lab?tab=models",
      "/studio/lab?tab=forecast",
      "/studio/lab?tab=notebook",
      "/studio/command",
      "/studio/events",
      "/studio/profiles",
      "/studio/response",
      "/studio/live",
      "/studio/flux",
      "/studio/govern?view=audit",
      "/studio/govern?view=review",
      "/studio/admin?view=members",
      "/studio/admin?view=environments",
      "/studio/admin?view=keys",
    ];
    // What came since: the alert rules, which were a dialog of the Units page and had no address, and the Analysis page.
    // The list of models kept its page, which has no tabs any more.
    const added = ["/studio/manager?view=rules", "/studio/analysis", "/studio/lab", "/studio/admin?view=app"];
    // What went: an event is set on the timeline of the network map, and a view is kept in Analysis.
    // Then the pages that held nothing, or what another page already says, and the bench where a model was trained by hand.
    const gone = [
      "/studio/home",
      "/studio/events",
      "/studio/profiles",
      "/studio/dashboards",
      "/studio/parser",
      // What a source's own tab says now. Their addresses still open.
      ...UNLISTED.map((i) => i.href),
      // One page now: Object types, where their addresses lead.
      ...["discover", "linkTypes", "properties", "schema", "config"].map((v) => `/studio/manager?view=${v}`),
      ...["proposals", "history", "typeGroups", "valueSets", "health", "cleanup"].map((v) => `/studio/manager?view=${v}`),
      ...["imported", "live", "models", "forecast", "notebook"].map((t) => `/studio/lab?tab=${t}`),
    ];
    const now = NAV_SECTIONS.flatMap((s) => s.groups.flatMap((g) => g.items.map((i) => i.href)));
    expect([...now].sort()).toEqual([...before.filter((p) => !gone.includes(p)), ...added].sort());
  });

  it("file a page under the section that took its own in", () => {
    const of = (pathname: string) => sectionForPath(pathname)?.id ?? null;
    expect(of("/studio/lineage")).toBe("data");
    expect(of("/studio/pipelines")).toBe("data");
    expect(of("/studio/flux")).toBe("data");
    expect(of("/studio/analysis")).toBe("twin");
    expect(of("/studio/admin")).toBe("govern");
    // The pages that never had an entry of their own stay where they were.
    expect(of("/studio/situation")).toBe("twin");
    expect(of("/studio/nowhere")).toBeNull();
  });

  it("range the ontology by what a page is about: the objects, and what may be done", () => {
    const ontology = NAV_SECTIONS.find((s) => s.id === "ontology")!;
    expect(ontology.groups.map((g) => [g.title, g.items.map((i) => i.label)])).toEqual([
      ["Objects", ["Object types", "Instances"]],
      ["Actions, functions and rules", ["Action types", "Functions", "Rules"]],
    ]);
  });
});

/** What the server answers for each role (`GET /v1/identity`), as the rail receives it. */
const OWNER = ["admin", "dashboards", "data", "govern", "health", "models", "ontology", "pipelines", "twin"];
const DATA_ENGINEER = ["dashboards", "data", "health", "pipelines"];
const ANALYST = ["dashboards", "health", "ontology"];
const AUDITOR = ["govern"];

describe("the pages no menu lists", () => {
  it("still open at their address, each in its own tab", () => {
    for (const i of UNLISTED) {
      const [pathname, query] = i.href.split("?");
      expect(pageAt(pathname!, new URLSearchParams(query))).toBe(i.href);
      expect(pageName(i.href)).toBe(i.label);
    }
    expect(pageAt("/studio/pipelines", new URLSearchParams("env=mtl&pipeline=p1"))).toBe("/studio/pipelines");
  });
});

describe("what one person sees of a section", () => {
  const seen = (capabilities: string[] | null) =>
    sectionsFor(capabilities).map((s) => [s.label, s.groups.flatMap((g) => g.items.map((i) => i.label))]);

  it("is everything, for somebody who can reach everything", () => {
    expect(sectionsFor(OWNER)).toEqual(NAV_SECTIONS);
  });

  it("is everything until identity is known, as before", () => {
    expect(sectionsFor(null)).toEqual(NAV_SECTIONS);
  });

  it("is what the three sections Data, Lineage and Health showed a data engineer, and Analysis", () => {
    expect(seen(DATA_ENGINEER)).toEqual([
      ["Data", ["Workspace", "Kept series"]],
      ["Twin", ["Analysis"]],
      ["Govern", ["Desktop app"]],
    ]);
  });

  it("leaves out the groups a person cannot reach, and hides a section nothing is left of", () => {
    expect(seen(ANALYST)).toEqual([
      ["Data", ["Workspace"]],
      [
        "Ontology",
        [
          "Object types", "Instances",
          "Action types", "Functions", "Rules",
        ],
      ],
      ["Twin", ["Analysis"]],
      ["Govern", ["Desktop app"]],
    ]);
    expect(seen(AUDITOR)).toEqual([
      ["Data", ["Workspace"]],
      ["Govern", ["Audit log", "Review queue", "Desktop app"]],
    ]);
  });

  it("opens a section on its own first page when the person has it, and on the first they have otherwise", () => {
    const href = (capabilities: string[], id: string) => sectionsFor(capabilities).find((s) => s.id === id)?.href;
    expect(href(OWNER, "data")).toBe("/studio/data");
    expect(href(OWNER, "twin")).toBe("/studio/command");
    // Everybody reaches the workspace. No map: the rail must not lead to a page the server refuses.
    expect(href(ANALYST, "data")).toBe("/studio/data");
    expect(href(ANALYST, "twin")).toBe("/studio/analysis");
  });

  it("keeps the titles of the groups it keeps", () => {
    const titles = (capabilities: string[]) =>
      sectionFor(NAV_SECTIONS.find((s) => s.id === "data")!, capabilities)!.groups.map((g) => g.title ?? null);
    expect(titles(["data"])).toEqual([null, null]);
    expect(titles(["health", "pipelines"])).toEqual([null]);
    expect(sectionFor(NAV_SECTIONS.find((s) => s.id === "models")!, AUDITOR)).toBeNull();
  });
});

describe("where the command palette can take one person", () => {
  const labels = (capabilities: string[] | null) => destinationsFor(capabilities).map((d) => d.label);

  it("names a page with its section and its group, so the word one knew still finds it", () => {
    const all = destinationsFor(OWNER);
    const labelOf = (href: string) => all.find((d) => d.href === href)?.label;
    expect(labelOf("/studio/lineage")).toBeUndefined();
    expect(labelOf("/studio/analysis")).toBe("Twin · Analysis");
    expect(labelOf("/studio/admin?view=keys")).toBe("Govern · Admin · API keys");
    expect(labelOf("/studio/manager?view=rules")).toBe("Ontology · Actions, functions and rules · Rules");
    // A group with no title adds nothing between the section and the page.
    expect(labelOf("/studio/command")).toBe("Twin · Network");
  });

  it("offers every page once, and only the pages the person may reach", () => {
    expect(destinationsFor(OWNER)).toHaveLength(18);
    expect(new Set(destinationsFor(OWNER).map((d) => d.href)).size).toBe(18);
    expect(labels(["health"])).toEqual(["Data · Workspace", "Govern · Desktop app"]);
  });
});

describe("the tab an address belongs to", () => {
  it("is one per page, whatever else the address says", () => {
    expect(pageAt("/studio/live", q("env=mtl&unit=u1"))).toBe("/studio/live");
    expect(pageAt("/studio/manager", q("view=rules&edit=r1"))).toBe("/studio/manager?view=rules");
    expect(pageAt("/studio/data", q("source=d1"))).toBe("/studio/data");
    expect(pageAt("/studio/data", q("view=series"))).toBe("/studio/data?view=series");
  });

  it("is the first page of a list when the address names none of them", () => {
    for (const v of ["", "view=discover", "view=linkTypes", "view=properties", "view=schema", "view=config"]) expect(pageAt("/studio/manager", q(v))).toBe("/studio/manager?view=objectTypes");
    expect(pageAt("/studio/admin", q(""))).toBe("/studio/admin?view=members");
  });

  it("has a name for every page, and for the situation an alert opens", () => {
    for (const s of NAV_SECTIONS) for (const g of s.groups) for (const i of g.items) expect(pageName(pageAt(i.href.split("?")[0]!, q(i.href.split("?")[1] ?? ""))!)).toBe(i.label);
    expect(pageName(pageAt("/studio/situation", q("signal=s1"))!)).toBe("Situation");
    expect(pageAt("/studio/elsewhere", q(""))).toBeNull();
    expect(pageName("/studio/gone")).toBeUndefined();
  });
});
