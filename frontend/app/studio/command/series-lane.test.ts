import { describe, expect, it } from "vitest";

import type { Comparison } from "../analyst-api";
import { seriesLane } from "./series-lane";

// A window of ten days, drawn in a box 100 wide and 50 high: a day is 10 across.
const DAY = 86_400_000;
const START = new Date("2022-01-01T00:00:00").getTime();
const END = START + 10 * DAY;
const BOX = { x0: 0, x1: 100, y0: 0, y1: 50 };
const at = (day: number) => new Date(START + day * DAY).toISOString();
const reading = (day: number, value: number | null, observed = true) => ({ observedAt: observed ? at(day) : null, recordedAt: at(day + 0.01), value });
const event = (ref: string, startsOn: string | null, over: Partial<Comparison> = {}): Comparison => ({
  ref,
  from: "candidate",
  title: ref,
  startsOn,
  endsOn: null,
  episode: null,
  leadDays: null,
  before: null,
  after: null,
  delta: null,
  doubts: [],
  ...over,
});
const lane = (over: Partial<Parameters<typeof seriesLane>[0]> = {}) =>
  seriesLane({ readings: [reading(1, 90), reading(4, 120), reading(7, 100)], start: START, end: END, box: BOX, threshold: null, episodes: [], events: [], ...over });

describe("the series on the timeline", () => {
  it("is a staircase: each value holds until the next reading, and the last one until now", () => {
    const l = lane();
    expect(l.low).toBe(90);
    expect(l.high).toBe(120);
    // 90 at the bottom, 120 at the top; a step is drawn flat, then up or down.
    expect(l.segments).toEqual(["10.0,50.0 40.0,50.0 40.0,0.0 70.0,0.0 70.0,33.3 100.0,33.3"]);
  });

  it("breaks the line where the measure had no value: a gap is not a zero", () => {
    const l = lane({ readings: [reading(1, 90), reading(3, null), reading(6, 120)] });
    expect(l.segments).toEqual(["10.0,50.0 30.0,50.0", "60.0,0.0 100.0,0.0"]);
    expect(l.low).toBe(90);
  });

  it("stands a reading where its source dates it, and where it was written down when the source does not say", () => {
    const l = lane({ readings: [reading(2, 90, false), reading(5, 90)] });
    expect(l.segments[0]!.startsWith("20.1,")).toBe(true);
  });

  it("draws a single value as a flat line, and nothing when nothing was read", () => {
    expect(lane({ readings: [reading(5, 100)] }).segments).toEqual(["50.0,25.0 100.0,25.0"]);
    const none = lane({ readings: [] });
    expect(none.segments).toEqual([]);
    expect([none.low, none.high, none.thresholdY]).toEqual([null, null, null]);
  });
});

describe("the alert threshold on the timeline", () => {
  it("shares the scale with the series when it is near what was read", () => {
    const l = lane({ threshold: 100 });
    // 90 to 120: 100 sits a third of the way up.
    expect(l.thresholdY).toBeCloseTo(33.33, 1);
    const above = lane({ threshold: 130 });
    expect(above.thresholdY).toBe(0);
    expect(above.segments[0]!.startsWith("10.0,50.0")).toBe(true);
  });

  it("is left out when it is far from what was read, instead of flattening the series", () => {
    const l = lane({ readings: [reading(1, 20), reading(4, 30)], threshold: 100 });
    expect(l.thresholdY).toBeNull();
    expect(l.segments).toEqual(["10.0,50.0 40.0,50.0 40.0,0.0 100.0,0.0"]);
  });
});

describe("what an investigation found, on the timeline", () => {
  it("draws the episodes it counted as bands, an open one running to now", () => {
    const l = lane({
      episodes: [
        { id: "e1", startsAt: at(4), endsAt: at(6) },
        { id: "e2", startsAt: at(8), endsAt: null },
        // Over before the window began: not drawn.
        { id: "e0", startsAt: at(-5), endsAt: at(-3) },
      ],
    });
    expect(l.bands).toEqual([
      { id: "e1", x: 40, width: 20 },
      { id: "e2", x: 80, width: 20 },
    ]);
  });

  it("marks each event at the day its source dates it, and says how it sits beside the series", () => {
    const l = lane({
      events: [
        event("c1", "2022-01-03", { episode: "e1", leadDays: 1 }),
        event("h:ev1", "2022-01-06", { from: "calendar", episode: "e1", leadDays: -2, doubts: [{ kind: "starts_after", days: 2 }] }),
        event("c2", "2022-01-09"),
      ],
    });
    expect(l.marks.map((m) => [m.ref, m.x, m.from, m.pairing])).toEqual([
      ["c1", 20, "candidate", "before"],
      ["h:ev1", 50, "calendar", "inside"],
      ["c2", 80, "candidate", "none"],
    ]);
    expect(l.marksOutside).toBe(0);
  });

  it("leaves out an event with no date, and counts those dated outside the window", () => {
    const l = lane({ events: [event("undated", null, { doubts: [{ kind: "no_date" }] }), event("old", "2021-12-01"), event("later", "2022-02-01"), event("in", "2022-01-05")] });
    expect(l.marks.map((m) => m.ref)).toEqual(["in"]);
    expect(l.marksOutside).toBe(2);
  });
});

describe("a forecast on the timeline", () => {
  // Ten days behind, two ahead: the lane is 120 wide, and now stands at 100.
  const AHEAD = END + 2 * DAY;
  const WIDE = { x0: 0, x1: 120, y0: 0, y1: 50 };
  const forecast = { stepMs: DAY, points: [{ at: END, low: 90, likely: 110, high: 130 }, { at: END + DAY, low: 100, likely: 120, high: 140 }] };
  const ahead = (over: Partial<Parameters<typeof seriesLane>[0]> = {}) =>
    seriesLane({ readings: [reading(1, 90), reading(4, 120)], start: START, end: AHEAD, now: END, box: WIDE, threshold: null, episodes: [], events: [], forecast, ...over });

  it("stops the measure at now: the last value is not carried into the hours ahead", () => {
    const l = ahead();
    expect(l.nowX).toBe(100);
    // The staircase ends at 100, where now stands, not at the right edge of the lane.
    expect(l.segments).toEqual(["10.0,50.0 40.0,50.0 40.0,20.0 100.0,20.0"]);
  });

  it("draws the forecast after now, as a range and a likely line of their own", () => {
    const l = ahead();
    // 90 to 140 on the scale: what is forecast shares the axis of what was read.
    expect(l.forecast).toEqual({
      likely: "100.0,30.0 110.0,20.0 120.0,20.0",
      range: "100.0,10.0 110.0,0.0 120.0,0.0 120.0,40.0 110.0,40.0 100.0,50.0",
    });
    // What is said to have been read stays what was read: the forecast does not move it.
    expect([l.low, l.high]).toEqual([90, 120]);
  });

  it("draws a scenario counted on the forecast as a staircase of its own, on the same scale", () => {
    const scenario = { stepMs: DAY, points: [{ at: END, value: 110 }, { at: END + DAY, value: 100 }] };
    // Each value holds for its step: an action counts from the step it is ready at, not between two.
    expect(ahead({ scenario }).scenario).toBe("100.0,30.0 110.0,30.0 110.0,40.0 120.0,40.0");
    // A scenario under everything drawn widens the scale, and the forecast moves with it.
    const low = ahead({ scenario: { stepMs: DAY, points: [{ at: END, value: 80 }] } });
    expect(low.scenario).toBe("100.0,50.0 110.0,50.0");
    expect(low.forecast!.likely.startsWith("100.0,25.0")).toBe(true);
    // What is said to have been read stays what was read.
    expect([low.low, low.high]).toEqual([90, 120]);
  });

  it("draws no scenario without one, nor without a forecast to hold it against", () => {
    expect(ahead().scenario).toBeNull();
    expect(lane().scenario).toBeNull();
    expect(ahead({ forecast: null, scenario: { stepMs: DAY, points: [{ at: END, value: 110 }] } }).scenario).toBeNull();
  });

  it("starts at now when the first step of the forecast began before it", () => {
    const running = { stepMs: DAY, points: [{ at: END - DAY / 2, low: 90, likely: 110, high: 130 }, { at: END + DAY / 2, low: 90, likely: 110, high: 130 }] };
    expect(ahead({ forecast: running }).forecast!.likely.startsWith("100.0,")).toBe(true);
  });

  it("keeps the alert threshold on the same scale, across what was read and what is forecast", () => {
    // 135 is far above what was read (90 to 120) but inside what is forecast: it is drawn.
    expect(ahead({ threshold: 135 }).thresholdY).toBeCloseTo(5, 1);
  });

  it("is a lane with nothing ahead when there is no forecast: now is its right edge", () => {
    const l = lane();
    expect(l.forecast).toBeNull();
    expect(l.nowX).toBe(100);
    expect(ahead({ forecast: null }).forecast).toBeNull();
    // A forecast that is over draws nothing.
    expect(ahead({ forecast: { stepMs: DAY, points: [{ at: END - 2 * DAY, low: 1, likely: 2, high: 3 }] } }).forecast).toBeNull();
  });

  it("ends an episode still open at now, not at the end of the forecast", () => {
    const l = ahead({ episodes: [{ id: "e1", startsAt: at(8), endsAt: null }] });
    expect(l.bands).toEqual([{ id: "e1", x: 80, width: 20 }]);
  });
});

describe("what a model had forecast, behind the series on the timeline", () => {
  const N = null;
  // One step a day from the start of the window. Days 3 and 4 have no forecast kept; day 7 has one of its three values missing.
  const past = {
    from: START,
    stepMs: DAY,
    low: [80, 80, 80, N, N, 100, 100, N, 100, 100],
    likely: [90, 90, 100, N, N, 110, 110, 110, 110, 120],
    high: [100, 100, 120, N, N, 120, 130, 120, 120, 140],
  };
  const coords = (points: string) => points.split(" ").map((pt) => pt.split(",").map(Number) as [number, number]);

  it("draws nothing of it when there is none, and leaves the lane as it was", () => {
    expect(lane().past).toBeNull();
    expect(lane({ past: null }).past).toBeNull();
    // Steps, and not one of them with a forecast kept: nothing to draw, and the scale is the readings'.
    const empty = lane({ past: { from: START, stepMs: DAY, low: [N, N], likely: [N, N], high: [N, N] } });
    expect(empty.past).toBeNull();
    expect(empty.segments).toEqual(lane().segments);
  });

  it("draws a band and a likely line per stretch of steps that have a forecast: a hole breaks them, and nothing is drawn across it", () => {
    const l = lane({ past });
    // 80 at the bottom, 140 at the top. Three stretches: days 0 to 2, days 5 and 6, days 8 and 9.
    expect(l.past!.likely).toEqual(["0.0,41.7 10.0,41.7 20.0,33.3 30.0,33.3", "50.0,25.0 60.0,25.0 70.0,25.0", "80.0,25.0 90.0,16.7 100.0,16.7"]);
    expect(l.past!.ranges).toEqual([
      "0.0,33.3 10.0,33.3 20.0,16.7 30.0,16.7 30.0,50.0 20.0,50.0 10.0,50.0 0.0,50.0",
      "50.0,16.7 60.0,8.3 70.0,8.3 70.0,33.3 60.0,33.3 50.0,33.3",
      "80.0,16.7 90.0,0.0 100.0,0.0 100.0,33.3 90.0,33.3 80.0,33.3",
    ]);
    // Nothing between day 3 and day 5, nor over day 7: the value that day does have is not drawn alone.
    const drawn = [...l.past!.ranges, ...l.past!.likely].flatMap((points) => coords(points).map(([px]) => px));
    expect(drawn.some((px) => (px > 30 && px < 50) || (px > 70 && px < 80))).toBe(false);
  });

  it("widens the scale so that the band is not cut, and still says only what was read", () => {
    const l = lane({ past });
    // The readings run from 90 to 120, the band from 80 to 140: the lane holds both.
    for (const points of l.past!.ranges) for (const [, py] of coords(points)) expect(py >= BOX.y0 && py <= BOX.y1).toBe(true);
    expect(coords(l.past!.ranges[0]!).some(([, py]) => py === 50)).toBe(true);
    expect(coords(l.past!.ranges[2]!).some(([, py]) => py === 0)).toBe(true);
    // The staircase moved onto that scale; the lowest and highest reading are the readings', not the band's.
    expect(l.segments).toEqual(["10.0,41.7 40.0,41.7 40.0,16.7 70.0,16.7 70.0,33.3 100.0,33.3"]);
    expect([l.low, l.high]).toEqual([90, 120]);
  });

  it("stops at now: the part ahead is the forecast's, and stays as it was", () => {
    // Ten days behind, two ahead. Twelve steps were handed over: the last two start at now or after it.
    const AHEAD = END + 2 * DAY;
    const WIDE = { x0: 0, x1: 120, y0: 0, y1: 50 };
    const forecast = { stepMs: DAY, points: [{ at: END, low: 90, likely: 110, high: 130 }, { at: END + DAY, low: 100, likely: 120, high: 140 }] };
    const twelve = { from: START, stepMs: DAY, low: Array<number>(12).fill(90), likely: Array<number>(12).fill(100), high: Array<number>(12).fill(140) };
    const base = { readings: [reading(1, 90), reading(4, 120)], start: START, end: AHEAD, now: END, box: WIDE, threshold: null, episodes: [], events: [], forecast };
    const l = seriesLane({ ...base, past: twelve });
    expect(l.past!.ranges).toHaveLength(1);
    const xs = coords(l.past!.ranges[0]!).map(([px]) => px);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([0, 100]);
    expect(l.nowX).toBe(100);
    // Its values lie within what is already drawn: the forecast ahead is exactly as it is without it.
    expect(l.forecast).toEqual(seriesLane(base).forecast);
    // A step that is not over at now is cut there, never carried into the hours ahead.
    const running = seriesLane({ ...base, past: { ...twelve, from: START + DAY / 2 } });
    expect(Math.max(...coords(running.past!.likely[0]!).map(([px]) => px))).toBe(100);
  });

  it("starts at the start of the window: a step over before it is left out, one that straddles it is cut there", () => {
    // The first step ends half a day before the window, the second straddles its start.
    const early = { from: START - 1.5 * DAY, stepMs: DAY, low: [10, 90, 90], likely: [20, 100, 100], high: [30, 110, 110] };
    const l = lane({ past: early });
    expect(l.past!.likely).toEqual(["0.0,33.3 5.0,33.3 15.0,33.3"]);
    // The step left out is not on the scale either: 90 to 120, as read, and the staircase has not moved.
    expect(l.segments).toEqual(lane().segments);
    expect(coords(l.past!.ranges[0]!).every(([, py]) => py >= 0 && py <= 50)).toBe(true);
  });
});
