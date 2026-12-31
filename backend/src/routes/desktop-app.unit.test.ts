import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import Fastify from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";

import type { DbClient } from "../lib/db.js";
import { AppError } from "../lib/errors.js";
import { PART } from "../services/desktop-app.js";
import desktopAppRoutes from "./desktop-app.js";

const id = (n: number) => `6f1a4a56-0000-4000-8000-00000000000${n}`;
const CODE = "the code";
const [OWNER, FRIEND, STRANGER] = [id(1), id(2), id(3)];

/** The three tables, as far as these routes read them. The SQL itself was run on Postgres apart. */
function world() {
  const users = new Map([["friend@example.org", FRIEND], ["stranger@example.org", STRANGER]]);
  const access = new Map([[OWNER, true]]);
  let files: { id: string; version: string; size: number; sha256: string | null; ready: boolean }[] = [];
  const parts = new Map<string, Buffer>();
  const audit: string[] = [];
  let made = 3;
  const query = async (sql: string, p: unknown[] = []) => {
    const rows = ((): unknown[] => {
      if (sql.includes("app.api_keys")) return [{ user_id: p[0] }];
      if (sql.includes("app.audit_log")) return audit.push(String(p[4])), [];
      if (sql.includes("INSERT INTO app.login_tries")) return [{ tries: 1, wait: 15 }];
      if (sql.includes("app.login_tries")) return [];
      if (sql.includes("SELECT email FROM app.users")) return [{ email: "owner@example.org" }];
      if (sql.includes("password_hash\n")) return [{ id: OWNER, email: "owner@example.org", password_hash: "h" }];
      if (sql.includes("AS match")) return [{ match: p[0] === CODE }];
      if (sql.includes("SELECT may_grant")) return access.has(p[0] as string) ? [{ may_grant: access.get(p[0] as string) }] : [];
      if (sql.includes("SELECT id FROM app.users")) return users.has(p[0] as string) ? [{ id: users.get(p[0] as string) }] : [];
      if (sql.includes("INSERT INTO app.desktop_access")) return access.has(p[0] as string) || access.set(p[0] as string, false), [];
      if (sql.includes("DELETE FROM app.desktop_access")) return access.get(p[0] as string) === false && access.delete(p[0] as string) ? [{}] : [];
      if (sql.includes("FROM app.desktop_access a")) return [...access].map(([u, g]) => ({ user_id: u, name: "N", email: "n@example.org", may_grant: g }));
      if (sql.includes("DELETE FROM app.desktop_installer WHERE NOT ready")) return (files = files.filter((f) => f.ready)), [];
      if (sql.includes("DELETE FROM app.desktop_installer WHERE id <>")) return (files = files.filter((f) => f.id === p[0])), [];
      if (sql.includes("INSERT INTO app.desktop_installer (")) return files.push({ id: id(++made), version: p[0] as string, size: p[1] as number, sha256: null, ready: false }), [{ id: id(made) }];
      if (sql.includes("INSERT INTO app.desktop_installer_part")) return parts.set(`${p[0]} ${p[1]}`, p[2] as Buffer), [];
      if (sql.includes("SELECT bytes")) return parts.has(`${p[0]} ${p[1]}`) ? [{ bytes: parts.get(`${p[0]} ${p[1]}`) }] : [];
      if (sql.includes("SELECT size")) return files.filter((f) => f.id === p[0] && !f.ready);
      if (sql.includes("SET ready = TRUE")) return files.filter((f) => f.id === p[0]).map((f) => Object.assign(f, { ready: true, sha256: p[1] }));
      if (sql.includes("WHERE ready")) return files.filter((f) => f.ready).map((f) => ({ ...f, created_at: new Date() }));
      throw new Error(`Unexpected: ${sql}`);
    })();
    return { rows };
  };
  return { query, audit };
}

async function start() {
  const w = world();
  const app = Fastify();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.addContentTypeParser("*", { parseAs: "buffer" }, (_r, b, done) => done(null, b));
  app.setErrorHandler((e, _r, reply) => {
    const err = e as AppError & { validation?: unknown };
    void reply.code(err.statusCode ?? (err.validation ? 400 : 500)).send({ error: { code: String(err.code ?? "X"), message: err.message } });
  });
  app.decorateRequest("db", null as unknown as DbClient);
  app.addHook("onRequest", async (req) => {
    Object.assign(req, { db: { query: w.query }, apiKey: req.headers["x-user"] ? { id: req.headers["x-user"] } : null });
  });
  await app.register(desktopAppRoutes, { prefix: "/v1" });
  const as = (user: string, method: "GET" | "POST" | "DELETE", path: string, payload?: Buffer | object) =>
    app.inject({ method, url: `/v1/desktop-app${path}`, headers: { ...(user ? { "x-user": user } : {}), ...(Buffer.isBuffer(payload) ? { "content-type": "application/octet-stream" } : {}) }, payload });
  return { as, audit: w.audit, app };
}

const file = Buffer.alloc(PART + 1000, 7);
file.write("MZ", 0, "latin1");
const sha = createHash("sha256").update(file).digest("hex");

async function put(as: Awaited<ReturnType<typeof start>>["as"], hash = sha) {
  const { id: up } = (await as(OWNER, "POST", "/installer", { version: "0.1.0", size: file.length, code: CODE })).json() as { id: string };
  for (let n = 0; n < 2; n++) assert.equal((await as(OWNER, "POST", `/installer/${up}/parts/${n}`, file.subarray(n * PART, (n + 1) * PART))).statusCode, 200);
  return as(OWNER, "POST", `/installer/${up}/finish`, { sha256: hash, code: CODE });
}

test("the file goes to whom it was shared with, whole, and to no one else", async () => {
  const { as, audit } = await start();
  assert.equal((await put(as)).statusCode, 200);

  assert.equal((await as(STRANGER, "GET", "/installer")).statusCode, 403);
  assert.equal((await as("", "GET", "/installer")).statusCode, 401);
  assert.deepEqual((await as(STRANGER, "GET", "")).json(), { mayDownload: false, mayGrant: false, installer: null });

  assert.equal((await as(OWNER, "POST", "/access", { email: "Friend@example.org" })).statusCode, 200);
  const got = await as(FRIEND, "GET", "/installer");
  assert.equal(got.statusCode, 200);
  assert.equal(createHash("sha256").update(got.rawPayload).digest("hex"), sha);
  assert.match(String(got.headers["content-disposition"]), /Obscyro-Setup-0\.1\.0\.exe/);

  assert.equal((await as(OWNER, "DELETE", `/access/${FRIEND}`)).statusCode, 200);
  assert.equal((await as(FRIEND, "GET", "/installer")).statusCode, 403);
  assert.deepEqual(audit, ["desktop_app.installer.put", "desktop_app.access.give", "desktop_app.download", "desktop_app.access.take_back"]);
});

test("someone it was shared with cannot share it, see the list or change the file", async () => {
  const { as } = await start();
  await as(OWNER, "POST", "/access", { email: "friend@example.org" });
  for (const r of [
    await as(FRIEND, "GET", "/access"),
    await as(FRIEND, "POST", "/access", { email: "stranger@example.org" }),
    await as(FRIEND, "DELETE", `/access/${OWNER}`),
    await as(FRIEND, "POST", "/installer", { version: "9.9.9", size: 10, code: CODE }),
    await as(FRIEND, "POST", `/installer/${id(9)}/parts/0`, Buffer.from("MZ")),
    await as(FRIEND, "POST", `/installer/${id(9)}/finish`, { sha256: sha, code: CODE }),
  ]) assert.equal(r.statusCode, 403, r.body);
});

test("a key alone puts no version: the access code is asked at the start and at the end", async () => {
  const { as } = await start();
  const body = { version: "0.1.0", size: file.length };
  assert.equal((await as(OWNER, "POST", "/installer", body)).statusCode, 400);
  assert.equal((await as(OWNER, "POST", "/installer", { ...body, code: "wrong" })).statusCode, 403);
  const { id: up } = (await as(OWNER, "POST", "/installer", { ...body, code: CODE })).json() as { id: string };
  for (let n = 0; n < 2; n++) await as(OWNER, "POST", `/installer/${up}/parts/${n}`, file.subarray(n * PART, (n + 1) * PART));
  assert.equal((await as(OWNER, "POST", `/installer/${up}/finish`, { sha256: sha, code: "wrong" })).statusCode, 403);
  assert.equal((await as(OWNER, "GET", "")).json().installer, null);
});

test("an email without an account is refused, and whoever shares cannot be removed", async () => {
  const { as } = await start();
  assert.equal((await as(OWNER, "POST", "/access", { email: "nobody@example.org" })).statusCode, 404);
  assert.equal((await as(OWNER, "DELETE", `/access/${OWNER}`)).statusCode, 404);
});

test("a file that is not whole, not the same or not a program is never offered", async () => {
  const { as } = await start();
  assert.equal((await put(as, "0".repeat(64))).statusCode, 400);
  assert.equal((await as(OWNER, "GET", "")).json().installer, null);
  const { id: up } = (await as(OWNER, "POST", "/installer", { version: "0.1.1", size: file.length, code: CODE })).json() as { id: string };
  assert.equal((await as(OWNER, "POST", `/installer/${up}/parts/0`, Buffer.alloc(PART, 1))).statusCode, 400);
  assert.equal((await as(OWNER, "POST", `/installer/${up}/parts/1`, Buffer.alloc(5))).statusCode, 400);
  assert.equal((await as(OWNER, "POST", `/installer/${up}/finish`, { sha256: sha, code: CODE })).statusCode, 400);
  assert.equal((await as(OWNER, "GET", "/installer")).statusCode, 404);
});
