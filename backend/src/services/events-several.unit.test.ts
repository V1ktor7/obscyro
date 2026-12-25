import assert from "node:assert/strict";
import { test } from "node:test";

import Fastify from "fastify";
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from "fastify-type-provider-zod";

import errorHandler from "../plugins/error-handler.js";
import eventTypeRoutes from "../routes/event-types.js";
import { ToolError } from "./analyst-tools.js";
import { groupsOf, strikeUnits, writtenOn, type Known } from "./events-several.js";
import { readStruck, type EventCapability } from "./event-types.js";
import type { Def } from "./forecast-options.js";
import type { FunctionReads } from "./function-types.js";
import { habitOf, usualAhead } from "./usual.js";

/** One event at several units: each counted as if it were opened alone, and held against its own past. */

const HOUR = 3_600_000;
const NOW = new Date("2026-12-17T19:00:00.000Z");
const sum = (property: string) => ({ ofType: "Room", agg: "sum" as const, property });
const DEFS: Def[] = [
  { key: "on", label: "Patients", unit: "count", numerator: sum("on"), denominator: null },
  { key: "places", label: "Places", unit: "count", numerator: sum("places"), denominator: null },
  { key: "use", label: "Use", unit: "percent", numerator: sum("on"), denominator: sum("places") },
];
const WAVE = "3f0c9a52-6b1e-4a53-9d0b-2f3f6c1a7e11";
const event = { title: "name", about: null, start: "starts", end: "ends", where: null, changes: { measure: "on", way: "adds", in: "percent", amount: null }, stated: null } as EventCapability;
const TYPES = [{ id: WAVE, name: "Wave", event }, { id: "3f0c9a52-6b1e-4a53-9d0b-2f3f6c1a7e12", name: "Drawn", event: { ...event, changes: null } }];
/** Two units that live at two levels: 150 % and 70 %. */
const USE: Record<string, number> = { high: 150, low: 70 };
const READS = {
  forecast: async (u: string, m: string) => {
    if (u === "broken") throw new ToolError("It has no reading of its places.");
    const v = USE[u];
    if (m !== "use" || v === undefined) return null;
    const all = Array<number>(24).fill(v);
    return { model: "m", step: "hour", origin: NOW.toISOString(), issuedAt: NOW.toISOString(), low: all, likely: all, high: all };
  },
  measureNow: async (u: string, m: string) => ({ value: { use: USE[u] ?? 0, on: USE[u] ?? 0, places: 100 }[m] ?? 0, ageSeconds: 0 }),
} as unknown as FunctionReads;
const minute = (h: number) => (NOW.getTime() + h * HOUR) / 60_000;
const strike = (asked: [string, string][], known: Known | null = null) =>
  strikeUnits({ asked: asked.map(([unit, events]) => ({ unit, events: readStruck(events) })), nameOf: (id) => (id === "gone" ? null : `Site ${id}`), reads: READS, types: TYPES, defs: DEFS, metric: "use", now: NOW, known });

/** Thirty days hour by hour up to now, moving by five from one day to the next around a level. */
const DAYS = 30;
const FROM = NOW.getTime() - DAYS * 24 * HOUR;
const around = (level: number, last = 0) => Array.from({ length: DAYS * 24 + 1 }, (_, i) => (i > DAYS * 24 - last ? 999 : level + ((Math.floor(i / 24) % 3) - 1) * 5));

test("each unit takes its own amount, and only while the event is there", async () => {
  const [a, b] = await strike([["high", `${WAVE}:20@${minute(2)}~${minute(4)}`], ["low", `${WAVE}:50@${minute(2)}~${minute(4)}`]]);
  assert.deepEqual([a!.name, a!.before.slice(0, 5), a!.after.slice(0, 5)], ["Site high", [150, 150, 150, 150, 150], [150, 150, 180, 180, 150]]);
  assert.deepEqual([b!.after.slice(1, 5), b!.origin, b!.step, b!.problem], [[70, 105, 105, 70], NOW.toISOString(), "hour", null]);
});

test("a unit that cannot be counted says why, and stops no other", async () => {
  const one = `${WAVE}:20@${minute(2)}`;
  const out = await strike([["gone", one], ["none", one], ["broken", one], ["low", `${TYPES[1]!.id}:20@${minute(2)}`], ["low", one]]);
  assert.deepEqual(out.map((u) => u.problem), ["It is not in this project.", "Nothing is forecast there.", "It has no reading of its places.", "Its type does not say what it changes: it is drawn, and not counted.", null]);
  assert.deepEqual(out[1]!.after, []);
  assert.equal(out[4]!.after[2], 84);
});

test("a unit is held against its own past: the highest one is not the most unusual", async () => {
  const habit = habitOf(new Map([["high", around(150)], ["low", around(70)]]), FROM, NOW.getTime());
  const known: Known = { habit, limits: { low: -3, high: 3 }, upto: NOW.getTime() };
  const [a, b, c] = await strike([["high", `${WAVE}:5@${minute(2)}`], ["low", `${WAVE}:25@${minute(2)}`], ["none", `${WAVE}:5@${minute(2)}`]], known);
  // 157 % where 150 % is the rule is nothing; 87 % where 70 % is the rule has not been seen.
  assert.ok(a!.after[2]! < a!.usual!.high[2]!, `${a!.after[2]} is usual under ${a!.usual!.high[2]}`);
  assert.ok(b!.after[2]! > b!.usual!.high[2]! && b!.before[2]! < b!.usual!.high[2]!);
  assert.equal(b!.usual!.high.length, 24);
  assert.equal(c!.usual, null);
  // With no habit to hold it against, the figures stay, and nothing is said of what is usual.
  assert.equal((await strike([["low", `${WAVE}:25@${minute(2)}`]]))[0]!.usual, null);
});

test("what is usual ahead is read from what was known then, and from nothing after", () => {
  // Twelve hours of nonsense, read after the moment the question is asked from.
  const habit = habitOf(new Map([["low", around(70, 12)]]), FROM, NOW.getTime());
  const then = NOW.getTime() - 13 * HOUR;
  const own = usualAhead(habit, { low: -3, high: 3 }, "low", then, 48, then)!;
  assert.ok(own.high.every((v) => v !== null && v < 100), "nothing read after the moment counts");
  assert.ok(own.low.every((v, i) => v! < 70 && own.high[i]! > 70));
  // Never under zero, and nothing for a unit nobody read, or read for too few days.
  assert.deepEqual(usualAhead(habit, { low: -90, high: 3 }, "low", then, 1, then)!.low, [0]);
  assert.equal(usualAhead(habit, { low: -3, high: 3 }, "other", then, 4, then), null);
  assert.equal(usualAhead(habitOf(new Map([["new", around(70).slice(0, 72)]]), FROM, FROM + 72 * HOUR), { low: -3, high: 3 }, "new", FROM + 72 * HOUR, 4, FROM + 72 * HOUR), null);
});

test("the units make their own groups, from what several of them share", () => {
  const unit = (id: string, region: string, code: string, extra: object = {}) => ({ id, properties: { name: `Site ${id}`, region, region_code: code, updated: "2026-07-02", beds: 4, ...extra } });
  const out = groupsOf([unit("a", "North", "01"), unit("b", "North", "01"), unit("c", "South", "02"), unit("d", "South", "02", { region: " South " }), unit("e", "", "", { region: "East", region_code: "03" }), unit("f", "East", "03")]);
  // Not the names, all different; not the date, the same for all; and one group for a code and its name.
  assert.deepEqual(out, [{ by: "region", groups: [{ name: "East", units: ["e", "f"] }, { name: "North", units: ["a", "b"] }, { name: "South", units: ["c", "d"] }] }]);
  assert.deepEqual(groupsOf([unit("a", "North", "01"), unit("b", "South", "02")]), []);
  // Written on four of nine, it does not cut the network.
  const few = ["a", "b", "c", "d", "e", "f", "g", "h", "i"].map((id, i) => ({ id, properties: i < 4 ? { status: i < 2 ? "one" : "two" } : {} }));
  assert.deepEqual(groupsOf(few), []);
});

test("a unit is grouped by what is written on the place it is at, under the names of the ontology", () => {
  const ward = { properties: { name: "Emergency", floor: "1", region: "old" }, property_schema: [{ key: "floor", label: "Floor" }] };
  const building = { properties: { name: "General", region: "North" }, property_schema: [{ key: "region", label: " " }, { key: "name" }] };
  assert.deepEqual(writtenOn([ward, building]), { name: "General", Floor: "1", region: "North" });
  assert.deepEqual(writtenOn([{ properties: null, property_schema: null }]), {});
});

test("the route takes units with their events, and refuses what it cannot read", async () => {
  const app = Fastify().withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorateRequest("apiKey", null);
  await app.register(errorHandler);
  await app.register(eventTypeRoutes, { prefix: "/v1" });
  await app.ready();
  const unit = "5f0c1a3e-8b1d-4c56-9a44-0b6d2f1e7a90";
  const ask = async (payload: object) => (await app.inject({ method: "POST", url: "/v1/ontology/mtl/forecasts/with-events/units", payload })).statusCode;
  const events = `${WAVE}:20@${minute(2)}`;
  assert.equal(await ask({ metric: "use", units: [] }), 400);
  assert.equal(await ask({ metric: "use", units: [{ unit, events: "a storm on Monday" }] }), 400);
  assert.equal(await ask({ metric: "use", units: [{ unit: "Site A", events }] }), 400);
  // Well written, it goes as far as asking who is there.
  assert.equal(await ask({ metric: "use", units: [{ unit, events }] }), 401);
  await app.close();
});
