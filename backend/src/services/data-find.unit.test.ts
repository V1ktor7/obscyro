import assert from "node:assert/strict";
import { test } from "node:test";

import type { JsonAsk } from "./ai-models.js";
import { findSources, readFound } from "./data-find.js";

const sources = Array.from({ length: 8 }, (_, i) => ({ id: `d${i + 1}` }));
const read = (data: unknown) => readFound(data, sources, ["Bed"], "show the beds of 2026");

test("only sources and pages that exist are kept, each once, and not too many", () => {
  assert.deepEqual(read({ sources: ["S2", "S2", "S99", 4], open: null, type: null, say: "Here." }), { datasetIds: ["d2"], open: null, say: "Here." });
  assert.equal(read({ sources: sources.map((_, i) => `S${i + 1}`) }).datasetIds.length, 6);
  assert.deepEqual(read({ sources: [], open: "objects", type: "Bed", say: "" }).open, { page: "objects", object: "Bed" });
  assert.equal(read({ sources: [], open: "objects", type: "Invented" }).open, null);
  assert.equal(read({ sources: [], open: "api_keys", type: null }).open, null);
  assert.equal(read({ sources: ["S1"], open: "network", type: null }).open, null, "a source to work on comes first");
  assert.deepEqual(read(null), { datasetIds: [], open: null, say: null });
});

test("a figure nobody gave is not shown", () => {
  assert.equal(read({ sources: [], say: "There are 412 beds." }).say, null);
  assert.equal(read({ sources: [], say: "Nothing for 2026." }).say, "Nothing for 2026.");
});

test("the model is given names, and no value of the data", async () => {
  const row = { id: "d1", project_id: "p", name: "Permits", slug: "permits", kind: "table", description: "secret note", path: "/MSSS", column_schema: [{ name: "beds", type: "number", example: "51211000" }], row_count: 777, retention_days: 30, source_id: null, last_written_at: null, created_at: new Date(), updated_at: new Date() };
  const db = { query: async (sql: string) => ({ rows: /app\.dataset\b/.test(sql) && !/pipeline/.test(sql) ? [row] : /ontology_object_types/.test(sql) ? [{ name: "Bed" }] : [] }) };
  let sent: JsonAsk | null = null;
  const found = await findSources(db as never, { id: "p", organizationId: "o" }, { model: "m", request: "connect the permits" }, async (a) => { sent = a; return { data: { sources: ["S1"], open: null, type: null, say: "The permits." }, model: "m", inputTokens: 1, outputTokens: 1 }; });
  assert.deepEqual(found.datasetIds, ["d1"]);
  const { user } = sent! as JsonAsk;
  assert.match(user, /Permits.*MSSS.*beds.*Bed/);
  for (const held of ["51211000", "777", "secret note"]) assert.ok(!user.includes(held), held);
});
