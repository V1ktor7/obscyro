import { describe, expect, it } from "vitest";

import type { ShownForecast } from "../forecast-models-api";
import { againstRule, aimsOf, blindLines, blindText, defaultAim, forecastEnd, laneForecast, madeBy, madeText, overText, pointsAhead, rangeText, recordOf, saidText, whenText } from "./site-forecast";

const HOUR = 3_600_000;
// A forecast made at 18:26 from what was known at 18:00, for the 72 hours after: 200 at the first hour, one more each hour.
const ORIGIN = Date.parse("2026-11-28T18:00:00.000Z");
const forecast = (over: Partial<ShownForecast> = {}): ShownForecast => ({
  model: { key: "chronos_2", label: "Chronos-2", source: "service", said: { name: "chronos-2", version: "chronos-forecasting 2.3.2, amazon/chronos-2@29ec3766" } },
  metric: "occupancy",
  unit: "percent",
  step: "hour",
  origin: new Date(ORIGIN).toISOString(),
  issuedAt: "2026-11-28T18:26:00.000Z",
  low: Array.from({ length: 72 }, (_, h) => 180 + h),
  likely: Array.from({ length: 72 }, (_, h) => 200 + h),
  high: Array.from({ length: 72 }, (_, h) => 220 + h),
  record: { overall: { n: 1284, model: 6.2, reference: 29.4, held: 8.3, inside: 0.8 }, why: "Its error is 6.2, under both rules.", windowDays: 14 },
  shown: { historySteps: 336, companions: [] },
  ...over,
});

describe("what is left of a forecast as time passes", () => {
  it("keeps the step that is running and those to come, and drops the ones that are over", () => {
    // Five hours on: the steps of 18:00 to 22:00 are over, the one of 23:00 is running.
    const ahead = pointsAhead(forecast(), ORIGIN + 5 * HOUR);
    expect(ahead.length).toBe(67);
    expect(ahead[0]).toEqual({ at: ORIGIN + 5 * HOUR, low: 185, likely: 205, high: 225 });
    expect(ahead.at(-1)!.likely).toBe(271);
    // Half past: the step that began at 23:00 is still the one running.
    expect(pointsAhead(forecast(), ORIGIN + 5.5 * HOUR)[0]!.likely).toBe(205);
  });

  it("leaves out a step the model gave no value for, instead of filling it in", () => {
    const f = forecast({ likely: [200, null, 202], low: [180, 181, 182], high: [220, 221, 222] });
    expect(pointsAhead(f, ORIGIN).map((p) => p.likely)).toEqual([200, 202]);
  });

  it("has nothing ahead once its last step is behind", () => {
    expect(forecastEnd(forecast())).toBe(ORIGIN + 72 * HOUR);
    expect(pointsAhead(forecast(), ORIGIN + 72 * HOUR)).toEqual([]);
    expect(aimsOf(forecast(), ORIGIN + 80 * HOUR)).toEqual([]);
    expect(overText(forecast(), "UTC")).toBe("The last forecast of Chronos-2 was made Sat, Nov 28, 18:26 and stopped at Tue, Dec 1, 18:00. Nothing ahead of now is forecast.");
  });
});

describe("the instant a person aims at", () => {
  it("is counted from now, not from when the forecast was made", () => {
    const aims = aimsOf(forecast(), ORIGIN + 5 * HOUR);
    // In 6 hours is the step of 05:00, the eleventh after the origin. In 72 hours is past the end: the last step is offered instead.
    expect(aims.map((a) => [a.label, a.point.likely])).toEqual([["6 h", 211], ["24 h", 229], ["48 h", 253], ["66 h", 271]]);
    expect(defaultAim(aims)!.label).toBe("24 h");
  });

  it("offers only the distances the forecast still covers, and its last step for the rest", () => {
    // Made half an hour ago for 72 hours: 72 hours from now is already past its end.
    expect(aimsOf(forecast(), ORIGIN + 0.5 * HOUR).map((a) => [a.label, a.point.likely])).toEqual([["6 h", 206], ["24 h", 224], ["48 h", 248], ["70 h", 271]]);
    // The last step is not offered twice when a distance already lands on it.
    expect(aimsOf(forecast({ low: forecast().low.slice(0, 25), likely: forecast().likely.slice(0, 25), high: forecast().high.slice(0, 25) }), ORIGIN + 0.5 * HOUR).map((a) => a.label)).toEqual(["6 h", "24 h"]);
  });

  it("falls back on the last step when the forecast no longer reaches a day ahead", () => {
    const aims = aimsOf(forecast(), ORIGIN + 60 * HOUR);
    expect(aims.map((a) => a.label)).toEqual(["6 h", "11 h"]);
    expect(defaultAim(aims)!.label).toBe("11 h");
    // One step left: one aim, named for how far it is.
    expect(aimsOf(forecast(), ORIGIN + 71.5 * HOUR).map((a) => a.label)).toEqual(["1 h"]);
  });

  it("counts in days for a forecast by the day", () => {
    const f = forecast({ step: "day", low: [1, 2, 3, 4], likely: [2, 3, 4, 5], high: [3, 4, 5, 6] });
    expect(aimsOf(f, ORIGIN).map((a) => [a.label, a.point.likely])).toEqual([["1 d", 3], ["3 d", 5]]);
  });
});

describe("what the block says", () => {
  it("writes an instant on the reader's clock, and a range in the measure's unit", () => {
    expect(whenText(ORIGIN + 29 * HOUR, "hour", "UTC")).toBe("Sun, Nov 29, 23:00");
    expect(whenText(ORIGIN, "day", "UTC")).toBe("Sat, Nov 28");
    expect(rangeText({ low: 209.4, high: 249.2 }, "percent")).toBe("209% to 249%");
    expect(rangeText({ low: 12.2, high: 18.9 }, "count")).toBe("12 to 19");
  });

  it("holds what the model said beside the alert threshold, in a sentence", () => {
    const rule = { op: ">=" as const, threshold: 100 };
    const at = (low: number, likely: number, high: number) => againstRule({ at: 0, low, likely, high }, rule, { unit: "percent" });
    expect(at(104, 118, 139)).toMatch(/^The likely value is past the alert threshold \(alert when .*100%\)\.$/);
    expect(at(84, 96, 112)).toMatch(/^The range reaches the alert threshold \(alert when .*100%\); the likely value does not\.$/);
    expect(at(60, 72, 88)).toMatch(/^The whole range stays short of the alert threshold \(alert when .*100%\)\.$/);
    // A rule that fires when the value is low: it is the low end of the range that reaches it.
    expect(againstRule({ at: 0, low: 8, likely: 14, high: 20 }, { op: "<", threshold: 10 }, { unit: "count" })).toMatch(/^The range reaches the alert threshold/);
    expect(againstRule({ at: 0, low: 1, likely: 2, high: 3 }, null, { unit: "count" })).toBeNull();
  });

  it("says which model made it, when, and from what was known at which instant", () => {
    expect(madeText(forecast(), "UTC")).toBe("Made Sat, Nov 28, 18:26 by Chronos-2, from what was known at Sat, Nov 28, 18:00.");
    // What stays on screen of it: who and when. The rest is behind the fold of the block.
    expect(madeBy(forecast(), "UTC")).toBe("Made Sat, Nov 28, 18:26 by Chronos-2.");
    expect(saidText(forecast())).toBe("chronos-2 · chronos-forecasting 2.3.2, amazon/chronos-2@29ec3766");
    expect(saidText(forecast({ model: { ...forecast().model, said: null } }))).toBeNull();
  });

  it("puts the model's error beside the two rules', and says over how many measured steps", () => {
    const r = recordOf(forecast());
    expect(r.lines).toEqual([
      { who: "Chronos-2", value: "6.2 points", best: true },
      { who: "“the last value holds”", value: "8.3 points", best: false },
      { who: "“the same hour a week before”", value: "29.4 points", best: false },
    ]);
    expect(r.says).toBe("Mean error over the 1,284 steps of its frozen forecasts measured in the last 14 days. 80% of them fell inside its range.");
    // The same figures as a label and a number, for what stays on screen.
    expect(r.over).toBe("Mean error · 1,284 steps, last 14 days");
    expect(r.inside).toBe("80%");
    // A share the server did not give is not written, in the label or in the sentence.
    const unshared = recordOf(forecast({ record: { ...forecast().record, overall: { ...forecast().record.overall, inside: null } } }));
    expect(unshared.inside).toBeNull();
    expect(unshared.says).toBe("Mean error over the 1,284 steps of its frozen forecasts measured in the last 14 days.");
  });

  it("says what the model was shown, and so what it does not see", () => {
    expect(blindText(forecast(), "Stretcher occupancy")).toBe(
      "The model was shown 14 days of Stretcher occupancy and nothing else. Nothing that happened after it was made is in it. Ward beds, staff and calls to 811 are not in the twin. No model can be shown them, and a forecast made without them does not see them.",
    );
    const withCalendar = forecast({ shown: { historySteps: 100, companions: [{ name: "hour", kind: "known" }, { name: "present", kind: "past" }] } });
    // The same limit in two short lines, for what stays on screen: the figure, and what the twin does not hold.
    expect(blindLines(forecast(), "Stretcher occupancy")).toEqual(["Shown 14 days of Stretcher occupancy, nothing else.", "Ward beds, staff and calls to 811 are not in the twin."]);
    expect(blindLines(withCalendar, "Stretcher occupancy")[0]).toBe("Shown 100 hours of Stretcher occupancy, with hour, present.");
    expect(blindText(withCalendar, "Stretcher occupancy")).toMatch(/^The model was shown 100 hours of Stretcher occupancy, with hour, present\. /);
  });
});

describe("the forecast on the timeline", () => {
  it("is drawn as far ahead as the window looks behind, and no further", () => {
    const now = ORIGIN + 5 * HOUR;
    const day = laneForecast(forecast(), now, 24 * HOUR)!;
    expect([day.modelLabel, day.stepMs, day.points.length, day.beyond]).toEqual(["Chronos-2", HOUR, 24, 43]);
    expect(day.points[0]!.at).toBe(now);
    const month = laneForecast(forecast(), now, 30 * 24 * HOUR)!;
    expect([month.points.length, month.beyond]).toEqual([67, 0]);
  });

  it("is nothing once the forecast is over", () => {
    expect(laneForecast(forecast(), ORIGIN + 73 * HOUR, 24 * HOUR)).toBeNull();
  });
});
