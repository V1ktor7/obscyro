import { createHash } from "node:crypto";

import type { DbClient } from "../lib/db.js";

import { AppError, BadRequest } from "../lib/errors.js";

export interface UserRow {
  id: string;
  email: string;
  name: string;
  company: string | null;
  use_case: string | null;
  created_at: Date;
}

export interface KeyListRow {
  id: string;
  key_prefix: string;
  name: string;
  plan: string;
  monthly_quota: number;
  created_at: Date;
  last_used_at: Date | null;
}

export const MAX_TRIES = 10;
export const TRIES_MINUTES = 15;

const hashOf = (email: string) => createHash("sha256").update(email).digest("hex");

/**
 * Counts one try, before the code is looked at: tries sent all at once are
 * counted one by one, and none gets through past the limit. The wait runs from
 * the first try, so trying again while blocked does not lengthen it.
 */
async function countTry(db: DbClient, email: string): Promise<void> {
  const { rows } = await db.query<{ tries: number; wait: number }>(
    `INSERT INTO app.login_tries AS t (email_hash) VALUES ($1)
     ON CONFLICT (email_hash) DO UPDATE
        SET tries = CASE WHEN t.since < NOW() - make_interval(mins => $2) THEN 1 ELSE t.tries + 1 END,
            since = CASE WHEN t.since < NOW() - make_interval(mins => $2) THEN NOW() ELSE t.since END
     RETURNING tries, CEIL(EXTRACT(EPOCH FROM since + make_interval(mins => $2) - NOW()) / 60)::int AS wait`,
    [hashOf(email), TRIES_MINUTES],
  );
  const { tries, wait } = rows[0]!;
  if (tries === 1) await db.query(`DELETE FROM app.login_tries WHERE since < NOW() - INTERVAL '1 day'`);
  if (tries > MAX_TRIES) {
    const minutes = Math.max(1, wait);
    throw new AppError("TOO_MANY_TRIES", `Too many tries. Try again in ${minutes} min.`, 429, { minutes });
  }
}

export async function verifyUserLogin(
  db: DbClient,
  email: string,
  code: string,
): Promise<UserRow> {
  const typed = email.trim().toLowerCase();
  await countTry(db, typed);
  const { rows } = await db.query<UserRow & { password_hash: string | null }>(
    `SELECT id, email, name, company, use_case, created_at, password_hash
       FROM app.users
      WHERE email = $1`,
    [typed],
  );
  const user = rows[0];
  if (!user?.password_hash) {
    throw new AppError("INVALID_CREDENTIALS", "Invalid email or access code.", 401);
  }

  const ok = await db.query<{ match: boolean }>(
    `SELECT (password_hash = crypt($1, password_hash)) AS match
       FROM app.users
      WHERE id = $2`,
    [code, user.id],
  );
  if (!ok.rows[0]?.match) {
    throw new AppError("INVALID_CREDENTIALS", "Invalid email or access code.", 401);
  }

  await db.query(`DELETE FROM app.login_tries WHERE email_hash = $1`, [hashOf(typed)]);

  const { password_hash: _ph, ...safe } = user;
  return safe;
}

/** The access code asked again of someone already signed in, before what a stolen key must not be enough for. */
export async function confirmCode(db: DbClient, userId: string, code: string): Promise<void> {
  const { rows } = await db.query<{ email: string }>(`SELECT email FROM app.users WHERE id = $1`, [userId]);
  try {
    await verifyUserLogin(db, rows[0]?.email ?? "", code);
  } catch (e) {
    // Not a 401: the person is signed in, only this code is wrong.
    if (e instanceof AppError && e.code === "INVALID_CREDENTIALS") throw new AppError("WRONG_CODE", "The access code is not right.", 403);
    throw e;
  }
}

export const MIN_CODE = 12;
/** bcrypt reads no further: a longer code would be cut without a word. */
export const MAX_CODE_BYTES = 72;

/**
 * Replaces the access code. The present one is asked again, and counted like a
 * sign-in: a key left open in a browser is not enough to take the account.
 */
export async function changeCode(db: DbClient, userId: string, current: string, next: string): Promise<void> {
  if ([...next].length < MIN_CODE) throw BadRequest("CODE_TOO_SHORT", `The new code needs at least ${MIN_CODE} characters.`);
  if (Buffer.byteLength(next) > MAX_CODE_BYTES) throw BadRequest("CODE_TOO_LONG", "The new code is too long.");
  if (next === current) throw BadRequest("CODE_UNCHANGED", "The new code is the same as the present one.");
  await confirmCode(db, userId, current);
  await db.query(`UPDATE app.users SET password_hash = crypt($1, gen_salt('bf', 12)) WHERE id = $2`, [next, userId]);
}

export async function listUserKeys(
  db: DbClient,
  userId: string,
): Promise<KeyListRow[]> {
  const { rows } = await db.query<KeyListRow>(
    `SELECT id, key_prefix, name, plan, monthly_quota, created_at, last_used_at
       FROM app.api_keys
      WHERE user_id = $1 AND revoked_at IS NULL
      ORDER BY created_at DESC`,
    [userId],
  );
  return rows;
}

export const SESSION_DAYS = 30;

/** Closes the sessions of the account that nobody used for a month: a browser wiped, a computer given away. */
export async function closeOldSessions(db: DbClient, userId: string): Promise<void> {
  await db.query(
    `UPDATE app.api_keys SET revoked_at = NOW()
      WHERE user_id = $1 AND is_session AND revoked_at IS NULL
        AND COALESCE(last_used_at, created_at) < NOW() - make_interval(days => $2)`,
    [userId, SESSION_DAYS],
  );
}

/** Closes the session a request came with. A key someone created by hand is left alone: something else may use it. */
export async function closeSession(db: DbClient, apiKeyId: string): Promise<void> {
  await db.query(`UPDATE app.api_keys SET revoked_at = NOW() WHERE id = $1 AND is_session AND revoked_at IS NULL`, [apiKeyId]);
}

export async function resolveUserIdForApiKey(
  db: DbClient,
  apiKeyId: string,
): Promise<string | null> {
  const { rows } = await db.query<{ user_id: string | null }>(
    `SELECT user_id FROM app.api_keys WHERE id = $1`,
    [apiKeyId],
  );
  return rows[0]?.user_id ?? null;
}
