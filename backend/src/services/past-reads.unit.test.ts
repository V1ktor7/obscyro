import assert from "node:assert/strict";
import { test } from "node:test";

import type { DbClient } from "../lib/db.js";
import type { FunctionReads } from "./function-types.js";
import { PAST_PLAN_HOURS, pastEnd, pastReads } from "./past-reads.js";
import { scenarioOf } from "./forecast-scenario.js";
import type { ForecastOption, ForecastOptions } from "./forecast-options.js";

/** A plan counted from a moment behind now: on what was measured after it, and never on the forecast of today. */

const HOUR = 3_600_000;
const AS_OF = new Date("2026-12-11T19:20:00.000Z");
const at = (hours: number) => new Date(AS_OF.getTime() + hours * HOUR);
const never = async () => assert.fail("the twin of today is not read");

/** The readings of one unit and one measure, as hours from the moment. */
const dbOf = (rows: [number, number | null][], asked: unknown[][] = []): DbClient =>
  ({
    query: async (_: string, params: unknown[]) => {
      asked.push(params);
      return { rows: params[1] === "on" ? rows.map(([h, value]) => ({ unit: "u", value, at: at(h), replayed: false })) : [] };
    },
  }) as unknown as DbClient;
const today = { measureNow: never, forecast: never } as unknown as FunctionReads;

test("the hours that followed stop three days later, or at the last whole hour before now", () => {
  assert.equal(pastEnd(AS_OF, at(500)).getTime(), at(PAST_PLAN_HOURS).getTime());
  assert.equal(pastEnd(AS_OF, at(5)).toISOString(), "2026-12-12T00:00:00.000Z");
});

test("a measure is the reading in force then, and what followed takes the place of the forecast", async () => {
  const asked: unknown[][] = [];
  const reads = pastReads(dbOf([[-3, 40], [0.5, 44], [2, null], [3.2, 50]], asked), "p", today, AS_OF, at(5));
  assert.deepEqual(await reads.measureNow("u", "on"), { value: 40, ageSeconds: 3 * 3600 });
  const f = (await reads.forecast("u", "on"))!;
  // Hour by hour from the one under way: what was read by its end. An hour with no reading is left empty, and a reading has no range.
  assert.deepEqual([f.origin, f.issuedAt, f.model], ["2026-12-11T19:00:00.000Z", AS_OF.toISOString(), "measured"]);
  assert.deepEqual(f.likely, [44, 44, null, 50, 50]);
  assert.deepEqual([f.low, f.high], [f.likely, f.likely]);
  // Read once, however many times it is asked for.
  assert.equal(asked.length, 1);
  assert.equal(await reads.forecast("u", "gone"), null);
  assert.equal(await reads.measureNow("u", "gone"), null);
});

test("a plan is counted on those hours as it is on a forecast", async () => {
  const reads = pastReads(dbOf([[-3, 40], [1.5, 60]]), "p", today, AS_OF, at(6));
  const option = { key: "move", name: "Move patients up", leadHours: 2, inTime: true, problem: null, changes: { measure: "on", label: "Patients", by: -15 }, assumed: [] } as unknown as ForecastOption;
  const defs = [{ key: "on", label: "Patients", unit: "count" as const, numerator: { agg: "sum" as const, ofType: "S", property: "n" }, denominator: null }];
  const options = { before: { value: 60, low: 60, high: 60, follows: [] }, options: [option], together: null, problem: null } as unknown as ForecastOptions;
  const s = await scenarioOf({ options, asked: ["move"], functions: [], defs, unit: { id: "u", name: "U" }, metric: "on", at: at(3), reads, now: AS_OF });
  assert.equal(s.problem, null);
  assert.deepEqual(s.steps.map((x) => [x.before.value, x.after.value]), [[40, 40], [60, 60], [60, 60], [60, 45], [60, 45], [60, 45]]);
  assert.equal(s.placed[0]!.from, at(2).toISOString());
});
