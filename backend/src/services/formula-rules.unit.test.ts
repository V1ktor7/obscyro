import assert from "node:assert/strict";
import { test } from "node:test";

import type { DbClient } from "../lib/db.js";
import { AppError } from "../lib/errors.js";
import { crossingOf } from "./alert-ahead.js";
import type { UnitForecast } from "./forecast-trial.js";
import { addFormulaValues, checkFormulaRule, formulaAtUnits, formulaForecasts, watchables, watchedOf } from "./formula-rules.js";
import { readFunctionDraft, type FunctionType } from "./function-types.js";
import type { UnitMetrics } from "./twin.js";

/**
 * A rule on any formula: what rests on a forecast is watched ahead, what reads
 * measures is watched as measured, and a shortage is one of them.
 */

const HOUR = 3_600_000;
const NOW = new Date("2026-12-17T19:00:00.000Z");
const formula = (key: string, values: unknown[], expression: string, held?: unknown): FunctionType =>
  readFunctionDraft(key, { label: key.toUpperCase(), description: "What a formula gives.", inputs: [], block: "formula", config: { values, expression, as: "out", unit: { value: "x" }, hoursAhead: (values as { at?: string }[]).some((v) => v.at === "ahead") ? 6 : null, held }, active: true }, new Set());
const ahead = { name: "p", measure: "on", at: "ahead" };
const per = { name: "per", assumed: 4, says: "one for 4" };
const NURSES = formula("nurses", [ahead, per], "ceil(p / per)", { kind: "staff" });
const GOWNS = formula("gowns", [ahead, per], "p * per", { kind: "stock", perHours: 8 });
const FREE = formula("free", [{ name: "beds", measure: "beds", at: "latest" }, { name: "on", measure: "on", at: "latest" }], "beds - on");
const COUNTS = formula("counts", [{ name: "n", type: "Bed", where: [], agg: "count", property: null }], "n");
const ALL = [NURSES, GOWNS, FREE, COUNTS];

test("every formula read at a site is offered, with what is short or left of it, and how it is looked at", () => {
  assert.deepEqual(
    watchables(ALL).map((w) => [w.metric, w.looks]),
    [["short:nurses", "ahead"], ["fn:nurses", "ahead"], ["left:gowns", "ahead"], ["fn:gowns", "ahead"], ["fn:free", "measured"]],
  );
  assert.deepEqual(watchables([{ ...NURSES, active: false }]), []);
  assert.deepEqual([watchedOf("occupancy"), watchedOf("count:beds"), watchedOf("short:nurses")], [null, null, { what: "short", key: "nurses" }]);
});

test("a rule looks at a formula the way it can be looked at, and a rule on a measure is left alone", () => {
  const check = (metric: string, asMeasured: boolean, aheadHours: number | null) => () => checkFormulaRule({ metric, asMeasured, aheadHours }, ALL);
  const refused = (run: () => void, code: string) => assert.throws(run, (e: unknown) => e instanceof AppError && e.code === code);
  check("short:nurses", false, 6)();
  check("fn:free", true, null)();
  check("occupancy", true, 6)();
  refused(check("short:nurses", true, 6), "FORMULA_LOOKS_AHEAD");
  refused(check("fn:nurses", true, null), "FORMULA_LOOKS_AHEAD");
  refused(check("fn:free", false, 6), "FORMULA_AS_MEASURED");
  refused(check("short:gowns", false, 6), "FORMULA_NOT_WATCHED");
  refused(check("fn:gone", false, 6), "FORMULA_NOT_WATCHED");
});

const metrics = (values: Record<string, number>) => ({ values, valueAges: {}, numericMeans: {} }) as unknown as UnitMetrics;

test("a formula on measures is set beside the measures of each unit, and a unit that lacks one has no value", async () => {
  const by = new Map([["a", metrics({ beds: 20, on: 25 })], ["b", metrics({ beds: 20 })]]);
  await addFormulaValues([{ metric: "fn:free", asMeasured: true }, { metric: "occupancy", asMeasured: true }], ALL, by, new Map([["a", "A"], ["b", "B"]]), NOW);
  assert.deepEqual([by.get("a")!.values["fn:free"], "fn:free" in by.get("b")!.values], [-5, false]);
});

const forecast = (unit: string, likely: number[]): UnitForecast => ({ unit, model: { key: "c", label: "Chronos-2" }, step: "hour", origin: NOW.toISOString(), issuedAt: NOW.toISOString(), low: likely.map((v) => v - 4), likely, high: likely.map((v) => v + 4) });
const level = (unit: string, v: unknown) => ({ unit, function_key: "", level: v, basis: "example", counted_at: NOW, note: null, recorded_by_name: null, recorded_at: NOW, zone: "America/Toronto" });
const db = (levels: unknown[]): DbClient => ({ query: async (sql: string) => ({ rows: sql.includes("supply_level") ? levels : sql.includes("app.project") ? [{ organization_id: "o" }] : [] }) }) as unknown as DbClient;
const names = new Map([["a", "A"], ["b", "B"]]);
// 40 patients until midnight (14:00 in Montréal now), 60 after.
const TWO = [forecast("a", Array.from({ length: 24 }, (_, h) => (h < 10 ? 40 : 60))), forecast("b", Array(24).fill(40))];
const run = (project: string, metric: string, levels: unknown[]) => formulaForecasts(db(levels), project, metric, ALL, new Map(), names, NOW, async () => TWO);

test("a formula on a forecast is given hour by hour, and passes a threshold like a forecast does", async () => {
  const list = await run("p1", "fn:nurses", []);
  assert.deepEqual(list.map((f) => [f.unit, f.likely[0], f.likely[12], f.model.label]), [["a", 10, 15, "Chronos-2"], ["b", 10, 10, "Chronos-2"]]);
  const crossing = crossingOf(list[0]!, { op: ">", threshold: 12 }, NOW)!;
  assert.deepEqual([crossing.noticeHours, crossing.likely, crossing.low, crossing.high], [10, 15, 14, 16]);
  assert.equal(crossingOf(list[1]!, { op: ">", threshold: 12 }, NOW), null);
});

test("people short are watched only where somebody said how many are planned, on the clock it was said on", async () => {
  const list = await run("p2", "short:nurses", [level("a", { night: 12, day: 12, evening: 12 })]);
  assert.deepEqual(list.map((f) => [f.unit, f.note]), [["a", "example figure, not real"]]);
  assert.equal((await run("p5", "short:nurses", [{ ...level("a", { night: 12, day: 12, evening: 12 }), basis: "reported" }]))[0]!.note, undefined);
  // Enough until midnight in Montréal, then 15 for 12.
  const crossing = crossingOf(list[0]!, { op: ">", threshold: 0 }, NOW)!;
  assert.deepEqual([crossing.at.toISOString(), crossing.likely], ["2026-12-18T05:00:00.000Z", 3]);
});

test("what is left of a stock is watched to the hour it falls under a threshold", async () => {
  // 40 patients, 4 gowns each a shift: 20 an hour, then 30.
  const [f] = await run("p3", "left:gowns", [level("b", { quantity: 300 })]);
  const crossing = crossingOf(f!, { op: "<", threshold: 100 }, NOW)!;
  assert.deepEqual([f!.unit, crossing.noticeHours, crossing.likely], ["b", 10, 80]);
});

test("it is worked out again when somebody changes what there is, and not at every look", async () => {
  const first = await run("p4", "short:nurses", [level("a", { night: 12, day: 12, evening: 12 })]);
  assert.equal(await run("p4", "short:nurses", [level("a", { night: 12, day: 12, evening: 12 })]), first);
  const later = { ...level("a", { night: 20, day: 20, evening: 20 }), recorded_at: new Date(NOW.getTime() + HOUR) };
  assert.equal(crossingOf((await run("p4", "short:nurses", [later]))[0]!, { op: ">", threshold: 0 }, NOW), null);
});

test("a screen reads a formula at every unit: hour by hour on a forecast, now on measures, with what it assumes", async () => {
  const at = (metric: string, by = new Map<string, UnitMetrics>()) => formulaAtUnits(db([]), "p6", metric, ALL, by, names, NOW, async () => TWO);
  const nurses = await at("fn:nurses");
  assert.deepEqual([nurses.forecasts.map((f) => [f.unit, f.likely[12]]), nurses.values, nurses.assumes], [[["a", 15], ["b", 10]], [], ["one for 4"]]);
  const free = await at("fn:free", new Map([["a", metrics({ beds: 20, on: 25 })], ["b", metrics({ beds: 20 })]]));
  assert.deepEqual([free.forecasts, free.values, free.assumes], [[], [{ unit: "a", value: -5 }], []]);
  // A formula that is gone, one no rule could watch, and what is short of a stock: nothing, and no failure.
  for (const metric of ["fn:gone", "fn:counts", "short:gowns", "occupancy"]) assert.deepEqual(await at(metric), { forecasts: [], values: [], assumes: [] });
});
