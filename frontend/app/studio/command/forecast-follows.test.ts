import { describe, expect, it } from "vitest";

import type { ForecastFollow } from "../forecast-models-api";
import { assumedText, followFigure, followsKey, restsText } from "./forecast-follows";

const MEASURES = [
  { key: "occupancy", label: "Stretcher occupancy", unit: "percent" as const },
  { key: "functional_stretchers", label: "Functional stretchers", unit: "count" as const },
];
const rests = (...restsOn: ForecastFollow["restsOn"]) => restsText({ restsOn }, MEASURES);

describe("what follows from a forecast, in words", () => {
  it("gives a figure with the range the forecast gives it, and says a single number once", () => {
    expect(followFigure({ value: 80, low: 55, high: 103 })).toBe("80 · 55 to 103");
    expect(followFigure({ value: 1280, low: 990.5, high: 1500.25 })).toBe("1,280 · 990.5 to 1,500.25");
    // Both ends of the range give the same number: there is no range to show.
    expect(followFigure({ value: 27, low: 27, high: 27 })).toBe("27");
    expect(followFigure({ value: 27, low: null, high: null })).toBe("27");
    // A range that only opens on one side is still a range.
    expect(followFigure({ value: 0, low: 0, high: 12 })).toBe("0 · 0 to 12");
    // No figure is no figure: nothing stands in for it.
    expect(followFigure({ value: null, low: null, high: null })).toBeNull();
  });

  it("says what was assumed in the institution's own words, or that nothing was", () => {
    expect(assumedText({ assumed: [] })).toEqual({ assumed: false, text: "Nothing assumed" });
    expect(assumedText({ assumed: ["1 nurse for 5 patients"] })).toEqual({ assumed: true, text: "Assumed: 1 nurse for 5 patients" });
    expect(assumedText({ assumed: ["1 nurse for 5 patients", "2 stretchers kept free"] }).text).toBe("Assumed: 1 nurse for 5 patients; 2 stretchers kept free");
  });

  it("says what a figure was computed from: forecast, read or counted, each in the unit of its measure", () => {
    expect(
      rests({ name: "functional", is: "measured", value: 53, measure: "functional_stretchers" }, { name: "occupancy_ahead", is: "forecast", value: 250, measure: "occupancy" }),
    ).toBe("From Functional stretchers 53 as last read and Stretcher occupancy 250% forecast.");
    expect(rests({ name: "occupancy_ahead", is: "forecast", value: 250, measure: "occupancy" })).toBe("From Stretcher occupancy 250% forecast.");
    // A measure the page does not know keeps its key; a count over objects keeps the name the formula gave it.
    expect(
      rests({ name: "o", is: "forecast", value: 12.5, measure: "wait_hours" }, { name: "open_beds", is: "read", value: 14 }, { name: "f", is: "measured", value: 53, measure: "functional_stretchers" }),
    ).toBe("From wait_hours 12.5 forecast, open_beds 14 counted in the twin and Functional stretchers 53 as last read.");
    // What was assumed has its own line, and is not said twice.
    expect(rests({ name: "o", is: "forecast", value: 250, measure: "occupancy" }, { name: "k", is: "assumed", value: 5, says: "1 nurse for 5 patients" })).toBe("From Stretcher occupancy 250% forecast.");
    expect(rests({ name: "k", is: "assumed", value: 5, says: "1 nurse for 5 patients" })).toBeNull();
    expect(rests()).toBeNull();
  });

  it("tells the answer for one hour from the answer for another", () => {
    expect(followsKey("occupancy", 1_000)).not.toBe(followsKey("occupancy", 2_000));
    expect(followsKey("occupancy", 1_000)).not.toBe(followsKey("waiting", 1_000));
    expect(followsKey("occupancy", 1_000)).toBe(followsKey("occupancy", 1_000));
    // A forecast made again is another one, even for the same hour.
    expect(followsKey("occupancy", 1_000, "2026-12-03T14:00:00.000Z")).not.toBe(followsKey("occupancy", 1_000, "2026-12-03T15:00:00.000Z"));
  });
});
