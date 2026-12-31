import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";

import type { DbClient } from "../lib/db.js";
import { AppError } from "../lib/errors.js";
import { isPublicPath } from "../lib/public-paths.js";
import { newCode } from "../services/accounts.js";
import onboardRoutes from "./onboard.js";

const NEW = "6f1a4a56-0000-4000-8000-000000000009";

async function ask(o: { mayGrant?: boolean; shared?: boolean; key?: boolean; taken?: boolean; path?: string }) {
  const asked: { sql: string; params: unknown[] }[] = [];
  const app = Fastify();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler((e, _req, reply) => {
    const err = e as AppError & { validation?: unknown };
    void reply.code(err.statusCode ?? (err.validation ? 400 : 500)).send({ error: { code: String(err.code ?? "X"), message: err.message } });
  });
  app.decorateRequest("db", null as unknown as DbClient);
  app.addHook("onRequest", async (req) => {
    Object.assign(req, {
      apiKey: o.key === false ? null : { id: "k" },
      db: {
        query: async (sql: string, params: unknown[] = []) => {
          asked.push({ sql, params });
          if (sql.includes("app.api_keys")) return { rows: [{ user_id: "u" }] };
          if (sql.includes("may_grant")) return { rows: o.shared === false ? [] : [{ may_grant: o.mayGrant ?? true }] };
          if (sql.includes("INSERT INTO app.users")) return { rows: o.taken ? [] : [{ id: NEW }] };
          return { rows: [] };
        },
      },
    });
  });
  await app.register(onboardRoutes, { prefix: "/v1" });
  const res = await app.inject({ method: "POST", url: o.path ?? "/v1/accounts", payload: { email: "New@example.org", name: "New", useCase: "other", agreedToTerms: true } });
  await app.close();
  return { res, asked, wrote: asked.some((a) => a.sql.includes("INSERT INTO app.users")) };
}

test("nobody signs up by themselves any more", async () => {
  assert.equal((await ask({ path: "/v1/onboard" })).res.statusCode, 404);
  assert.equal(isPublicPath("/v1/onboard"), false);
  assert.equal(isPublicPath("/v1/accounts"), false);
});

test("only whoever may share creates an account: not a stranger, not someone it was shared with", async () => {
  for (const [who, status] of [[{ key: false }, 401], [{ shared: false }, 403], [{ mayGrant: false }, 403]] as const) {
    const { res, wrote } = await ask(who);
    assert.equal(res.statusCode, status);
    assert.equal(wrote, false);
  }
});

test("the code is given once, kept hashed, and never written in the audit log", async () => {
  const { res, asked } = await ask({});
  assert.equal(res.statusCode, 201, res.body);
  const { code, userId } = res.json() as { code: string; userId: string };
  assert.equal(userId, NEW);
  const insert = asked.find((a) => a.sql.includes("INSERT INTO app.users"))!;
  assert.match(insert.sql, /crypt\(\$3, gen_salt\('bf', 12\)\)/);
  assert.doesNotMatch(insert.sql, /DO UPDATE/);
  assert.equal(insert.params[0], "new@example.org");
  const audit = asked.find((a) => a.sql.includes("app.audit_log"))!;
  assert.equal(audit.params[4], "admin.account.create");
  assert.equal(JSON.stringify(audit.params).includes(code), false);
});

test("an email that has an account is refused, and no code is given", async () => {
  const { res } = await ask({ taken: true });
  assert.equal(res.statusCode, 409);
  assert.equal("code" in res.json(), false);
});

test("a code is long, drawn at random, and has no sign that reads as another", () => {
  const codes = new Set(Array.from({ length: 200 }, newCode));
  assert.equal(codes.size, 200);
  for (const c of codes) assert.match(c, /^([A-HJ-NP-Za-km-z2-9]{4}-){4}[A-HJ-NP-Za-km-z2-9]{4}$/);
});
