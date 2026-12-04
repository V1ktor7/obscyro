import assert from "node:assert/strict";
import { test } from "node:test";

import { followsForecast, followsOf } from "./forecast-follows.js";
import { functionTypeDraft, readFunctionDraft, type ForecastRead, type FunctionReads, type FunctionType } from "./function-types.js";

/**
 * What follows from a forecast.
 *
 * One emergency room: 53 functional stretchers, read an hour ago, and a shown
 * model that forecasts its occupancy at 250% at 15:00 (20:00 UTC), between
 * 203% and 294%. Two formulas of the project follow that forecast; a third
 * reads another measure, and a fourth is switched off.
 */
const NOW = new Date("2026-12-03T14:15:00.000Z");
const AT = new Date("2026-12-03T20:00:00.000Z");
const UNIT = { id: "u-hgj", name: "Hôpital général juif" };

const FORECAST: ForecastRead = {
  model: "Chronos-2",
  step: "hour",
  origin: "2026-12-03T14:00:00.000Z",
  issuedAt: "2026-12-03T12:29:00.000Z",
  low: [160, 170, 180, 190, 195, 200, 203],
  likely: [192, 200, 215, 228, 240, 246, 250],
  high: [230, 240, 255, 270, 280, 290, 294],
};

function reads(over: Partial<FunctionReads> = {}): FunctionReads {
  const never = async (): Promise<never> => {
    throw new Error("not read by a formula over measures");
  };
  return {
    objects: never,
    units: async () => [UNIT],
    standing: never,
    metrics: async () => [],
    history: never,
    datasets: never,
    rows: never,
    measureNow: async (unitId, metric) => (unitId === UNIT.id && metric === "functional_stretchers" ? { value: 53, ageSeconds: 3600 } : null),
    forecast: async (unitId, metric) => (unitId === UNIT.id && metric === "occupancy" ? FORECAST : null),
    ...over,
  };
}

const SITE_AND_HOURS = [
  { name: "site", kind: "text", says: "The site, by its name." },
  { name: "hours_ahead", kind: "number", says: "How many hours ahead of now.", min: 0, max: 72 },
];
const AHEAD = { unit: { input: "site" }, hoursAhead: { input: "hours_ahead" } };
const READ = [
  { name: "functional", measure: "functional_stretchers", at: "latest" },
  { name: "occupancy_ahead", measure: "occupancy", at: "ahead" },
];
const declare = (key: string, over: Record<string, unknown>): FunctionType =>
  readFunctionDraft(key, functionTypeDraft.parse({ label: key, description: "What follows from the forecast of the stretchers' occupancy.", inputs: SITE_AND_HOURS, block: "formula", ...over }), new Set());

const BEYOND = declare("patients_beyond", {
  label: "Patients beyond its stretchers",
  config: { values: READ, expression: "round(occupancy_ahead / 100 * functional - functional)", as: "patients_beyond", ...AHEAD },
});
const NURSES = declare("nurses_needed", {
  label: "Nurses needed, evening shift",
  config: { values: [...READ, { name: "patients_per_nurse", assumed: 5, says: "1 nurse for 5 patients" }], expression: "ceil(occupancy_ahead / 100 * functional / patients_per_nurse)", as: "nurses", ...AHEAD },
});
const OTHER = declare("waiting_ahead", {
  label: "Waiting, ahead",
  config: { values: [{ name: "w", measure: "waiting", at: "ahead" }], expression: "w", as: "waiting", ...AHEAD },
});
const OFF = { ...BEYOND, key: "patients_beyond_off", active: false } as FunctionType;
const NOW_ONLY = declare("stretchers_now", {
  inputs: [SITE_AND_HOURS[0]],
  config: { values: [{ name: "functional", measure: "functional_stretchers", at: "latest" }], expression: "functional", as: "stretchers", unit: { input: "site" } },
});

test("a formula follows a forecast when one of its names reads that measure ahead, and it is on", () => {
  assert.equal(followsForecast(BEYOND, "occupancy"), true);
  assert.equal(followsForecast(BEYOND, "waiting"), false);
  assert.equal(followsForecast(OTHER, "occupancy"), false);
  assert.equal(followsForecast(OFF, "occupancy"), false);
  // Reading a measure as it stands now is not following its forecast.
  assert.equal(followsForecast(NOW_ONLY, "functional_stretchers"), false);
});

test("what follows is each such formula run at the site and the instant on screen, with the range and what it rests on", async () => {
  const out = await followsOf([BEYOND, OTHER, NURSES, OFF, NOW_ONLY], UNIT, "occupancy", AT, reads(), NOW);
  assert.deepEqual(out, [
    {
      key: "patients_beyond",
      label: "Patients beyond its stretchers",
      formula: "round(occupancy_ahead / 100 * functional - functional)",
      value: 80,
      low: 55,
      high: 103,
      restsOn: [
        { name: "functional", is: "measured", value: 53, measure: "functional_stretchers" },
        { name: "occupancy_ahead", is: "forecast", value: 250, measure: "occupancy" },
      ],
      assumed: [],
      problem: null,
    },
    {
      key: "nurses_needed",
      label: "Nurses needed, evening shift",
      formula: "ceil(occupancy_ahead / 100 * functional / patients_per_nurse)",
      value: 27,
      low: 22,
      high: 32,
      restsOn: [
        { name: "functional", is: "measured", value: 53, measure: "functional_stretchers" },
        { name: "occupancy_ahead", is: "forecast", value: 250, measure: "occupancy" },
        { name: "patients_per_nurse", is: "assumed", value: 5, says: "1 nurse for 5 patients" },
      ],
      assumed: ["1 nurse for 5 patients"],
      problem: null,
    },
  ]);
});

test("a formula that cannot be run is listed with why, and carries no figure", async () => {
  // No model is shown for this unit: the formula is refused, and the refusal is what the screen says.
  const [none] = await followsOf([BEYOND], UNIT, "occupancy", AT, reads({ forecast: async () => null }), NOW);
  assert.deepEqual([none!.value, none!.low, none!.high, none!.restsOn, none!.assumed], [null, null, null, [], []]);
  assert.match(none!.problem!, /no model is shown for "occupancy" at Hôpital général juif/);
  // The instant on screen is past what the model forecast.
  const [late] = await followsOf([BEYOND], UNIT, "occupancy", new Date("2026-12-05T20:00:00.000Z"), reads(), NOW);
  assert.match(late!.problem!, /gives no value for 2026-12-05T20:00:00.000Z/);
});

test("a screen gives a site and an instant, and nothing else: a formula that asks for more says so", async () => {
  const asks = declare("beyond_a_share", {
    inputs: [...SITE_AND_HOURS, { name: "share", kind: "number", says: "The share of stretchers counted.", min: 0, max: 1 }],
    config: { values: READ, expression: "occupancy_ahead / 100 * functional * share", as: "x", ...AHEAD },
  });
  const [out] = await followsOf([asks], UNIT, "occupancy", AT, reads(), NOW);
  assert.equal(out!.value, null);
  assert.match(out!.problem!, /It takes "share", which this screen has no value for/);
});

test("a failure of ours is not passed off as a refusal", async () => {
  const broken = reads({
    measureNow: async () => {
      throw new Error("connection lost");
    },
  });
  await assert.rejects(followsOf([BEYOND], UNIT, "occupancy", AT, broken, NOW), /connection lost/);
});
