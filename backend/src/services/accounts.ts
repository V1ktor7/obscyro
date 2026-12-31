import { randomInt } from "node:crypto";

import type { DbClient } from "../lib/db.js";
import { Conflict } from "../lib/errors.js";

/** Without the letters and digits that are mistaken for one another when read aloud or copied by hand. */
const SIGNS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";

/** Twenty signs drawn at random, about 116 bits: "Kp7w-…", which nobody chose and nobody can guess. */
export function newCode(): string {
  const signs = Array.from({ length: 20 }, () => SIGNS[randomInt(SIGNS.length)]).join("");
  return signs.match(/.{4}/g)!.join("-");
}

/**
 * A new account, empty: no project of anyone else is in it. The code is
 * returned once; only its hash is kept. An existing account is never touched.
 */
export async function createAccount(db: DbClient, email: string, name: string): Promise<{ userId: string; code: string }> {
  const code = newCode();
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO app.users (email, name, password_hash)
     VALUES ($1, $2, crypt($3, gen_salt('bf', 12)))
     ON CONFLICT (email) DO NOTHING
     RETURNING id`,
    [email.trim().toLowerCase(), name, code],
  );
  if (!rows[0]) throw Conflict("ACCOUNT_EXISTS", "An account already uses this email.");
  return { userId: rows[0].id, code };
}
