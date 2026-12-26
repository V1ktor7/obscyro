import assert from "node:assert/strict";
import { test } from "node:test";

import type { DbClient } from "../lib/db.js";
import { AppError } from "../lib/errors.js";
import { closeForecastDecision, draftForecastDecision, insertForecastDecision, listForecastDecisions, type ForecastDecisionDraft } from "./forecast-decisions.js";
import type { ForecastOption, ForecastOptions } from "./forecast-options.js";
import type { ForecastRead } from "./function-types.js";

/**
 * A decision taken on a forecast: what is kept is what the server counted,
 * for the forecast the person saw, and only for an action that would be ready.
 */

const ORIGIN = "2026-12-03T14:00:00.000Z";
const ISSUED = "2026-12-03T13:26:00.000Z";
// Hourly steps from 14:00: 15:00 is the second, 20:00 the seventh and last.
const FORECAST: ForecastRead = {
  model: "Chronos-2",
  step: "hour",
  origin: ORIGIN,
  issuedAt: ISSUED,
  low: [180, 190, 200, 220, 240, 235, 230],
  likely: [200, 210, 225, 245, 260, 255, 250],
  high: [220, 230, 250, 270, 280, 275, 270],
};
const PEAK = new Date("2026-12-03T18:00:00.000Z");
const NOW = new Date("2026-12-03T14:10:00.000Z");

const option = (more: Partial<ForecastOption>): ForecastOption => ({
  to: null,
  key: "open-stretchers",
  name: "Open overflow stretchers",
  effect: "capacity",
  leadHours: 3,
  inTime: true,
  approver: "Head nurse on duty",
  size: 10,
  sizeUnit: "units",
  sizedBy: null,
  changes: { measure: "functional_stretchers", label: "Functional stretchers", by: 10 },
  after: { value: 218.7, low: 201.9, high: 235.6 },
  follows: [{ key: "beyond", label: "Patients beyond its stretchers", value: 75, low: 64, high: 85, problem: null }],
  assumed: ["10 units, the most this type declares"],
  problem: null,
  ...more,
});

const COUNT: ForecastOptions = {
  before: { value: 260, low: 240, high: 280, follows: [{ key: "beyond", label: "Patients beyond its stretchers", value: 85, low: 74, high: 95, problem: null }] },
  options: [
    option({}),
    option({ key: "call-in-staff", name: "Call in staff", effect: "unmodelled", leadHours: 12, inTime: false, size: null, sizeUnit: null, changes: null, after: null, follows: [], assumed: [], problem: "The twin does not hold what it acts on." }),
    option({ key: "ward", name: "Move patients up", effect: "release", leadHours: null, inTime: null }),
    option({ key: "late", name: "Open a unit", leadHours: 8, inTime: false }),
  ],
  together: null,
  problem: null,
};

const draft = (more: Partial<Parameters<typeof draftForecastDecision>[0]> = {}): ForecastDecisionDraft =>
  draftForecastDecision({ options: COUNT, forecast: FORECAST, action: "open-stretchers", seen: ISSUED, at: PEAK, now: NOW, ...more });

const refused = (code: string, status: number, message?: RegExp) => (err: unknown) => {
  assert.ok(err instanceof AppError, `not a refusal: ${String(err)}`);
  assert.equal(err.code, code);
  assert.equal(err.statusCode, status);
  if (message) assert.match(err.message, message);
  return true;
};

test("a decision keeps what the server counted: the forecast as it was, and the action with its figures", () => {
  const d = draft();
  assert.deepEqual(d.action, { key: "open-stretchers", name: "Open overflow stretchers", approver: "Head nurse on duty", leadHours: 3 });
  assert.equal(d.model, "Chronos-2");
  assert.equal(d.issuedAt, ISSUED);
  assert.equal(d.stepSeconds, 3600);
  assert.equal(d.counted.before.value, 260);
  assert.equal(d.counted.option.after!.value, 218.7);
  assert.deepEqual(d.counted.option.assumed, ["10 units, the most this type declares"]);
  // The instant kept is the start of the step that holds the one asked for.
  assert.equal(d.aimedAt, "2026-12-03T18:00:00.000Z");
  assert.equal(draft({ at: new Date("2026-12-03T18:40:00.000Z") }).aimedAt, "2026-12-03T18:00:00.000Z");
  // A daily forecast keeps a day.
  assert.equal(draft({ forecast: { ...FORECAST, step: "day" }, at: new Date("2026-12-04T15:00:00.000Z") }).stepSeconds, 86_400);
});

test("figures the person did not see are not recorded: a forecast made again refuses the decision", () => {
  assert.throws(() => draft({ seen: "2026-12-03T07:26:00.000Z" }), refused("FORECAST_MADE_AGAIN", 409, /has forecast again since these figures were shown/));
  // The same instant written another way is the same forecast.
  assert.equal(draft({ seen: "2026-12-03T13:26:00Z" }).issuedAt, ISSUED);
});

test("with nothing counted there is nothing to decide on, and the reason is the count's", () => {
  const none: ForecastOptions = { before: null, options: [], together: null, problem: "No model is shown for “Stretcher occupancy” at Hôpital général juif." };
  assert.throws(() => draft({ options: none }), refused("NOTHING_COUNTED", 400, /No model is shown/));
  assert.throws(() => draft({ forecast: null }), refused("NOTHING_COUNTED", 400));
  // An instant the forecast does not reach.
  assert.throws(() => draft({ at: new Date("2026-12-04T09:00:00.000Z") }), refused("NOTHING_COUNTED", 400));
});

test("only an action that was counted and would be ready in time can be recorded", () => {
  assert.throws(() => draft({ action: "divert" }), refused("ACTION_NOT_LISTED", 404, /does not apply at this unit/));
  assert.throws(() => draft({ action: "call-in-staff" }), refused("ACTION_NOT_COUNTED", 400, /“Call in staff” could not be counted on this forecast.*The twin does not hold what it acts on\./));
  assert.throws(() => draft({ action: "ward" }), refused("ACTION_NOT_IN_TIME", 400, /“Move patients up” declares no delay/));
  assert.throws(() => draft({ action: "late" }), refused("ACTION_NOT_IN_TIME", 400, /“Open a unit” takes 8 hours before it can apply: decided now, it would not be ready/));
});

test("a decision is recorded before its instant, or while its step is still running", () => {
  // 18:30: the step of 18:00 is running. What is ready at once still comes before its end.
  assert.equal(draft({ now: new Date("2026-12-03T18:30:00.000Z") }).aimedAt, "2026-12-03T18:00:00.000Z");
  assert.throws(() => draft({ now: new Date("2026-12-03T19:00:00.000Z") }), refused("INSTANT_PASSED", 400, /That step of the forecast is over/));
});

/** A database that answers the insert with an id, and every read with the rows given. */
function fakeDb(rows: unknown[]): { db: DbClient; calls: { sql: string; params: unknown[] }[] } {
  const calls: { sql: string; params: unknown[] }[] = [];
  const db = {
    query: async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      return { rows: sql.trimStart().startsWith("INSERT") ? [{ id: "d-1" }] : rows };
    },
  } as unknown as DbClient;
  return { db, calls };
}

const ROW = {
  id: "d-1",
  unit_instance_id: "u-1",
  unit_name: "Hôpital général juif",
  metric: "occupancy",
  metric_label: "Stretcher occupancy",
  metric_unit: "percent",
  aimed_at: new Date("2026-12-03T18:00:00.000Z"),
  step_seconds: 3600,
  model: "Chronos-2",
  issued_at: new Date(ISSUED),
  action_key: "open-stretchers",
  action_name: "Open overflow stretchers",
  approver: "Head nurse on duty",
  lead_hours: 3,
  counted: { before: COUNT.before, option: COUNT.options[0] },
  note: null,
  decided_by_name: "A person",
  decided_at: new Date("2026-12-03T14:10:00.000Z"),
  measured_value: null,
  measured_at: null,
};

test("a decision is written with the server's figures, and read back with the time its action would be ready", async () => {
  const { db, calls } = fakeDb([ROW]);
  const d = await insertForecastDecision(db, {
    projectId: "p-1",
    userId: "user-1",
    unit: { id: "u-1", name: "Hôpital général juif" },
    metric: { key: "occupancy", label: "Stretcher occupancy", unit: "percent" },
    note: null,
    draft: draft(),
  });
  const insert = calls[0]!;
  assert.match(insert.sql, /INSERT INTO app\.forecast_decision/);
  assert.deepEqual(insert.params.slice(0, 14), ["p-1", "u-1", "Hôpital général juif", "occupancy", "Stretcher occupancy", "percent", "2026-12-03T18:00:00.000Z", 3600, "Chronos-2", ISSUED, "open-stretchers", "Open overflow stretchers", "Head nurse on duty", 3]);
  assert.equal(JSON.parse(String(insert.params[14])).option.after.value, 218.7);
  assert.equal(insert.params[16], "user-1");
  // Decided at 14:10, three hours of delay: ready at 17:10.
  assert.equal(d.readyAt, "2026-12-03T17:10:00.000Z");
  assert.equal(d.decidedBy, "A person");
  // The instant has not come: nothing is set beside what was expected.
  assert.equal(d.measured, null);
});

test("the same action is recorded once for an instant on a forecast: a second one is refused, and any other failure is not hidden", async () => {
  const row = { projectId: "p-1", userId: "user-1", unit: { id: "u-1", name: "Hôpital général juif" }, metric: { key: "occupancy", label: "Stretcher occupancy", unit: "percent" }, note: null, draft: draft() };
  const failing = (err: unknown) => ({ query: async () => Promise.reject(err) }) as unknown as DbClient;
  await assert.rejects(
    insertForecastDecision(failing(Object.assign(new Error("duplicate key value violates unique constraint"), { code: "23505" })), row),
    refused("ALREADY_DECIDED", 409, /“Open overflow stretchers” is already recorded for that instant on this forecast/),
  );
  await assert.rejects(insertForecastDecision(failing(Object.assign(new Error("connection lost"), { code: "08006" })), row), /connection lost/);
});

test("once its instant has come, a decision is read with what the twin held then, and nothing is subtracted", async () => {
  const { db, calls } = fakeDb([
    { ...ROW, measured_value: 231.4, measured_at: new Date("2026-12-03T17:42:00.000Z") },
    // A reading can say the measure had no value: that is kept as it is, not as nothing kept.
    { ...ROW, id: "d-0", measured_value: null, measured_at: new Date("2026-12-02T17:42:00.000Z") },
  ]);
  const list = await listForecastDecisions(db, "p-1", "u-1");
  assert.deepEqual(calls[0]!.params, ["p-1", "u-1", 20]);
  // The reading in force at the instant: the last one written down at or before it, and only once it has come.
  assert.match(calls[0]!.sql, /t\.recorded_at <= d\.aimed_at AND d\.aimed_at <= NOW\(\)/);
  assert.match(calls[0]!.sql, /ORDER BY d\.decided_at DESC/);
  assert.deepEqual(list[0]!.measured, { value: 231.4, recordedAt: "2026-12-03T17:42:00.000Z" });
  assert.deepEqual(list[1]!.measured, { value: null, recordedAt: "2026-12-02T17:42:00.000Z" });
  // What was expected stays as it was counted.
  assert.equal(list[0]!.counted.option.after!.value, 218.7);
  assert.equal(list[0]!.counted.before.value, 260);
});

test("a decision keeps the hours the action was placed at, and refuses a place where it answers nothing", () => {
  const draft = (over: { from?: Date | null; until?: Date | null }) => draftForecastDecision({ options: COUNT, forecast: FORECAST, action: "open-stretchers", seen: ISSUED, at: PEAK, now: NOW, ...over });
  assert.deepEqual([draft({}).startsAt, draft({}).endsAt], [null, null]);
  // Three hours of delay from 14:10: asked for at 16:00, it is recorded from 17:10.
  const sooner = draft({ from: new Date("2026-12-03T16:00:00.000Z"), until: new Date("2026-12-03T22:00:00.000Z") });
  assert.deepEqual([sooner.startsAt, sooner.endsAt], ["2026-12-03T17:10:00.000Z", "2026-12-03T22:00:00.000Z"]);
  assert.equal(draft({ from: PEAK }).startsAt, PEAK.toISOString());
  for (const over of [{ from: new Date("2026-12-03T19:00:00.000Z") }, { until: PEAK }]) assert.throws(() => draft(over), (e: unknown) => e instanceof AppError && e.code === "ACTION_NOT_IN_PLACE");
});

test("closing a decision adds a date and changes nothing it recorded; the first one to close it is kept", async () => {
  const { db, calls } = fakeDb([{ ...ROW, closed_at: new Date("2026-12-03T19:20:00.000Z") }]);
  const d = await closeForecastDecision(db, "p-1", "d-1", "user-2");
  assert.match(calls[0]!.sql, /UPDATE app\.forecast_decision SET closed_at = NOW\(\), closed_by = \$3 WHERE project_id = \$1 AND id = \$2 AND closed_at IS NULL/);
  assert.deepEqual(calls[0]!.params, ["p-1", "d-1", "user-2"]);
  assert.equal(d.closedAt, "2026-12-03T19:20:00.000Z");
  assert.equal(d.counted.option.after!.value, 218.7);
  assert.equal(d.decidedBy, "A person");
  // One that is still followed says so.
  assert.equal((await listForecastDecisions(fakeDb([ROW]).db, "p-1", "u-1"))[0]!.closedAt, null);
  // Another project's decision is not found, whatever its identifier.
  await assert.rejects(closeForecastDecision(fakeDb([]).db, "p-2", "d-1", "user-2"), refused("DECISION_NOT_FOUND", 404));
});
