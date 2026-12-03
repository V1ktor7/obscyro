import assert from "node:assert/strict";
import { test } from "node:test";

import Fastify from "fastify";
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from "fastify-type-provider-zod";

import type { DbClient } from "../lib/db.js";
import errorHandler from "../plugins/error-handler.js";
import type { EnvironmentRow } from "../services/ontology.js";
import actionTypeRoutes, { actionTypeList } from "./action-types.js";

/**
 * The routes register and their schemas compile, the way the API boots them,
 * without a database: nothing here reaches a handler's body.
 */
async function server() {
  const app = Fastify().withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorateRequest("apiKey", null);
  // The API's own error handler: a refusal has to leave in the envelope the routes declare.
  await app.register(errorHandler);
  await app.register(actionTypeRoutes, { prefix: "/v1" });
  await app.ready();
  return app;
}

const OVERFLOW = { name: "Open overflow beds", effect: "capacity", bounds: { activity: "lit", minUnits: 10, maxUnits: 60 }, leadHours: 48, approver: "Director of nursing" };

test("the action type routes register and compile", async () => {
  const app = await server();
  for (const [method, url] of [
    ["GET", "/v1/ontology/:env/action-types"],
    ["POST", "/v1/ontology/:env/action-types"],
    ["PUT", "/v1/ontology/:env/action-types/:key"],
    ["DELETE", "/v1/ontology/:env/action-types/:key"],
    ["GET", "/v1/ontology/:env/analyst/tools"],
    ["PUT", "/v1/ontology/:env/analyst/tools/:name"],
  ] as const) {
    assert.ok(app.hasRoute({ method, url }), `${method} ${url}`);
  }
  await app.close();
});

test("an action type is validated before anything is read or written", async () => {
  const app = await server();
  const post = (payload: object) => app.inject({ method: "POST", url: "/v1/ontology/mtl/action-types", payload });
  const put = (key: string, payload: object) => app.inject({ method: "PUT", url: `/v1/ontology/mtl/action-types/${key}`, payload });

  assert.equal((await post({ ...OVERFLOW, name: "" })).statusCode, 400);
  // An effect is one of the six the product knows: staff is declared as something the twin does not hold.
  assert.equal((await post({ ...OVERFLOW, effect: "staff" })).statusCode, 400);
  assert.equal((await post({ ...OVERFLOW, leadHours: -1 })).statusCode, 400);
  assert.equal((await post({ ...OVERFLOW, leadHours: 1.5 })).statusCode, 400);
  // The delay used to be sent in days. A page loaded before the change is refused, not read as "no delay".
  const stale = await post({ name: "Open overflow beds", effect: "capacity", bounds: {}, leadDays: 2 });
  assert.equal(stale.statusCode, 400);
  assert.match(stale.body, /leadDays/);
  // The function a type is sized by is named by its key, as a tool is.
  assert.equal((await post({ ...OVERFLOW, sizedBy: "Beds To Open" })).statusCode, 400);
  assert.equal((await put("Open Overflow Beds", OVERFLOW)).statusCode, 400);
  assert.equal((await put("-beds", OVERFLOW)).statusCode, 400);
  // Well formed: it stops at the door, for want of a key.
  assert.equal((await post(OVERFLOW)).statusCode, 401);
  assert.equal((await post({ ...OVERFLOW, leadHours: 3, sizedBy: "beds_to_open" })).statusCode, 401);
  assert.equal((await post({ name: "Bring discharges forward", effect: "release", bounds: { activity: "lit", maxPatients: 12 }, leadHours: 2 })).statusCode, 401);
  assert.equal((await post({ name: "Recall staff", effect: "unmodelled", bounds: { lacks: "It holds no roster by shift." }, leadHours: 6 })).statusCode, 401);
  assert.equal((await put("capacity", { ...OVERFLOW, active: false })).statusCode, 401);
  assert.equal((await app.inject({ method: "DELETE", url: "/v1/ontology/mtl/action-types/overflow-beds" })).statusCode, 401);
  assert.equal((await app.inject({ method: "GET", url: "/v1/ontology/mtl/action-types" })).statusCode, 401);
  // The list is asked with the twin or without it, and nothing else.
  assert.equal((await app.inject({ method: "GET", url: "/v1/ontology/mtl/action-types?offer=none" })).statusCode, 401);
  assert.equal((await app.inject({ method: "GET", url: "/v1/ontology/mtl/action-types?offer=some" })).statusCode, 400);
  await app.close();
});

test("the list read without the twin leaves it unread, and says nothing of what a type misses", async () => {
  // A project that declared nothing: the four built-in types stand.
  const db = { query: async () => ({ rows: [] }) } as unknown as DbClient;
  const env = { id: "env-1", slug: "mtl" } as unknown as EnvironmentRow;
  let twinReads = 0;
  const readOffer = async () => {
    twinReads += 1;
    return { offer: null, problem: "The twin could not be read." };
  };

  const light = await actionTypeList(db, env, "none", readOffer);
  assert.equal(twinReads, 0);
  assert.equal(light.offer, null);
  assert.equal(light.offerProblem, null);
  assert.deepEqual(light.types.map((t) => t.key), ["capacity", "measure", "transfer", "response"]);
  // As declared: the delay and whether a run applies it are there, what the twin misses for it is not said.
  assert.deepEqual(light.types.map((t) => [t.leadHours, t.runs, t.missing]), Array.from({ length: 4 }, () => [null, true, null]));

  const full = await actionTypeList(db, env, "full", readOffer);
  assert.equal(twinReads, 1);
  assert.equal(full.offerProblem, "The twin could not be read.");
});

test("switching a tool takes a yes or a no, and a key like any other route", async () => {
  const app = await server();
  const put = (payload: object) => app.inject({ method: "PUT", url: "/v1/ontology/mtl/analyst/tools/web_search", payload });
  assert.equal((await put({})).statusCode, 400);
  assert.equal((await put({ on: "no" })).statusCode, 400);
  assert.equal((await put({ on: false })).statusCode, 401);
  assert.equal((await app.inject({ method: "GET", url: "/v1/ontology/mtl/analyst/tools" })).statusCode, 401);
  await app.close();
});
