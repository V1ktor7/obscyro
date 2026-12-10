import { describe, expect, it } from "vitest";

import type { TwinUnitHistory } from "@/lib/platform-api";

import { CHART, chartScale, chartText, forecastChart } from "./forecast-chart";
import { pointsAhead } from "./site-forecast";

const HOUR = 3_600_000;
const NOW = Date.parse("2026-12-03T14:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();

/** Four hourly steps from now: 200, 250, 220, 180, each with a range of 40 either side. */
const FORECAST = {
  origin: iso(NOW),
  step: "hour" as const,
  likely: [200, 250, 220, 180],
  low: [160, 210, 180, 140],
  high: [240, 290, 260, 220],
};

const history = (readings: { at: number; value: number | null }[], hours = 4): TwinUnitHistory => ({
  at: iso(NOW),
  unitId: "u1",
  metric: "occupancy",
  hours,
  since: iso(NOW - 30 * 24 * HOUR),
  readings: readings.map((r) => ({ observedAt: iso(r.at), recordedAt: iso(r.at), value: r.value })) as TwinUnitHistory["readings"],
  cut: false,
  everySeconds: 300,
});

const RULE = { op: ">" as const, threshold: 100 };
const coords = (points: string) => points.split(" ").map((pt) => pt.split(",").map(Number) as [number, number]);
const INNER_W = CHART.width - CHART.left - CHART.right;

describe("one drawing for what was measured and what is forecast", () => {
  it("is not drawn for a forecast with no step left ahead", () => {
    expect(forecastChart({ forecast: FORECAST, history: null, rule: RULE, mark: null, now: NOW + 10 * HOUR })).toBeNull();
  });

  it("puts now where the readings end and the forecast begins, in proportion to the hours on each side", () => {
    const c = forecastChart({ forecast: FORECAST, history: history([{ at: NOW - 4 * HOUR, value: 150 }]), rule: RULE, mark: null, now: NOW })!;
    // Four hours behind, four ahead: now is in the middle.
    expect(c.nowX).toBeCloseTo(CHART.left + INNER_W / 2, 1);
    expect([c.behindHours, c.aheadHours]).toEqual([4, 4]);
  });

  it("starts at now when no reading was kept: the forecast alone", () => {
    const c = forecastChart({ forecast: FORECAST, history: null, rule: RULE, mark: null, now: NOW })!;
    expect(c.nowX).toBeCloseTo(CHART.left, 1);
    expect(c.measured).toEqual([]);
    expect(c.behindHours).toBe(0);
  });

  it("draws readings as a staircase that stops at now, and breaks it where the measure had no value", () => {
    const c = forecastChart({
      forecast: FORECAST,
      history: history([
        { at: NOW - 4 * HOUR, value: 150 },
        { at: NOW - 3 * HOUR, value: 170 },
        { at: NOW - 2 * HOUR, value: null },
        { at: NOW - 1 * HOUR, value: 190 },
      ]),
      rule: RULE,
      mark: null,
      now: NOW,
    })!;
    expect(c.measured).toHaveLength(2);
    expect(c.readings).toBe(3);
    const first = coords(c.measured[0]!);
    // 150 holds for an hour, steps up to 170, which holds until the reading with no value.
    expect(first.map(([, y]) => y)).toEqual([first[0]![1], first[0]![1], first[2]![1], first[2]![1]]);
    expect(first[2]![1]).toBeLessThan(first[0]![1]);
    // The last reading holds until now and no further: nothing measured is drawn ahead.
    const last = coords(c.measured[1]!);
    expect(last[last.length - 1]![0]).toBeCloseTo(c.nowX, 1);
  });

  it("draws the likely value step by step, inside the range, to the end of the last step", () => {
    const c = forecastChart({ forecast: FORECAST, history: null, rule: RULE, mark: null, now: NOW })!;
    const likely = coords(c.likely!);
    // Four steps and the end of the last one.
    expect(likely).toHaveLength(5);
    expect(likely[0]![0]).toBeCloseTo(CHART.left, 1);
    expect(likely[4]![0]).toBeCloseTo(CHART.width - CHART.right, 1);
    // The range is a closed outline around it: high forward, low back.
    const range = coords(c.range!);
    expect(range).toHaveLength(10);
    for (let i = 0; i < 5; i++) {
      expect(range[i]![1]).toBeLessThan(likely[i]![1]);
      expect(range[9 - i]![1]).toBeGreaterThan(likely[i]![1]);
    }
  });

  it("starts the running step at now, not before it", () => {
    const c = forecastChart({ forecast: FORECAST, history: history([{ at: NOW - 2 * HOUR, value: 150 }], 2), rule: RULE, mark: null, now: NOW + 30 * 60_000 })!;
    expect(coords(c.likely!)[0]![0]).toBeCloseTo(c.nowX, 1);
  });

  it("keeps the alert threshold on the drawing, however far the values are from it", () => {
    const c = forecastChart({ forecast: FORECAST, history: null, rule: RULE, mark: null, now: NOW })!;
    // 100 is under everything forecast: it is the lowest value drawn, at the bottom.
    expect(c.low).toBe(100);
    expect(c.high).toBe(290);
    expect(c.thresholdY).toBeCloseTo(CHART.height - CHART.bottom, 1);
  });

  it("draws no threshold for a measure that has none", () => {
    const c = forecastChart({ forecast: FORECAST, history: null, rule: null, mark: null, now: NOW })!;
    expect(c.thresholdY).toBeNull();
    expect(c.low).toBe(140);
  });

  it("singles out the step it is given, on the likely line", () => {
    const peak = pointsAhead(FORECAST, NOW)[1]!;
    const c = forecastChart({ forecast: FORECAST, history: null, rule: RULE, mark: peak, now: NOW })!;
    const likely = coords(c.likely!);
    expect(c.mark!.x).toBeCloseTo(likely[1]![0], 1);
    expect(c.mark!.y).toBeCloseTo(likely[1]![1], 1);
    // A step that is over is not singled out.
    expect(forecastChart({ forecast: FORECAST, history: null, rule: RULE, mark: peak, now: NOW + 3 * HOUR })!.mark).toBeNull();
  });

  it("says in one sentence what the drawing holds", () => {
    const pct = (v: number) => `${Math.round(v)}%`;
    const withReadings = forecastChart({ forecast: FORECAST, history: history([{ at: NOW - 4 * HOUR, value: 150 }]), rule: RULE, mark: null, now: NOW })!;
    expect(chartText(withReadings, pct, RULE)).toBe("Measured over the last 4 h, then forecast for the next 4 h, between 100% and 290% on this drawing. The dashed line is the alert threshold, 100%.");
    const alone = forecastChart({ forecast: FORECAST, history: null, rule: null, mark: null, now: NOW })!;
    expect(chartText(alone, pct, null)).toBe("Forecast for the next 4 h, between 140% and 290% on this drawing.");
  });

  it("gives the span and the scale as short labels, for what stays under a drawing that has no axis", () => {
    const pct = (v: number) => `${Math.round(v)}%`;
    const withReadings = forecastChart({ forecast: FORECAST, history: history([{ at: NOW - 4 * HOUR, value: 150 }]), rule: RULE, mark: null, now: NOW })!;
    // The same figures as the sentence, and no other.
    expect(chartScale(withReadings, pct)).toBe("Last 4 h · next 4 h · 100% to 290%");
    const alone = forecastChart({ forecast: FORECAST, history: null, rule: null, mark: null, now: NOW })!;
    expect(chartScale(alone, pct)).toBe("Next 4 h · 140% to 290%");
  });
});
