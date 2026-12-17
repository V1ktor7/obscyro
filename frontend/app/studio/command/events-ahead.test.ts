import { describe, expect, it } from "vitest";

import { addEvent, changeSaid, counted, dropEvent, eventFigures, eventsText, measuredOver, momentOfText, moveEvent, rowsOf, sizeEvent, spanOf, spanSaid, lastsSaid, EVENTS_MOST } from "./events-ahead";
import { addScenario, compareRows, discardScenario, startWhatIf, toggleAction } from "./forecast-scenario";
import type { ForecastOptions } from "../forecast-models-api";

const HOUR = 3_600_000;
const NOW = Date.parse("2026-12-17T15:00:00.000Z");
const CLOSURE = { type: "t1", name: "Closure", amount: 10, lasts: null };

describe("an event that is tried", () => {
  it("starts at the quarter hour it is dropped at, never before now, for as long as the one it is copied from", () => {
    const w = addEvent(startWhatIf(), { ...CLOSURE, lasts: 5 * HOUR, like: "Works" }, NOW + 2 * HOUR + 4 * 60_000, NOW);
    expect(w.events).toEqual([{ id: "e1", type: "t1", name: "Closure", amount: 10, from: NOW + 2 * HOUR, until: NOW + 7 * HOUR, like: "Works" }]);
    expect(addEvent(startWhatIf(), CLOSURE, NOW - HOUR, NOW).events![0]).toMatchObject({ from: NOW, until: null });
  });
  it("hits every scenario alike, and outlives the scenario it was set beside", () => {
    let w = addEvent(toggleAction(startWhatIf(), "open"), CLOSURE, NOW, NOW);
    w = addScenario(w);
    expect([w.drafts.length, w.events!.length]).toEqual([2, 1]);
    w = discardScenario(discardScenario(w, "s2"), "s1");
    expect([w.drafts, w.events!.length]).toEqual([[{ id: "s1", actions: [] }], 1]);
  });
  it("is asked of the server once its amount is said, in whole minutes", () => {
    let w = addEvent(startWhatIf(), { ...CLOSURE, amount: null }, NOW, NOW);
    expect([eventsText(w), counted(w).length]).toEqual(["", 0]);
    w = moveEvent(sizeEvent(w, "e1", 2.5), "e1", { from: NOW + HOUR, until: NOW + 3 * HOUR });
    expect(eventsText(w)).toBe(`t1:2.5@${(NOW + HOUR) / 60_000}~${(NOW + 3 * HOUR) / 60_000}`);
    expect(eventsText(sizeEvent(w, "e1", 0))).toBe("");
    expect(dropEvent(w, "e1").events).toEqual([]);
  });
  it("stops at as many as the server counts", () => {
    let w = startWhatIf();
    for (let i = 0; i < EVENTS_MOST + 2; i += 1) w = addEvent(w, CLOSURE, NOW, NOW);
    expect(w.events!.length).toBe(EVENTS_MOST);
  });
});

describe("an event written down", () => {
  it("is read on the clock of whoever looks: a day with no clock runs from its midnight to the next", () => {
    expect(momentOfText("2026-12-20")).toBe(new Date(2026, 11, 20).getTime());
    expect(spanOf({ start: "2026-12-20", end: "2026-12-20" })).toEqual({ from: new Date(2026, 11, 20).getTime(), until: new Date(2026, 11, 21).getTime() });
    expect(spanOf({ start: "2026-12-17T15:00:00Z", end: null })).toEqual({ from: NOW, until: null });
    // Dates that say nothing are not made up.
    expect([spanOf({ start: "soon", end: null }), spanOf({ start: "2026-12-17T15:00:00Z", end: "2026-12-16" })!.until]).toEqual([null, null]);
  });
  it("is said in words", () => {
    const t = { changes: { measure: "places", label: "Places", way: "takes" as const, in: "units" as const } };
    expect([changeSaid(t, 10), changeSaid(t, null), changeSaid({ changes: { ...t.changes, way: "adds", in: "percent" } }, 20), changeSaid({ changes: null }, 3)]).toEqual(["10 fewer “Places”", "fewer “Places”", "20% more “Places”", null]);
    expect(spanSaid({ from: NOW, until: NOW + 2 * HOUR }, NOW, "America/Toronto")).toBe("10:00 to 12:00");
    expect([spanSaid({ from: NOW - HOUR, until: null }, NOW, "America/Toronto"), spanSaid({ from: NOW + HOUR, until: null }, NOW, "America/Toronto")]).toEqual(["since 09:00", "from 11:00"]);
    expect([lastsSaid({ from: 0, until: 18 * HOUR }), lastsSaid({ from: 0, until: 72 * HOUR }), lastsSaid({ from: 0, until: null })]).toEqual(["18 h", "3 d", null]);
  });
  it("is set beside what was measured as long just before, when the readings reach that far", () => {
    const r = (h: number, value: number | null) => ({ observedAt: null, recordedAt: new Date(NOW + h * HOUR).toISOString(), value });
    const readings = [r(-30, 80), r(-10, 100), r(-9, 140), r(-6, 110)];
    // Ten hours ago, for six: one hour at 100, three at 140, two at 110.
    expect(measuredOver(readings, NOW - 10 * HOUR, NOW - 4 * HOUR)).toEqual({ mean: 740 / 6, worst: 140 });
    expect(eventFigures({ readings, place: { from: NOW - 10 * HOUR, until: NOW - 4 * HOUR }, now: NOW, unit: "percent", rule: { op: ">=", threshold: 120 } as never })).toBe("123% on average, 140% at the highest, past the threshold. As long just before: 80% on average.");
    expect(eventFigures({ readings: readings.slice(1), place: { from: NOW - 10 * HOUR, until: null }, now: NOW, unit: "percent" })).toBe("118% on average so far, 140% at the highest.");
    expect(eventFigures({ readings, place: { from: NOW + HOUR, until: null }, now: NOW, unit: "percent" })).toBeNull();
  });
  it("shares a row with the others it does not meet", () => {
    const rows = rowsOf([{ from: 0, until: 5 }, { from: 3, until: 8 }, { from: 5, until: null }], 20).map((x) => [x.event.from, x.row]);
    expect(rows).toEqual([[0, 0], [3, 1], [5, 0]]);
  });
});

it("scenarios are compared on what the event leaves, with the forecast it hit beside it", () => {
  const counted = { before: { value: 150, low: 140, high: 160, follows: [] }, options: [], together: null, problem: null, scenarios: [{ of: [], left: [], after: null, follows: [], assumed: [], steps: [], problem: null }] } as unknown as ForecastOptions;
  expect(compareRows(startWhatIf(), counted, "percent", false, 120).map((r) => [r.label, r.value, r.hit ?? false])).toEqual([
    ["The forecast, without it", "120%", false],
    ["With the event, nothing done", "150%", true],
    ["A · no action yet", "150%", false],
  ]);
});
