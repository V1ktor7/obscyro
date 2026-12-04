import assert from "node:assert/strict";
import { test } from "node:test";

import { AROUND_MOST, aroundOf } from "./forecast-around.js";
import type { ForecastRead, FunctionReads } from "./function-types.js";
import type { PlacedUnit } from "./investigation.js";

/**
 * Around a site, at the hour of a forecast.
 *
 * One emergency room forecast at 250% at 15:00 (20:00 UTC), and the rooms
 * near it: one forecast with room, one read with room and not forecast, one
 * forecast past full, one that does not report the measure, and others
 * further away.
 */
const AT = new Date("2026-12-04T20:00:00.000Z");

const sum = (property: string) => ({ ofType: "Urgence", agg: "sum" as const, property });
const DEFS = [
  { key: "occupancy", label: "Stretcher occupancy", unit: "percent" as const, numerator: sum("occupied"), denominator: sum("functional") },
  { key: "functional_stretchers", label: "Functional stretchers", unit: "count" as const, numerator: sum("functional") },
  { key: "occupied_stretchers", label: "Stretchers occupied", unit: "count" as const, numerator: sum("occupied") },
  { key: "waiting", label: "Waiting to be seen", unit: "count" as const, numerator: sum("waiting") },
];

const forecastOf = (likely: number, low: number, high: number): ForecastRead => ({
  model: "Chronos-2",
  step: "hour",
  origin: "2026-12-04T14:00:00.000Z",
  issuedAt: "2026-12-04T12:29:00.000Z",
  // The step that holds 20:00 UTC is the seventh.
  low: [null, null, null, null, null, null, low],
  likely: [null, null, null, null, null, null, likely],
  high: [null, null, null, null, null, null, high],
});

interface Room {
  name: string;
  at: [number, number];
  functional?: number;
  occupancy?: number;
  occupied?: number;
  waiting?: number;
  forecast?: ForecastRead;
}

const ROOMS: Record<string, Room> = {
  hgj: { name: "Hôpital général juif", at: [45.497, -73.629], functional: 53, occupancy: 192, forecast: forecastOf(250, 203, 294) },
  verdun: { name: "Hôpital de Verdun", at: [45.461, -73.571], functional: 24, occupancy: 88, forecast: forecastOf(79, 70, 90) },
  cardio: { name: "Institut de cardiologie", at: [45.574, -73.578], functional: 19, occupancy: 74 },
  chum: { name: "CHUM", at: [45.511, -73.557], functional: 60, occupancy: 140, forecast: forecastOf(150, 130, 170) },
  clinic: { name: "Clinique sans civières", at: [45.5, -73.62], waiting: 4 },
  lasalle: { name: "Hôpital de LaSalle", at: [45.43, -73.63], functional: 20, occupancy: 100 },
  lakeshore: { name: "Hôpital du Lakeshore", at: [45.45, -73.83], functional: 30, occupancy: 50 },
  sorel: { name: "Hôtel-Dieu de Sorel", at: [46.04, -73.11], functional: 25, occupancy: 60 },
  quebec: { name: "CHU de Québec", at: [46.81, -71.22], functional: 70, occupancy: 60 },
};

const placedFor = (metric: string, rooms: Record<string, Room> = ROOMS): PlacedUnit[] =>
  Object.entries(rooms).map(([id, r]) => ({
    id,
    name: r.name,
    latitude: r.at[0],
    longitude: r.at[1],
    measures: metric === "occupancy" ? r.occupancy !== undefined : metric === "waiting" ? r.waiting !== undefined : false,
  }));

const readsOf = (rooms: Record<string, Room> = ROOMS): Pick<FunctionReads, "measureNow" | "forecast"> => ({
  async measureNow(unitId, metric) {
    const r = rooms[unitId];
    const value = !r ? undefined : metric === "occupancy" ? r.occupancy : metric === "functional_stretchers" ? r.functional : metric === "occupied_stretchers" ? r.occupied : metric === "waiting" ? r.waiting : undefined;
    return value === undefined ? null : { value, ageSeconds: 3600 };
  },
  async forecast(unitId, metric) {
    return metric === "occupancy" ? (rooms[unitId]?.forecast ?? null) : null;
  },
});

const around = (unit: string, metric = "occupancy", rooms: Record<string, Room> = ROOMS) =>
  aroundOf({ unit: { id: unit, name: rooms[unit]!.name }, metric, at: AT, defs: DEFS, placed: placedFor(metric, rooms), reads: readsOf(rooms) });

test("the nearest units that report the measure are read, nearest first, and no more than a few", async () => {
  const out = await around("hgj");
  assert.equal(out.placed, true);
  assert.equal(out.units.length, AROUND_MOST);
  assert.deepEqual(
    out.units.map((u) => u.id),
    ["chum", "verdun", "lasalle", "cardio", "lakeshore"],
  );
  // Nearest first: a reading order, whatever room each has.
  const kms = out.units.map((u) => u.km!);
  assert.deepEqual(kms, [...kms].sort((x, y) => x - y));
  // A place that does not report the measure is not a neighbour for it, however near.
  assert.equal(out.units.some((u) => u.id === "clinic"), false);
  // The unit asked about is read too, and is not its own neighbour.
  assert.equal(out.here.id, "hgj");
  assert.equal(out.here.km, null);
  assert.equal(out.units.some((u) => u.id === "hgj"), false);
});

test("room is counted on the forecast for the instant, in whole units, from what the measure is counted over", async () => {
  const out = await around("hgj");
  const verdun = out.units.find((u) => u.id === "verdun")!;
  assert.deepEqual(verdun.now, { value: 88, ageSeconds: 3600 });
  assert.deepEqual(verdun.ahead, { value: 79, low: 70, high: 90, model: "Chronos-2", issuedAt: "2026-12-04T12:29:00.000Z" });
  assert.deepEqual(verdun.over, { label: "Functional stretchers", value: 24 });
  // 24 stretchers at 79%: 5.04 free, so room for 5. On the reading (88%) it would have been 2.
  assert.equal(verdun.room, 5);
  assert.equal(verdun.roomOn, "forecast");
  assert.equal(verdun.why, null);
});

test("a unit nothing forecasts is counted on its last reading, and says so", async () => {
  const out = await around("hgj");
  const cardio = out.units.find((u) => u.id === "cardio")!;
  assert.equal(cardio.ahead, null);
  // 19 stretchers at 74%: 4.94 free. Part of a stretcher is not room.
  assert.equal(cardio.room, 4);
  assert.equal(cardio.roomOn, "measured");
});

test("past full there is no room, and never less than none", async () => {
  const out = await around("hgj");
  assert.equal(out.here.room, 0);
  assert.equal(out.here.roomOn, "forecast");
  assert.equal(out.units.find((u) => u.id === "chum")!.room, 0);
  // Exactly full is no room either.
  assert.equal(out.units.find((u) => u.id === "lasalle")!.room, 0);
  // Verdun (5), cardiologie (4) and Lakeshore (15) have room; CHUM and LaSalle have none.
  assert.equal(out.units.find((u) => u.id === "lakeshore")!.room, 15);
  assert.equal(out.withRoom, 3);
});

test("a product that should be whole is not lost to a hair", async () => {
  // 24 × (1 − 0.75) is 6: it must not come out as 5.
  const rooms = { ...ROOMS, verdun: { ...ROOMS.verdun!, forecast: forecastOf(75, 70, 80) } };
  assert.equal((await around("hgj", "occupancy", rooms)).units.find((u) => u.id === "verdun")!.room, 6);
  // 100 × (1 − 0.79) is 21 in whole numbers, and 20.999999999999996 in floats.
  assert.equal(Math.floor(100 * (1 - 79 / 100)), 20);
  const hundred = { ...ROOMS, verdun: { ...ROOMS.verdun!, functional: 100, forecast: forecastOf(79, 70, 90) } };
  assert.equal((await around("hgj", "occupancy", hundred)).units.find((u) => u.id === "verdun")!.room, 21);
});

test("what a measure is counted over is found from its two other readings when no measure reads it", async () => {
  // No reading of the functional stretchers, but 44 occupied at 88%: counted over 50.
  const rooms = { ...ROOMS, verdun: { name: "Hôpital de Verdun", at: ROOMS.verdun!.at, occupancy: 88, occupied: 44, forecast: forecastOf(80, 70, 90) } };
  const verdun = (await around("hgj", "occupancy", rooms)).units.find((u) => u.id === "verdun")!;
  assert.equal(verdun.over!.value, 50);
  assert.equal(verdun.room, 10);
});

test("no room is counted where it cannot be, and the reason is said", async () => {
  // A count alone is not a share of anything.
  const waiting = await around("clinic", "waiting", { ...ROOMS, hgj: { ...ROOMS.hgj!, waiting: 12 } });
  assert.equal(waiting.here.room, null);
  assert.match(waiting.here.why!, /one count, not a share of anything/);
  assert.equal(waiting.units.length, 1);
  assert.equal(waiting.units[0]!.room, null);
  assert.equal(waiting.withRoom, 0);

  // A ratio with nothing to read what it is counted over.
  const rooms = { ...ROOMS, verdun: { name: "Hôpital de Verdun", at: ROOMS.verdun!.at, occupancy: 88 } };
  const verdun = (await around("hgj", "occupancy", rooms)).units.find((u) => u.id === "verdun")!;
  assert.equal(verdun.room, null);
  assert.equal(verdun.roomOn, null);
  assert.match(verdun.why!, /no reading of what “Stretcher occupancy” is counted over/);

  // A measure the twin does not define.
  const unknown = await aroundOf({ unit: { id: "hgj", name: "Hôpital général juif" }, metric: "mood", at: AT, defs: DEFS, placed: placedFor("mood"), reads: readsOf() });
  assert.match(unknown.here.why!, /does not define this measure/);
  assert.equal(unknown.units.length, 0);
});

test("a unit with no place on the map has no neighbours, and nothing is guessed", async () => {
  const placed = placedFor("occupancy").map((p) => (p.id === "hgj" ? { ...p, latitude: null, longitude: null } : p));
  const out = await aroundOf({ unit: { id: "hgj", name: "Hôpital général juif" }, metric: "occupancy", at: AT, defs: DEFS, placed, reads: readsOf() });
  assert.equal(out.placed, false);
  assert.deepEqual(out.units, []);
  assert.equal(out.withRoom, 0);
  // Its own figures are still read.
  assert.equal(out.here.ahead!.value, 250);
});

test("asked about now, nothing forecast is read: room is counted on the readings", async () => {
  const out = await aroundOf({ unit: { id: "hgj", name: "Hôpital général juif" }, metric: "occupancy", at: null, defs: DEFS, placed: placedFor("occupancy"), reads: readsOf() });
  assert.equal(out.here.ahead, null);
  assert.equal(out.here.roomOn, "measured");
  const verdun = out.units.find((u) => u.id === "verdun")!;
  assert.equal(verdun.ahead, null);
  assert.equal(verdun.room, 2);
  assert.equal(verdun.roomOn, "measured");
});

test("a forecast that does not reach the instant is not stretched to it", async () => {
  const late = new Date("2026-12-06T20:00:00.000Z");
  const out = await aroundOf({ unit: { id: "hgj", name: "Hôpital général juif" }, metric: "occupancy", at: late, defs: DEFS, placed: placedFor("occupancy"), reads: readsOf() });
  assert.equal(out.here.ahead, null);
  assert.equal(out.here.roomOn, "measured");
  assert.equal(out.units.find((u) => u.id === "verdun")!.roomOn, "measured");
  // On the reading: 24 stretchers at 88%, 2.88 free.
  assert.equal(out.units.find((u) => u.id === "verdun")!.room, 2);
});
