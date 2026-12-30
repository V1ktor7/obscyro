import { createHash } from "node:crypto";

import type { DbClient } from "../lib/db.js";
import { AppError, BadRequest, NotFound } from "../lib/errors.js";

// ---------------------------------------------------------------------------
// The desktop application: who may download it, and the file itself.
//
// Access is its own list, not a role: an administrator can change roles, so a
// role would let one give oneself the right. `may_grant` is set by migration
// 091 only; no route here writes it.
// ---------------------------------------------------------------------------

export const PART = 4 * 1024 * 1024;
const MAX_SIZE = 300 * 1024 * 1024;

export interface Installer {
  id: string;
  version: string;
  size: number;
  sha256: string;
  createdAt: string;
}

export async function accessOf(db: DbClient, userId: string): Promise<{ mayDownload: boolean; mayGrant: boolean }> {
  const { rows } = await db.query<{ may_grant: boolean }>(`SELECT may_grant FROM app.desktop_access WHERE user_id = $1`, [userId]);
  return { mayDownload: rows.length > 0, mayGrant: rows[0]?.may_grant === true };
}

export async function assertMay(db: DbClient, userId: string, what: "download" | "grant"): Promise<void> {
  const a = await accessOf(db, userId);
  if (what === "download" ? !a.mayDownload : !a.mayGrant) {
    throw new AppError("FORBIDDEN", "The desktop application was not shared with this account.", 403);
  }
}

export async function people(db: DbClient): Promise<{ userId: string; name: string; email: string; mayGrant: boolean }[]> {
  const { rows } = await db.query<{ user_id: string; name: string; email: string; may_grant: boolean }>(
    `SELECT a.user_id, u.name, u.email, a.may_grant
       FROM app.desktop_access a JOIN app.users u ON u.id = a.user_id
      ORDER BY a.may_grant DESC, a.granted_at ASC`,
  );
  return rows.map((r) => ({ userId: r.user_id, name: r.name, email: r.email, mayGrant: r.may_grant }));
}

/**
 * Only an account that exists: signing up does not prove an address, so an
 * access waiting for an address would go to whoever signs up with it first.
 */
export async function give(db: DbClient, email: string, by: string): Promise<string> {
  const { rows } = await db.query<{ id: string }>(`SELECT id FROM app.users WHERE email = $1`, [email.trim().toLowerCase()]);
  const id = rows[0]?.id;
  if (!id) throw NotFound("USER_NOT_FOUND", "No account uses this email.");
  await db.query(`INSERT INTO app.desktop_access (user_id, granted_by) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING`, [id, by]);
  return id;
}

/** Never someone who may grant: the list cannot be left without anyone to look after it. */
export async function takeBack(db: DbClient, userId: string): Promise<void> {
  const { rows } = await db.query(`DELETE FROM app.desktop_access WHERE user_id = $1 AND NOT may_grant RETURNING user_id`, [userId]);
  if (!rows.length) throw NotFound("ACCESS_NOT_FOUND", "This access is not there, or cannot be taken back.");
}

export async function current(db: DbClient): Promise<Installer | null> {
  const { rows } = await db.query<{ id: string; version: string; size: string; sha256: string; created_at: Date }>(
    `SELECT id, version, size, sha256, created_at FROM app.desktop_installer WHERE ready ORDER BY created_at DESC LIMIT 1`,
  );
  const r = rows[0];
  return r ? { id: r.id, version: r.version, size: Number(r.size), sha256: r.sha256, createdAt: r.created_at.toISOString() } : null;
}

/** The file, one part at a time: it is never whole in memory. */
export async function* bytesOf(db: DbClient, id: string, size: number): AsyncGenerator<Buffer> {
  for (let n = 0; n * PART < size; n++) {
    const { rows } = await db.query<{ bytes: Buffer }>(`SELECT bytes FROM app.desktop_installer_part WHERE installer_id = $1 AND n = $2`, [id, n]);
    if (!rows[0]) throw new Error(`Part ${n} of the installer is missing.`);
    yield rows[0].bytes;
  }
}

export async function begin(db: DbClient, version: string, size: number, by: string): Promise<string> {
  if (size > MAX_SIZE) throw BadRequest("TOO_LARGE", "This file is too large to be the installer.");
  // What an earlier upload left unfinished is of no use to anyone.
  await db.query(`DELETE FROM app.desktop_installer WHERE NOT ready`);
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO app.desktop_installer (version, size, uploaded_by) VALUES ($1, $2, $3) RETURNING id`,
    [version, size, by],
  );
  return rows[0]!.id;
}

async function pending(db: DbClient, id: string): Promise<number> {
  const { rows } = await db.query<{ size: string }>(`SELECT size FROM app.desktop_installer WHERE id = $1 AND NOT ready`, [id]);
  if (!rows[0]) throw NotFound("UPLOAD_NOT_FOUND", "This upload is no longer open. Start again.");
  return Number(rows[0].size);
}

export async function putPart(db: DbClient, id: string, n: number, bytes: Buffer): Promise<void> {
  const size = await pending(db, id);
  if (n * PART >= size || bytes.length !== Math.min(PART, size - n * PART)) throw BadRequest("BAD_PART", "This part does not fit the file.");
  if (n === 0 && bytes.subarray(0, 2).toString("latin1") !== "MZ") throw BadRequest("NOT_A_PROGRAM", "This is not a Windows installer.");
  await db.query(
    `INSERT INTO app.desktop_installer_part (installer_id, n, bytes) VALUES ($1, $2, $3)
     ON CONFLICT (installer_id, n) DO UPDATE SET bytes = EXCLUDED.bytes`,
    [id, n, bytes],
  );
}

/** Read back in full and compared with what was sent, before anyone can download it. */
export async function finish(db: DbClient, id: string, sha256: string): Promise<void> {
  const size = await pending(db, id);
  const hash = createHash("sha256");
  try {
    for await (const b of bytesOf(db, id, size)) hash.update(b);
  } catch {
    throw BadRequest("INCOMPLETE", "Part of the file did not arrive. Start again.");
  }
  if (hash.digest("hex") !== sha256) throw BadRequest("DIFFERENT_FILE", "What arrived is not what was sent. Start again.");
  await db.query(`UPDATE app.desktop_installer SET ready = TRUE, sha256 = $2 WHERE id = $1`, [id, sha256]);
  await db.query(`DELETE FROM app.desktop_installer WHERE id <> $1`, [id]);
}
