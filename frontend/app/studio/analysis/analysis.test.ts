import { describe, expect, it } from "vitest";

import { SITES_MOST, START, addSite, dropSite, focusOf, hrefOf, profileOf, questionFrom, rankingOf, readQuestion, shiftedOf, statsOf, ticksOf, weekOffered, windowOf } from "./analysis";
import { endLabels, pathsOf } from "./charts";
import { changeSaid, hoursSaid, linesOf, titleOf } from "./AnalysisPlot";
import type { GridAnswer } from "../series-api";

const HOUR = 3_600_000;
const NOW = new Date(2026, 11, 17, 15, 20).getTime();
const RULE = { op: ">" as const, threshold: 100 };
const grid = (n: number, from = new Date(2026, 11, 14, 0).getTime()) => Array.from({ length: n }, (_, i) => new Date(from + i * HOUR).toISOString());
const answer = (series: [string, (number | null)[]][]): GridAnswer =>
  ({ key: "twin:occ", label: "Use", origin: "twin", unit: "percent", step: "hour", agg: "mean", from: grid(1)[0]!, to: "", asOf: null, grid: grid(series[0]?.[1].length ?? 0), howToRead: "", series: series.map(([entity, values]) => ({ entity, label: `Site ${entity}`, values, firstAt: null, points: 0, emptySteps: 0, replayed: 0 })) }) as GridAnswer;

describe("a period", () => {
  it("is made of whole steps that are over, and is held against as long before it, or the same days a week sooner", () => {
    const w = windowOf(START, NOW);
    expect([new Date(w.to).getHours(), (w.to - w.from) / HOUR]).toEqual([15, 168]);
    expect(shiftedOf(w, "before")).toEqual({ from: w.from - 168 * HOUR, to: w.from });
    const day = windowOf({ ...START, period: { days: 1 } }, NOW);
    expect([weekOffered(w), weekOffered(day), (day.from - shiftedOf(day, "week").from) / HOUR]).toEqual([false, true, 168]);
    // By the day, it stops at the last midnight.
    const d = windowOf({ step: "day", period: { days: 30 } }, NOW);
    expect([new Date(d.to).getHours(), new Date(d.to).getDate(), new Date(d.from).getHours()]).toEqual([0, 17, 0]);
  });
});

describe("figures", () => {
  it("leave out what was not read, and say how much was", () => {
    expect(statsOf([80, null, 120, 130], "hour", RULE)).toEqual({ mean: 110, max: 130, min: 80, over: 2, read: 3, of: 4 });
    expect(statsOf([120], "day", RULE).over).toBe(24);
    expect(statsOf([null], "hour", null)).toEqual({ mean: null, max: null, min: null, over: null, read: 0, of: 1 });
  });
  it("by hour of the day, average the same hour of each day", () => {
    const values = Array.from({ length: 48 }, (_, i) => (i === 25 ? null : i < 24 ? 10 : 20));
    const bins = profileOf(grid(48), values, "hour");
    expect([bins.length, bins[0], bins[1]]).toEqual([24, { label: "00", mean: 15, of: 2 }, { label: "01", mean: 10, of: 1 }]);
    expect(profileOf(grid(1), [7], "day")[0]).toEqual({ label: "Mon", mean: 7, of: 1 });
  });
  it("rank the worst first, whichever way is worse, and leave out a site with nothing read", () => {
    const a = answer([["a", [90, 110]], ["b", [100, 140]], ["c", [null, null]]]);
    expect(rankingOf(a, "mean", RULE).map((r) => [r.id, r.value])).toEqual([["b", 120], ["a", 100]]);
    expect(rankingOf(a, "over", RULE).map((r) => [r.id, r.value])).toEqual([["a", 1], ["b", 1]]);
    expect(rankingOf(a, "max", { op: "<", threshold: 95 }).map((r) => [r.id, r.value])).toEqual([["a", 90], ["b", 100]]);
  });
  it("say how a period moved, in points for a share", () => {
    const [now, then] = [answer([["a", [90, 110]]]), answer([["a", [80, 90]]])];
    expect([changeSaid(now, then, "a"), changeSaid(then, now, "a"), changeSaid(now, now, "a"), changeSaid(now, null, "a")]).toEqual(["+15 points", "−15 points", "as before", null]);
    expect([hoursSaid(18), hoursSaid(76), hoursSaid(96)]).toEqual(["18 h", "3 d 4 h", "4 d"]);
  });
});

describe("the sites on screen", () => {
  it("keep their colour when another leaves, and the free one goes to the next", () => {
    let q = ["a", "b", "c"].reduce(addSite, START);
    q = addSite(dropSite(q, "b"), "d");
    expect(q.sites).toEqual([{ id: "a", slot: 0 }, { id: "c", slot: 2 }, { id: "d", slot: 1 }]);
    expect(linesOf(answer([["c", [1]], ["a", [1]]]), q).map((l) => l.id)).toEqual(["a", "c"]);
    expect([focusOf(q), focusOf({ ...q, focus: "c" }), focusOf({ ...q, focus: "gone" })]).toEqual(["a", "c", "a"]);
    expect(Array.from({ length: 9 }, (_, i) => String(i)).reduce(addSite, START).sites.length).toBe(SITES_MOST);
  });
  it("travel in the address, and an address cut in two opens a new page", () => {
    const q = { ...addSite(START, "u-1"), step: "day" as const, period: { from: "2026-12-01T05:00:00.000Z", to: "2026-12-09T05:00:00.000Z" }, rank: "over" as const };
    const read = questionFrom(new URL(`https://x${hrefOf("twin:occ", q)}`).searchParams);
    expect(read).toEqual({ series: "twin:occ", q });
    expect(questionFrom(new URLSearchParams("q={\"sites")).q).toEqual(START);
    expect(questionFrom(new URLSearchParams("series=twin:occ&site=u-9")).q.sites).toEqual([{ id: "u-9", slot: 0 }]);
    expect(readQuestion({ period: { days: 9000 }, sites: [{ id: "a", slot: 9 }, { id: "b", slot: 1 }, { id: "c", slot: 1 }], step: "week" })).toEqual({ ...START, sites: [{ id: "b", slot: 1 }] });
  });
  it("name the card that keeps them", () => {
    const a = answer([["a", [1]], ["b", [1]], ["c", [1]]]);
    const q = ["a", "b"].reduce(addSite, START);
    expect([titleOf("time", a, q), titleOf("profile", a, addSite(q, "c")), titleOf("ranking", a, q), titleOf("before", a, q)]).toEqual(["Use · Site a, Site b", "Use by hour of the day · 3 sites", "Use: every site, by average", "Use against before · Site a"]);
  });
});

describe("under the axis", () => {
  it("a day is written where it starts, once, and a short stretch by its hours", () => {
    expect(ticksOf(grid(96), "hour", 9).map((t) => [t.i, t.label])).toEqual([[0, "Dec 14"], [24, "Dec 15"], [48, "Dec 16"], [72, "Dec 17"]]);
    expect(ticksOf(grid(96), "hour", 2).map((t) => t.label)).toEqual(["Dec 14", "Dec 16"]);
    expect(ticksOf(grid(24), "hour", 4).map((t) => t.label)).toEqual(["Dec 14", "06:00", "12:00", "18:00"]);
  });
});

describe("the drawing", () => {
  it("leaves a hole where nothing was read, and a dot for a value alone", () => {
    const paths = pathsOf([1, 2, null, 5, null], (i) => i * 10, (v) => 100 - v);
    expect(paths).toEqual([{ d: "M0.0,99.0 L10.0,98.0", alone: null }, { d: "", alone: { x: 30, y: 95 } }]);
  });
  it("keeps the names at the ends apart, and inside the frame", () => {
    expect(Array.from(endLabels([{ id: "a", y: 50 }, { id: "b", y: 52 }, { id: "c", y: 100 }], 10, 100).entries())).toEqual([["a", 50], ["b", 65], ["c", 100]]);
    expect(Array.from(endLabels([{ id: "a", y: 98 }, { id: "b", y: 99 }], 10, 100).values())).toEqual([85, 100]);
  });
});
