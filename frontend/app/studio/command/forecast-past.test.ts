import { describe, expect, it } from "vitest";

import type { ForecastPast, PastSummary } from "../forecast-models-api";
import {
  GAP_CAP,
  NOTHING_YET,
  PAST,
  PAST_DAYS_MOST,
  PAST_KEY,
  defaultLead,
  gapLimits,
  gapScale,
  gapsHow,
  gapsText,
  laneAria,
  laneAsk,
  laneFigures,
  laneHow,
  lanePast,
  laneReader,
  laneSteps,
  laneTitle,
  leadPicked,
  leadsOf,
  pastChart,
  pastHow,
  pastKey,
  pastLines,
  pastMissed,
  pastOver,
  pastText,
  replayLines,
  replayOf,
} from "./forecast-past";

const HOUR = 3_600_000;
const MTL = "America/Toronto";
// Midnight in Montréal on Monday 7 December 2026: five hours behind UTC.
const FROM = Date.parse("2026-12-07T05:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
const pct = (v: number) => `${Math.round(v)}%`;

const SUMMARY: PastSummary = {
  n: 160,
  inside: 118,
  above: 30,
  below: 12,
  insideShare: 0.7375,
  meanGap: 14.2,
  meanMeasured: 129.1,
  gapShare: 0.11,
  bias: -6.1,
  // 14:00 in Montréal on Saturday 5 December.
  widest: { at: "2026-12-05T19:00:00.000Z", measured: 133, likely: 92, gap: -41, share: 0.3083 },
};

/**
 * Eight hourly steps. The third has no reading. The first, the fifth and the
 * sixth have no forecast: two stretches of forecast, steps 2 to 4 and 7 to 8.
 */
function past(over: Partial<ForecastPast> = {}): ForecastPast {
  return {
    model: { key: "chronos_2", label: "Chronos-2" },
    metric: "occupancy",
    unit: "percent",
    step: "hour",
    leadSteps: 24,
    everyHours: 6,
    from: iso(FROM),
    to: iso(FROM + 8 * HOUR),
    holdHours: 3,
    measured: [100, 110, null, 120, 120, 130, 140, 150],
    low: [null, 95, 105, 115, null, null, 110, 150],
    likely: [null, 105, 115, 125, null, null, 120, 160],
    high: [null, 115, 125, 135, null, null, 130, 170],
    madeBefore: [null, 24, 25, 26, null, null, 29, 24],
    gap: [null, -5, null, 5, null, null, -20, 10],
    gapShare: [null, -0.05, null, 0.04, null, null, -0.2, 0.1],
    origins: 2,
    summary: SUMMARY,
    ...over,
  };
}

const coords = (points: string) => points.split(" ").map((pt) => pt.split(",").map(Number) as [number, number]);
const INNER_W = PAST.width - PAST.left - PAST.right;
/** Where the step of that index starts on a drawing of eight steps. */
const x8 = (i: number) => PAST.left + (i / 8) * INNER_W;

describe("how far ahead a past forecast can be read", () => {
  const hourly = (horizon: number) => ({ step: "hour" as const, likely: Array.from({ length: horizon }, () => 1) });
  const daily = (horizon: number) => ({ step: "day" as const, likely: Array.from({ length: horizon }, () => 1) });

  it("offers the leads the horizon reaches past, in hours for an hourly model", () => {
    // A forecast of 72 steps says nothing 72 hours before its last step.
    expect(leadsOf(hourly(72))).toEqual([{ hours: 6, label: "6 h" }, { hours: 24, label: "24 h" }, { hours: 48, label: "48 h" }]);
    expect(leadsOf(hourly(73)).map((l) => l.label)).toEqual(["6 h", "24 h", "48 h", "72 h"]);
    expect(leadsOf(hourly(7)).map((l) => l.label)).toEqual(["6 h"]);
    expect(leadsOf(hourly(6))).toEqual([]);
  });

  it("offers them in days for a daily model, and asks the server in hours", () => {
    expect(leadsOf(daily(14))).toEqual([{ hours: 24, label: "1 d" }, { hours: 72, label: "3 d" }, { hours: 168, label: "7 d" }]);
    expect(leadsOf(daily(1))).toEqual([]);
  });

  it("opens on a day ahead when it is offered, on the shortest lead otherwise", () => {
    expect(defaultLead(leadsOf(hourly(72)))!.label).toBe("24 h");
    expect(defaultLead(leadsOf(daily(14)))!.label).toBe("1 d");
    expect(defaultLead(leadsOf(hourly(12)))!.label).toBe("6 h");
    expect(defaultLead([])).toBeNull();
  });

  it("tells an answer for another lead, or for a forecast made before, from the one to show", () => {
    expect(pastKey("chronos_2", 24, "a")).not.toBe(pastKey("chronos_2", 6, "a"));
    expect(pastKey("chronos_2", 24, "a")).not.toBe(pastKey("chronos_2", 24, "b"));
    expect(pastKey("chronos_2", 24, "a")).not.toBe(pastKey("other", 24, "a"));
  });
});

describe("the drawing of what a model said, held against what was measured", () => {
  it("is not drawn when no step has a reading or a forecast", () => {
    const none = [null, null, null];
    expect(pastChart(past({ measured: none, low: none, likely: none, high: none, gapShare: none }), { op: ">", threshold: 100 })).toBeNull();
    expect(pastChart(past({ measured: [], low: [], likely: [], high: [], gapShare: [] }), null)).toBeNull();
  });

  it("draws what was measured as a staircase, one flat segment per step, broken where there is no reading", () => {
    const c = pastChart(past(), null, MTL)!;
    expect(c.measured).toHaveLength(2);
    const first = coords(c.measured[0]!);
    // 100 over the first hour, 110 over the second, then nothing: the third step has no reading.
    expect(first.map(([x]) => x)).toEqual([x8(0), x8(1), x8(1), x8(2)].map((v) => Number(v.toFixed(1))));
    expect(first[0]![1]).toBe(first[1]![1]);
    expect(first[2]![1]).toBe(first[3]![1]);
    expect(first[2]![1]).toBeLessThan(first[0]![1]);
    // The line starts again at the fourth step and runs to the end of the window.
    const second = coords(c.measured[1]!);
    expect(second).toHaveLength(10);
    expect(second[0]![0]).toBeCloseTo(x8(3), 1);
    expect(second[9]![0]).toBeCloseTo(PAST.width - PAST.right, 1);
  });

  it("draws the forecast as a band with the likely value inside it, one stretch per run of steps that have one", () => {
    const c = pastChart(past(), null, MTL)!;
    expect(c.likely).toHaveLength(2);
    expect(c.ranges).toHaveLength(2);
    // Steps 2 to 4: a point at the start of each, and the last held to its end.
    const likely = coords(c.likely[0]!);
    expect(likely.map(([x]) => x)).toEqual([x8(1), x8(2), x8(3), x8(4)].map((v) => Number(v.toFixed(1))));
    expect(likely[3]![1]).toBe(likely[2]![1]);
    // The range is a closed outline around it: high forward, low back.
    const range = coords(c.ranges[0]!);
    expect(range).toHaveLength(8);
    for (let i = 0; i < 4; i++) {
      expect(range[i]![1]).toBeLessThan(likely[i]![1]);
      expect(range[7 - i]![1]).toBeGreaterThan(likely[i]![1]);
    }
    // Nothing is drawn across the two steps with no forecast: the second stretch starts at step 7.
    expect(coords(c.likely[1]!)[0]![0]).toBeCloseTo(x8(6), 1);
    expect(coords(c.likely[1]!)).toHaveLength(3);
  });

  it("leaves a step out when one of its three values is missing, rather than drawing a part of it", () => {
    const c = pastChart(past({ low: [null, 95, null, 115, null, null, 110, 150] }), null, MTL)!;
    // Step 3 lost its low value: steps 2 and 4 are two stretches of one step each.
    expect(c.likely.map((l) => coords(l).length)).toEqual([2, 2, 3]);
  });

  it("keeps the alert threshold on the drawing, however far the values are from it", () => {
    const c = pastChart(past(), { op: ">", threshold: 60 }, MTL)!;
    expect([c.low, c.high]).toEqual([60, 170]);
    expect(c.thresholdY).toBeCloseTo(PAST.bottom, 1);
    const none = pastChart(past(), null, MTL)!;
    expect(none.thresholdY).toBeNull();
    expect([none.low, none.high]).toEqual([95, 170]);
  });

  it("marks each local midnight inside the window, on the clock of the person looking", () => {
    const two = Array.from({ length: 48 }, () => 100);
    const none = two.map(() => null);
    const window = past({ to: iso(FROM + 48 * HOUR), measured: two, low: none, likely: none, high: none, gapShare: none });
    // The window opens at midnight in Montréal: that midnight and the next one.
    expect(pastChart(window, null, MTL)!.days).toEqual([
      { x: PAST.left, label: "Mon 7" },
      { x: PAST.left + INNER_W / 2, label: "Tue 8" },
    ]);
    // The same window read in UTC: midnight comes 19 hours in, then 43.
    const utc = pastChart(window, null, "UTC")!.days;
    expect(utc.map((d) => d.label)).toEqual(["Tue 8", "Wed 9"]);
    expect(utc[0]!.x).toBeCloseTo(PAST.left + (19 / 48) * INNER_W, 1);
    expect(utc[1]!.x).toBeCloseTo(PAST.left + (43 / 48) * INNER_W, 1);
  });

  it("still marks one midnight a day when the clock changes inside the window", () => {
    // Midnight on 31 October in Montréal, daylight time; the clock goes back an hour on 1 November.
    const from = Date.parse("2026-10-31T04:00:00.000Z");
    const three = Array.from({ length: 72 }, () => 100);
    const none = three.map(() => null);
    const c = pastChart(past({ from: iso(from), to: iso(from + 72 * HOUR), measured: three, low: none, likely: none, high: none, gapShare: none }), null, MTL)!;
    expect(c.days.map((d) => d.label)).toEqual(["Sat 31", "Sun 1", "Mon 2"]);
    // The third midnight is 49 hours in, not 48: that Sunday lasted 25 hours.
    expect(c.days[2]!.x).toBeCloseTo(PAST.left + (49 / 72) * INNER_W, 1);
  });

  it("draws the gap of each step under it: up when the forecast was too high, down when too low", () => {
    const g = pastChart(past(), null, MTL)!.gaps!;
    const half = (PAST.stripBottom - PAST.stripTop) / 2;
    expect(g.zeroY).toBe(PAST.stripTop + half);
    // The widest gap drawn, 20% of what was measured, is as tall as the strip allows.
    expect(g.most).toBe(0.2);
    expect(g.bars).toHaveLength(4);
    const [second, fourth, seventh, eighth] = g.bars;
    // Too low by 20%: down from the zero line, all the way.
    expect(seventh).toEqual({ x: x8(6), y: g.zeroY, width: INNER_W / 8, height: half });
    // Too high by 4%: up from the zero line, a fifth of the way.
    expect(fourth!.x).toBe(x8(3));
    expect(fourth!.height).toBeCloseTo(half / 5, 2);
    expect(fourth!.y + fourth!.height).toBeCloseTo(g.zeroY, 2);
    expect(second!.y).toBe(g.zeroY);
    expect(eighth!.y + eighth!.height).toBeCloseTo(g.zeroY, 2);
    expect(eighth!.height).toBeCloseTo(half / 2, 2);
  });

  it("never stretches small gaps to the full strip, and draws no strip with no gap to draw", () => {
    const small = pastChart(past({ gapShare: [null, -0.02, null, 0.04, null, null, null, null] }), null, MTL)!.gaps!;
    expect(small.most).toBe(0.1);
    expect(small.bars).toHaveLength(2);
    expect(small.bars[1]!.height).toBeCloseTo(0.4 * ((PAST.stripBottom - PAST.stripTop) / 2), 2);
    expect(pastChart(past({ gapShare: Array.from({ length: 8 }, () => null) }), null, MTL)!.gaps).toBeNull();
  });

  it("writes the scale of the strip at its two ends", () => {
    expect(gapScale(0.3083)).toEqual({ top: "+31%", bottom: "-31%" });
    expect(gapScale(0.1)).toEqual({ top: "+10%", bottom: "-10%" });
  });
});

describe("what the comparison says, in words", () => {
  const week = { from: iso(FROM - 5 * 24 * HOUR), to: iso(FROM + 2 * 24 * HOUR) };

  it("says in one sentence what the drawing holds", () => {
    const drawn = past({ ...week, measured: [120, 133], low: [62, 70], likely: [92, 100], high: [150, 181] });
    expect(pastText(drawn, pct, { op: ">", threshold: 100 })).toBe(
      "The last 7 days. The light line is what was measured; the band is the range forecast 24 h before, with the likely value inside it, between 62% and 181% on this drawing. The dashed line is the alert threshold, 100%.",
    );
    expect(pastText(drawn, pct, null)).toBe(
      "The last 7 days. The light line is what was measured; the band is the range forecast 24 h before, with the likely value inside it, between 62% and 181% on this drawing.",
    );
    expect(gapsText(drawn)).toBe("Below: the gap for each hour, as a share of what was measured. Up, the forecast was too high; down, too low.");
    expect(gapsText({ step: "day", gap: [], gapShare: [] })).toBe("Below: the gap for each day, as a share of what was measured. Up, the forecast was too high; down, too low.");
  });

  it("writes the figures of the server's summary, and computes none", () => {
    const f = pastLines(past(week), MTL);
    expect(f.nothing).toBeNull();
    expect(f.rows).toEqual([
      { label: "Measured inside the range", value: "118 of 160 hours · 74%" },
      { label: "Above the range", value: "30 hours" },
      { label: "Below the range", value: "12 hours" },
      { label: "Mean gap", value: "14.2 points · 11% of what was measured" },
      { label: "Widest gap", value: "41 points (31%), Sat, Dec 5, 14:00: 92% forecast, 133% measured" },
    ]);
    expect(f.bias).toBe("On average it forecast 6.1 points too low.");
  });

  it("says which way the model leaned, and nothing when it did not", () => {
    expect(pastLines(past({ summary: { ...SUMMARY, bias: 3.26 } }), MTL).bias).toBe("On average it forecast 3.3 points too high.");
    expect(pastLines(past({ summary: { ...SUMMARY, bias: -0.04 } }), MTL).bias).toBeNull();
    expect(pastLines(past({ summary: { ...SUMMARY, bias: 0 } }), MTL).bias).toBeNull();
  });

  it("leaves out a share the server could not give, and counts one hour as one", () => {
    const f = pastLines(
      past({ summary: { ...SUMMARY, n: 1, inside: 0, above: 1, below: 0, insideShare: 0, gapShare: null, widest: { ...SUMMARY.widest!, share: null } } }),
      MTL,
    );
    expect(f.rows.map((r) => r.value)).toEqual(["0 of 1 hour · 0%", "1 hour", "0 hours", "14.2 points", "41 points, Sat, Dec 5, 14:00: 92% forecast, 133% measured"]);
  });

  it("writes a count in its own unit, and a daily model in days", () => {
    const f = pastLines(
      past({ ...week, unit: "count", step: "day", leadSteps: 1, summary: { ...SUMMARY, n: 7, inside: 5, above: 2, below: 0, insideShare: 0.7143, widest: { ...SUMMARY.widest!, measured: 133.4, likely: 92.2 } } }),
      MTL,
    );
    expect(f.rows.map((r) => r.value)).toEqual(["5 of 7 days · 71%", "2 days", "0 days", "14.2 · 11% of what was measured", "41 (31%), Sat, Dec 5: 92 forecast, 133 measured"]);
    expect(f.bias).toBe("On average it forecast 6.1 too low.");
  });

  it("says that there is nothing to compare, instead of figures", () => {
    const empty: PastSummary = { n: 0, inside: 0, above: 0, below: 0, insideShare: null, meanGap: null, meanMeasured: null, gapShare: null, bias: null, widest: null };
    expect(pastLines(past({ ...week, summary: empty }), MTL)).toEqual({
      rows: [],
      bias: null,
      nothing: "No hour of the last 7 days has both a forecast frozen 24 h before it and a reading: nothing to compare yet.",
    });
    expect(pastLines(past({ ...week, step: "day", leadSteps: 3, summary: empty }), MTL).nothing).toBe(
      "No day of the last 7 days has both a forecast frozen 3 d before it and a reading: nothing to compare yet.",
    );
  });

  it("takes the share inside the range from the server, and writes none when the server gave none", () => {
    // A share that does not match inside / n is written as the server gave it: the page divides nothing.
    expect(pastLines(past({ summary: { ...SUMMARY, insideShare: 0.5 } }), MTL).rows[0]!.value).toBe("118 of 160 hours · 50%");
    expect(pastLines(past({ summary: { ...SUMMARY, insideShare: null } }), MTL).rows[0]!.value).toBe("118 of 160 hours");
  });

  it("writes the gap of a ratio with the decimals of a ratio, and never as zero", () => {
    const f = pastLines(
      past({ unit: "ratio", summary: { ...SUMMARY, meanGap: 0.043, gapShare: 0.0506, bias: -0.031, widest: { at: SUMMARY.widest!.at, measured: 0.9, likely: 0.78, gap: -0.12, share: 0.1333 } } }),
      MTL,
    );
    expect(f.rows[3]).toEqual({ label: "Mean gap", value: "0.04 · 5% of what was measured" });
    expect(f.rows[4]).toEqual({ label: "Widest gap", value: "0.12 (13%), Sat, Dec 5, 14:00: 0.78 forecast, 0.90 measured" });
    expect(f.bias).toBe("On average it forecast 0.03 too low.");
    // A bias that reads as zero at that precision is not said to lean.
    expect(pastLines(past({ unit: "ratio", summary: { ...SUMMARY, bias: 0.004 } }), MTL).bias).toBeNull();
  });

  it("names the day of a model that forecasts by the day on the server's clock, whoever looks", () => {
    // The UTC day of 5 December: on a clock five hours behind, that midnight is still the evening of the 4th.
    const daily = past({ step: "day", leadSteps: 1, summary: { ...SUMMARY, widest: { ...SUMMARY.widest!, at: "2026-12-05T00:00:00.000Z" } } });
    expect(pastLines(daily, MTL).rows[4]!.value).toContain("Sat, Dec 5:");
    // The ticks of its drawing too: one per UTC midnight, named by the day it starts.
    const from = Date.parse("2026-12-02T00:00:00.000Z");
    const week = Array.from({ length: 7 }, () => 100);
    const none = week.map(() => null);
    const c = pastChart(past({ step: "day", from: iso(from), to: iso(from + 7 * 24 * HOUR), measured: week, low: none, likely: none, high: none, gapShare: none }), null, MTL)!;
    expect(c.days.map((d) => d.label)).toEqual(["Wed 2", "Thu 3", "Fri 4", "Sat 5", "Sun 6", "Mon 7", "Tue 8"]);
    expect(c.days[0]!.x).toBe(PAST.left);
  });

  it("says how the comparison was put together, from what the server kept", () => {
    expect(pastHow(past())).toBe(
      "For each hour, the latest forecast frozen at least 24 h before it: the model runs every 6 h, and the forecasts kept here were made 24 to 29 h before. A reading holds until the next one, for 3 h at most. An hour with no forecast, or with no reading in force, is left out, never filled in.",
    );
    expect(pastHow(past({ leadSteps: 6, everyHours: 1, madeBefore: [6], holdHours: null }))).toBe(
      "For each hour, the latest forecast frozen at least 6 h before it: the model runs every 1 h, and the forecasts kept here were made 6 h before. A reading holds until the next one. An hour with no forecast, or with no reading in force, is left out, never filled in.",
    );
    expect(pastHow(past({ step: "day", leadSteps: 1, everyHours: 24, madeBefore: [1, 1], holdHours: null }))).toBe(
      "For each day, the latest forecast frozen at least 1 d before it: the model runs every 24 h, and the forecasts kept here were made 1 d before. A reading holds until the next one. A day with no forecast, or with no reading in force, is left out, never filled in.",
    );
  });

  it("says so when a run was missed and an older forecast was kept", () => {
    // A run was missed: the hours it would have covered rest on the forecast before it.
    expect(pastHow(past({ madeBefore: [null, 24, 29, 35, 30, null] }))).toBe(
      "For each hour, the latest forecast frozen at least 24 h before it: the model runs every 6 h, and the forecasts kept here were made 24 to 35 h before. Where a run was missed, the forecast before it is kept. A reading holds until the next one, for 3 h at most. An hour with no forecast, or with no reading in force, is left out, never filled in.",
    );
  });

  it("never names a lead no forecast kept has: a short horizon bounds the range", () => {
    // A horizon of 24 h on a model that runs once a day: with a lead of 6 h, nothing kept was made 24 h before or more.
    expect(pastHow(past({ leadSteps: 6, everyHours: 24, madeBefore: [6, 7, 23, null, null] }))).toBe(
      "For each hour, the latest forecast frozen at least 6 h before it: the model runs every 24 h, and the forecasts kept here were made 6 to 23 h before. A reading holds until the next one, for 3 h at most. An hour with no forecast, or with no reading in force, is left out, never filled in.",
    );
    // With no forecast kept at all, no range is written.
    expect(pastHow(past({ madeBefore: [null, null] }))).toBe(
      "For each hour, the latest forecast frozen at least 24 h before it: the model runs every 6 h. A reading holds until the next one, for 3 h at most. An hour with no forecast, or with no reading in force, is left out, never filled in.",
    );
  });
});

describe("what stays on screen of the comparison, in short labels", () => {
  it("names the window beside the title, as the server answered it", () => {
    expect(pastOver(past({ from: iso(FROM), to: iso(FROM + 7 * 24 * HOUR) }))).toBe("the last 7 days");
    expect(pastOver(past({ from: iso(FROM), to: iso(FROM + 24 * HOUR) }))).toBe("the last day");
  });

  it("keys the drawing in four words, and says in three that there is nothing to compare", () => {
    expect(PAST_KEY).toEqual({ measured: "measured", range: "range forecast", likely: "likely", gap: "gap" });
    expect(NOTHING_YET).toBe("Nothing to compare yet.");
  });
});

describe("a gap too wide for the strip", () => {
  it("cuts a bar at the edge instead of letting one hour set the scale for all", () => {
    // One hour measured near zero: the forecast was 49 times what was measured.
    const g = pastChart(past({ gapShare: [null, -0.05, null, 0.04, null, null, 49, 0.1] }), null, MTL)!.gaps!;
    const half = (PAST.stripBottom - PAST.stripTop) / 2;
    expect(GAP_CAP).toBe(1);
    expect(g.most).toBe(1);
    expect(g.cut).toBe(1);
    // The bar of that hour stops at the edge of the strip.
    expect(g.bars[2]).toEqual({ x: x8(6), y: PAST.stripTop, width: INNER_W / 8, height: half });
    // The others keep a height one can see: a gap of 10% is a tenth of the way, not a five-hundredth.
    expect(g.bars[3]!.height).toBeCloseTo(half / 10, 2);
    expect(gapScale(g.most)).toEqual({ top: "+100%", bottom: "-100%" });
    // A window with no gap that wide cuts nothing.
    expect(pastChart(past(), null, MTL)!.gaps!.cut).toBe(0);
  });

  it("says what the strip cut, and which hours have no bar", () => {
    const base = "Below: the gap for each hour, as a share of what was measured. Up, the forecast was too high; down, too low.";
    expect(gapsText(past(), { most: 0.2, cut: 0 })).toBe(base);
    expect(gapsText(past(), { most: 1, cut: 1 })).toBe(`${base} One bar is wider than 100% and cut at the edge.`);
    expect(gapsText(past(), { most: 1, cut: 3 })).toBe(`${base} 3 bars are wider than 100% and cut at the edge.`);
    // Two hours have a gap and no share: nothing was measured above zero.
    const zero = past({ gap: [10, -5, null, 5, 12, null, -20, 10], gapShare: [null, -0.05, null, 0.04, null, null, -0.2, 0.1] });
    expect(gapsText(zero, { most: 0.2, cut: 0 })).toBe(`${base} 2 hours measured at zero have no bar: a gap is no share of nothing.`);
    expect(gapsText(past({ gap: [10], gapShare: [null] }))).toBe(`${base} One hour measured at zero has no bar: a gap is no share of nothing.`);
  });

  it("keeps apart how the strip is read, for the fold, and what it leaves out, for the screen", () => {
    expect(gapsHow(past())).toBe("Below: the gap for each hour, as a share of what was measured. Up, the forecast was too high; down, too low.");
    expect(gapsHow(past({ step: "day" }))).toMatch(/^Below: the gap for each day,/);
    // Nothing cut and nothing measured at zero: nothing to say on screen.
    expect(gapLimits(past(), { most: 0.2, cut: 0 })).toEqual([]);
    const zero = past({ gap: [10, -5, null, 5, 12, null, -20, 10], gapShare: [null, -0.05, null, 0.04, null, null, -0.2, 0.1] });
    expect(gapLimits(zero, { most: 1, cut: 2 })).toEqual(["2 bars are wider than 100% and cut at the edge.", "2 hours measured at zero have no bar: a gap is no share of nothing."]);
  });

  it("says when a run was missed, and only then: the lead on the button then says less than how old the forecasts kept are", () => {
    // Every 6 h and 24 h ahead: a forecast kept is 24 to 29 h old. Older than that, a run was missed.
    const kept = (madeBefore: (number | null)[]) => past({ leadSteps: 24, everyHours: 6, madeBefore });
    expect(pastMissed(kept([24, 25, 29, null, 26, 27, 28, 24]))).toBeNull();
    expect(pastMissed(kept([24, 25, 30, null, 26, 27, 28, 24]))).toBe("Where a run was missed, the forecast before it is kept.");
    expect(pastMissed(kept([null, null, null, null, null, null, null, null]))).toBeNull();
    // The sentence of the fold still carries it.
    expect(pastHow(kept([24, 25, 30, null, 26, 27, 28, 24]))).toContain("Where a run was missed, the forecast before it is kept.");
  });
});

describe("the same comparison, asked for by the timeline under the map", () => {
  const shown = (horizon = 72, over: Partial<NonNullable<Parameters<typeof laneAsk>[0]["forecast"]>> = {}) => ({
    model: { key: "chronos_2", label: "Chronos-2", source: "service" as const, said: null },
    origin: "2026-12-09T12:00:00.000Z",
    step: "hour" as const,
    likely: Array.from({ length: horizon }, () => 1),
    ...over,
  });
  // 14:20 on the day the model last ran: two hours into its forecast.
  const NOW = Date.parse("2026-12-09T14:20:00.000Z");
  const ask = (over: Partial<Parameters<typeof laneAsk>[0]> = {}) => laneAsk({ env: "mtl", open: true, unitId: "u1", forecast: shown(), leadsPicked: {}, windowHours: 72, now: NOW, ...over });

  it("reads nothing while the timeline is folded, without a series, without a shown model, or with a horizon too short for any lead", () => {
    expect(ask({ open: false })).toBeNull();
    expect(ask({ unitId: null })).toBeNull();
    expect(ask({ forecast: null })).toBeNull();
    expect(ask({ env: null })).toBeNull();
    expect(ask({ forecast: shown(6) })).toBeNull();
  });

  it("asks with the lead picked in the inspector for that model, and with the one its block opens on until one is picked", () => {
    expect(ask()).toEqual({ key: "mtl|u1|chronos_2|24|2026-12-09T12:00:00.000Z|3", through: Math.floor(NOW / HOUR), unitId: "u1", model: "chronos_2", leadHours: 24, days: 3 });
    expect(ask({ leadsPicked: { chronos_2: 6 } })!.leadHours).toBe(6);
    expect(ask({ leadsPicked: { chronos_2: 48 } })!.leadHours).toBe(48);
    // A pick made for another model says nothing of this one.
    expect(ask({ leadsPicked: { another: 6 } })!.leadHours).toBe(24);
    // A lead the horizon does not offer is not asked for: the server would refuse it.
    expect(ask({ leadsPicked: { chronos_2: 72 } })!.leadHours).toBe(24);
    // One rule for the inspector and the timeline.
    expect(leadPicked(leadsOf(shown()), 48)).toEqual({ hours: 48, label: "48 h" });
    expect(leadPicked(leadsOf(shown()), null)).toEqual(defaultLead(leadsOf(shown())));
    expect(leadPicked([], 24)).toBeNull();
  });

  it("asks for the whole days that cover the timeline's window, a month at most", () => {
    const days = (windowHours: number) => ask({ windowHours })!.days;
    expect([24, 72, 168, 720].map(days)).toEqual([1, 3, 7, 30]);
    expect(days(30)).toBe(2);
    expect(PAST_DAYS_MOST).toBe(30);
    expect(days(2000)).toBe(30);
  });

  it("keeps an answer with what it was read for: another project, unit, model, lead, window or forecast is another key", () => {
    const keys = [
      ask(),
      ask({ env: "qc" }),
      ask({ unitId: "u2" }),
      ask({ forecast: shown(72, { model: { key: "naive", label: "Naive", source: "service", said: null } }) }),
      ask({ leadsPicked: { chronos_2: 6 } }),
      ask({ windowHours: 168 }),
      // The model ran again: an hour more has been measured since.
      ask({ forecast: shown(72, { origin: "2026-12-09T18:00:00.000Z" }) }),
    ].map((a) => a!.key);
    expect(new Set(keys).size).toBe(keys.length);
    // The same thing asked again is the same key: it is not read twice.
    expect(ask()!.key).toBe(keys[0]);
  });

  it("is read again once the model's clock is in its next step: the server's comparison ends at the start of the running one", () => {
    // Within the hour, the same step: nothing more to read.
    expect(ask({ now: NOW + 39 * 60_000 })!.through).toBe(ask()!.through);
    // The hour has turned: one step later, under the same key, so that what was read stays on screen meanwhile.
    const later = ask({ now: NOW + 40 * 60_000 })!;
    expect(later.through).toBe(ask()!.through + 1);
    expect(later.key).toBe(ask()!.key);
    // A model that forecasts by the day is read again once a day, at the server's midnight.
    const daily = (now: number) => ask({ forecast: shown(14, { step: "day" }), now })!.through;
    expect(daily(NOW + 9 * HOUR)).toBe(daily(NOW));
    expect(daily(NOW + 10 * HOUR)).toBe(daily(NOW) + 1);
  });

  it("reads what is asked from the server: the project, the unit, the model, the lead and the days of the window, and gives the comparison alone", async () => {
    const read = past();
    const asked: unknown[][] = [];
    const reader = laneReader("mtl", (...args) => {
      asked.push(args);
      return Promise.resolve({ past: read });
    });
    await expect(reader(ask({ leadsPicked: { chronos_2: 6 }, windowHours: 24 })!)).resolves.toBe(read);
    await reader(ask({ windowHours: 720 })!);
    expect(asked).toEqual([
      ["mtl", "u1", "chronos_2", 6, 1],
      ["mtl", "u1", "chronos_2", 24, 30],
    ]);
    // A model the display rule no longer lets through: nothing, passed on as nothing.
    await expect(laneReader("mtl", () => Promise.resolve({ past: null }))(ask()!)).resolves.toBeNull();
  });

  it("never shows an answer read for another unit, lead or window under the one on screen", () => {
    const key = ask()!.key;
    const read = past();
    const held = { key, state: "read" as const, past: read };
    expect(lanePast(held, key)).toEqual({ state: "read", past: read });
    for (const other of [ask({ unitId: "u2" }), ask({ leadsPicked: { chronos_2: 6 } }), ask({ windowHours: 168 })]) {
      expect(lanePast(held, other!.key)).toEqual({ state: "reading" });
    }
    expect(lanePast(null, key)).toEqual({ state: "reading" });
    expect(lanePast({ key, state: "reading" }, key)).toEqual({ state: "reading" });
    expect(lanePast({ key, state: "failed" }, key)).toEqual({ state: "failed" });
    // Nothing asked: nothing shown, whatever is still held.
    expect(lanePast(held, null)).toBeNull();
    // The display rule no longer lets the model through: nothing is drawn, and nothing is said.
    expect(lanePast({ key, state: "read", past: null }, key)).toBeNull();
  });
});

describe("the comparison on the timeline, in words", () => {
  it("hands the lane the steps as the server gave them, holes included", () => {
    const p = past();
    expect(laneSteps(p)).toEqual({ from: FROM, stepMs: HOUR, low: p.low, likely: p.likely, high: p.high });
    expect(laneSteps(past({ step: "day" })).stepMs).toBe(24 * HOUR);
  });

  it("titles the band and its line: whose forecast, how far ahead it was made, and that it is not a measurement", () => {
    expect(laneTitle(past(), "range")).toBe("Forecast of Chronos-2, made at least 24 h before each hour: its range. Not a measurement.");
    expect(laneTitle(past({ step: "day", leadSteps: 3 }), "likely")).toBe("Forecast of Chronos-2, made at least 3 d before each day: its likely value. Not a measurement.");
    expect(laneAria(past({ leadSteps: 6 }))).toBe("with what Chronos-2 had forecast 6 h before drawn behind it");
  });

  it("says in one sentence what the band behind the series is, for the fold under the timeline", () => {
    expect(laneHow(past())).toBe(
      "Behind the series, lighter: what Chronos-2 had forecast at least 24 h before each hour, its likely value inside its range. A forecast, not a measurement.",
    );
    expect(laneHow(past({ step: "day", leadSteps: 3 }))).toMatch(/at least 3 d before each day, its likely value inside its range/);
  });

  it("writes one line of the server's figures, and counts none", () => {
    // The arrays of this comparison hold eight steps: the figures are the summary's, not a count of them.
    expect(laneFigures(past())).toEqual({ made: "Forecast of Chronos-2 made 24 h before", figures: ["118 of 160 hours inside its range (74%)", "mean gap 14.2 points (11%)"] });
    expect(laneFigures(past({ summary: { ...SUMMARY, n: 140, inside: 111, insideShare: 0.7929, meanGap: 16.1, gapShare: 0.13 } })).figures).toEqual([
      "111 of 140 hours inside its range (79%)",
      "mean gap 16.1 points (13%)",
    ]);
    // A daily model counts days, and a count is written without a unit.
    expect(laneFigures(past({ unit: "count", step: "day", leadSteps: 1, summary: { ...SUMMARY, n: 7, inside: 5, insideShare: 0.7143 } }))).toEqual({
      made: "Forecast of Chronos-2 made 1 d before",
      figures: ["5 of 7 days inside its range (71%)", "mean gap 14.2 (11%)"],
    });
    // The gap of a ratio keeps the decimals of a ratio.
    expect(laneFigures(past({ unit: "ratio", summary: { ...SUMMARY, meanGap: 0.042, gapShare: 0.05 } })).figures[1]).toBe("mean gap 0.04 (5%)");
  });

  it("leaves out a share the server could not give, and says in a few words when there is nothing to compare", () => {
    expect(laneFigures(past({ summary: { ...SUMMARY, n: 1, inside: 1, insideShare: 1, gapShare: null } })).figures).toEqual(["1 of 1 hour inside its range (100%)", "mean gap 14.2 points"]);
    const empty: PastSummary = { n: 0, inside: 0, above: 0, below: 0, insideShare: null, meanGap: null, meanMeasured: null, gapShare: null, bias: null, widest: null };
    expect(laneFigures(past({ summary: empty }))).toEqual({ made: "Forecast of Chronos-2 made 24 h before", figures: ["nothing to compare yet"] });
  });

});

describe("the replay of the threshold's crossings", () => {
  const over100 = { op: ">" as const, threshold: 100 };
  // Three crossings: one announced, one the forecast had under the threshold, one with no forecast kept.
  // The reading after a hole is not a crossing: nothing says when it began.
  const measured = [90, 110, 120, 95, 105, null, 130, 90, 101];
  const likely = [null, 105, 115, 99, 98, 120, 125, 110, null];

  it("counts each crossing once, and tells announced from missed from never forecast", () => {
    expect(replayOf({ measured, likely }, over100)).toEqual({ crossings: 3, announced: 1, unforecast: 1, notHappened: 0, alwaysPast: false, read: 8 });
  });

  it("writes the figures against the lead that was asked for", () => {
    const lines = replayLines(past({ measured, likely }), over100, "100%");
    expect(lines.nothing).toBeNull();
    expect(lines.rows).toEqual([
      { label: "Passed 100%", value: "3 times" },
      { label: "Announced 24 h before", value: "1 of 2" },
      { label: "No forecast kept for it", value: "once" },
      { label: "Announced, did not happen", value: "never" },
    ]);
    expect(lines.how).toContain("frozen at least 24 h before");
    expect(lines.how).toContain("never counted as missed");
  });

  it("counts what the forecast announced and the reading denies", () => {
    const p = past({ measured: [90, 95, 96], likely: [80, 105, 110] });
    expect(replayOf(p, over100)).toMatchObject({ crossings: 0, notHappened: 1, alwaysPast: false });
    expect(replayLines(p, over100, "100%")).toMatchObject({ nothing: "Never passed 100% over the last day.", rows: [{ label: "Announced, did not happen", value: "once" }] });
  });

  it("says so when the measure never left the far side of the threshold", () => {
    const p = past({ measured: [150, 160, null, 170], likely: [null, 150, 150, 150] });
    expect(replayOf(p, over100).alwaysPast).toBe(true);
    expect(replayLines(p, over100, "100%")).toMatchObject({ rows: [], nothing: "Past 100% at every hour read over the last day: no crossing to see coming." });
  });

  it("says nothing when no step was read, and reads a threshold from under as well", () => {
    expect(replayLines(past({ measured: [null, null], likely: [50, 150] }), over100, "100%")).toMatchObject({ rows: [], nothing: null });
    expect(replayOf({ measured: [12, 8], likely: [null, 9] }, { op: "<", threshold: 10 })).toMatchObject({ crossings: 1, announced: 1 });
  });
});
