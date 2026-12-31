import assert from "node:assert/strict";
import { test } from "node:test";

import { folderPath, moveDataset } from "./datasets.js";

test("a folder is one level, whatever was typed", () => {
  assert.equal(folderPath("CIUSSS Centre-Sud"), "/CIUSSS Centre-Sud");
  assert.equal(folderPath(" /raw//2026 "), "/raw 2026");
  assert.equal(folderPath(null), "/");
  assert.equal(folderPath(" / "), "/");
});

test("a dataset is moved within its own project only", async () => {
  const asked: [string, unknown[]][] = [];
  const db = (found: number) => ({
    query: async (sql: string, values: unknown[]) => {
      asked.push([sql, values]);
      return /^UPDATE/.test(sql) ? { rowCount: found, rows: [] } : { rows: [{ id: "d", project_id: "p", path: "/CHUM", row_count: "0", created_at: new Date(0), updated_at: new Date(0) }] };
    },
  });
  assert.equal((await moveDataset(db(1) as never, "p", "d", "CHUM")).path, "/CHUM");
  assert.match(asked[0]![0], /WHERE id = \$1 AND project_id = \$2/);
  assert.deepEqual(asked[0]![1], ["d", "p", "/CHUM"]);
  await assert.rejects(moveDataset(db(0) as never, "other", "d", "CHUM"), /not found/i);
});
