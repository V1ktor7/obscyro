import assert from "node:assert/strict";
import { test } from "node:test";

import { ALIKE_LEAST, ALIKE_MOST, effectOf, pooled, quantile, type Effect, type UnitAround } from "./past-effect.js";

/**
 * What a past action did, estimated.
 *
 * The figures here are made, so the answer is known: what matters is that the
 * estimate finds the effect that was put in, leaves out what moved every unit,
 * and does not call a swing of chance an effect.
 */

/** A small generator with a seed: the same figures at every run. */
function dice(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

/** A unit around `level`: a flat forecast, and what was measured strayed from it by `stray` and moved by `by`. */
function unit(id: string, level: number, by: number, roll: () => number, stray = 4): UnitAround {
  const wave = (i: number) => 5 * Math.sin((2 * Math.PI * i) / 24);
  const own = (roll() - 0.5) * 2 * stray;
  return {
    id,
    before: Array.from({ length: 168 }, (_, i) => level + wave(i)),
    likely: Array.from({ length: 24 }, (_, i) => level + wave(i)),
    measured: Array.from({ length: 24 }, (_, i) => level + wave(i) + own + by),
  };
}
const others = (n: number, by: number, roll: () => number) => Array.from({ length: n }, (_, i) => unit(`o${i}`, 90 + (i % 10) * 3, by, roll));
const worked = (r: Effect | { why: string }): Effect => {
  assert.ok(!("why" in r), "why" in r ? r.why : "");
  return r;
};

test("the effect is what the unit moved by, less what moved the units alike", () => {
  const roll = dice(7);
  // Everyone went up by 6 points that day; the unit acted, and its action took 15 off.
  const r = worked(effectOf(unit("here", 104, 6 - 15, () => 0.5), others(40, 6, roll)));
  assert.ok(Math.abs(r.moved - 6) < 1.5, `moved ${r.moved}`);
  assert.ok(Math.abs(r.effect + 15) < 1.5, `effect ${r.effect}`);
  assert.ok(r.low < r.effect && r.effect < r.high);
  assert.equal(r.beyond, true);
  assert.equal(r.alike, ALIKE_MOST);
  assert.equal(r.steps, 24);
  // What is drawn and said adds up: measured less forecast less what moved everyone.
  assert.ok(Math.abs(r.measured - r.forecast - r.moved - r.effect) < 0.01);
});

test("a rise every unit met is not an effect of the action", () => {
  const r = worked(effectOf(unit("here", 104, 12, () => 0.5), others(40, 12, dice(3))));
  assert.ok(Math.abs(r.effect) < 2);
  assert.equal(r.beyond, false);
});

test("over many units that did nothing, about one in five is past the margin, as a margin of eight in ten says", () => {
  const roll = dice(11);
  let beyond = 0;
  for (let i = 0; i < 400; i += 1) if (worked(effectOf(unit("here", 100, 0, roll), others(30, 0, roll))).beyond) beyond += 1;
  assert.ok(beyond > 40 && beyond < 130, `${beyond} of 400`);
});

test("the units held against it are those that looked most like it", () => {
  const roll = dice(5);
  // Twenty units as full as it is were not moved. Twenty others, far less full, went up by 30.
  const near = Array.from({ length: 20 }, (_, i) => unit(`n${i}`, 150, 0, roll));
  const far = Array.from({ length: 20 }, (_, i) => unit(`f${i}`, 60, 30, roll));
  const r = worked(effectOf(unit("here", 150, -10, () => 0.5), [...far, ...near]));
  assert.ok(Math.abs(r.moved) < 2, `moved ${r.moved}`);
  assert.ok(Math.abs(r.effect + 10) < 2);
});

test("with too few units, or too few readings, nothing is estimated and the reason is said", () => {
  const roll = dice(2);
  const few = effectOf(unit("here", 100, -10, roll), others(ALIKE_LEAST - 1, 0, roll));
  assert.ok("why" in few && few.why.includes(`Only ${ALIKE_LEAST - 1} other hospitals`));
  const one = unit("here", 100, -10, roll);
  const holed = { ...one, measured: one.measured.map((v, i) => (i < 11 ? v : null)) };
  assert.ok("why" in effectOf(holed, others(30, 0, roll)));
  const unseen = { ...one, before: one.before.map(() => null) };
  assert.ok("why" in effectOf(unseen, others(30, 0, roll)));
  // A unit alike with too few readings is left out, not counted as still.
  const gaps = others(30, 0, roll).map((o, i) => (i < 25 ? { ...o, measured: o.measured.map(() => null) } : o));
  assert.ok("why" in effectOf(one, gaps));
});

test("several uses are one mean, and its margin narrows as they add up", () => {
  assert.equal(pooled([]), null);
  const one = { value: -10, low: -16, high: -4 };
  assert.deepEqual(pooled([one]), one);
  const four = pooled([one, one, one, one])!;
  assert.equal(four.value, -10);
  assert.equal(four.low, -13);
  assert.equal(four.high, -7);
});

test("a quantile stands between the sorted values", () => {
  assert.equal(quantile([3, 1, 2], 0.5), 2);
  assert.equal(quantile([1, 2], 0.5), 1.5);
  assert.equal(quantile([0, 10], 0.9), 9);
  assert.equal(quantile([4], 0.1), 4);
});
