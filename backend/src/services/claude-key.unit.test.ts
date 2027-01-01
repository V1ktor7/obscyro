import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";

import type { DbClient } from "../lib/db.js";
import type { AppError } from "../lib/errors.js";
import claudeKeyRoutes from "../routes/claude-key.js";
import { providers } from "./ai-models.js";
import { claudeKey, keyStatus, loadClaudeKey, open, removeKey, saveKey, seal, tryKey } from "./claude-key.js";

// Made up: no account has these.
const KEY = "sk-ant-test-0000000000000000000000-abcd";
const ENV = { DATABASE_URL: "postgresql://u:test-password@db:5432/x", ANTHROPIC_API_KEY: "from-the-server" };

/** A table of one row, and what was asked of it. */
function fakeDb() {
  let row: Record<string, unknown> | null = null;
  const asked: { sql: string; params: unknown[] }[] = [];
  const db = {
    query: async (sql: string, params: unknown[] = []) => {
      asked.push({ sql, params });
      if (sql.includes("INSERT INTO app.server_keys")) row = { sealed: params[0], ends: params[1], saved_at: new Date(0), by: "Ada" };
      if (sql.includes("DELETE FROM app.server_keys")) row = null;
      return { rows: sql.trimStart().startsWith("SELECT") && row ? [row] : [] };
    },
  } as unknown as DbClient;
  return { db, asked };
}
const claude = (status: number) =>
  (async () => new Response(JSON.stringify(status === 200 ? { data: [], has_more: false } : { type: "error", error: { type: "x", message: "x" } }), { status, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;
const down = (async () => {
  throw new TypeError("no network");
}) as unknown as typeof fetch;

test("a sealed key opens with the same secret only, and not once it was changed", () => {
  const sealed = seal(KEY, ENV);
  assert.equal(sealed.includes(KEY), false);
  assert.notEqual(sealed, seal(KEY, ENV), "sealed differently each time");
  assert.equal(open(sealed, ENV), KEY);
  assert.equal(open(sealed, { DATABASE_URL: "postgresql://u:another@db:5432/x" }), null);
  const [iv, tag, body] = sealed.split(".");
  const bytes = Buffer.from(body!, "base64");
  bytes[0]! ^= 1;
  assert.equal(open([iv, tag, bytes.toString("base64")].join("."), ENV), null);
  assert.throws(() => seal(KEY, { DATABASE_URL: "postgresql://db/x" }), /cannot keep a key safely/);
});

test("Claude's answer says whether a key is accepted; no answer is not a refusal", async () => {
  assert.equal(await tryKey(KEY, claude(200)), "accepted");
  assert.equal(await tryKey(KEY, claude(401)), "refused");
  assert.equal(await tryKey(KEY, claude(500)), "unknown");
  assert.equal(await tryKey(KEY, down), "unknown");
});

test("a pasted key is used at once, kept sealed, and the server's comes back when it is removed", async () => {
  const { db, asked } = fakeDb();
  assert.equal(claudeKey(ENV), "from-the-server");
  await saveKey(db, "u", `  ${KEY}\n`, claude(200), ENV);
  assert.equal(claudeKey(ENV), KEY);
  assert.equal(providers().find((p) => p.id === "anthropic")?.ready, true, "the models read it too");
  assert.equal(JSON.stringify(asked).includes(KEY), false, "the database never receives it in clear");

  const s = await keyStatus(db, claude(200), ENV);
  assert.deepEqual(s, { from: "studio", ends: "abcd", savedAt: new Date(0).toISOString(), savedBy: "Ada", state: "accepted", unreadable: false });

  // The database's password changed: the server's own key is used, and the screen can say why.
  const moved = { ...ENV, DATABASE_URL: "postgresql://u:another@db:5432/x" };
  const lost = await keyStatus(db, claude(401), moved);
  assert.equal(lost.from, "server");
  assert.equal(lost.unreadable, true);
  assert.equal(lost.state, "refused");

  await loadClaudeKey(db, ENV);
  assert.equal(claudeKey(ENV), KEY, "read again after a restart");
  await removeKey(db);
  assert.equal(claudeKey(ENV), "from-the-server");
});

test("a key Claude refuses, or that could not be tried, replaces nothing", async () => {
  const { db, asked } = fakeDb();
  await assert.rejects(saveKey(db, "u", "hello", claude(200), ENV), /starts with sk-ant-/);
  await assert.rejects(saveKey(db, "u", KEY, claude(401), ENV), /refused this key/);
  await assert.rejects(saveKey(db, "u", KEY, down, ENV), /could not be reached/);
  assert.equal(asked.length, 0);
  assert.equal(claudeKey(ENV), "from-the-server");
});

test("only the account that manages the server reads, replaces or removes the key", async () => {
  for (const [who, expected] of [["stranger", 401], ["administrator", 403]] as const) {
    const wrote: string[] = [];
    const app = Fastify();
    app.setValidatorCompiler(validatorCompiler);
    app.setSerializerCompiler(serializerCompiler);
    app.setErrorHandler((e, _req, reply) => void reply.code((e as AppError).statusCode ?? 500).send({ error: { code: "X", message: (e as Error).message } }));
    app.decorateRequest("db", null as unknown as DbClient);
    app.addHook("onRequest", async (req) => {
      Object.assign(req, {
        apiKey: who === "stranger" ? null : { id: "k" },
        db: {
          query: async (sql: string) => {
            if (/server_keys|crypt\(/.test(sql)) wrote.push(sql);
            return { rows: sql.includes("app.api_keys") ? [{ user_id: "u" }] : sql.includes("may_grant") ? [{ may_grant: false }] : [] };
          },
        },
      });
    });
    await app.register(claudeKeyRoutes);
    for (const [method, payload] of [["GET", undefined], ["PUT", { key: KEY, code: "c" }], ["DELETE", { code: "c" }]] as const) {
      assert.equal((await app.inject({ method, url: "/claude-key", payload })).statusCode, expected, `${who} ${method}`);
    }
    assert.deepEqual(wrote, []);
    await app.close();
  }
});

test("a wrong access code changes nothing", async () => {
  const wrote: string[] = [];
  const app = Fastify();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler((e, _req, reply) => void reply.code((e as AppError).statusCode ?? 500).send({ error: { code: (e as AppError).code ?? "X", message: (e as Error).message } }));
  app.decorateRequest("db", null as unknown as DbClient);
  app.addHook("onRequest", async (req) => {
    Object.assign(req, {
      apiKey: { id: "k" },
      db: {
        query: async (sql: string) => {
          if (sql.includes("server_keys")) wrote.push(sql);
          if (sql.includes("app.api_keys")) return { rows: [{ user_id: "u" }] };
          if (sql.includes("may_grant")) return { rows: [{ may_grant: true }] };
          if (sql.includes("login_tries")) return { rows: [{ tries: 1 }] };
          return { rows: [] };
        },
      },
    });
  });
  await app.register(claudeKeyRoutes);
  for (const [method, payload] of [["PUT", { key: KEY, code: "wrong" }], ["DELETE", { code: "wrong" }]] as const) {
    const res = await app.inject({ method, url: "/claude-key", payload });
    assert.equal(res.json().error.code, "WRONG_CODE", res.body);
  }
  assert.deepEqual(wrote, []);
  await app.close();
});
