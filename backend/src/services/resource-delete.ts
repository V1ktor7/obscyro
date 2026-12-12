import type { DbClient } from "../lib/db.js";
import { Conflict, NotFound } from "../lib/errors.js";
import type { DatasetRow } from "./datasets.js";

/**
 * Deleting a dataset or an ingest source, and what stops it.
 *
 * The database would let both go and take a sync, a forecast loop or a kept
 * series with them without a word (ON DELETE CASCADE), or leave a lab model
 * and a channel pointing at nothing (SET NULL). So the question is asked
 * first, in words: what still reads this? While something does, the delete is
 * refused and names it. What is then removed is only what belongs to the thing
 * itself: a dataset's rows and versions.
 */

/** Something that still reads the resource: what kind of thing, and its name. */
export interface Dependent {
  kind: string;
  name: string;
}

const nameOf = (r: Record<string, unknown>): string => {
  for (const k of ["name", "label", "title", "key", "slug", "id"]) {
    const v = r[k];
    if (typeof v === "string" && v.trim()) return v;
  }
  return "unnamed";
};

/** One list of dependents: every row of a table that points at the resource, named by what the row calls itself. */
async function pointing(db: DbClient, kind: string, table: string, where: string, id: string): Promise<Dependent[]> {
  const { rows } = await db.query<{ r: Record<string, unknown> }>(`SELECT to_jsonb(t) AS r FROM app.${table} t WHERE ${where}`, [id]);
  return rows.map((x) => ({ kind, name: nameOf(x.r) }));
}

const listed = (deps: readonly Dependent[]): string => deps.map((d) => `${d.kind} "${d.name}"`).join(", ");

/** What still reads a dataset. A pipeline names its datasets inside its graph, so it is found by the identifier written there. */
export async function datasetDependents(db: DbClient, dataset: Pick<DatasetRow, "id" | "projectId">): Promise<Dependent[]> {
  const id = dataset.id;
  const found = await Promise.all([
    pointing(db, "sync", "sync", "t.dataset_id = $1", id),
    pointing(db, "forecast loop", "forecast_loop", "t.dataset_id = $1 OR t.driver_dataset_id = $1", id),
    pointing(db, "kept series", "kept_series", "t.dataset_id = $1", id),
    pointing(db, "series catch-up", "series_catchup", "t.dataset_id = $1", id),
    pointing(db, "object type source", "object_type_datasource", "t.dataset_id = $1", id),
    pointing(db, "lab model", "lab_model", "t.dataset_id = $1", id),
    db
      .query<{ name: string }>(`SELECT name FROM app.pipeline WHERE project_id = $2 AND position($1 in nodes::text) > 0`, [id, dataset.projectId])
      .then((r) => r.rows.map((x) => ({ kind: "pipeline", name: x.name }))),
    db
      .query<{ to_type: string; to_id: string }>(`SELECT to_type, to_id FROM app.resource_reference WHERE from_type = 'dataset' AND from_id = $1`, [id])
      .then((r) => r.rows.map((x) => ({ kind: `${x.to_type} (reference)`, name: x.to_id }))),
  ]);
  return found.flat();
}

export interface DatasetDeleted {
  deleted: true;
  name: string;
  /** The rows the dataset held: they went with it. */
  rows: number;
}

/** Delete a dataset nothing reads any more, with its rows and versions. Refused, naming what reads it, otherwise. */
export async function deleteDataset(db: DbClient, dataset: DatasetRow): Promise<DatasetDeleted> {
  const deps = await datasetDependents(db, dataset);
  if (deps.length > 0) {
    throw Conflict("DATASET_IN_USE", `"${dataset.name}" is still read by ${listed(deps)}. Delete or repoint ${deps.length === 1 ? "it" : "them"} first.`, { dependents: deps });
  }
  // What pointed at the dataset from upstream is only a note of where it came from: it goes with it.
  await db.query(`DELETE FROM app.resource_reference WHERE to_type = 'dataset' AND to_id = $1`, [dataset.id]);
  const { rowCount } = await db.query(`DELETE FROM app.dataset WHERE id = $1`, [dataset.id]);
  if (!rowCount) throw NotFound("DATASET_NOT_FOUND", "Dataset not found.");
  return { deleted: true, name: dataset.name, rows: dataset.rowCount };
}

export interface SourceRow {
  id: string;
  name: string;
  type: string;
  projectId: string | null;
  createdAt: string;
}

/** The ingest sources a user created that belong to no project: nothing in a project's pages lists them. */
export async function unattachedSources(db: DbClient, userId: string): Promise<SourceRow[]> {
  const { rows } = await db.query<{ id: string; name: string; type: string; created_at: Date }>(
    `SELECT id, name, type, created_at FROM app.ingest_sources WHERE user_id = $1 AND project_id IS NULL ORDER BY created_at ASC`,
    [userId],
  );
  return rows.map((r) => ({ id: r.id, name: r.name, type: r.type, projectId: null, createdAt: new Date(r.created_at).toISOString() }));
}

/** What still reads an ingest source. */
export async function sourceDependents(db: DbClient, id: string): Promise<Dependent[]> {
  const found = await Promise.all([
    pointing(db, "sync", "sync", "t.source_id = $1", id),
    pointing(db, "channel", "data_channel", "t.source_id = $1", id),
    pointing(db, "dataset", "dataset", "t.source_id = $1", id),
  ]);
  return found.flat();
}

export interface SourceDeleted {
  deleted: true;
  name: string;
  /** The events received from it: they stay, and no longer name a source. */
  events: number;
}

/**
 * Delete an ingest source its creator no longer wants, when nothing reads it.
 * The events it received are kept: the record of what came in does not go
 * with the door it came through.
 */
export async function deleteIngestSource(db: DbClient, userId: string, id: string): Promise<SourceDeleted> {
  const { rows } = await db.query<{ id: string; name: string }>(`SELECT id, name FROM app.ingest_sources WHERE id = $1 AND user_id = $2`, [id, userId]);
  const source = rows[0];
  if (!source) throw NotFound("SOURCE_NOT_FOUND", "Ingest source not found.");
  const deps = await sourceDependents(db, id);
  if (deps.length > 0) {
    throw Conflict("SOURCE_IN_USE", `"${source.name}" is still read by ${listed(deps)}. Delete or repoint ${deps.length === 1 ? "it" : "them"} first.`, { dependents: deps });
  }
  const events = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM app.ingest_events WHERE source_id = $1`, [id]);
  await db.query(`DELETE FROM app.ingest_sources WHERE id = $1 AND user_id = $2`, [id, userId]);
  return { deleted: true, name: source.name, events: events.rows[0]?.n ?? 0 };
}
