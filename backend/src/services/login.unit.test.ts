import assert from "node:assert/strict";
import { test } from "node:test";

import type { DbClient } from "../lib/db.js";
import { AppError } from "../lib/errors.js";
import { changeCode, MAX_TRIES, verifyUserLogin } from "./login.js";

/** Stands in for the database: it counts the tries as migration 092 does, and compares the codes in clear. */
function fake(code: string | null) {
  const state = { code, tries: new Map<string, number>(), checks: 0, sql: [] as string[], params: [] as unknown[][] };
  const db = {
    query: async (sql: string, params: unknown[] = []) => {
      state.sql.push(sql);
      state.params.push(params);
      const key = String(params[0]);
      if (sql.includes("INSERT INTO app.login_tries")) {
        state.tries.set(key, (state.tries.get(key) ?? 0) + 1);
        return { rows: [{ tries: state.tries.get(key), wait: 9 }] };
      }
      if (sql.includes("DELETE FROM app.login_tries WHERE email_hash")) state.tries.delete(key);
      if (sql.includes("AS match")) {
        state.checks += 1;
        return { rows: [{ match: params[0] === state.code }] };
      }
      if (sql.startsWith("UPDATE app.users")) state.code = key;
      if (sql.startsWith("SELECT email")) return { rows: [{ email: "a@example.org" }] };
      if (sql.includes("WHERE email = $1")) return { rows: key === "a@example.org" ? [{ id: "u", email: key, password_hash: state.code && "hash" }] : [] };
      return { rows: [] };
    },
  } as unknown as DbClient;
  return { db, state };
}

const refused = (code: string, status: number) => (e: unknown) => e instanceof AppError && e.code === code && e.statusCode === status;

test("after ten wrong codes the right one is refused too, without being looked at", async () => {
  const { db, state } = fake("right");
  for (let i = 0; i < MAX_TRIES; i++) await assert.rejects(verifyUserLogin(db, "A@example.org ", "wrong"), refused("INVALID_CREDENTIALS", 401));
  await assert.rejects(verifyUserLogin(db, "a@example.org", "right"), refused("TOO_MANY_TRIES", 429));
  assert.equal(state.checks, MAX_TRIES);
});

test("a right code starts the count again, so signing in often never blocks", async () => {
  const { db } = fake("right");
  for (let i = 0; i < 3 * MAX_TRIES; i++) await verifyUserLogin(db, "a@example.org", "right");
});

test("an email with no account is blocked the same way, and the email itself is not kept", async () => {
  const { db, state } = fake("right");
  for (let i = 0; i < MAX_TRIES; i++) await assert.rejects(verifyUserLogin(db, "nobody@example.org", "x"), refused("INVALID_CREDENTIALS", 401));
  await assert.rejects(verifyUserLogin(db, "nobody@example.org", "x"), refused("TOO_MANY_TRIES", 429));
  assert.match([...state.tries.keys()][0]!, /^[0-9a-f]{64}$/);
});

test("the code changes only with the present one, and those tries are counted", async () => {
  const { db, state } = fake("right");
  await assert.rejects(changeCode(db, "u", "wrong", "a new long code"), refused("WRONG_CODE", 403));
  assert.equal([...state.tries.values()][0], 1);
  await changeCode(db, "u", "right", "a new long code");
  assert.equal(state.code, "a new long code");
  assert.ok(state.sql.some((s) => s.includes("crypt($1, gen_salt('bf', 12))")));
});

test("a code too short, too long or unchanged is refused before anything is read", async () => {
  const { db, state } = fake("right");
  await assert.rejects(changeCode(db, "u", "right", "short"), refused("CODE_TOO_SHORT", 400));
  await assert.rejects(changeCode(db, "u", "right", "é".repeat(37)), refused("CODE_TOO_LONG", 400));
  await assert.rejects(changeCode(db, "u", "the same long code", "the same long code"), refused("CODE_UNCHANGED", 400));
  assert.equal(state.sql.length, 0);
});

test("an account that never had a code cannot be given one by whoever holds its key", async () => {
  const { db, state } = fake(null);
  await assert.rejects(changeCode(db, "u", "anything", "a new long code"), refused("WRONG_CODE", 403));
  assert.equal(state.code, null);
});
