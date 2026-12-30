import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";

import type { DbClient } from "../lib/db.js";
import { AppError } from "../lib/errors.js";
import onboardRoutes from "./onboard.js";

/** `taken`: the address already has an account, so the insert returns nothing. */
async function signUp(taken: boolean) {
  const asked: string[] = [];
  const app = Fastify();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler((e, _req, reply) => {
    const known = e instanceof AppError;
    void reply.code(known ? e.statusCode : 500).send({ error: { code: known ? e.code : "X", message: (e as Error).message } });
  });
  app.decorateRequest("db", null as unknown as DbClient);
  app.addHook("onRequest", async (req) => {
    (req as { db: unknown }).db = {
      query: async (sql: string) => {
        asked.push(sql);
        if (sql.includes("app.users")) {
          return { rows: taken ? [] : [{ id: "6f1a4a56-0000-4000-8000-000000000001", email: "a@example.org", name: "A", company: null, use_case: null, created_at: new Date() }] };
        }
        return { rows: [{ id: "6f1a4a56-0000-4000-8000-000000000002" }] };
      },
    };
  });
  await app.register(onboardRoutes, { prefix: "/v1" });
  const res = await app.inject({ method: "POST", url: "/v1/onboard", payload: { email: "a@example.org", name: "A", useCase: "other", agreedToTerms: true } });
  await app.close();
  return { res, asked };
}

test("signing up with an address that has an account gives no key and changes nothing", async () => {
  const { res, asked } = await signUp(true);
  assert.equal(res.statusCode, 409, res.body);
  assert.equal(asked.some((s) => s.includes("api_keys")), false);
  assert.equal(asked.some((s) => /DO UPDATE/.test(s)), false);
  assert.doesNotMatch(res.body, /obs_live/);
});

test("a new address still gets its account and its key", async () => {
  const { res } = await signUp(false);
  assert.equal(res.statusCode, 201, res.body);
});
