import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import Fastify from "fastify";
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from "fastify-type-provider-zod";

import type { DbClient } from "../lib/db.js";
import errorHandler from "../plugins/error-handler.js";
import forecastModelRoutes from "../routes/forecast-models.js";
import type { Cell } from "./forecast-contract.js";
import { modelDraft, type ForecastModel } from "./forecast-models.js";
import { PAST_DAYS, PAST_DAYS_MAX, forecastPast, networkReplay, pastOf, replayTally, type PastRow } from "./forecast-past.js";
import { GRID_MAX } from "./series.js";

// ---------------------------------------------------------------------------
// A past forecast held against what was measured.
//
// What matters is which forecast is kept for a step (the latest one frozen at
// least the lead before it, and no other), and what cannot happen: a gap being
// filled in, a model the rule does not show giving anything, a write.
// ---------------------------------------------------------------------------

const HOUR = 3_600_000;
// The window of the pure tests starts on 1 December 2026, 00:00 UTC.
const FROM = Date.UTC(2026, 11, 1);
const at = (hours: number) => new Date(FROM + hours * HOUR);
/** A forecast frozen `hours` after the start of the window (before it when negative), the same three values at every step. */
const frozen = (hours: number, likely: number, horizon = 48): PastRow => ({
  origin: at(hours),
  low: Array<Cell>(horizon).fill(likely - 10),
  likely: Array<Cell>(horizon).fill(likely),
  high: Array<Cell>(horizon).fill(likely + 10),
});
const nothing = (n: number): Cell[] => Array.from({ length: n }, () => null);
/** The same values, with one step of the horizon replaced. */
const except = (values: readonly Cell[], h: number, v: Cell): Cell[] => values.map((x, i) => (i === h ? v : x));

// --- which forecast is kept ------------------------------------------------------------------

test("the forecast kept for a step is the latest one frozen at least the lead before it", () => {
  // Frozen every six hours, from 30 h before the window to its start.
  const rows = [frozen(-30, 100), frozen(-24, 200), frozen(-18, 300), frozen(-12, 400), frozen(-6, 500), frozen(0, 600)];
  const out = pastOf(rows, nothing(8), FROM, HOUR, 24);
  // Hours 0 to 5 keep the forecast of 24 h before the window. The one of 18 h before is newer, but it was made less than 24 h before them.
  assert.deepEqual(out.likely, [200, 200, 200, 200, 200, 200, 300, 300]);
  assert.deepEqual(out.low, [190, 190, 190, 190, 190, 190, 290, 290]);
  assert.deepEqual(out.high, [210, 210, 210, 210, 210, 210, 310, 310]);
  // Every six hours with a lead of 24 h: made 24 to 29 h before.
  assert.deepEqual(out.madeBefore, [24, 25, 26, 27, 28, 29, 24, 25]);
  assert.equal(out.origins, 2);
  // The order the forecasts are given in decides nothing.
  assert.deepEqual(pastOf([...rows].reverse(), nothing(8), FROM, HOUR, 24), out);

  // Another lead keeps other forecasts of the same model.
  const close = pastOf(rows, nothing(8), FROM, HOUR, 6);
  assert.deepEqual(close.likely, [500, 500, 500, 500, 500, 500, 600, 600]);
  assert.deepEqual(close.madeBefore, [6, 7, 8, 9, 10, 11, 6, 7]);

  // With nothing measured there is nothing to compare, and nothing is said.
  assert.deepEqual(out.gap, nothing(8));
  assert.deepEqual(out.gapShare, nothing(8));
  assert.deepEqual(out.summary, { n: 0, inside: 0, above: 0, below: 0, insideShare: null, meanGap: null, meanMeasured: null, gapShare: null, bias: null, widest: null });
});

test("a missed origin is not made up: the step falls back on the forecast before, and says how far back it was made", () => {
  // The run of 18 h before the window was missed.
  const out = pastOf([frozen(-24, 200), frozen(-12, 400)], nothing(14), FROM, HOUR, 24);
  assert.deepEqual(out.likely, [...Array<number>(12).fill(200), 400, 400]);
  assert.deepEqual(out.madeBefore, [24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 24, 25]);
  assert.equal(out.origins, 2);
});

test("a step no forecast reaches has none, and a hole in the forecast kept is not filled from an older one", () => {
  // A horizon of 26 h, frozen 24 h before the window: it reaches the first two hours and no further.
  const short = pastOf([frozen(-24, 200, 26)], [150, 150, 150, 150], FROM, HOUR, 24);
  assert.deepEqual(short.likely, [200, 200, null, null]);
  assert.deepEqual(short.low, [190, 190, null, null]);
  assert.deepEqual(short.high, [210, 210, null, null]);
  assert.deepEqual(short.madeBefore, [24, 25, null, null]);
  assert.deepEqual(short.gap, [50, 50, null, null]);
  assert.equal(short.summary.n, 2);

  // Nothing frozen far enough ahead: no forecast at all.
  const tooClose = pastOf([frozen(-6, 200)], nothing(4), FROM, HOUR, 24);
  assert.deepEqual(tooClose.likely, nothing(4));
  assert.deepEqual(tooClose.madeBefore, nothing(4));
  assert.equal(tooClose.origins, 0);

  // The forecast kept has no likely value for the second hour, and a high value that is not a number for the third.
  const whole = frozen(-24, 200);
  const holed: PastRow = { ...whole, likely: except(whole.likely, 25, null), high: except(whole.high, 26, Number.NaN) };
  const out = pastOf([frozen(-30, 100), holed], [150, 150, 150, 150], FROM, HOUR, 24);
  // The older forecast, 100, has a value for those hours. It is not the one kept, so it is not used.
  assert.deepEqual(out.likely, [200, null, null, 200]);
  assert.deepEqual(out.low, [190, null, null, 190]);
  assert.deepEqual(out.high, [210, null, null, 210]);
  assert.deepEqual(out.madeBefore, [24, null, null, 27]);
  assert.deepEqual(out.gap, [50, null, null, 50]);
  assert.equal(out.summary.n, 2);
  assert.equal(out.origins, 1);

  // A forecast whose origin is off the grid of the window is not a forecast of these steps.
  const off = pastOf([{ ...frozen(-24, 200), origin: new Date(FROM - 24 * HOUR + 30 * 60_000) }], nothing(2), FROM, HOUR, 24);
  assert.deepEqual(off.likely, [null, null]);
});

// --- the figures over the window ---------------------------------------------------------------

test("the summary counts the steps that have both a forecast and a reading, and no other", () => {
  // One forecast, 100 between 90 and 110, with no value for the fifth hour.
  const whole = frozen(-24, 100);
  const row: PastRow = { ...whole, likely: except(whole.likely, 28, null) };
  // Inside, above, below (as far off as the hour before), not measured, measured with no forecast, on the edge of the range.
  const out = pastOf([row], [105, 130, 70, null, 100, 110], FROM, HOUR, 24);
  assert.deepEqual(out.gap, [-5, -30, 30, null, null, -10]);
  assert.deepEqual(out.gapShare, [-0.0476, -0.2308, 0.4286, null, null, -0.0909]);
  assert.deepEqual(out.summary, {
    n: 4,
    inside: 2,
    above: 1,
    below: 1,
    // Two of the four readings fell inside the range.
    insideShare: 0.5,
    meanGap: 18.75,
    meanMeasured: 103.75,
    gapShare: 0.1807,
    // Under zero: on average the model forecast too low.
    bias: -3.75,
    // Two hours are 30 off: the earlier one is named.
    widest: { at: "2026-12-01T01:00:00.000Z", measured: 130, likely: 100, gap: -30, share: 0.2308 },
  });
  assert.equal(out.summary.inside + out.summary.above + out.summary.below, out.summary.n);

  // The same two hours the other way round: still the earlier one, this time the forecast was too high.
  const turned = pastOf([frozen(-24, 100)], [70, 130], FROM, HOUR, 24);
  assert.deepEqual(turned.summary.widest, { at: "2026-12-01T00:00:00.000Z", measured: 70, likely: 100, gap: 30, share: 0.4286 });
  assert.equal(turned.summary.bias, 0);
});

test("a gap has no share of a measure that is zero, and a forecast too high has a bias above zero", () => {
  const out = pastOf([frozen(-24, 10)], [0, 0], FROM, HOUR, 24);
  assert.deepEqual(out.gap, [10, 10]);
  assert.deepEqual(out.gapShare, [null, null]);
  assert.deepEqual(out.summary, {
    n: 2,
    inside: 2,
    above: 0,
    below: 0,
    insideShare: 1,
    meanGap: 10,
    meanMeasured: 0,
    gapShare: null,
    bias: 10,
    widest: { at: "2026-12-01T00:00:00.000Z", measured: 0, likely: 10, gap: 10, share: null },
  });
});

test("values are kept to three decimals, shares to four", () => {
  const row: PastRow = { origin: at(-24), low: Array<Cell>(48).fill(90.0004), likely: Array<Cell>(48).fill(100.12345), high: Array<Cell>(48).fill(110.9996) };
  const out = pastOf([row], [100], FROM, HOUR, 24);
  assert.deepEqual([out.low[0], out.likely[0], out.high[0]], [90, 100.123, 111]);
  assert.deepEqual([out.gap[0], out.gapShare[0]], [0.123, 0.0012]);
  assert.deepEqual([out.summary.meanGap, out.summary.gapShare, out.summary.bias], [0.123, 0.0012, 0.123]);
});

// --- read from the twin and the frozen forecasts -------------------------------------------------

const PROJECT = { id: "p1", organizationId: "o1" };
const U1 = "00000000-0000-4000-8000-000000000001";
const U2 = "00000000-0000-4000-8000-000000000002";
// 14:40 UTC on 9 December: the hour of 14:00 is running, the last whole one started at 13:00.
const NOW = new Date("2026-12-09T14:40:00.000Z");
const SHOWN = { shown: true, why: "Its error is 6.2, under both rules.", windowDays: 14, unit: "percent" };

const model = (over: Partial<ForecastModel> = {}): ForecastModel => ({
  ...modelDraft.parse({ label: "Chronos-2, stretcher occupancy", source: "service", serviceModel: "chronos-2", metric: "occupancy", step: "hour", historySteps: 336, horizonSteps: 72 }),
  id: "fm1",
  projectId: "p1",
  key: "chronos_2",
  state: "on_trial",
  verifiedAt: null,
  triedAt: null,
  backtest: null,
  lastError: null,
  trialEveryHours: 6,
  trialStartedAt: null,
  lastRunAt: null,
  standing: SHOWN,
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
  ...over,
});

/**
 * One room read every hour (100 plus the hour of the day, UTC), and a model
 * that froze a forecast for it every six hours since 20 November: 5 above what
 * was then measured, between 10 under and 10 over. A second room has neither.
 */
function twinDb(horizon = 72, readEvery = 1) {
  const calls: { sql: string; params: unknown[] }[] = [];
  const reading = (ms: number) => 100 + ((ms / HOUR) % 24);
  const ms = (v: unknown) => new Date(v as string).getTime();
  const db = {
    query: async (q: string, p: unknown[] = []) => {
      const sql = q.replace(/\s+/g, " ").trim();
      calls.push({ sql, params: p });
      const rows = ((): unknown[] => {
        if (/^SELECT origin, low, likely, high FROM app\.forecast_issued WHERE model_id = \$1 AND unit_instance_id = \$2 AND origin > \$3 AND origin <= \$4 ORDER BY origin ASC$/.test(sql)) {
          if (p[1] !== U1) return [];
          const out: unknown[] = [];
          for (let o = Date.UTC(2026, 10, 20); o <= NOW.getTime(); o += 6 * HOUR) {
            if (!(o > ms(p[2]) && o <= ms(p[3]))) continue;
            const likely = Array.from({ length: horizon }, (_, h) => reading(o + h * HOUR) + 5);
            out.push({ origin: new Date(o), low: likely.map((v) => v - 10), likely, high: likely.map((v) => v + 10) });
          }
          return out;
        }
        if (/^SELECT DISTINCT unit_instance_id AS unit FROM app\.forecast_issued WHERE model_id = \$1 AND origin > \$2 AND origin <= \$3 ORDER BY 1 LIMIT \$4$/.test(sql)) return [{ unit: U1 }, { unit: U2 }];
        if (/FROM app\.twin_metric/.test(sql)) return [{ id: "m1", organization_id: "o1", key: "occupancy", label: "Stretcher occupancy", object_type: "OrgUnit", unit: "percent", numerator: {}, denominator: null, qualified_by: null, active: true }];
        if (/FROM app\.ontology_object_instances oi/.test(sql)) return [[U1, "Room One"], [U2, "Room Two"]].map(([id, name]) => ({ id, object_type_id: "t", type_name: "OrgUnit", properties: { name }, provenance: {}, property_schema: [], sim_role: null, created_at: NOW, updated_at: NOW }));
        if (/FROM app\.ontology_link_instances li/.test(sql)) return [];
        if (/FROM app\.twin_reading WHERE project_id = \$1 AND metric = \$2 AND unit_instance_id = ANY/.test(sql)) {
          if (!(p[2] as string[]).includes(U1)) return [];
          if (/^SELECT DISTINCT ON/.test(sql)) return [];
          if (/min\(/.test(sql)) return [{ entity: U1, first_at: new Date(Date.UTC(2026, 10, 1)) }];
          const out: unknown[] = [];
          for (let t = ms(p[4]); t < ms(p[5]); t += HOUR) {
            // A room read less often than every hour: only the hours on that rhythm, counted from midnight UTC, have a reading.
            if ((t / HOUR) % readEvery !== 0) continue;
            out.push({ entity: U1, value: reading(t), at: new Date(t), seen_at: new Date(t + 600_000), replayed: false });
          }
          return out;
        }
        throw new Error(`unexpected statement: ${sql.slice(0, 120)}`);
      })();
      return { rows, rowCount: rows.length };
    },
  } as unknown as DbClient;
  return { db, calls };
}

const ARRAYS = ["measured", "low", "likely", "high", "madeBefore", "gap", "gapShare"] as const;
const numbersOf = (values: readonly (number | null)[]): number[] => values.filter((v): v is number => v !== null);

test("a shown model's last seven days are read whole: one value per step, the forecast of 24 h before against the reading", async () => {
  const { db, calls } = twinDb();
  const past = await forecastPast(db, PROJECT, model(), U1, { leadHours: 24, now: NOW });
  assert.ok(past);
  assert.deepEqual(
    { model: past.model, metric: past.metric, unit: past.unit, step: past.step, leadSteps: past.leadSteps, everyHours: past.everyHours, from: past.from, to: past.to },
    {
      model: { key: "chronos_2", label: "Chronos-2, stretcher occupancy" },
      metric: "occupancy",
      unit: "percent",
      step: "hour",
      leadSteps: 24,
      everyHours: 6,
      // Seven days that end where the running hour starts: that hour has not been measured whole.
      from: "2026-12-02T14:00:00.000Z",
      to: "2026-12-09T14:00:00.000Z",
    },
  );
  assert.equal(PAST_DAYS, 7);
  for (const name of ARRAYS) assert.equal(past[name].length, 7 * 24, name);

  // The first step is the hour of 14:00 UTC: 114 measured, 119 forecast between 109 and 129.
  assert.deepEqual(past.measured.slice(0, 3), [114, 115, 116]);
  assert.deepEqual([past.low[0], past.likely[0], past.high[0]], [109, 119, 129]);
  assert.ok(past.gap.every((g) => g === 5));
  // 14:00 keeps the forecast of noon the day before (26 h), and 18:00 the one of 18:00 the day before (24 h).
  assert.deepEqual(past.madeBefore.slice(0, 5), [26, 27, 28, 29, 24]);
  assert.deepEqual([Math.min(...numbersOf(past.madeBefore)), Math.max(...numbersOf(past.madeBefore))], [24, 29]);
  // From noon on 1 December to noon on 8 December, every six hours.
  assert.equal(past.origins, 29);
  assert.deepEqual(past.summary, {
    n: 168,
    inside: 168,
    above: 0,
    below: 0,
    insideShare: 1,
    meanGap: 5,
    meanMeasured: 111.5,
    gapShare: 0.0448,
    bias: 5,
    widest: { at: "2026-12-02T14:00:00.000Z", measured: 114, likely: 119, gap: 5, share: 0.0439 },
  });

  // The frozen forecasts read: those that can reach a step of the window from 24 h or more.
  const read = calls.find((c) => /FROM app\.forecast_issued/.test(c.sql))!;
  assert.deepEqual(read.params, ["fm1", U1, "2026-11-29T14:00:00.000Z", "2026-12-08T14:00:00.000Z"]);
  // The readings: the kept series of the measure, over the window and no further.
  const points = calls.find((c) => /FROM app\.twin_reading/.test(c.sql) && !/^SELECT DISTINCT ON/.test(c.sql) && !/min\(/.test(c.sql))!;
  assert.deepEqual([points.params[0], points.params[1], points.params[2], points.params[4], points.params[5]], ["p1", "occupancy", [U1], "2026-12-02T14:00:00.000Z", "2026-12-09T14:00:00.000Z"]);
  // Nothing is written.
  assert.ok(calls.every((c) => !/\b(INSERT|UPDATE|DELETE)\b/i.test(c.sql)));
});

test("the lead and the window asked for are the ones read", async () => {
  // 48 h before: other forecasts of the same model.
  const two = await forecastPast(twinDb().db, PROJECT, model(), U1, { leadHours: 48, now: NOW });
  assert.deepEqual([two!.leadSteps, Math.min(...numbersOf(two!.madeBefore)), Math.max(...numbersOf(two!.madeBefore))], [48, 48, 53]);
  assert.equal(two!.summary.n, 168);

  // 71 h before, with a horizon of 72 h: only the last step of a forecast is that far, one hour in six.
  const far = await forecastPast(twinDb().db, PROJECT, model(), U1, { leadHours: 71, now: NOW });
  assert.deepEqual(numbersOf(far!.madeBefore), Array<number>(28).fill(71));
  assert.equal(far!.summary.n, 28);
  assert.equal(far!.likely.filter((v) => v === null).length, 140, "an hour no forecast reaches from that far is a gap");

  // The window is bounded: a day at least, a month at most, which one grid read holds by the hour.
  assert.equal(PAST_DAYS_MAX, 30);
  assert.ok(PAST_DAYS_MAX * 24 <= GRID_MAX);
  for (const [days, steps, from] of [
    [2, 48, "2026-12-07T14:00:00.000Z"],
    [0, 24, "2026-12-08T14:00:00.000Z"],
    // A month: the widest window of the timeline of the network page.
    [30, 720, "2026-11-09T14:00:00.000Z"],
    [99, PAST_DAYS_MAX * 24, "2026-11-09T14:00:00.000Z"],
  ] as const) {
    const past = await forecastPast(twinDb().db, PROJECT, model(), U1, { leadHours: 24, days, now: NOW });
    assert.equal(past!.from, from);
    for (const name of ARRAYS) assert.equal(past![name].length, steps, `${days} days, ${name}`);
  }
});

test("a unit with no reading and no forecast is a line of gaps, of the right length", async () => {
  const past = await forecastPast(twinDb().db, PROJECT, model(), U2, { leadHours: 24, now: NOW });
  assert.ok(past);
  for (const name of ARRAYS) assert.deepEqual(past[name], nothing(168), name);
  assert.equal(past.origins, 0);
  assert.deepEqual(past.summary, { n: 0, inside: 0, above: 0, below: 0, insideShare: null, meanGap: null, meanMeasured: null, gapShare: null, bias: null, widest: null });
});

test("a reading holds as long as the model says, the way its score reads it, and the answer says how long", async () => {
  // The room is read every six hours. With a hold of three hours, a reading is in force for its hour and the two after.
  const held = await forecastPast(twinDb(72, 6).db, PROJECT, model({ holdHours: 3 }), U1, { leadHours: 24, now: NOW });
  assert.ok(held);
  assert.equal(held.holdHours, 3);
  // The window starts at 14:00 UTC; readings fall at 18:00, 00:00, 06:00, 12:00. 14:00 is past the hold of the reading of noon.
  assert.deepEqual(held.measured.slice(0, 10), [null, null, null, null, 118, 118, 118, null, null, null]);
  // An hour past the hold is a gap: it is not counted, and no gap is worked out for it.
  // 28 readings in the window, three hours each; the last one, at noon, has only two hours left before the window ends.
  assert.equal(numbersOf(held.measured).length, 83);
  assert.equal(held.summary.n, 83);
  assert.equal(held.gap[0], null);

  // With no hold on the model, a reading is in force until the next one: every hour after the first reading is counted, and the answer says so.
  const open = await forecastPast(twinDb(72, 6).db, PROJECT, model({ holdHours: null }), U1, { leadHours: 24, now: NOW });
  assert.equal(open!.holdHours, null);
  assert.deepEqual(open!.measured.slice(0, 10), [null, null, null, null, 118, 118, 118, 118, 118, 118]);
  assert.equal(open!.summary.n, 164);
});

test("a unit is the same unit however its identifier is spelled", async () => {
  // In capitals, the identifier still finds the readings and the forecasts of the room.
  const spelled = "ABCDEF00-0000-4000-8000-00000000000A";
  const lower = spelled.toLowerCase();
  const calls: unknown[][] = [];
  const { db } = twinDb();
  const seen = { query: async (q: string, p: unknown[] = []) => (calls.push(p), db.query(q, p)) } as unknown as DbClient;
  const past = await forecastPast(seen, PROJECT, model(), spelled, { leadHours: 24, now: NOW });
  assert.ok(past);
  // Both reads are made with one spelling: the frozen forecasts and the readings name the same unit.
  assert.ok(calls.some((p) => p[1] === lower));
  assert.ok(calls.some((p) => Array.isArray(p[2]) && (p[2] as string[]).includes(lower)));
  assert.ok(calls.every((p) => !p.includes(spelled) && !(Array.isArray(p[2]) && (p[2] as string[]).includes(spelled))));
});

test("a model that forecasts by the day is read by the day, and runs once a day whatever rhythm is kept on it", async () => {
  const { db, calls } = twinDb(7);
  const past = await forecastPast(db, PROJECT, model({ step: "day", horizonSteps: 7, trialEveryHours: 6 }), U1, { leadHours: 24, now: NOW });
  assert.ok(past);
  assert.deepEqual([past.step, past.leadSteps, past.everyHours, past.from, past.to], ["day", 1, 24, "2026-12-02T00:00:00.000Z", "2026-12-09T00:00:00.000Z"]);
  for (const name of ARRAYS) assert.equal(past[name].length, 7, name);
  // The forecasts frozen at 06:00, 12:00 and 18:00 are off the grid of days: each day keeps the one of midnight the day before.
  assert.deepEqual(past.madeBefore, [1, 1, 1, 1, 1, 1, 1]);
  assert.equal(past.origins, 7);
  assert.deepEqual(calls.find((c) => /FROM app\.forecast_issued/.test(c.sql))!.params, ["fm1", U1, "2026-11-25T00:00:00.000Z", "2026-12-08T00:00:00.000Z"]);
});

// --- what is refused, and what is given nothing ---------------------------------------------------

const closed = {
  query: async () => {
    throw new Error("nothing is read");
  },
} as unknown as DbClient;

test("a model the display rule does not let through gives nothing, and nothing is read for it", async () => {
  for (const hidden of [
    model({ standing: { ...SHOWN, shown: false } }),
    model({ standing: null }),
    model({ state: "tried" }),
    model({ source: "reference", serviceModel: null }),
  ]) {
    assert.equal(await forecastPast(closed, PROJECT, hidden, U1, { leadHours: 24, now: NOW }), null);
  }
});

test("a lead is a whole number of the model's steps, under its horizon", async () => {
  const refusal = (re: RegExp) => (err: unknown) => (err as { code?: string }).code === "PAST_REFUSED" && (err as { statusCode?: number }).statusCode === 400 && re.test((err as Error).message);
  const ask = (m: ForecastModel, leadHours: number) => forecastPast(closed, PROJECT, m, U1, { leadHours, now: NOW });

  await assert.rejects(ask(model(), 1.5), refusal(/A lead is a whole number of hours, 1 at least/));
  await assert.rejects(ask(model(), 0), refusal(/A lead is a whole number of hours, 1 at least/));
  // A forecast of 72 h has no step 72 h after its origin: the furthest is 71 h.
  await assert.rejects(ask(model(), 72), refusal(/forecasts 72 hours ahead: none of its forecasts was made 72 hours before the hour it is about\. Ask for a lead of 71 hours at most\./));
  await assert.rejects(ask(model(), 500), refusal(/Ask for a lead of 71 hours at most/));
  await assert.rejects(ask(model({ horizonSteps: 1 }), 1), refusal(/forecasts 1 hour ahead: .*It has no forecast made a whole hour ahead to look back on\./));

  // By the day, a lead is a whole number of days.
  const daily = model({ step: "day", horizonSteps: 7 });
  await assert.rejects(ask(daily, 36), refusal(/forecasts by the day: a lead is a whole number of days, given in hours/));
  await assert.rejects(ask(daily, 168), refusal(/forecasts 7 days ahead: none of its forecasts was made 7 days before the day it is about\. Ask for a lead of 6 days at most \(144 hours\)\./));
});

test("nothing here writes: the service only reads frozen forecasts and readings", () => {
  const source = readFileSync(fileURLToPath(new URL("./forecast-past.ts", import.meta.url)), "utf8");
  assert.doesNotMatch(source, /INSERT\s+INTO/i);
  assert.doesNotMatch(source, /UPDATE\s+app\./i);
  assert.doesNotMatch(source, /DELETE\s+FROM/i);
});

// --- the route ---------------------------------------------------------------------------------------

test("the route asks for a unit, a model and a lead, and bounds the window", async () => {
  // Registered the way the API boots it, without a database: nothing here reaches the handler's body.
  const app = Fastify().withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorateRequest("apiKey", null);
  await app.register(errorHandler);
  await app.register(forecastModelRoutes, { prefix: "/v1" });
  await app.ready();
  assert.ok(app.hasRoute({ method: "GET", url: "/v1/ontology/:env/forecasts/past" }));

  const past = (query: string) => app.inject({ method: "GET", url: `/v1/ontology/mtl/forecasts/past?${query}` });
  const UNIT = "unit=5f0c1a3e-8b1d-4c56-9a44-0b6d2f1e7a90";
  // None of the three is guessed.
  assert.equal((await past(`${UNIT}&model=chronos_2`)).statusCode, 400);
  assert.equal((await past(`${UNIT}&lead=24`)).statusCode, 400);
  assert.equal((await past("model=chronos_2&lead=24")).statusCode, 400);
  // A unit is named by its identifier, a model by its key.
  assert.equal((await past("unit=the-chum&model=chronos_2&lead=24")).statusCode, 400);
  assert.equal((await past(`${UNIT}&model=${encodeURIComponent("Chronos 2")}&lead=24`)).statusCode, 400);
  // A lead is a whole number of hours, from 1 to the longest horizon a model can have.
  for (const lead of ["0", "1.5", "8065", "soon", ""]) assert.equal((await past(`${UNIT}&model=chronos_2&lead=${lead}`)).statusCode, 400, `lead=${lead}`);
  // The window is 1 to 30 days.
  for (const days of ["0", "31", "2.5"]) assert.equal((await past(`${UNIT}&model=chronos_2&lead=24&days=${days}`)).statusCode, 400, `days=${days}`);
  // Well formed: it stops at the door, for want of a key.
  assert.equal((await past(`${UNIT}&model=chronos_2&lead=24`)).statusCode, 401);
  assert.equal((await past(`${UNIT}&model=chronos_2&lead=8064&days=${PAST_DAYS_MAX}`)).statusCode, 401);
  await app.close();
});

test("a replay counts a crossing only with both sides read, and judges it on the forecast kept for that very step", () => {
  const rule = { op: ">" as const, threshold: 100 };
  // Crossings at step 2 (announced) and step 5 (no forecast kept for it). Step 8 follows a hole: what came before
  // is not known, so it is no crossing. At step 6 the forecast passes 100 after a step it had no value for: no false alarm.
  const measured = [90, 95, 105, 110, 98, 101, 99, null, 104, 96];
  const likely = [null, 92, 102, 108, 97, null, 103, 99, 99, 95];
  assert.deepEqual(replayTally(measured, likely, rule), { crossings: 2, announced: 1, unforecast: 1, notHappened: 0, read: 9, alwaysPast: false });
  // The opposite error: the forecast passed 100 right after a step where it had not, and the reading did not.
  assert.equal(replayTally([90, 95, 96], [90, 101, 99], rule).notHappened, 1);
  // Past the threshold at every step read: nothing to see coming.
  assert.deepEqual(replayTally([101, null, 120], [null, null, null], rule), { crossings: 0, announced: 0, unforecast: 0, notHappened: 0, read: 2, alwaysPast: true });
  // The rule's own operator is the one used: 100 does not pass "above 100", and passes "100 or more".
  assert.equal(replayTally([99, 100], [99, 100], rule).crossings, 0);
  assert.equal(replayTally([99, 100], [99, 100], { op: ">=", threshold: 100 }).announced, 1);
});

test("the network's replay is the sum of each unit's own, over the units the model froze a forecast for", async () => {
  // The room is read at 100 plus the hour of the day, and forecast 5 above: it passes 110 at 11:00 every day, announced;
  // the forecast passes 110 at 06:00, five hours early, when the room is read at 106.
  const { db, calls } = twinDb();
  const replay = await networkReplay(db, PROJECT, model(), { op: ">", threshold: 110 }, { leadHours: 24, now: NOW });
  assert.ok(replay);
  assert.deepEqual(
    { units: replay.units, unitsRead: replay.unitsRead, unitsCrossed: replay.unitsCrossed, unitsAlwaysPast: replay.unitsAlwaysPast, capped: replay.capped },
    { units: 2, unitsRead: 1, unitsCrossed: 1, unitsAlwaysPast: 0, capped: false },
  );
  assert.deepEqual({ crossings: replay.crossings, announced: replay.announced, unforecast: replay.unforecast, notHappened: replay.notHappened }, { crossings: 7, announced: 7, unforecast: 0, notHappened: 7 });
  // The same figures as the unit's own past, replayed: no second rule.
  const one = await forecastPast(twinDb().db, PROJECT, model(), U1, { leadHours: 24, now: NOW });
  assert.equal(replayTally(one!.measured, one!.likely, { op: ">", threshold: 110 }).crossings, replay.crossings);
  assert.deepEqual({ from: replay.from, to: replay.to, leadSteps: replay.leadSteps, step: replay.step }, { from: one!.from, to: one!.to, leadSteps: one!.leadSteps, step: one!.step });
  // The units are those with a forecast the window can draw on, and one more than the cap is asked for, to say when it is reached.
  const listed = calls.find((c) => c.sql.startsWith("SELECT DISTINCT unit_instance_id"))!;
  assert.deepEqual([listed.params[1], listed.params[2]], [new Date(Date.parse(one!.from) - 72 * HOUR).toISOString(), new Date(Date.parse(one!.to) - 24 * HOUR).toISOString()]);
  assert.equal(listed.params[3], 401);
  assert.ok(calls.every((c) => /^SELECT/.test(c.sql)));
});

test("the network's replay gives nothing for a model the display rule does not show, and refuses a lead the model cannot have", async () => {
  const { db, calls } = twinDb();
  assert.equal(await networkReplay(db, PROJECT, model({ standing: { shown: false } }), { op: ">", threshold: 110 }, { leadHours: 24, now: NOW }), null);
  assert.equal(calls.length, 0);
  await assert.rejects(() => networkReplay(db, PROJECT, model(), { op: ">", threshold: 110 }, { leadHours: 72, now: NOW }), /PAST_REFUSED|forecasts 72 hours ahead/);
});
