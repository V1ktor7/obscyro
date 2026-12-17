import assert from "node:assert/strict";
import { test } from "node:test";

import { shiftsOf, stockOf, worstShift, type NeedHour } from "./supply-count.js";

/**
 * What will be missing: what is needed hour by hour, held against what there
 * is. The figures are small enough to be checked by hand.
 */

const HOUR = 3_600_000;
// Thursday 17 December 2026, 14:00 in Montréal: the day shift is under way.
const NOW = Date.UTC(2026, 11, 17, 19);
const flat = (n: number, value: number, from = NOW, spread = 2): NeedHour[] => Array.from({ length: n }, (_, i) => ({ at: from + i * HOUR, need: { value, low: value - spread, high: value + spread } }));
const ZONE = "America/Toronto";
const LEVEL = { night: 8, day: 12, evening: 10 };

test("a shift needs the most its hours need, in whole people, on the clock of the place", () => {
  const hours = flat(20, 10).map((h, i) => (i === 4 ? { ...h, need: { value: 12.2, low: 9, high: 15.5 } } : h));
  const s = shiftsOf(hours, LEVEL, ZONE);
  // 14:00 to 16:00 is what is left of the day, then the evening, the night, and two hours of the next day.
  assert.deepEqual(
    s.map((x) => [x.shift, (Date.parse(x.to) - Date.parse(x.from)) / HOUR]),
    [["day", 2], ["evening", 8], ["night", 8], ["day", 2]],
  );
  assert.deepEqual(s[1]!.need, { value: 13, low: 9, high: 16 });
  assert.deepEqual([s[1]!.have, s[1]!.short], [10, { value: 3, low: 0, high: 6 }]);
  assert.deepEqual(s[0]!.short, { value: 0, low: 0, high: 0 });
  assert.equal(worstShift(s), s[1]);
});

test("a shift nobody gave a figure for is not said to be short, nor to be covered", () => {
  const s = shiftsOf(flat(20, 10), { ...LEVEL, evening: null }, ZONE);
  assert.deepEqual([s[1]!.have, s[1]!.short], [null, null]);
  // The night has 8 for the 10 it needs.
  assert.equal(worstShift(s)!.shift, "night");
  assert.ok(shiftsOf(flat(20, 10), null, ZONE).every((x) => x.short === null));
  assert.equal(worstShift(shiftsOf(flat(20, 10), null, ZONE)), null);
});

test("a shift with no hour that could be computed is left out, and an hour missing is not a zero", () => {
  const hours = flat(12, 10).map((h, i) => (i < 2 || i === 3 ? { ...h, need: null } : h));
  const s = shiftsOf(hours, LEVEL, ZONE);
  assert.deepEqual(s.map((x) => [x.shift, x.need.value]), [["evening", 10], ["night", 10]]);
});

const stock = (over: Partial<Parameters<typeof stockOf>[0]> = {}) => stockOf({ hours: flat(72, 80, NOW, 40), counted: 500, countedAt: NOW, perHours: 8, deliveryHours: 24, now: NOW, ...over });

test("a stock runs out at the hour it reaches zero, sooner at the high end of the forecast", () => {
  // 80 a shift is 10 an hour: 500 last 50 hours; at 120 a shift, 34 hours; at 40, past the forecast.
  const s = stock();
  assert.equal(s.runsOut!.at, new Date(NOW + 50 * HOUR).toISOString());
  assert.equal(s.runsOut!.earliest, new Date(NOW + 34 * HOUR).toISOString());
  assert.equal(s.runsOut!.latest, null);
  assert.deepEqual(s.orderBy, { at: new Date(NOW + 26 * HOUR).toISOString(), on: "forecast" });
  assert.deepEqual([s.uses.value, s.uses.low, s.uses.high], [720, 360, 1080]);
  assert.deepEqual(s.points[49], { at: new Date(NOW + 50 * HOUR).toISOString(), left: 0, low: 0, high: 250 });
  assert.equal(s.points.length, 72);
});

test("past the forecast only a pace is given, and an order rests on it under that name", () => {
  const s = stock({ counted: 2400 });
  assert.equal(s.runsOut, null);
  assert.equal(s.paceDays, 10);
  assert.deepEqual(s.orderBy, { at: new Date(NOW + 9 * 24 * HOUR).toISOString(), on: "pace" });
  assert.equal(stock({ deliveryHours: null }).orderBy, null);
});

test("what was used since the count is taken off, and an hour with no reading is said", () => {
  const since = flat(10, 80, NOW - 10 * HOUR, 0).map((h, i) => (i === 3 ? { ...h, need: null } : h));
  const s = stock({ hours: [...since, ...flat(72, 80, NOW, 40)], countedAt: NOW - 10 * HOUR });
  assert.deepEqual([s.usedSince, s.left, s.gaps], [90, 410, 1]);
  assert.equal(s.runsOut!.at, new Date(NOW + 41 * HOUR).toISOString());
});

test("people called in go to the one shift furthest short that starts once they are ready", () => {
  // 10 needed everywhere; evening has 7, night 6, the next day 12.
  const level = { night: 6, day: 12, evening: 7 };
  const call = (over: object = {}) => shiftsOf(flat(26, 10), level, ZONE, [{ by: 3, readyAt: NOW, every: false, ...over }]).map((s) => [s.shift, s.added, s.short!.value]);
  assert.deepEqual(call(), [["day", 0, 0], ["evening", 0, 3], ["night", 3, 1], ["day", 0, 0]]);
  // Ready after the night began: the evening and the night are no longer theirs to cover, and the day is short only if the forecast runs high.
  assert.deepEqual(call({ readyAt: NOW + 11 * HOUR }).map((s) => s[1]), [0, 0, 0, 0]);
  assert.deepEqual(shiftsOf(flat(26, 10, NOW, 4), level, ZONE, [{ by: 3, readyAt: NOW + 11 * HOUR, every: false }]).map((s) => s.added), [0, 0, 0, 3]);
  // A second call goes to what is then the furthest short.
  assert.deepEqual(shiftsOf(flat(26, 10), level, ZONE, [{ by: 3, readyAt: NOW, every: false }, { by: 3, readyAt: NOW, every: false }]).map((s) => s.added), [0, 3, 3, 0]);
  assert.deepEqual(call({ every: true }).map((s) => s[1]), [0, 3, 3, 3]);
  // Nobody said what there is: nothing can be added to it.
  assert.ok(shiftsOf(flat(26, 10), null, ZONE, [{ by: 3, readyAt: NOW, every: true }]).every((s) => s.added === 0 && s.short === null));
});

test("a delivery counts from the hour it arrives, and what was missing before it is not owed to it", () => {
  // 10 an hour, 300 counted: out after 30 h. 400 arrive after 40 h.
  const s = stock({ counted: 300, adds: [{ by: 400, at: NOW + 40 * HOUR }] });
  assert.deepEqual([s.brought, s.runsOut!.at, s.runsOut!.backAt], [400, new Date(NOW + 30 * HOUR).toISOString(), new Date(NOW + 40 * HOUR).toISOString()]);
  assert.equal(s.points[40]!.left, 390);
  // In time, the stock never reaches zero within the forecast.
  const early = stock({ counted: 300, hours: flat(60, 80, NOW, 0), adds: [{ by: 400, at: NOW + 20 * HOUR }] });
  assert.deepEqual([early.runsOut, early.points[59]!.left, early.paceDays], [null, 100, 2.9]);
  // One that arrives after the forecast ends brings nothing to these hours.
  assert.equal(stock({ adds: [{ by: 400, at: NOW + 80 * HOUR }] }).brought, 0);
});

test("a stock already used up is out now, and one nothing uses does not run out", () => {
  const gone = stock({ hours: [...flat(60, 80, NOW - 60 * HOUR, 0), ...flat(72, 80, NOW, 40)], countedAt: NOW - 60 * HOUR });
  assert.deepEqual([gone.left, gone.runsOut!.at], [0, new Date(NOW).toISOString()]);
  const still = stock({ hours: flat(72, 0, NOW, 0) });
  assert.deepEqual([still.runsOut, still.paceDays, still.orderBy], [null, null, null]);
});

test("an action keeps people busy on every shift it touches, and they are missed there", () => {
  const level = { night: 10, day: 10, evening: 10 };
  const busy = (from: number, until: number | null, by = 2) => shiftsOf(flat(26, 10), level, ZONE, [], [{ by, from, until }]).map((s) => [s.shift, s.busy ?? 0, s.short!.value]);
  // From 17:00 to midnight: the evening alone.
  assert.deepEqual(busy(NOW + 3 * HOUR, NOW + 10 * HOUR), [["day", 0, 0], ["evening", 2, 2], ["night", 0, 0], ["day", 0, 0]]);
  // With no end, from the evening to the last shift forecast.
  assert.deepEqual(busy(NOW + 3 * HOUR, null).map((s) => s[2]), [0, 2, 2, 2]);
  // Two actions at once add up, and people called in fill what they leave short.
  const both = shiftsOf(flat(26, 10), level, ZONE, [{ by: 3, readyAt: NOW, every: false }], [{ by: 2, from: NOW + 3 * HOUR, until: NOW + 10 * HOUR }, { by: 1, from: NOW + 3 * HOUR, until: NOW + 10 * HOUR }]);
  assert.deepEqual([both[1]!.busy, both[1]!.added, both[1]!.short!.value], [3, 3, 0]);
  // Where nobody said how many are planned, being busy is not being short.
  assert.deepEqual(shiftsOf(flat(26, 10), null, ZONE, [], [{ by: 2, from: NOW, until: null }]).map((s) => s.short), [null, null, null, null]);
});
