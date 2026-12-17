import assert from "node:assert/strict";
import { test } from "node:test";

import Fastify from "fastify";
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from "fastify-type-provider-zod";

import type { DbClient } from "../lib/db.js";
import { AppError } from "../lib/errors.js";
import errorHandler from "../plugins/error-handler.js";
import supplyRoutes from "../routes/supplies.js";
import { actionTypeDraft, readDraft, type ActionType } from "./action-types.js";
import { optionsOf, type ForecastOption } from "./forecast-options.js";
import { scenarioOf } from "./forecast-scenario.js";
import { readFunctionDraft, type ForecastRead, type FunctionReads, type FunctionType } from "./function-types.js";
import { addedBy, checkLevel, levelDraft, scenarioReads, suppliesOf, type LevelDraft } from "./supplies.js";

/**
 * Staff and supplies at a unit: a formula of the project says what is needed,
 * a person or the twin says what there is. Nothing is computed from a figure
 * that nobody gave, and an example stays an example.
 */

const HOUR = 3_600_000;
const NOW = new Date("2026-12-17T19:00:00.000Z");
const UNIT = { id: "3f0c9a52-6b1e-4a53-9d0b-2f3f6c1a7e10", name: "Site A" };
const formula = (label: string, per: number, says: string, held: unknown, expression = "ceil(patients / per)"): FunctionType =>
  readFunctionDraft(
    label.toLowerCase(),
    {
      label,
      description: "What a forecast asks for.",
      inputs: [{ name: "site", kind: "text", required: true, says: "The site.", min: null, max: null, choices: [] }, { name: "hours_ahead", kind: "number", required: true, says: "Hours.", min: 0, max: 72, choices: [] }],
      block: "formula",
      config: { values: [{ name: "patients", measure: "on", at: "ahead" }, { name: "per", assumed: per, says }], expression, as: "needed", unit: { input: "site" }, hoursAhead: { input: "hours_ahead" }, held },
      active: true,
    },
    new Set(),
  );
const NURSES = formula("Nurses", 4, "one nurse for 4 patients", { kind: "staff" });
const GOWNS = formula("Gowns", 6, "6 gowns a patient and a shift", { kind: "stock", perHours: 8, deliveryHours: 24 }, "patients * per");

const forecast = (likely: number): ForecastRead => ({ model: "Chronos-2", step: "hour", origin: NOW.toISOString(), issuedAt: NOW.toISOString(), low: Array(48).fill(likely - 8), likely: Array(48).fill(likely), high: Array(48).fill(likely + 8) });
const reads = (over: Partial<FunctionReads> = {}) => ({ forecast: async (_u: string, m: string) => (m === "on" ? forecast(40) : null), measureNow: async () => null, ...over }) as unknown as FunctionReads;
const db = { query: async () => assert.fail("no reading is asked for here") } as unknown as DbClient;
const level = (v: unknown, basis: "reported" | "example" = "example", at = NOW) => ({ function_key: "", level: v, basis, counted_at: at, note: null, recorded_by_name: "A person", recorded_at: at });
const read = (types: FunctionType[], levels: [string, ReturnType<typeof level>][], over: Partial<Parameters<typeof suppliesOf>[0]> = {}) =>
  suppliesOf({ db, project: { id: "p", organizationId: "o" }, types, unit: UNIT, metric: "on", reads: reads(), levels: new Map(levels), zone: "America/Toronto", now: NOW, ...over });

test("staff: each shift ahead is held against what was typed for it, and an example says so", async () => {
  const [n] = await read([NURSES], [["nurses", level({ night: 10, day: 12, evening: 7 })]]);
  assert.deepEqual([n!.kind, n!.has!.basis, n!.assumed], ["staff", "example", ["one nurse for 4 patients"]]);
  // 40 patients, one nurse for 4: 10. The evening has 7.
  assert.deepEqual([n!.worst!.shift, n!.worst!.need, n!.worst!.short], ["evening", { value: 10, low: 8, high: 12 }, { value: 3, low: 1, high: 5 }]);
});

test("with nothing typed, what is needed is given and nothing is said to be missing", async () => {
  const [n, g] = await read([NURSES, GOWNS], []);
  assert.deepEqual([n!.has, n!.worst, n!.shifts[0]!.need.value, n!.shifts[0]!.short], [null, null, 10, null]);
  assert.deepEqual([g!.has, g!.stock], [null, null]);
  // A figure taken back is nobody's figure.
  assert.equal((await read([NURSES], [["nurses", level(null)]]))[0]!.has, null);
});

test("a stock is followed to the hour it runs out, and what the twin reads comes before what was typed", async () => {
  // 40 patients, 6 gowns each a shift: 30 an hour.
  const [g] = await read([GOWNS], [["gowns", level({ quantity: 900 }, "reported")]]);
  assert.deepEqual([g!.has!.basis, g!.stock!.runsOut!.at, g!.stock!.orderBy!.at], ["reported", new Date(NOW.getTime() + 30 * HOUR).toISOString(), new Date(NOW.getTime() + 6 * HOUR).toISOString()]);
  const read2 = formula("Gowns", 6, "6 gowns", { kind: "stock", perHours: 8, deliveryHours: null, measure: "gowns_left" }, "patients * per");
  const [m] = await read([read2], [["gowns", level({ quantity: 900 })]], { reads: reads({ measureNow: async () => ({ value: 300, ageSeconds: 0 }) }) });
  assert.deepEqual([m!.has!.basis, m!.has!.quantity, m!.stock!.orderBy], ["measured", 300, null]);
});

test("without a forecast there is no figure, and the reason is said", async () => {
  const [n] = await read([NURSES], [["nurses", level({ night: 1, day: 1, evening: 1 })]], { reads: reads({ forecast: async () => null }) });
  assert.match(n!.problem!, /No model is shown/);
  assert.deepEqual(n!.shifts, []);
  // A formula that is not held against anything is not in this list at all.
  assert.deepEqual(await read([formula("Plain", 4, "x", undefined)], []), []);
});

test("with a scenario, a shift is lighter only once the action is ready", async () => {
  const defs = [{ key: "on", label: "Patients", unit: "count" as const, numerator: { agg: "sum" as const, ofType: "S", property: "n" }, denominator: null }];
  const option = { key: "move", leadHours: 10, changes: { measure: "on", label: "Patients", by: -20 } } as unknown as ForecastOption;
  const r = reads();
  const [n] = await read([NURSES], [["nurses", level({ night: 7, day: 7, evening: 7 })]], { readsAt: scenarioReads({ options: [option], placed: [{ key: "move", from: NOW.getTime() + 10 * HOUR, until: null }], reads: r, defs, unit: UNIT, now: NOW }) });
  // Ready at midnight: the evening still needs 10, the night 5.
  assert.deepEqual(n!.shifts.slice(0, 3).map((s) => [s.shift, s.need.value]), [["day", 10], ["evening", 10], ["night", 5]]);
});

const CALL: ActionType = { key: "call-in", name: "Call in nurses", description: "", effect: "supply", bounds: { supply: "nurses", maxAmount: 3, every: false, sites: null }, leadHours: 4, sizedBy: null, approver: "The head nurse", uses: [], stated: null, active: true, builtIn: false, declared: true };

test("an action that adds staff is counted against what will be missing, and leaves the measure as it is", async () => {
  const ask = (over: Partial<ActionType> = {}) => optionsOf({ actions: [{ ...CALL, ...over } as ActionType], functions: [NURSES], defs: [], unit: UNIT, around: new Set([UNIT.id]), metric: "on", at: new Date(NOW.getTime() + 2 * HOUR), reads: reads(), now: NOW });
  const { options, together } = await ask();
  const [o] = options;
  assert.deepEqual(o!.adds, { supply: "nurses", label: "Nurses", kind: "staff", by: 3, every: false });
  assert.deepEqual([o!.after!.value, o!.changes, o!.sizeUnit, o!.assumed], [40, null, "people", ["3 people, the most this type declares"]]);
  // Four hours is after the instant asked about, and before the forecast ends: it can still fill a shift.
  assert.deepEqual([o!.inTime, together], [true, null]);
  assert.equal((await ask({ leadHours: 48 })).options[0]!.inTime, false);
  assert.match((await ask({ bounds: { supply: "gone", maxAmount: 3, every: false, sites: null } } as Partial<ActionType>)).options[0]!.problem!, /no staff and no stock/);
  assert.match((await ask({ bounds: { supply: "nurses", maxAmount: null, every: false, sites: null } } as Partial<ActionType>)).options[0]!.problem!, /no size/);

  // In a scenario it is counted, the measure does not move, and the shift furthest short gets the people.
  const { options: all } = { options: await ask() };
  const s = await scenarioOf({ options: all, asked: ["call-in"], functions: [NURSES], defs: [], unit: UNIT, metric: "on", at: new Date(NOW.getTime() + 2 * HOUR), reads: reads(), now: NOW });
  assert.deepEqual([s.of, s.left, s.after!.value], [["call-in"], [], 40]);
  const adds = addedBy(all.options, s.placed.map((p) => ({ key: p.key, from: Date.parse(p.from) })));
  assert.deepEqual(adds, [{ supply: "nurses", by: 3, every: false, readyAt: NOW.getTime() + 4 * HOUR }]);
  const [n] = await read([NURSES], [["nurses", level({ night: 7, day: 12, evening: 9 })]], { adds });
  assert.deepEqual(n!.shifts.slice(0, 3).map((x) => [x.shift, x.added, x.short!.value]), [["day", 0, 0], ["evening", 0, 1], ["night", 3, 0]]);
});

test("an action type that adds names a formula held against what a hospital has", () => {
  const draft = (bounds: object) => readDraft(actionTypeDraft.parse({ name: "Call in nurses", effect: "supply", bounds }), [NURSES, formula("Plain", 4, "x", undefined)]);
  assert.deepEqual(draft({ supply: "nurses", maxAmount: 3 }).bounds, { supply: "nurses", maxAmount: 3, every: false, sites: null });
  const invalid = (bounds: object, says: RegExp) => assert.throws(() => draft(bounds), says);
  invalid({}, /which staff or which stock/);
  invalid({ supply: "plain" }, /not held against/);
  invalid({ supply: "gone" }, /not held against/);
  invalid({ supply: "nurses", maxAmount: 0 }, /bounds cannot be read/);
});

const draft = (over: Partial<LevelDraft>): LevelDraft => levelDraft.parse({ unit: UNIT.id, function: "nurses", level: { night: 1, day: 1, evening: 1 }, basis: "example", ...over });
const refused = (over: Partial<LevelDraft>, code: string) => assert.throws(() => checkLevel(draft(over), [NURSES, GOWNS, formula("Plain", 4, "x", undefined)], NOW), (e: unknown) => e instanceof AppError && e.code === code);

test("what is typed has to be of the kind the formula counts, and a count is past and fresh", () => {
  assert.equal(checkLevel(draft({}), [NURSES], NOW).held.kind, "staff");
  refused({ level: { quantity: 4 } }, "LEVEL_KIND");
  refused({ function: "gowns" }, "LEVEL_KIND");
  refused({ level: { night: null, day: null, evening: null } }, "LEVEL_EMPTY");
  refused({ function: "plain" }, "NOT_HELD");
  refused({ function: "nothing" }, "FUNCTION_TYPE_NOT_FOUND");
  refused({ function: "gowns", level: { quantity: 4 }, countedAt: new Date(NOW.getTime() + HOUR).toISOString() }, "COUNTED_LATER");
  refused({ function: "gowns", level: { quantity: 4 }, countedAt: new Date(NOW.getTime() - 31 * 24 * HOUR).toISOString() }, "COUNTED_TOO_LONG_AGO");
});

test("only a formula that reads a forecast is held against what a hospital has, and a stock says its hours", () => {
  assert.throws(() => formula("Bad", 1, "x", { kind: "stock" }), /over how many hours/);
  assert.throws(() => formula("Bad", 1, "x", { kind: "patients" }));
});

test("the routes compile, and a figure says whether it is real", async () => {
  const app = Fastify().withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorateRequest("apiKey", null);
  await app.register(errorHandler);
  await app.register(supplyRoutes, { prefix: "/v1" });
  await app.ready();
  const post = (payload: object) => app.inject({ method: "POST", url: "/v1/ontology/mtl/supplies/levels", payload });
  const good = { unit: UNIT.id, function: "nurses", level: { night: 1, day: 2, evening: 3 }, basis: "example" };
  assert.equal((await post(good)).statusCode, 401);
  assert.equal((await post({ ...good, basis: undefined })).statusCode, 400);
  assert.equal((await post({ ...good, level: { night: 1.5, day: 2, evening: 3 } })).statusCode, 400);
  assert.equal((await post({ ...good, level: { quantity: -1 } })).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: `/v1/ontology/mtl/supplies?unit=${UNIT.id}` })).statusCode, 400);
  await app.close();
});
