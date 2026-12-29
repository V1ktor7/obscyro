import { describe, expect, it } from "vitest";

import type { ActionType } from "../analyst-api";
import type { ShownForecast } from "../forecast-models-api";
import { clockText, countText, lastCall, leverBoard, leversAt, peakAhead, peakText, siteLeversOf, spanText, unitsAround } from "./site-levers";

const HOUR = 3_600_000;
const MIN = 60_000;
// 09:15 in Montréal on Thursday 3 December 2026. The forecast was made from what was known at 09:00.
const NOW = Date.parse("2026-12-03T14:15:00.000Z");
const ORIGIN = Date.parse("2026-12-03T14:00:00.000Z");
const MTL = "America/Toronto";
const OVER_100 = { op: ">" as const, threshold: 100 };

// Hour by hour from 09:00: it climbs to 250 at 15:00, then comes back down.
const LIKELY = [192, 200, 215, 228, 240, 247, 250, 244, 230, 210, 190, 175];
const forecast = (likely: (number | null)[] = LIKELY): Pick<ShownForecast, "origin" | "step" | "low" | "likely" | "high"> => ({
  origin: new Date(ORIGIN).toISOString(),
  step: "hour",
  low: likely.map((v) => (v === null ? null : v - 40)),
  likely,
  high: likely.map((v) => (v === null ? null : v + 40)),
});

const type = (over: Partial<ActionType> & Pick<ActionType, "key" | "name">): ActionType =>
  ({
    description: "",
    effect: "capacity",
    bounds: { activity: null, minUnits: null, maxUnits: null, sites: null, mode: null, measure: null },
    leadHours: null,
    firstRunDay: null,
    sizedBy: null,
    runs: true,
    approver: "",
    active: true,
    builtIn: false,
    declared: true,
    missing: null,
    ...over,
  }) as ActionType;

const DIVERT = type({ key: "divert", name: "Divert ambulances", effect: "transfer", bounds: { maxPerDay: null, from: null, to: null, measure: null }, leadHours: 0 });
const MOVE_UP = type({ key: "move-up", name: "Move patients up to a ward", effect: "release", bounds: { activity: null, maxPatients: 20, sites: null, measure: null }, leadHours: 2, runs: false, approver: "Bed manager" });
const OVERFLOW = type({ key: "overflow", name: "Open overflow stretchers", leadHours: 3, approver: "Director of nursing" });
const STAFF = type({ key: "staff", name: "Call in staff, next shift", effect: "unmodelled", bounds: { lacks: "It holds no roster by shift." }, leadHours: 12, runs: false });
const MEASURE = type({ key: "measure", name: "Apply a measure", effect: "measure", bounds: { layers: null, maxDays: null, catchments: null }, builtIn: true, declared: false });

describe("the peak a forecast holds ahead of now", () => {
  it("is the step furthest past the alert threshold, counted from now", () => {
    const peak = peakAhead(forecast(), OVER_100, NOW)!;
    expect(peak.point.likely).toBe(250);
    expect(peak.point.at).toBe(ORIGIN + 6 * HOUR);
    // 15:00 is five hours and three quarters after 09:15.
    expect(peak.aheadMs).toBe(5 * HOUR + 45 * MIN);
    expect(peak.atTheEnd).toBe(false);
  });

  it("is nothing when the likely value never passes the threshold, or when no threshold is set", () => {
    // The range reaches the threshold, the likely value does not: no shortage is forecast.
    expect(peakAhead(forecast([70, 80, 90, 95]), OVER_100, NOW)).toBeNull();
    expect(peakAhead(forecast(), null, NOW)).toBeNull();
    // Nothing ahead of now: the forecast is over.
    expect(peakAhead(forecast(), OVER_100, ORIGIN + 20 * HOUR)).toBeNull();
  });

  it("only looks at the steps that are not over, and leaves out a step with no value", () => {
    // Eight hours on, 250 is behind: what is left is 230 at 17:00, the step that is running.
    const later = peakAhead(forecast(), OVER_100, ORIGIN + 8 * HOUR + 10 * MIN)!;
    expect(later.point.likely).toBe(230);
    expect(later.aheadMs).toBe(0);
    expect(peakAhead(forecast([192, null, 215, 190]), OVER_100, NOW)!.point.likely).toBe(215);
  });

  it("takes the first of equal steps, and the lowest value when low is what alerts", () => {
    expect(peakAhead(forecast([120, 150, 150, 130]), OVER_100, NOW)!.point.at).toBe(ORIGIN + HOUR);
    const low = peakAhead(forecast([30, 12, 8, 15, 40]), { op: "<", threshold: 20 }, NOW)!;
    expect(low.point.likely).toBe(8);
  });

  it("says so when the highest value is the last step forecast: the forecast does not see past it", () => {
    const rising = peakAhead(forecast([120, 140, 160, 180]), OVER_100, NOW)!;
    expect(rising.point.likely).toBe(180);
    expect(rising.atTheEnd).toBe(true);
    expect(peakText(rising, { step: "hour" }, "percent", NOW, MTL)).toBe("The forecast is still rising at its last step: 180%, at 12:00, in 2 h 45 min. What follows is not forecast.");
  });

  it("is said in a sentence, with the hours left before it", () => {
    const peak = peakAhead(forecast(), OVER_100, NOW)!;
    expect(peakText(peak, { step: "hour" }, "percent", NOW, MTL)).toBe("The forecast peaks at 250%, at 15:00, in 5 h 45 min.");
    const running = peakAhead(forecast(), OVER_100, ORIGIN + 6 * HOUR + 20 * MIN)!;
    expect(peakText(running, { step: "hour" }, "percent", NOW, MTL)).toBe("The forecast is at its highest now: 250%. Only what is ready at once comes before it.");
  });
});

describe("the action types that can be done at a site", () => {
  const units = new Set(["hgj", "hgj-er"]);
  const at = (sites: string[] | null) => type({ key: "c", name: "Open stretchers", bounds: { activity: null, minUnits: null, maxUnits: null, sites, mode: null, measure: null } });

  it("keeps a type bounded to no site, or to one of the site's units", () => {
    expect(leversAt([at(null)], units).length).toBe(1);
    expect(leversAt([at(["hgj-er"])], units).length).toBe(1);
    expect(leversAt([at(["verdun"])], units).length).toBe(0);
    const release = type({ key: "r", name: "Bring discharges forward", effect: "release", bounds: { activity: null, maxPatients: null, sites: ["verdun"], measure: null } });
    expect(leversAt([release], units).length).toBe(0);
  });

  it("keeps a transfer by where patients leave from, not by where they arrive", () => {
    const transfer = (from: string[] | null, to: string[] | null) => type({ key: "t", name: "Divert", effect: "transfer", bounds: { maxPerDay: null, from, to, measure: null } });
    expect(leversAt([transfer(["hgj"], ["verdun"])], units).length).toBe(1);
    expect(leversAt([transfer(["verdun"], ["hgj"])], units).length).toBe(0);
    expect(leversAt([transfer(null, ["verdun"])], units).length).toBe(1);
  });

  it("matches a bound on a site through the units above and under the one the site counts", () => {
    const nodes = [
      { id: "ciusss", parentId: null },
      { id: "hgj", parentId: "ciusss" },
      { id: "hgj-er", parentId: "hgj" },
      { id: "hgj-ward", parentId: "hgj" },
      { id: "verdun", parentId: "ciusss" },
    ];
    // The emergency room: itself and what is above it. Its sister ward and the other hospital are not around it.
    expect(Array.from(unitsAround(nodes, ["hgj-er"])).sort()).toEqual(["ciusss", "hgj", "hgj-er"]);
    // The hospital: itself, what is above it, and everything under it.
    expect(Array.from(unitsAround(nodes, ["hgj"])).sort()).toEqual(["ciusss", "hgj", "hgj-er", "hgj-ward"]);
    // A type bounded to the hospital applies at its emergency room, and one bounded to another hospital does not.
    expect(leversAt([at(["hgj"]), at(["verdun"])], unitsAround(nodes, ["hgj-er"])).length).toBe(1);
    // A twin whose links loop does not hang, and an id nothing knows is kept as it is.
    expect(Array.from(unitsAround([{ id: "a", parentId: "b" }, { id: "b", parentId: "a" }], ["a", "site-1"])).sort()).toEqual(["a", "b", "site-1"]);
  });

  it("gives the inspector the types of this project that apply here, or says why there is none to show", () => {
    const here = at(["hgj-er"]);
    const elsewhere = { ...at(["verdun"]), key: "v" } as ActionType;
    expect(siteLeversOf({ env: "mtl", types: [here, elsewhere] }, "mtl", units)).toEqual({ state: "read", types: [here] });
    // Not read yet, or read for another project: nothing of one project shows under another.
    expect(siteLeversOf(null, "mtl", units)).toEqual({ state: "reading", types: [] });
    expect(siteLeversOf({ env: "covid", types: [here] }, "mtl", units)).toEqual({ state: "reading", types: [] });
    // The read failed and nothing was read before.
    expect(siteLeversOf({ env: "mtl", types: null }, "mtl", units)).toEqual({ state: "failed", types: [] });
  });

  it("leaves out a type that is switched off, and keeps what is bounded to no site", () => {
    expect(leversAt([{ ...OVERFLOW, active: false } as ActionType, MEASURE, STAFF], units).map((t) => t.key)).toEqual(["measure", "staff"]);
  });
});

describe("the action types set against the peak", () => {
  const peak = peakAhead(forecast(), OVER_100, NOW)!;

  it("orders them by delay and says which can be ready in time, counted from now", () => {
    const board = leverBoard([STAFF, OVERFLOW, DIVERT, MOVE_UP], peak, NOW, MTL);
    expect(board.rows.map((r) => [r.name, r.delay, r.says, r.inTime])).toEqual([
      ["Divert ambulances", "Ready at once", "Ready now · 5 h 45 min before the peak", true],
      ["Move patients up to a ward", "Takes 2 hours", "Ready at 11:15 · 3 h 45 min before the peak", true],
      ["Open overflow stretchers", "Takes 3 hours", "Ready at 12:15 · 2 h 45 min before the peak", true],
      ["Call in staff, next shift", "Takes 12 hours", "Ready at 21:15 · too late for this peak", false],
    ]);
    expect(board.inTime).toBe(3);
    expect(countText(board)).toBe("3 of 4 can be ready before the peak, if decided now.");
    expect(board.rows.map((r) => r.approver)).toEqual(["", "Bed manager", "Director of nursing", ""]);
  });

  it("draws every bar on one track, from now, with the peak on it", () => {
    const board = leverBoard([STAFF, OVERFLOW, DIVERT], peak, NOW, MTL);
    // The track runs a little past the longest delay: 12 hours and a tenth.
    expect(board.rows.map((r) => Number(r.bar.toFixed(3)))).toEqual([0, 0.227, 0.909]);
    expect(Number(board.peakAt.toFixed(3))).toBe(0.436);
    // A type that takes a month does not flatten the others: the track stops at three times the way to the peak.
    const month = leverBoard([type({ key: "m", name: "Build a ward", leadHours: 720 }), OVERFLOW], peak, NOW, MTL);
    expect(month.rows.map((r) => Number(r.bar.toFixed(3)))).toEqual([0.174, 1]);
    expect(Number(month.peakAt.toFixed(3))).toBe(0.333);
  });

  it("keeps apart the types that declare no delay: they cannot be set against the peak", () => {
    const board = leverBoard([MEASURE, OVERFLOW], peak, NOW, MTL);
    expect(board.rows.map((r) => r.name)).toEqual(["Open overflow stretchers"]);
    expect(board.undated).toEqual(["Apply a measure"]);
    expect(countText(board)).toBe("It can be ready before the peak, if decided now.");
    expect(leverBoard([MEASURE], peak, NOW, MTL).rows).toEqual([]);
  });

  it("counts a delay that ends as the peak begins as in time, and one minute more as too late", () => {
    const at = (aheadMs: number) => ({ ...peak, aheadMs });
    expect(leverBoard([OVERFLOW], at(3 * HOUR), NOW, MTL).rows[0]!.says).toBe("Ready at 12:15 · as the peak begins");
    const late = leverBoard([OVERFLOW], at(3 * HOUR - MIN), NOW, MTL);
    expect(late.rows[0]!.inTime).toBe(false);
    expect(countText(late)).toBe("It cannot be ready before the peak, even decided now.");
    // The peak is the step that is running: only what is ready at once comes before it.
    const now = leverBoard([DIVERT, MOVE_UP, OVERFLOW], at(0), NOW, MTL);
    expect(now.rows.map((r) => r.inTime)).toEqual([true, false, false]);
    expect(now.rows[0]!.says).toBe("Ready now · as the peak begins");
    expect(countText(leverBoard([MOVE_UP, OVERFLOW], at(0), NOW, MTL))).toBe("None of the 2 can be ready before the peak, even decided now.");
    expect(countText(leverBoard([DIVERT, MOVE_UP], at(6 * HOUR), NOW, MTL))).toBe("All 2 can be ready before the peak, if decided now.");
  });
});

describe("times, as the list writes them", () => {
  it("writes a length of time to the minute", () => {
    expect(spanText(45 * MIN)).toBe("45 min");
    expect(spanText(5 * HOUR + 45 * MIN + 30_000)).toBe("5 h 45 min");
    expect(spanText(6 * HOUR)).toBe("6 h");
    expect(spanText(51 * HOUR)).toBe("2 d 3 h");
    expect(spanText(72 * HOUR)).toBe("3 d");
  });

  it("names the day only when it is not today", () => {
    expect(clockText(NOW + 3 * HOUR, NOW, MTL)).toBe("at 12:15");
    // Twelve hours on is still Thursday in Montréal; twenty hours on is Friday.
    expect(clockText(NOW + 12 * HOUR, NOW, MTL)).toBe("at 21:15");
    expect(clockText(NOW + 20 * HOUR, NOW, MTL)).toBe("Fri 05:15");
    expect(clockText(NOW + 30 * 24 * HOUR, NOW, MTL)).toBe("Jan 2, 09:15");
  });
});

describe("until when a shortage can still be answered", () => {
  const H = 3_600_000;
  const acts = [
    { name: "Divert", leadHours: 0 },
    { name: "Open stretchers", leadHours: 4 },
    { name: "Call in staff", leadHours: 12 },
    { name: "Undated", leadHours: null },
  ];
  it("is the moment the slowest action still possible would be too late", () => {
    expect(lastCall(acts, 14 * H, 0)).toEqual({ state: "open", at: 2 * H, name: "Call in staff" });
    // That one is lost: the next slowest sets the moment.
    expect(lastCall(acts, 14 * H, 3 * H)).toEqual({ state: "open", at: 10 * H, name: "Open stretchers" });
  });
  it("says when nothing can be ready, and nothing when no action has a delay", () => {
    expect(lastCall([acts[1]!, acts[2]!], 3 * H, 0)).toEqual({ state: "late" });
    expect(lastCall([acts[3]!], 3 * H, 0)).toBeNull();
    expect(lastCall([], 3 * H, 0)).toBeNull();
  });
});
