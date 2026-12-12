import { describe, expect, it } from "vitest";

import { NAV_SECTIONS, navItemActive } from "../platform-nav";
import { LAB_TABS, labTabFrom } from "./lab-tabs";

const models = NAV_SECTIONS.find((s) => s.id === "models")!;
const items = models.groups.flatMap((g) => g.items);

describe("the lab's tabs", () => {
  it("are each listed once in the navigation, in the same order: the page has no row of its own", () => {
    expect(items.map((i) => i.href)).toEqual(LAB_TABS.map((t) => `/studio/lab?tab=${t}`));
  });

  it("light exactly one entry of the navigation for the tab the page shows", () => {
    for (const tab of LAB_TABS) {
      const params = new URLSearchParams({ tab });
      const lit = items.filter((i) => navItemActive(i, "/studio/lab", params, items));
      expect(lit.map((i) => i.href)).toEqual([`/studio/lab?tab=${tab}`]);
      expect(labTabFrom(params.get("tab"))).toBe(tab);
    }
  });

  it("open on the list of models when the address names no tab, or one that does not exist", () => {
    expect(labTabFrom(null)).toBe("imported");
    expect(labTabFrom("")).toBe("imported");
    expect(labTabFrom("nope")).toBe("imported");
  });

  it("list the models first, and set the three tabs where one works by hand apart, as the Workbench", () => {
    expect(models.groups.map((g) => [g.title ?? null, g.items.map((i) => i.label)])).toEqual([
      [null, ["Models", "Live forecasts"]],
      ["Workbench", ["Train", "Forecast", "Notebook"]],
    ]);
  });
});

/**
 * Causality, Signal model (ARX), Simulate vs reality and Feed simulator worked
 * on data channels. A project fed by sources and syncs has none, so the four
 * pages showed empty tables whatever was done on them.
 */
describe("the four pages that needed data channels", () => {
  const removed = ["causality", "train", "compare", "feed"];

  it("are no longer tabs of the lab", () => {
    expect(LAB_TABS).toEqual(["imported", "live", "models", "forecast", "notebook"]);
  });

  it("are listed nowhere in the Studio's navigation, the Data section included", () => {
    const everywhere = NAV_SECTIONS.flatMap((s) => s.groups.flatMap((g) => g.items));
    for (const tab of removed) {
      expect(everywhere.filter((i) => i.href.includes(`tab=${tab}`))).toEqual([]);
    }
    const labels = everywhere.map((i) => i.label);
    for (const label of ["Causality", "Signal model (ARX)", "Simulate vs reality", "Feed simulator"]) {
      expect(labels).not.toContain(label);
    }
  });

  it("open the list of models from an address kept from before, rather than a blank page", () => {
    for (const tab of removed) expect(labTabFrom(tab)).toBe("imported");
  });
});
