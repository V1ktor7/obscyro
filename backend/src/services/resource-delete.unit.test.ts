import assert from "node:assert/strict";
import { test } from "node:test";

import type { DbClient } from "../lib/db.js";
import type { DatasetRow } from "./datasets.js";
import { deleteDataset, deleteIngestSource, datasetDependents, sourceDependents, unattachedSources } from "./resource-delete.js";

const DATASET: DatasetRow = {
  id: "d1",
  projectId: "p1",
  name: "M02, Montreal",
  slug: "m02-montreal",
  kind: "table",
  description: null,
  path: "/d1",
  columnSchema: [],
  rowCount: 312,
  retentionDays: 0,
  sourceId: null,
  lastWrittenAt: null,
  createdAt: "2026-08-25T00:00:00.000Z",
  updatedAt: "2026-08-25T00:00:00.000Z",
};

/** A database where `holds` says which tables still point at the resource: table name to the rows found there. */
function fakeDb(holds: Record<string, Record<string, unknown>[]> = {}, opts: { source?: { id: string; name: string } | null; events?: number } = {}) {
  const calls: string[] = [];
  const db = {
    query: async (q: string) => {
      const sql = q.replace(/\s+/g, " ").trim();
      calls.push(sql);
      const table = /^SELECT to_jsonb\(t\) AS r FROM app\.([a-z_]+) t WHERE/.exec(sql)?.[1];
      if (table) {
        const rows = (holds[table] ?? []).map((r) => ({ r }));
        return { rows, rowCount: rows.length };
      }
      if (/^SELECT name FROM app\.pipeline WHERE project_id = \$2 AND position\(\$1 in nodes::text\) > 0$/.test(sql)) return { rows: holds.pipeline ?? [], rowCount: 0 };
      if (/^SELECT to_type, to_id FROM app\.resource_reference WHERE from_type = 'dataset' AND from_id = \$1$/.test(sql)) return { rows: holds.resource_reference ?? [], rowCount: 0 };
      if (/^SELECT id, name FROM app\.ingest_sources WHERE id = \$1 AND user_id = \$2$/.test(sql)) return { rows: opts.source ? [opts.source] : [], rowCount: opts.source ? 1 : 0 };
      if (/^SELECT id, name, type, created_at FROM app\.ingest_sources WHERE user_id = \$1 AND project_id IS NULL/.test(sql)) {
        return { rows: [{ id: "s9", name: "test_source", type: "webhook", created_at: new Date("2026-07-30T00:00:00.000Z") }], rowCount: 1 };
      }
      if (/^SELECT count\(\*\)::int AS n FROM app\.ingest_events WHERE source_id = \$1$/.test(sql)) return { rows: [{ n: opts.events ?? 0 }], rowCount: 1 };
      if (/^DELETE FROM app\.(resource_reference|dataset|ingest_sources) /.test(sql)) return { rows: [], rowCount: 1 };
      throw new Error(`unexpected statement: ${sql.slice(0, 100)}`);
    },
  } as unknown as DbClient;
  return { db, calls };
}

const deletes = (calls: string[]) => calls.filter((c) => c.startsWith("DELETE"));

test("a dataset nothing reads is deleted, with the note of where it came from, and says how many rows went with it", async () => {
  const { db, calls } = fakeDb();
  assert.deepEqual(await deleteDataset(db, DATASET), { deleted: true, name: "M02, Montreal", rows: 312 });
  assert.deepEqual(deletes(calls), ["DELETE FROM app.resource_reference WHERE to_type = 'dataset' AND to_id = $1", "DELETE FROM app.dataset WHERE id = $1"]);
});

test("a dataset something still reads is refused, by name, and nothing is deleted", async () => {
  // Each of these would be taken away, or left pointing at nothing, by the database's own rules.
  const holds = {
    sync: [{ id: "y1", name: "M02, hourly" }],
    forecast_loop: [{ id: "f1", name: "Admissions" }],
    kept_series: [{ id: "k1", label: "Respiratory detections" }],
    lab_model: [{ id: "m1", name: "taux" }],
    pipeline: [{ name: "Installations to OrgUnit" }],
    resource_reference: [{ to_type: "dashboard", to_id: "b1" }],
  };
  const { db, calls } = fakeDb(holds);
  const deps = await datasetDependents(db, DATASET);
  assert.deepEqual(
    deps.map((d) => `${d.kind}: ${d.name}`),
    ["sync: M02, hourly", "forecast loop: Admissions", "kept series: Respiratory detections", "lab model: taux", "pipeline: Installations to OrgUnit", "dashboard (reference): b1"],
  );
  await assert.rejects(
    () => deleteDataset(db, DATASET),
    (e: { code?: string; message: string }) => e.code === "DATASET_IN_USE" && /still read by sync "M02, hourly", forecast loop "Admissions"/.test(e.message) && /them first/.test(e.message),
  );
  assert.equal(deletes(calls).length, 0);
  // One dependent is "it", and is enough to refuse.
  await assert.rejects(() => deleteDataset(fakeDb({ series_catchup: [{ id: "c1" }] }).db, DATASET), /series catch-up "c1"\. Delete or repoint it first/);
  await assert.rejects(() => deleteDataset(fakeDb({ object_type_datasource: [{ id: "o1", key: "orgunit" }] }).db, DATASET), /object type source "orgunit"/);
});

test("an ingest source is deleted by the user who created it, when nothing reads it, and its events are kept", async () => {
  const { db, calls } = fakeDb({}, { source: { id: "s9", name: "test_source" }, events: 14 });
  assert.deepEqual(await deleteIngestSource(db, "u1", "s9"), { deleted: true, name: "test_source", events: 14 });
  assert.deepEqual(deletes(calls), ["DELETE FROM app.ingest_sources WHERE id = $1 AND user_id = $2"]);
  // Somebody else's source, or none: not found, and nothing is touched.
  const other = fakeDb({}, { source: null });
  await assert.rejects(() => deleteIngestSource(other.db, "u2", "s9"), (e: { code?: string }) => e.code === "SOURCE_NOT_FOUND");
  assert.equal(deletes(other.calls).length, 0);
});

test("an ingest source a sync, a channel or a dataset still reads is refused, by name", async () => {
  const holds = { sync: [{ id: "y1", name: "Emergency, hourly" }], data_channel: [{ id: "c1", slug: "patient-intake" }], dataset: [{ id: "d1", name: "Emergency, hourly" }] };
  const { db, calls } = fakeDb(holds, { source: { id: "s1", name: "MSSS" } });
  assert.deepEqual((await sourceDependents(db, "s1")).map((d) => d.kind), ["sync", "channel", "dataset"]);
  await assert.rejects(() => deleteIngestSource(db, "u1", "s1"), (e: { code?: string; message: string }) => e.code === "SOURCE_IN_USE" && /channel "patient-intake"/.test(e.message));
  assert.equal(deletes(calls).length, 0);
});

test("the sources of a user that belong to no project are listed, oldest first", async () => {
  const { db, calls } = fakeDb();
  assert.deepEqual(await unattachedSources(db, "u1"), [{ id: "s9", name: "test_source", type: "webhook", projectId: null, createdAt: "2026-07-30T00:00:00.000Z" }]);
  assert.match(calls[0]!, /project_id IS NULL ORDER BY created_at ASC$/);
});
