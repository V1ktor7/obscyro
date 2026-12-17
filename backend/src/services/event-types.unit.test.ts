import assert from "node:assert/strict";
import { test } from "node:test";

import type { DbClient } from "../lib/db.js";
import { EVENTS_MOST, capabilityOf, checkCapability, eventCapability, listEventTypes, readEvents, readStruck, strikesAt, struckOf, struckReadable, struckReads, type EventCapability } from "./event-types.js";
import { changedReads, type Def, type ForecastOption, type ForecastOptions } from "./forecast-options.js";
import { scenarioOf } from "./forecast-scenario.js";
import { stepAt, type ForecastRead, type FunctionReads } from "./function-types.js";

/** Events: objects with a start and an end, set on a forecast by a person, counted while they last and never after. */

const HOUR = 3_600_000;
const NOW = new Date("2026-12-17T19:00:00.000Z");
const UNIT = { id: "u", name: "Site A" };
const sum = (property: string) => ({ ofType: "Room", agg: "sum" as const, property });
const DEFS: Def[] = [
  { key: "on", label: "Patients", unit: "count", numerator: sum("on"), denominator: null },
  { key: "places", label: "Places", unit: "count", numerator: sum("places"), denominator: null },
  { key: "use", label: "Use", unit: "percent", numerator: sum("on"), denominator: sum("places") },
  { key: "waits", label: "Waits", unit: "count", numerator: sum("waits"), denominator: null },
];
const T1 = "3f0c9a52-6b1e-4a53-9d0b-2f3f6c1a7e10";
const T2 = "3f0c9a52-6b1e-4a53-9d0b-2f3f6c1a7e11";
const event = (over: Partial<EventCapability> = {}): EventCapability => ({ title: "name", about: null, start: "starts", end: "ends", where: "place", changes: { measure: "places", way: "takes", in: "units", amount: "closed" }, stated: null, ...over });
const TYPES = [
  { id: T1, name: "Closure", description: null, event: event() },
  { id: T2, name: "Wave", description: null, event: event({ changes: { measure: "on", way: "adds", in: "percent", amount: null } }) },
];

/** 40 patients on 50 places at every hour: 80 %. */
const forecastOf = (v: number): ForecastRead => ({ model: "m", step: "hour", origin: NOW.toISOString(), issuedAt: NOW.toISOString(), low: Array(24).fill(v - 10), likely: Array(24).fill(v), high: Array(24).fill(v + 10) });
const READS = {
  forecast: async (_: string, m: string) => (m === "use" ? forecastOf(80) : m === "on" ? forecastOf(40) : null),
  measureNow: async (_: string, m: string) => ({ value: { use: 80, on: 40, places: 50, waits: 3 }[m] ?? 0, ageSeconds: 0 }),
} as unknown as FunctionReads;
const at = (h: number) => NOW.getTime() + h * HOUR;
const struck = (text: string) => {
  const { said, placed } = struckOf(readStruck(text), TYPES, DEFS, "use");
  return { said, readsAt: struckReads({ reads: READS, defs: DEFS, unit: UNIT, placed, now: NOW }) };
};
const min = (h: number) => at(h) / 60_000;
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test("an event is counted at the hours it is there, and at no other", async () => {
  const { said, readsAt } = struck(`${T1}:10@${min(4)}~${min(8)}`);
  assert.deepEqual(said, [{ type: T1, name: "Closure", problem: null }]);
  const f = (await readsAt(at(0)).forecast("u", "use"))!;
  // Ten places fewer of fifty: 40 on 40. The ends of the range move with it.
  assert.deepEqual([f.likely[3], f.likely[4], f.likely[7], f.likely[8]], [80, 100, 100, 80]);
  near(f.low[4]!, 87.5);
  assert.equal(f.changed, true);
  // Another unit is not struck.
  assert.equal((await readsAt(at(5)).forecast("other", "use"))!.likely[5], 80);
  // What the ratio is counted over is read as the event leaves it, at the hours it is there.
  assert.deepEqual([(await readsAt(at(5)).measureNow("u", "places"))!.value, (await readsAt(at(9)).measureNow("u", "places"))!.value], [40, 50]);
});

test("a share multiplies, and two events at once add up", async () => {
  const { readsAt } = struck(`${T2}:25@${min(2)},${T1}:10@${min(6)}`);
  const f = (await readsAt(at(0)).forecast("u", "use"))!;
  // A quarter more patients: 50 on 50. Then ten places fewer: 50 on 40.
  assert.deepEqual([f.likely[1], f.likely[2], f.likely[6]], [80, 100, 125]);
  const twice = changedReads(READS, DEFS, UNIT, [{ measure: "on", by: 0, times: 1.5 }, { measure: "on", by: -10 }]);
  assert.equal((await twice.measureNow("u", "on"))!.value, 50);
});

test("an action is counted on what the event leaves", async () => {
  const { readsAt } = struck(`${T1}:10@${min(4)}~${min(8)}`);
  const open = { key: "open", name: "Open places", leadHours: 1, inTime: true, problem: null, changes: { measure: "places", label: "Places", by: 10 }, adds: null, assumed: [], follows: [] } as unknown as ForecastOption;
  const reads = readsAt(at(5));
  const before = stepAt((await reads.forecast("u", "use"))!, at(5))!;
  const options: ForecastOptions = { before: { value: before.likely, low: before.low, high: before.high, follows: [] }, options: [open], together: null, problem: null };
  const s = await scenarioOf({ options, asked: ["open"], functions: [], defs: DEFS, unit: UNIT, metric: "use", at: new Date(at(5)), reads, readsAt, now: NOW });
  // The ten places opened stand for the ten that closed: 40 on 50 again. Before and after it, 40 on 60.
  near(s.after!.value, 80);
  assert.deepEqual([s.steps[0]!.after.value, s.steps[5]!.before.value], [80, 100]);
  near(s.steps[2]!.after.value, (40 / 60) * 100);
  near(s.steps[5]!.after.value, 80);
  near(s.steps[9]!.after.value, (40 / 60) * 100);
});

test("with no event the reads are the ones given", () => {
  assert.equal(struck("").readsAt(at(3)), READS);
});

test("what cannot be counted is said, and changes nothing", async () => {
  const drawn = { id: T1, name: "Storm", event: event({ changes: null }) };
  const other = { id: T2, name: "Queue", event: event({ changes: { measure: "waits", way: "adds", in: "units", amount: null } }) };
  const { said, placed } = struckOf(readStruck(`${T1}:1@5,${T2}:1@5,${T2.replace("11", "12")}:1@5`), [drawn, other], DEFS, "use");
  assert.equal(placed.length, 0);
  assert.match(said[0]!.problem!, /does not say what it changes/);
  assert.match(said[1]!.problem!, /“Waits”, which “Use” is not counted from/);
  assert.match(said[2]!.problem!, /not in this project/);
  assert.match(struckOf([{ type: T1, amount: 1, from: 10, until: 5 }], TYPES, DEFS, "use").said[0]!.problem!, /end before it starts/);
});

test("events are written as a type, an amount and minutes", () => {
  assert.deepEqual(readStruck(`${T1}:2.5@10~20,${T2}:3@7`), [
    { type: T1, amount: 2.5, from: 600_000, until: 1_200_000 },
    { type: T2, amount: 3, from: 420_000, until: null },
  ]);
  for (const bad of ["x", `${T1}:-2@10`, `${T1}:2`, `${T1}:2@10~`, Array(EVENTS_MOST + 1).fill(`${T1}:2@10`).join(",")]) assert.equal(struckReadable(bad), false, bad);
  assert.equal(struckReadable(""), true);
});

test("a capability names properties the type has, a number, and a measure that is a count", () => {
  const schema = [{ key: "name", type: "string" }, { key: "starts", type: "string" }, { key: "ends", type: "string" }, { key: "place", type: "string" }, { key: "closed", type: "number" }];
  checkCapability(event(), schema, DEFS);
  assert.throws(() => checkCapability(event({ start: "begins" }), schema, DEFS), /"begins", which is not a property/);
  assert.throws(() => checkCapability(event({ end: "starts" }), schema, DEFS), /same property/);
  assert.throws(() => checkCapability(event({ changes: { measure: "use", way: "adds", in: "units", amount: null } }), schema, DEFS), /not a count or a total/);
  assert.throws(() => checkCapability(event({ changes: { measure: "places", way: "adds", in: "units", amount: "name" } }), schema, DEFS), /does not hold a number/);
  // Nothing said is kept as nothing said, and what no longer reads is no capability.
  assert.deepEqual(eventCapability.parse({ start: "starts" }), { title: null, about: null, start: "starts", end: null, where: null, changes: null, stated: null });
  assert.equal(capabilityOf({ begins: "x" }), null);
});

test("the events listed are those that strike the units asked about, as they were written", async () => {
  const objects = [
    { id: "1", type: T1, properties: { name: "Works", starts: "2026-12-20", ends: "2026-12-22T08:00", place: "site a ", closed: "6" } },
    { id: "2", type: T1, properties: { starts: "2026-12-21", place: "Site B" } },
    { id: "3", type: T1, properties: { name: "No start", place: "Site A" } },
    { id: "4", type: T2, properties: { starts: "2026-12-18T10:00:00Z", place: "" } },
  ];
  const db = { query: async (sql: string) => ({ rows: /object_instances/.test(sql) ? objects : TYPES }) } as unknown as DbClient;
  const r = await readEvents({ db, types: await listEventTypes(db, "p"), defs: DEFS, metric: "use", around: [UNIT] });
  assert.deepEqual(r.events, [
    { id: "1", type: T1, title: "Works", about: null, start: "2026-12-20", end: "2026-12-22T08:00", where: "site a", amount: 6 },
    { id: "4", type: T2, title: "Wave", about: null, start: "2026-12-18T10:00:00Z", end: null, where: null, amount: null },
  ]);
  assert.deepEqual(r.types.map((t) => [t.name, t.changes?.label, t.problem]), [["Closure", "Places", null], ["Wave", "Patients", null]]);
  assert.deepEqual([strikesAt("u", [UNIT]), strikesAt("Hôpital X", [{ id: "z", name: "hopital x" }]), strikesAt("Site B", [UNIT])], [true, true, false]);
});
