import { describe, expect, it } from "vitest";
import { keepSelected, quietLabel, quietSiteIds } from "./quiet-sites";

const NONE = new Set<string>();
const reading = (id: string, v: number | null) => ({ id, metrics: { values: { occupancy: v } } });

describe("quietSiteIds", () => {
  it("leaves out the sites that carry no reading of the painted measure", () => {
    const quiet = quietSiteIds(
      [reading("a", 120), reading("b", null), { id: "c" }],
      { metric: "occupancy", forecast: NONE, flowEnds: NONE },
    );
    expect(Array.from(quiet).sort()).toEqual(["b", "c"]);
  });

  it("keeps a site that a model forecasts, that has an open alert, or that a flow ends on", () => {
    const quiet = quietSiteIds(
      [reading("a", 90), { id: "forecast" }, { id: "alert", openAlertCount: 1 }, { id: "flow" }, { id: "silent" }],
      { metric: "occupancy", forecast: new Set(["forecast"]), flowEnds: new Set(["flow"]) },
    );
    expect(Array.from(quiet)).toEqual(["silent"]);
  });

  it("reads the measure asked for, not another one the site carries", () => {
    const quiet = quietSiteIds(
      [reading("a", 90), { id: "b", metrics: { values: { waiting: 4 } } }],
      { metric: "occupancy", forecast: NONE, flowEnds: NONE },
    );
    expect(Array.from(quiet)).toEqual(["b"]);
  });

  it("leaves nothing out when no site carries the measure: an empty map reads as a broken one", () => {
    const quiet = quietSiteIds([{ id: "a" }, { id: "b" }], { metric: "occupancy", forecast: NONE, flowEnds: NONE });
    expect(quiet.size).toBe(0);
  });
});

describe("keepSelected", () => {
  it("keeps on the map the quiet site someone opened", () => {
    const quiet = new Set(["a", "b"]);
    const kept = keepSelected(quiet, "a");
    expect(Array.from(kept)).toEqual(["b"]);
    expect(quiet.has("a")).toBe(true);
  });

  it("returns the same set when the selection changes nothing", () => {
    const quiet = new Set(["a"]);
    expect(keepSelected(quiet, "z")).toBe(quiet);
    expect(keepSelected(quiet, null)).toBe(quiet);
  });
});

describe("quietLabel", () => {
  it("says how many sites the control would draw", () => {
    expect(quietLabel(1448)).toBe("Show 1,448 sites with no reading");
    expect(quietLabel(1)).toBe("Show 1 site with no reading");
  });
});
