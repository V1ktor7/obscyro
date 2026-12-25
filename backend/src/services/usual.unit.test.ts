import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  bandsOf,
  calmMessage,
  checkUsualRule,
  habitOf,
  hourly,
  isCalm,
  judge,
  limitsAt,
  mostConfidence,
  refreshed,
  standingsOf,
  stepOf,
  trialOf,
  walk,
  type Judged,
  type PointOfUnit,
  type UsualRule,
} from "./usual.js";

/**
 * A rule that asks "is this unusual here?" stands on arithmetic nobody will
 * redo by hand at three in the morning. These tests redo it.
 */

const HOUR = 3_600_000;
const DAY = 24;
const T0 = Date.UTC(2026, 9, 1);

/** Thirty days at one level, moving a little from day to day so that there is a spread. */
const steady = (level: number, days = 30): (number | null)[] => Array.from({ length: days * DAY }, (_, i) => level + ((Math.floor(i / DAY) % 3) - 1) * 10);

const OVER: UsualRule & { op: ">"; threshold: number } = { confidence: 99, side: "both", readings: 2, op: ">", threshold: 100 };
const LIMITS = { low: -3, high: 3 };
const at = (z: number, value = 150): Judged => ({ value, mean: 100, spread: 10, z });

describe("a reading held against its own site", () => {
  it("counts the mean, the spread and the distance the way a course does", () => {
    // The seven values of the example given on paper, at the same hour, one a day.
    const values: (number | null)[] = Array.from({ length: 29 * DAY }, () => null);
    const past = [206.5, 212.9, 203.2, 203.2, 219.4, 187.1, 148.4];
    const now = 28 * DAY;
    // Three times each, one per hour around, so that there are enough of them.
    past.forEach((v, k) => [-1, 0, 1].forEach((d) => (values[now - (k + 1) * DAY + d] = v)));
    values[now] = 103.2;
    const j = judge(values, now, 3)!;
    assert.ok(Math.abs(j.mean - 197.24) < 0.01);
    // The spread of 21 values, divided by 20.
    assert.ok(Math.abs(j.spread - 22.5) < 0.1);
    assert.ok(Math.abs(j.z - (103.2 - j.mean) / j.spread) < 1e-9);
    assert.ok(j.z < -4);
  });

  it("never holds a reading against itself or the hours just before it", () => {
    const values = steady(100);
    const i = values.length - 1;
    const before = judge(values, i, 1)!;
    // Twelve hours of overflow leave the habit where it was.
    for (let k = 1; k <= 12; k++) values[i - k] = 400;
    assert.equal(judge(values, i, 1)!.mean, before.mean);
  });

  it("says nothing when too little came before, when the hour was not read, or when the site never moved", () => {
    assert.equal(judge(steady(100, 5), 5 * DAY - 1, 1), null);
    const values = steady(100);
    values[values.length - 1] = null;
    assert.equal(judge(values, values.length - 1, 1), null);
    assert.equal(stepOf(Array.from({ length: 900 }, () => 100)), null);
  });

  it("never lets a spread go under one step of the site, so one patient is not an alarm", () => {
    const flat: (number | null)[] = Array.from({ length: 30 * DAY }, () => 60);
    flat[flat.length - 1] = 80;
    assert.equal(judge(flat, flat.length - 1, 20)!.z, 1);
    // A site of five stretchers moves by twenty points at a time.
    assert.equal(stepOf([60, 80, 80, 60, 100, null, 80]), 20);
  });
});

describe("the limits, read from the readings themselves", () => {
  const sorted = Array.from({ length: 10_001 }, (_, i) => (i - 5000) / 1000);

  it("cuts what is left out in two, half on each side", () => {
    const l = limitsAt(sorted, 99)!;
    assert.equal(l.low, -4.95);
    assert.equal(l.high, 4.95);
    const wide = limitsAt(sorted, 90)!;
    assert.equal(wide.low, -4.5);
    assert.ok(limitsAt(sorted, 99.5)!.high > l.high);
  });

  it("goes no higher than the readings allow, and never to 100", () => {
    assert.equal(mostConfidence(47_683), 99.9);
    assert.equal(mostConfidence(100_000_000), 99.9);
    assert.equal(mostConfidence(2_000), 98);
    // Too few to place even the widest limits.
    assert.equal(mostConfidence(300), null);
    assert.equal(limitsAt(sorted.slice(0, 300), 90), null);
    // Asked for more than there is, it takes the most there is.
    assert.deepEqual(limitsAt(sorted, 99.9), limitsAt(sorted, mostConfidence(sorted.length)!));
  });
});

describe("an alert opens on several readings, and closes near the habit", () => {
  it("waits for the readings in a row the rule asks for", () => {
    assert.equal(walk([at(4)], OVER, LIMITS).standing, null);
    assert.equal(walk([at(4), at(0), at(4)], OVER, LIMITS).standing, null);
    assert.equal(walk([at(4), at(4)], OVER, LIMITS).standing?.side, "high");
    // An hour with no reading is not a reading: it neither counts nor starts again.
    assert.equal(walk([at(4), null, at(4)], OVER, LIMITS).standing?.side, "high");
  });

  it("stands between the limit and the habit, so that it does not flicker", () => {
    const w = walk([at(4), at(4), at(2), at(2), at(4)], OVER, LIMITS);
    assert.equal(w.standing?.side, "high");
    assert.equal(w.opened.high, 1);
    assert.equal(walk([at(4), at(4), at(0.5), at(2), at(0.5)], OVER, LIMITS).standing?.side, "high");
    assert.equal(walk([at(4), at(4), at(0.5), at(0.5)], OVER, LIMITS).standing, null);
  });

  it("counts a high only past the rule's own number", () => {
    // Unusual at a site that lives at 20 %, and no overflow.
    assert.equal(walk([at(5, 60), at(5, 60)], OVER, LIMITS).standing, null);
    // Back under it, the overflow is over, however unusual the level still is.
    assert.equal(walk([at(5), at(5), at(4, 95), at(4, 95)], OVER, LIMITS).standing, null);
    // The other side is not held to it.
    assert.equal(walk([at(-5, 60), at(-5, 60)], OVER, LIMITS).standing?.side, "low");
  });

  it("watches the side it is told to", () => {
    const down = [at(-4, 40), at(-4, 40)];
    assert.equal(walk(down, { ...OVER, side: "high" }, LIMITS).standing, null);
    assert.equal(walk(down, { ...OVER, side: "low" }, LIMITS).standing?.side, "low");
  });

  it("calls calm the side the rule does not worry about", () => {
    assert.equal(isCalm(">", "low"), true);
    assert.equal(isCalm(">", "high"), false);
    // A stock that runs out: there, low is what worries.
    assert.equal(isCalm("<", "low"), false);
    assert.equal(calmMessage("LAKESHORE", 103.2258, 206.62, "low", " %"), "LAKESHORE — 103 %, lower than usual (207 %)");
  });
});

const point = (unit: string, hour: number, value: number | null, dated = true): PointOfUnit => ({ unit, at: new Date(T0 + hour * HOUR + 600_000), value, seenAt: new Date(T0 + hour * HOUR + 700_000), dated });

describe("the readings, hour by hour", () => {
  it("leaves empty an hour the source did not speak in", () => {
    const v = hourly([point("a", 0, 10), point("a", 1, 20), point("a", 3, 20)], T0, T0 + 4 * HOUR).get("a")!;
    // Hour 2 was not read; hour 4 is running and has no reading yet.
    assert.deepEqual(v, [10, 20, null, 20, null]);
  });

  it("does not count the figures a silent source publishes again", () => {
    // Twelve units that move every hour, then the same file for eight hours.
    const units = Array.from({ length: 12 }, (_, u) => `u${String(u).padStart(2, "0")}`);
    const points = units.flatMap((u) => Array.from({ length: 24 }, (_, h) => point(u, h, h < 12 ? h : h < 20 ? 11 : h)));
    const v = hourly(points, T0, T0 + 24 * HOUR).get("u00")!;
    assert.deepEqual(v.slice(9, 13), [9, 10, 11, null]);
    assert.deepEqual(v.slice(13, 19), [null, null, null, null, null, null]);
    assert.equal(v[21], 21);
  });

  it("holds the value of a source that gives no time: it is written down only when it changes", () => {
    const v = hourly([point("a", 0, 10, false), point("a", 3, 20, false)], T0, T0 + 5 * HOUR).get("a")!;
    assert.deepEqual(v, [10, 10, 10, 20, 20, null]);
  });
});

/** A network of sites at their own level, one of which overflows in its last three hours. */
function network(): { values: Map<string, (number | null)[]>; from: number; now: number } {
  const days = 56;
  const values = new Map<string, (number | null)[]>();
  // A noise that is always the same, so that a test never depends on luck.
  let seed = 7;
  const noise = () => ((seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647 - 0.5) * 40;
  for (let u = 0; u < 20; u++) values.set(`u${u}`, Array.from({ length: days * DAY }, () => 60 + u * 10 + noise()));
  const hot = values.get("u2")!;
  for (let k = 1; k <= 3; k++) hot[hot.length - k] = 300;
  const cold = values.get("u15")!;
  for (let k = 1; k <= 3; k++) cold[cold.length - k] = 40;
  return { values, from: T0, now: T0 + days * DAY * HOUR - 1 };
}

describe("a rule on the habit, over a whole network", () => {
  const { values, from, now } = network();
  const habit = habitOf(values, from, now, " %");
  const rule = { ...OVER, confidence: 99.5 };

  it("finds the site that overflows and the one that emptied, and leaves the full one alone", () => {
    const s = standingsOf(habit, rule);
    const hot = s.get("u2")!;
    assert.ok(hot.state === "out" && hot.side === "high" && !hot.calm && Math.abs(hot.usual - 80) < 5 && hot.z > 5);
    const cold = s.get("u15")!;
    assert.ok(cold.state === "out" && cold.side === "low" && cold.calm);
    // Always near 250 %: past a fixed 100 every hour of its life, and as usual.
    assert.equal(s.get("u19")!.state, "usual");
  });

  it("tries a rule with the walk that raises its alerts, and shows what a fixed number would have done", () => {
    const usual = trialOf(habit, { op: ">", threshold: 100, usual: rule });
    const fixed = trialOf(habit, { op: ">", threshold: 100, usual: null });
    assert.equal(usual.enough, true);
    assert.equal(usual.days, 28);
    const standing = [...standingsOf(habit, rule).values()];
    assert.equal(usual.openNow.high, standing.filter((x) => x.state === "out" && x.side === "high").length);
    assert.equal(usual.openNow.low, standing.filter((x) => x.state === "out" && x.side === "low").length);
    assert.ok(fixed.newPerDay > 10 * usual.newPerDay);
    assert.ok(fixed.openAtOnce > 10 && usual.openAtOnce < 2);
    assert.equal(fixed.usual, null);
    assert.equal(usual.usual!.spread.reduce((a, b) => a + b, 0) <= habit.sorted.length, true);
  });

  it("raises fewer alerts the higher the confidence", () => {
    const per = [90, 95, 99].map((confidence) => trialOf(habit, { op: ">", threshold: 100, usual: { ...rule, confidence } }).newPerDay);
    assert.ok(per[0]! > per[1]! && per[1]! > per[2]!);
  });

  it("says it does not know when too little was kept", () => {
    const young = habitOf(new Map([["a", steady(100, 6)]]), from, now);
    assert.deepEqual(standingsOf(young, rule).get("a"), { state: "unknown" });
    assert.equal(trialOf(young, { op: ">", threshold: 100, usual: rule }).enough, false);
    // A fixed number asks nothing of the past.
    assert.equal(trialOf(young, { op: ">", threshold: 100, usual: null }).enough, true);
  });

  it("takes in the last hours without moving the limits of the day", () => {
    const later = now + 2 * HOUR;
    const tailFrom = from + (56 * DAY - 10) * HOUR;
    const tail = new Map([["u5", Array.from({ length: 12 }, (_, i) => (i < 10 ? values.get("u5")!.at(-10 + i)! : 400))]]);
    const next = refreshed(habit, tail, tailFrom, later);
    assert.equal(next.sorted, habit.sorted);
    assert.equal(next.values.get("u5")!.length, 56 * DAY + 2);
    assert.equal(standingsOf(next, rule).get("u5")!.state, "out");
    // A unit that was not read again keeps what was known of it, but for those last hours.
    assert.equal(next.values.get("u19")![0], values.get("u19")![0]);
    assert.equal(next.values.get("u19")!.at(-1), null);
  });
});

describe("what a rule on the habit cannot do", () => {
  const usual: UsualRule = { confidence: 99, side: "both", readings: 2 };
  it("is refused on a formula, or ahead", () => {
    assert.throws(() => checkUsualRule({ metric: "fn:score", asMeasured: true, aheadHours: null, usual }));
    assert.throws(() => checkUsualRule({ metric: "occupancy", asMeasured: true, aheadHours: 6, usual }));
    assert.doesNotThrow(() => checkUsualRule({ metric: "occupancy", asMeasured: true, aheadHours: null, usual }));
    assert.doesNotThrow(() => checkUsualRule({ metric: "fn:score", asMeasured: false, aheadHours: 6, usual: null }));
  });

  it("puts a distance off the chart in no band", () => {
    assert.equal(bandsOf([-9, -5, 0, 4.99, 5, 12]).reduce((a, b) => a + b, 0), 3);
  });
});
