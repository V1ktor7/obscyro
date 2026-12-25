import { describe, expect, it } from "vitest";

import type { StruckUnitRead } from "../events-api";
import { addEvent, amountAt, eventsAt, sizeAt, sizeEvent, spare, spreadTo, toggleAt, type Hits } from "./events-ahead";
import { groupsWithin, hitTags, midnights, pressed, reaches, several, struckRows, struckSaid, unitsAsked, unitsHit, type Reachable } from "./events-several";

/** One event at several sites: who it hits and how hard, and the order its sites are read in. */

const HOUR = 3_600_000;
const NOW = Date.parse("2026-12-17T15:00:00.000Z");
const STORM = { type: "t1", name: "Storm", amount: 15, lasts: 3 * HOUR, unit: "a" };
const SITES: Reachable[] = ["a", "b", "c"].map((u) => ({ siteId: `site-${u}`, unitId: u, name: `Site ${u.toUpperCase()}` }));
const storm = (units: string[] = ["a", "b", "c"]) => spreadTo(addEvent<Hits>({}, STORM, NOW + HOUR, NOW), "e1", units);
const minutes = (h: number) => (NOW + h * HOUR) / 60_000;

describe("where an event hits", () => {
  it("is the site it is dropped on, then whatever sites it is spread to", () => {
    let w = addEvent<Hits>({}, STORM, NOW, NOW);
    expect([unitsHit(w), several(unitsAsked(w), "a"), several(unitsAsked(w), "b")]).toEqual([["a"], false, true]);
    w = spreadTo(w, "e1", ["b", "c"]);
    expect([unitsHit(w), eventsAt(w, "a"), several(unitsAsked(w), "b")]).toEqual([["b", "c"], [], true]);
    w = toggleAt(toggleAt(w, "e1", "a"), "e1", "b");
    expect(unitsHit(w)).toEqual(["a", "c"]);
    expect([reaches(w.events![0]!, ["c", "a"]), reaches(w.events![0]!, ["a"]), reaches(w.events![0]!, [])]).toEqual([true, false, false]);
  });
  it("hits as hard everywhere, but where a site was given its own number", () => {
    let w = sizeAt(storm(), "e1", "b", 25);
    expect(unitsAsked(w)).toEqual([
      { unit: "a", events: `t1:15@${minutes(1)}~${minutes(4)}` },
      { unit: "b", events: `t1:25@${minutes(1)}~${minutes(4)}` },
      { unit: "c", events: `t1:15@${minutes(1)}~${minutes(4)}` },
    ]);
    // Its own number is kept when the event reaches further, and gone when the number of the event is said again.
    w = spreadTo(w, "e1", ["a", "b"]);
    expect(amountAt(w.events![0]!, "b")).toBe(25);
    expect(sizeAt(w, "e1", "b", 15).events![0]!.at).toEqual({ a: null, b: null });
    expect(sizeEvent(w, "e1", 40).events![0]!.at).toEqual({ a: null, b: null });
    expect(unitsAsked(sizeEvent(w, "e1", null))).toEqual([]);
  });
  it("leaves the unit a counted plan is opened at, and is gone when it hit nothing else", () => {
    expect(unitsHit(spare(storm(), "a"))).toEqual(["b", "c"]);
    expect(spare(storm(["a"]), "a").events).toEqual([]);
  });
  it("is spread to the groups of sites it can be counted at", () => {
    const groups = [{ by: "region", groups: [{ name: "North", units: ["a", "x"] }, { name: "South", units: ["b", "c"] }, { name: "Far", units: ["y"] }] }, { by: "floor", groups: [{ name: "1", units: ["x"] }, { name: "2", units: ["a"] }] }];
    expect(groupsWithin(groups, SITES)).toEqual([{ by: "region", groups: [{ name: "North", units: ["a"] }, { name: "South", units: ["b", "c"] }] }]);
  });
  it("is pressed harder or less by round numbers", () => {
    expect([pressed(15, 5), pressed(15, -5), pressed(12, 5), pressed(12, -5), pressed(5, -5), pressed(2.5, 1)]).toEqual([20, 10, 15, 10, 0, 3]);
  });
});

describe("the sites it hits", () => {
  /** Six hours at one level, the event over the second to the fourth. */
  const read = (unit: string, level: number, after: number, high: number | null): StruckUnitRead => ({
    unit,
    name: unit,
    origin: new Date(NOW).toISOString(),
    step: "hour",
    before: Array(6).fill(level),
    after: [level, after, after + 1, after, level, level],
    usual: high === null ? null : { low: Array(6).fill(high - 40), high: Array(6).fill(high) },
    problem: null,
  });
  const UNITS = [read("c", 135, 154, 160), read("a", 118, 135, 125), read("b", 74, 84, 80)];

  it("are held against themselves: the highest is not the first", () => {
    const rows = struckRows(UNITS, storm(), SITES, { op: ">", threshold: 100 });
    // 136 where 125 is the most seen; 85 where it is 80; and 155, higher than both, where 160 is usual.
    expect(rows.map((r) => [r.name, r.state, r.peak?.before, r.peak?.after])).toEqual([["Site A", "out", 118, 136], ["Site B", "out", 74, 85], ["Site C", "usual", 135, 155]]);
    expect(rows[0]!.peak!.at).toBe(NOW + 2 * HOUR);
    expect(rows[0]!.steps.map((s) => s.out)).toEqual([false, true, true, true, false, false]);
    expect(struckSaid(rows)).toEqual({ head: "2 of 3 sites become unusual", rest: [] });
  });
  it("that were unusual without it are not put on its account", () => {
    const rows = struckRows([read("a", 130, 140, 125), read("b", 74, 84, null), { ...read("c", 0, 0, 1), origin: null, problem: "Nothing is forecast there." }], storm(), SITES, null);
    expect(rows.map((r) => r.state)).toEqual(["already", "unknown", "unknown"]);
    expect(rows[2]!.problem).toBe("Nothing is forecast there.");
    expect(struckSaid(rows)).toEqual({ head: "0 of 2 sites become unusual", rest: ["1 already was", "1 with too little past", "1 not counted"] });
  });
  it("are read the other way where low is what worries", () => {
    const low = { ...read("a", 40, 30, 80), usual: { low: Array(6).fill(35), high: Array(6).fill(80) } };
    const [row] = struckRows([low], storm(["a"]), SITES, { op: "<", threshold: 20 });
    expect([row!.state, row!.peak!.after]).toEqual(["out", 30]);
  });
  it("are ringed on the map, and written there while there is room", () => {
    const rows = struckRows(UNITS, storm(), SITES, { op: ">", threshold: 100 });
    const tags = hitTags(storm(), rows, SITES, (v) => `${v}%`);
    expect([tags.get("site-a"), tags.get("site-c")]).toEqual([{ text: "136%", room: false, ring: "out" }, { text: "155%", room: false, ring: "hit" }]);
    // Spread to many, only what leaves the usual is written; all are ringed, counted or not.
    const many = Array.from({ length: 20 }, (_, i) => ({ siteId: `s${i}`, unitId: `u${i}`, name: `S${i}` }));
    const wide = hitTags(storm(["a", "c", ...many.map((m) => m.unitId)]), rows, [...SITES, ...many], (v) => `${v}%`);
    expect([wide.size, wide.get("site-a")!.text, wide.get("site-c")!.text, wide.get("s4")]).toEqual([22, "136%", "", { text: "", room: false, ring: "hit" }]);
  });
  it("stand on an axis marked at each midnight", () => {
    const from = new Date(2026, 11, 17, 15).getTime();
    expect(midnights(from, from + 48 * HOUR).map((t) => new Date(t).getDate())).toEqual([18, 19]);
  });
});
