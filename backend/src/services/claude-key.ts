import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

import Anthropic from "@anthropic-ai/sdk";

import { analystOffBecause, config, type AnalystOff } from "../lib/config.js";
import type { DbClient } from "../lib/db.js";
import { AppError, BadRequest } from "../lib/errors.js";

// ---------------------------------------------------------------------------
// The Claude key of this server: the one pasted in the Studio, else the
// ANTHROPIC_API_KEY variable.
//
// It is sealed (AES-256-GCM) before it reaches the database. What opens it is
// derived from the database's own password, which the API already holds and a
// copy of the database does not contain. Changing that password makes the
// stored key unreadable: it is then pasted again, and nothing else is lost.
//
// The key never goes back to a browser, to the log or to the audit trail. Only
// its last four characters are shown.
// ---------------------------------------------------------------------------

type Env = Record<string, string | undefined>;
const RELOAD_MS = 60_000;

/** The key pasted in the Studio, opened; null when there is none. */
let pasted: string | null = null;

/** The key in use right now. Read at each call, so a new one needs no restart. */
export const claudeKey = (env: Env = process.env): string => pasted ?? (env.ANTHROPIC_API_KEY ?? "").trim();

/** The settings the model services read, with the key in use. */
export const withClaudeKey = (env: Env = process.env): Env => ({ ...env, ANTHROPIC_API_KEY: claudeKey(env) });

/** Why the analyst cannot be asked right now; null when it can. */
export const analystOffNow = (): AnalystOff | null => analystOffBecause({ anthropicApiKey: claudeKey(), analystModel: config.analystModel });

function sealingKey(env: Env): Buffer {
  let password = "";
  try {
    password = new URL(env.DATABASE_URL ?? "").password;
  } catch {
    // No readable address: refused below, in words.
  }
  if (!password) throw new AppError("NO_SEALING_SECRET", "This server cannot keep a key safely, so nothing was saved. The ANTHROPIC_API_KEY variable still works.", 503);
  return Buffer.from(hkdfSync("sha256", password, "obscyro", "server-keys/v1", 32));
}

export function seal(key: string, env: Env = process.env): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", sealingKey(env), iv);
  const body = Buffer.concat([c.update(key, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), body].map((b) => b.toString("base64")).join(".");
}

/** Null when it was sealed with another secret, or was changed since. */
export function open(sealed: string, env: Env = process.env): string | null {
  try {
    const [iv, tag, body] = sealed.split(".").map((s) => Buffer.from(s, "base64"));
    const d = createDecipheriv("aes-256-gcm", sealingKey(env), iv!, { authTagLength: 16 });
    d.setAuthTag(tag!);
    return Buffer.concat([d.update(body!), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

interface Row {
  sealed: string;
  ends: string;
  saved_at: Date;
  by: string | null;
}
const rowOf = async (db: DbClient): Promise<Row | null> =>
  (
    await db.query<Row>(
      `SELECT k.sealed, k.ends, k.saved_at, u.name AS by
         FROM app.server_keys k LEFT JOIN app.users u ON u.id = k.saved_by
        WHERE k.name = 'anthropic'`,
    )
  ).rows[0] ?? null;

export async function loadClaudeKey(db: DbClient, env: Env = process.env): Promise<void> {
  const row = await rowOf(db);
  pasted = row ? open(row.sealed, env) : null;
}

/** Read at start, then every minute: a key pasted through another copy of the API reaches this one. */
export async function startClaudeKey(db: DbClient, log: { warn: (o: unknown, m: string) => void }): Promise<void> {
  const load = () => loadClaudeKey(db).catch((err: unknown) => log.warn({ err }, "the stored Claude key could not be read"));
  await load();
  setInterval(() => void load(), RELOAD_MS).unref();
}

export type KeyState = "accepted" | "refused" | "unknown";

/** Asks Claude for its list of models: that reads no data and costs nothing. */
export async function tryKey(key: string, http: typeof fetch = fetch): Promise<KeyState> {
  try {
    await new Anthropic({ apiKey: key, timeout: 8_000, maxRetries: 0, fetch: http }).models.list({ limit: 1 });
    return "accepted";
  } catch (err) {
    return err instanceof Anthropic.APIError && (err.status === 401 || err.status === 403) ? "refused" : "unknown";
  }
}

export interface KeyStatus {
  /** Where the key in use comes from. */
  from: "studio" | "server" | null;
  ends: string | null;
  savedAt: string | null;
  savedBy: string | null;
  state: KeyState | null;
  /** A key was pasted here but can no longer be opened. */
  unreadable: boolean;
}

export async function keyStatus(db: DbClient, http: typeof fetch = fetch, env: Env = process.env): Promise<KeyStatus> {
  const row = await rowOf(db);
  pasted = row ? open(row.sealed, env) : null;
  const key = claudeKey(env);
  const here = pasted !== null;
  return {
    from: here ? "studio" : key ? "server" : null,
    ends: key ? key.slice(-4) : null,
    savedAt: here ? new Date(row!.saved_at).toISOString() : null,
    savedBy: here ? row!.by : null,
    state: key ? await tryKey(key, http) : null,
    unreadable: row !== null && !here,
  };
}

/** Tried before it is kept: a key Claude refuses never replaces one that works. */
export async function saveKey(db: DbClient, userId: string, raw: string, http: typeof fetch = fetch, env: Env = process.env): Promise<void> {
  const key = raw.trim();
  if (!/^sk-ant-[\x21-\x7e]{20,300}$/.test(key)) throw BadRequest("NOT_A_CLAUDE_KEY", "This is not a Claude key: it starts with sk-ant-. Nothing was saved.");
  const sealed = seal(key, env);
  const state = await tryKey(key, http);
  if (state === "refused") throw BadRequest("KEY_REFUSED", "Claude refused this key. Nothing was saved.");
  if (state === "unknown") throw new AppError("CLAUDE_UNREACHABLE", "Claude could not be reached to try this key. Nothing was saved. Try again in a minute.", 502);
  await db.query(
    `INSERT INTO app.server_keys (name, sealed, ends, saved_by) VALUES ('anthropic', $1, $2, $3)
     ON CONFLICT (name) DO UPDATE SET sealed = EXCLUDED.sealed, ends = EXCLUDED.ends, saved_by = EXCLUDED.saved_by, saved_at = NOW()`,
    [sealed, key.slice(-4), userId],
  );
  pasted = key;
}

export async function removeKey(db: DbClient): Promise<void> {
  await db.query(`DELETE FROM app.server_keys WHERE name = 'anthropic'`);
  pasted = null;
}
