import assert from "node:assert/strict";
import { test } from "node:test";

import Fastify from "fastify";
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from "fastify-type-provider-zod";

import { AppError } from "../lib/errors.js";
import errorHandler from "../plugins/error-handler.js";
import pastActionRoutes from "../routes/past-actions.js";
import { alongsideOf, checkTimes, stretchOf, usesOf, type PastEstimate } from "./past-actions.js";

/**
 * Past actions: what a person may note, the hours an action is read over, and
 * what the uses of one type add up to.
 */

const day = (d: number, h = 0, m = 0) => new Date(Date.UTC(2026, 10, d, h, m));
const refused = (run: () => unknown, code: string) => assert.throws(run, (e: unknown) => e instanceof AppError && e.code === code);

test("an action noted as past has started, and ends after it starts", () => {
  checkTimes(day(3), null, day(10));
  checkTimes(day(3), day(4), day(10));
  refused(() => checkTimes(day(11), null, day(10)), "NOT_PAST");
  refused(() => checkTimes(day(3), day(11), day(10)), "NOT_PAST");
  refused(() => checkTimes(day(3), day(3), day(10)), "ENDS_BEFORE_IT_STARTS");
});

test("an action is read over the day after the first whole hour, or until it ended, six hours at least", () => {
  // Started on the hour: that hour is the first one read, and the model is shown everything before it.
  const sharp = stretchOf(day(3, 14), null, "hour", 72);
  assert.deepEqual([sharp.origin, sharp.skipped, sharp.steps, sharp.to], [day(3, 14), 0, 24, day(4, 14)]);
  // Started at 14:20: the hour of 14:00 holds a before and an after, and is not read.
  const within = stretchOf(day(3, 14, 20), null, "hour", 72);
  assert.deepEqual([within.origin, within.skipped, within.steps, within.to], [day(3, 14), 1, 24, day(4, 15)]);
  assert.equal(stretchOf(day(3, 14), day(4, 0), "hour", 72).steps, 10);
  assert.equal(stretchOf(day(3, 14), day(3, 16), "hour", 72).steps, 6);
  assert.equal(stretchOf(day(3, 14), day(9), "hour", 72).steps, 24);
  // Never past what the model forecasts.
  assert.equal(stretchOf(day(3, 14, 20), null, "hour", 12).steps, 11);
  assert.equal(stretchOf(day(3), null, "day", 14).steps, 3);
});

const span = (id: string, unit: string, from: Date, to: Date, name = id) => ({ id, unit, from: from.getTime(), to: to.getTime(), name });

test("the actions over the same hours at the same unit are named, each once", () => {
  const one = span("a", "u", day(3, 8), day(4, 8));
  const all = [one, span("b", "u", day(3, 20), day(4, 20), "Divert"), span("c", "u", day(4, 2), day(5), "Divert"), span("d", "other", day(3, 8), day(4, 8)), span("e", "u", day(4, 8), day(5, 8))];
  assert.deepEqual(alongsideOf(one, all), ["Divert"]);
});

const estimate = (effect: number, over: Partial<PastEstimate> = {}): PastEstimate => ({ effect, low: effect - 6, high: effect + 6, unit: "percent", count: { label: "Patients on stretchers", value: effect / 2, low: effect / 2 - 3, high: effect / 2 + 3 }, ...over }) as PastEstimate;
const row = (id: string, action: string, started: Date, estimates: Record<string, PastEstimate> = {}, unit = "u") => ({ id, unit_instance_id: unit, action_key: action, action_name: action.toUpperCase(), started_at: started, ended_at: null, estimates });

test("the uses of an action type are one mean with how many it rests on, and never two actions at once", () => {
  const uses = usesOf(
    [
      row("1", "open", day(1), { occ: estimate(-10) }),
      row("2", "open", day(5), { occ: estimate(-14) }),
      // Noted, and not estimated yet.
      row("3", "open", day(9)),
      // Two at once: their effect is given to neither.
      row("4", "open", day(12), { occ: estimate(-40) }),
      row("5", "divert", day(12, 3), { occ: estimate(-40) }),
    ],
    () => "Stretcher occupancy",
  );
  const open = uses.find((u) => u.key === "open")!;
  assert.deepEqual([open.noted, open.estimated, open.effect?.value, open.beyond, open.label], [4, 2, -12, true, "Stretcher occupancy"]);
  assert.equal(open.count?.value, -6);
  assert.equal(open.count?.label, "Patients on stretchers");
  const divert = uses.find((u) => u.key === "divert")!;
  assert.deepEqual([divert.noted, divert.estimated, divert.effect], [1, 0, null]);
});

test("a mean whose margin holds zero says so, and a count some uses lack is not given for the others", () => {
  const [u] = usesOf([row("1", "open", day(1), { occ: estimate(-2) }), row("2", "open", day(5), { occ: estimate(1, { count: null }) })], (m) => m);
  assert.equal(u!.beyond, false);
  assert.equal(u!.count, null);
});

test("the routes compile, and an action noted carries no figure", async () => {
  const app = Fastify().withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorateRequest("apiKey", null);
  await app.register(errorHandler);
  await app.register(pastActionRoutes, { prefix: "/v1" });
  await app.ready();
  const UNIT = "3f0c9a52-6b1e-4a53-9d0b-2f3f6c1a7e10";
  const post = (payload: object, at = "") => app.inject({ method: "POST", url: `/v1/ontology/mtl/past-actions${at}`, payload });
  const good = { unit: UNIT, action: "open-overflow", startedAt: "2026-11-03T14:00:00.000Z" };
  assert.equal((await post(good)).statusCode, 401);
  assert.equal((await post({ ...good, startedAt: "yesterday" })).statusCode, 400);
  assert.equal((await post({ ...good, action: "Open overflow" })).statusCode, 400);
  assert.equal((await post({ metric: "occ" }, `/${UNIT}/estimate`)).statusCode, 401);
  assert.equal((await post({}, `/${UNIT}/estimate`)).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: "/v1/ontology/mtl/past-actions?unit=nope" })).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: "/v1/ontology/mtl/past-actions/uses" })).statusCode, 401);
  await app.close();
});
