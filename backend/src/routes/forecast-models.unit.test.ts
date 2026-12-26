import assert from "node:assert/strict";
import { test } from "node:test";

import Fastify from "fastify";
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from "fastify-type-provider-zod";

import errorHandler from "../plugins/error-handler.js";
import forecastModelRoutes from "./forecast-models.js";

/**
 * The routes register and their schemas compile, the way the API boots them,
 * without a database: nothing here reaches a handler's body.
 */
async function server() {
  const app = Fastify().withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorateRequest("apiKey", null);
  await app.register(errorHandler);
  await app.register(forecastModelRoutes, { prefix: "/v1" });
  await app.ready();
  return app;
}

const DRAFT = { label: "Chronos-2, stretcher occupancy", source: "service", serviceModel: "chronos-2", metric: "occupancy", step: "hour", historySteps: 336, horizonSteps: 72 };

test("the forecast model routes register and compile", async () => {
  const app = await server();
  for (const [method, url] of [
    ["GET", "/v1/ontology/:env/forecast-models"],
    ["POST", "/v1/ontology/:env/forecast-models"],
    ["DELETE", "/v1/ontology/:env/forecast-models/:key"],
    ["POST", "/v1/ontology/:env/forecast-models/:key/verify"],
    ["POST", "/v1/ontology/:env/forecast-models/:key/backtest"],
    ["POST", "/v1/ontology/:env/forecast-models/:key/trial"],
    ["GET", "/v1/ontology/:env/forecasts"],
    ["GET", "/v1/ontology/:env/forecasts/by-unit"],
    ["GET", "/v1/ontology/:env/forecasts/past"],
    ["GET", "/v1/ontology/:env/forecasts/follows"],
    ["GET", "/v1/ontology/:env/forecasts/options"],
    ["GET", "/v1/ontology/:env/forecasts/around"],
    ["POST", "/v1/ontology/:env/forecasts/decisions"],
    ["GET", "/v1/ontology/:env/forecasts/decisions"],
    ["POST", "/v1/ontology/:env/forecasts/decisions/:id/close"],
  ] as const) {
    assert.ok(app.hasRoute({ method, url }), `${method} ${url}`);
  }
  await app.close();
});

test("an import is validated before anything is read or written", async () => {
  const app = await server();
  const post = (payload: object) => app.inject({ method: "POST", url: "/v1/ontology/mtl/forecast-models", payload });

  assert.equal((await post({ ...DRAFT, label: "" })).statusCode, 400);
  // Three sources, and no other: a file of a model is not one of them.
  assert.equal((await post({ ...DRAFT, source: "file" })).statusCode, 400);
  assert.equal((await post({ ...DRAFT, step: "minute" })).statusCode, 400);
  assert.equal((await post({ ...DRAFT, horizonSteps: 337 })).statusCode, 400);
  assert.equal((await post({ ...DRAFT, historySteps: 2161 })).statusCode, 400);
  assert.equal((await post({ ...DRAFT, endpointUrl: "not an address" })).statusCode, 400);
  assert.equal((await post({ ...DRAFT, units: ["the CHUM"] })).statusCode, 400);
  assert.equal((await post({ ...DRAFT, companions: [{ name: "air", kind: "future", series: "twin:iqa" }] })).statusCode, 400);
  // Well formed: it stops at the door, for want of a key.
  assert.equal((await post(DRAFT)).statusCode, 401);
  assert.equal((await app.inject({ method: "GET", url: "/v1/ontology/mtl/forecast-models" })).statusCode, 401);
  await app.close();
});

test("a model is named by its key, and a replay goes back a bounded number of days", async () => {
  const app = await server();
  const call = (method: "POST" | "DELETE", url: string, payload?: object) => app.inject({ method, url: `/v1/ontology/mtl/forecast-models/${url}`, ...(payload ? { payload } : {}) });

  assert.equal((await call("DELETE", "Chronos 2")).statusCode, 400);
  assert.equal((await call("DELETE", "chronos_2")).statusCode, 401);
  assert.equal((await call("POST", "chronos_2/verify")).statusCode, 401);
  assert.equal((await call("POST", "chronos_2/backtest", {})).statusCode, 401);
  assert.equal((await call("POST", "chronos_2/backtest", { days: 14 })).statusCode, 401);
  assert.equal((await call("POST", "chronos_2/backtest", { days: 0 })).statusCode, 400);
  assert.equal((await call("POST", "chronos_2/backtest", { days: 61 })).statusCode, 400);
  // A trial is turned on or off, and says so: there is no default to guess.
  assert.equal((await call("POST", "chronos_2/trial", {})).statusCode, 400);
  assert.equal((await call("POST", "chronos_2/trial", { on: "yes" })).statusCode, 400);
  assert.equal((await call("POST", "chronos_2/trial", { on: true, everyHours: 48 })).statusCode, 400);
  assert.equal((await call("POST", "chronos_2/trial", { on: true, everyHours: 6 })).statusCode, 401);
  assert.equal((await call("POST", "chronos_2/trial", { on: false })).statusCode, 401);
  // What a screen may show is asked for one unit, by its identifier.
  assert.equal((await app.inject({ method: "GET", url: "/v1/ontology/mtl/forecasts" })).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: "/v1/ontology/mtl/forecasts?unit=the-chum" })).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: "/v1/ontology/mtl/forecasts?unit=5f0c1a3e-8b1d-4c56-9a44-0b6d2f1e7a90" })).statusCode, 401);
  // What paints a map is asked for one measure, by its key: every unit at once.
  assert.equal((await app.inject({ method: "GET", url: "/v1/ontology/mtl/forecasts/by-unit" })).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: "/v1/ontology/mtl/forecasts/by-unit?metric=occupancy" })).statusCode, 401);
  // A formula is asked for the same way, by the key an alert rule watches it with.
  assert.equal((await app.inject({ method: "GET", url: "/v1/ontology/mtl/forecasts/by-unit?metric=fn:nurses" })).statusCode, 401);
  // What follows from a forecast is asked for a unit, a measure and an instant: none is guessed.
  const follows = (query: string) => app.inject({ method: "GET", url: `/v1/ontology/mtl/forecasts/follows?${query}` });
  const UNIT = "unit=5f0c1a3e-8b1d-4c56-9a44-0b6d2f1e7a90";
  assert.equal((await follows(`${UNIT}&metric=occupancy`)).statusCode, 400);
  assert.equal((await follows(`${UNIT}&metric=occupancy&at=15:00`)).statusCode, 400);
  assert.equal((await follows("unit=the-chum&metric=occupancy&at=2026-12-03T20:00:00.000Z")).statusCode, 400);
  assert.equal((await follows(`${UNIT}&metric=occupancy&at=2026-12-03T20:00:00.000Z`)).statusCode, 401);
  // What an action would change on it is asked the same way.
  const options = (query: string) => app.inject({ method: "GET", url: `/v1/ontology/mtl/forecasts/options?${query}` });
  assert.equal((await options(`${UNIT}&metric=occupancy`)).statusCode, 400);
  assert.equal((await options("unit=the-chum&metric=occupancy&at=2026-12-03T20:00:00.000Z")).statusCode, 400);
  assert.equal((await options(`${UNIT}&metric=occupancy&at=2026-12-03T20:00:00.000Z`)).statusCode, 401);
  // The site a map shows for that unit can be named too, by its identifier.
  assert.equal((await options(`${UNIT}&metric=occupancy&at=2026-12-03T20:00:00.000Z&site=the-hospital`)).statusCode, 400);
  assert.equal((await options(`${UNIT}&metric=occupancy&at=2026-12-03T20:00:00.000Z&site=9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d`)).statusCode, 401);
  // Scenarios are sets of action keys: keys, commas and bars, a bounded number of each. An empty set is a scenario.
  const sets = (value: string) => options(`${UNIT}&metric=occupancy&at=2026-12-03T20:00:00.000Z&sets=${encodeURIComponent(value)}`);
  assert.equal((await sets("divert-ambulances,open-overflow-stretchers|divert-ambulances")).statusCode, 401);
  assert.equal((await sets("")).statusCode, 401);
  assert.equal((await sets("Divert ambulances")).statusCode, 400);
  assert.equal((await sets("a|b|c|d|e|f|g")).statusCode, 400);
  assert.equal((await sets(Array.from({ length: 13 }, (_, i) => `action-${i}`).join(","))).statusCode, 400);
  // The count may be restricted to the action types a rule names: keys and commas, a bounded number of them.
  const only = (value: string) => options(`${UNIT}&metric=occupancy&at=2026-12-03T20:00:00.000Z&only=${encodeURIComponent(value)}`);
  assert.equal((await only("divert-ambulances,open-overflow-stretchers")).statusCode, 401);
  assert.equal((await only("")).statusCode, 401);
  assert.equal((await only("Divert ambulances")).statusCode, 400);
  assert.equal((await only("a|b")).statusCode, 400);
  assert.equal((await only(Array.from({ length: 25 }, (_, i) => `action-${i}`).join(","))).statusCode, 400);
  await app.close();
});

test("a decision on a forecast names a unit, a measure, an instant, an action and the forecast on screen, and no figure", async () => {
  const app = await server();
  const post = (payload: object) => app.inject({ method: "POST", url: "/v1/ontology/mtl/forecasts/decisions", payload });
  const DECISION = { unit: "5f0c1a3e-8b1d-4c56-9a44-0b6d2f1e7a90", metric: "occupancy", at: "2026-12-03T20:00:00.000Z", action: "open-stretchers", issuedAt: "2026-12-03T14:26:00.000Z" };

  assert.equal((await post({ ...DECISION, unit: "the-chum" })).statusCode, 400);
  assert.equal((await post({ ...DECISION, at: "20:00" })).statusCode, 400);
  assert.equal((await post({ ...DECISION, action: "Open stretchers" })).statusCode, 400);
  assert.equal((await post({ ...DECISION, site: "the-hospital" })).statusCode, 400);
  assert.equal((await post({ ...DECISION, note: "x".repeat(1001) })).statusCode, 400);
  // The forecast the person had on screen is named: without it nothing says the figures kept are those they saw.
  const { issuedAt: _seen, ...unseen } = DECISION;
  assert.equal((await post(unseen)).statusCode, 400);
  // Well formed: it stops at the door, for want of a key.
  assert.equal((await post(DECISION)).statusCode, 401);
  assert.equal((await post({ ...DECISION, site: "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d", note: "Agreed with the head nurse." })).statusCode, 401);
  // Figures sent along are not part of what a decision is made from: they are dropped at validation.
  assert.equal((await post({ ...DECISION, counted: { option: { after: { value: 100 } } } })).statusCode, 401);

  // The decisions of a unit are asked by its identifier.
  assert.equal((await app.inject({ method: "GET", url: "/v1/ontology/mtl/forecasts/decisions" })).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: "/v1/ontology/mtl/forecasts/decisions?unit=the-chum" })).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: `/v1/ontology/mtl/forecasts/decisions?unit=${DECISION.unit}` })).statusCode, 401);
  await app.close();
});

test("what is around a unit is asked for a unit and a measure, at an instant or now", async () => {
  const app = await server();
  const get = (query: string) => app.inject({ method: "GET", url: `/v1/ontology/mtl/forecasts/around${query}` });
  const UNIT = "5f0c1a3e-8b1d-4c56-9a44-0b6d2f1e7a90";

  assert.equal((await get("")).statusCode, 400);
  assert.equal((await get(`?unit=the-chum&metric=occupancy&at=2026-12-04T20:00:00.000Z`)).statusCode, 400);
  assert.equal((await get(`?unit=${UNIT}&at=2026-12-04T20:00:00.000Z`)).statusCode, 400);
  assert.equal((await get(`?unit=${UNIT}&metric=occupancy&at=15:00`)).statusCode, 400);
  // Without an instant it is asked about now.
  assert.equal((await get(`?unit=${UNIT}&metric=occupancy`)).statusCode, 401);
  // Well formed: it stops at the door, for want of a key.
  assert.equal((await get(`?unit=${UNIT}&metric=occupancy&at=2026-12-04T20:00:00.000Z`)).statusCode, 401);
  await app.close();
});
