import { describe, expect, it } from "vitest";

import type { UnitForecast } from "../forecast-models-api";
import { MOMENTS, aheadLabel, dotPaint, forecastBySite, momentLabel, momentText, paintedAhead, pointAt, scenarioLabel, scenarioPaint } from "./map-moment";

const HOUR = 3_600_000;
const TZ = "America/Toronto";
// 09:15 in Montréal, on Thursday 3 December 2026.
const NOW = Date.parse("2026-12-03T14:15:00.000Z");
const ORIGIN = "2026-12-03T14:00:00.000Z";

const forecast = (unit: string, likely: (number | null)[], over: Partial<UnitForecast> = {}): UnitForecast => ({
  unit,
  model: { key: "chronos_2", label: "Chronos-2" },
  step: "hour",
  origin: ORIGIN,
  issuedAt: "2026-12-03T12:29:00.000Z",
  low: likely.map((v) => (v === null ? null : v - 40)),
  likely,
  high: likely.map((v) => (v === null ? null : v + 40)),
  ...over,
});

/** Eight hours: rising to 250 at 15:00 (the step that starts six hours after the origin), then easing. */
const RISING = [192, 200, 215, 228, 240, 246, 250, 235];
const site = (id: string, ...units: string[]) => ({ id, contributingUnits: units.map((u) => ({ id: u })) });

describe("the moments a map can be painted at", () => {
  it("offers the last reading and three distances ahead, named as a button says them", () => {
    expect(MOMENTS.map(momentLabel)).toEqual(["Now", "+6 h", "+24 h", "+48 h"]);
  });

  it("reads the step of a forecast that holds an instant, and nothing past its end", () => {
    const f = forecast("u1", RISING);
    // 15:15 falls in the step that starts at 15:00.
    expect(pointAt(f, NOW + 6 * HOUR, NOW)).toEqual({ at: Date.parse("2026-12-03T20:00:00.000Z"), low: 210, likely: 250, high: 290 });
    // The forecast has eight steps: a day ahead is beyond it.
    expect(pointAt(f, NOW + 24 * HOUR, NOW)).toBeNull();
  });

  it("gives no value for a step the model left blank: a gap is not filled in", () => {
    const f = forecast("u1", [192, 200, 215, 228, 240, 246, null, 235]);
    expect(pointAt(f, NOW + 6 * HOUR, NOW)).toBeNull();
  });
});

describe("which sites a forecast can paint", () => {
  const forecasts = [forecast("u1", RISING), forecast("u2", RISING.map((v) => v - 150))];

  it("keeps the forecast of the unit a site counts, when it counts exactly one", () => {
    const bySite = forecastBySite([site("a", "u1"), site("b", "u2"), site("none"), site("both", "u1", "u2"), site("other", "u9")], forecasts);
    // A site that counts no unit, several units, or a unit no shown model forecasts has no forecast of its own.
    expect(Array.from(bySite.keys())).toEqual(["a", "b"]);
    expect(bySite.get("a")!.unit).toBe("u1");
  });

  it("paints nothing ahead while the map shows the last reading", () => {
    const bySite = forecastBySite([site("a", "u1")], forecasts);
    expect(paintedAhead(bySite, 0, NOW).size).toBe(0);
  });

  it("paints each site from its forecast at the moment picked, and leaves out those that do not reach it", () => {
    const short = forecast("u3", [80, 81, 82]);
    const bySite = forecastBySite([site("a", "u1"), site("b", "u2"), site("c", "u3")], [...forecasts, short]);
    const at6 = paintedAhead(bySite, 6, NOW);
    expect(Array.from(at6.entries()).map(([id, p]) => [id, p.likely])).toEqual([
      ["a", 250],
      ["b", 100],
    ]);
    // Nobody is forecast a day ahead here: the map would keep every last reading.
    expect(paintedAhead(bySite, 24, NOW).size).toBe(0);
  });
});

describe("how a site's dot is painted", () => {
  const at15 = { at: Date.parse("2026-12-03T20:00:00.000Z"), low: 210, likely: 250, high: 290 };

  it("is filled by the last reading while the map shows readings, forecast or not", () => {
    expect(dotPaint(192, null, 0)).toEqual({ value: 192, from: "reading", dimmed: false });
    expect(dotPaint(192, at15, 0)).toEqual({ value: 192, from: "reading", dimmed: false });
  });

  it("is filled by the likely value of its forecast once the map is painted ahead, and marked as a forecast", () => {
    expect(dotPaint(192, at15, 6)).toEqual({ value: 250, from: "forecast", dimmed: false });
    // A site with no reading can still be forecast.
    expect(dotPaint(null, at15, 6)).toEqual({ value: 250, from: "forecast", dimmed: false });
  });

  it("keeps its last reading, dimmed, when no forecast reaches the moment: it is not forecast to stay as it is", () => {
    expect(dotPaint(192, null, 24)).toEqual({ value: 192, from: "reading", dimmed: true });
    expect(dotPaint(null, null, 24)).toEqual({ value: null, from: "reading", dimmed: true });
  });
});

describe("how a scenario repaints the site it is counted for", () => {
  const NOW_ = Date.parse("2026-12-12T18:00:00.000Z");
  const inA = { siteId: "s1", letter: "A", value: 69, at: Date.parse("2026-12-15T17:00:00.000Z") };

  it("fills the dot from the counted value and marks it as a scenario, whatever the map was painting", () => {
    expect(scenarioPaint({ value: 107, from: "reading", dimmed: false }, inA)).toEqual({ value: 69, from: "scenario", dimmed: false });
    // Painted ahead, a site the forecast did not reach was dimmed: its scenario is not.
    expect(scenarioPaint({ value: 107, from: "reading", dimmed: true }, inA)).toEqual({ value: 69, from: "scenario", dimmed: false });
    expect(scenarioPaint({ value: 115, from: "forecast", dimmed: false }, inA)).toEqual({ value: 69, from: "scenario", dimmed: false });
  });

  it("leaves every other site, and a scenario with nothing counted, as they were", () => {
    const reading = { value: 107, from: "reading" as const, dimmed: false };
    expect(scenarioPaint(reading, null)).toBe(reading);
  });

  it("names the scenario, its value and the instant it is counted at", () => {
    expect(scenarioLabel(inA, "hour", NOW_, "percent", "America/Toronto")).toBe("in A 69% Tue 12:00");
  });

  it("on the live map, outlines the site of an option picked and leaves its reading as it is", () => {
    const picked = { ...inA, letter: null };
    expect(scenarioPaint({ value: 107, from: "reading", dimmed: false }, picked)).toEqual({ value: 107, from: "scenario", dimmed: false });
    expect(scenarioLabel(picked, "hour", NOW_, "percent", "America/Toronto")).toBe("with it 69% Tue 12:00");
  });
});

describe("what a site's label says of its forecast", () => {
  const rule = { op: ">" as const, threshold: 100 };

  it("says the peak while the map shows readings, when the forecast passes the threshold", () => {
    expect(aheadLabel(forecast("u1", RISING), rule, 0, NOW, "percent", TZ)).toBe("forecast 250% at 15:00");
  });

  it("says nothing while the map shows readings and no shortage is forecast", () => {
    expect(aheadLabel(forecast("u1", [60, 62, 70]), rule, 0, NOW, "percent", TZ)).toBeNull();
    // Without a threshold nothing is a shortage.
    expect(aheadLabel(forecast("u1", RISING), null, 0, NOW, "percent", TZ)).toBeNull();
  });

  it("says the value at the moment picked once the map is painted ahead, whatever the threshold", () => {
    expect(aheadLabel(forecast("u1", [60, 62, 70, 71, 72, 73, 74, 75]), rule, 6, NOW, "percent", TZ)).toBe("forecast 74% at 15:00");
    expect(aheadLabel(forecast("u1", RISING), rule, 24, NOW, "percent", TZ)).toBeNull();
    expect(aheadLabel(undefined, rule, 6, NOW, "percent", TZ)).toBeNull();
  });

  it("names the day when the instant is not today", () => {
    const long = forecast("u1", Array.from({ length: 30 }, (_, i) => 100 + i));
    // 24 hours after 09:15 on Thursday is 09:15 on Friday, in the step that starts at 09:00.
    expect(aheadLabel(long, rule, 24, NOW, "percent", TZ)).toBe("forecast 124% Fri 09:00");
  });
});

describe("what the page says while the map is painted ahead", () => {
  it("says nothing while the map shows readings", () => {
    expect(momentText(0, NOW, 0, 10, TZ)).toBe("");
  });

  it("says the hour, that it is not a measurement, and how many sites it covers", () => {
    expect(momentText(6, NOW, 98, 1598, TZ)).toBe("Forecast at 15:15, not a measurement. 98 of 1,598 sites are painted from a forecast; the others keep their last reading, dimmed.");
    expect(momentText(6, NOW, 4, 4, TZ)).toBe("Forecast at 15:15, not a measurement. Every site drawn is painted from its forecast.");
  });

  it("says so when no forecast reaches that far", () => {
    expect(momentText(48, NOW, 0, 12, TZ)).toBe("Forecast Sat 09:15, not a measurement. No site drawn has a forecast that reaches that far: all keep their last reading, dimmed.");
  });
});
