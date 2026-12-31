import assert from "node:assert/strict";
import { test } from "node:test";

import { previewRows } from "./datasets.js";

test("a preview reads the last version alone, never the whole table in order", async () => {
  const asked: string[] = [];
  const db = {
    query: async (sql: string) => {
      asked.push(sql);
      return /FROM app\.dataset_row/.test(sql) ? { rows: [{ data: { a: 1 } }] } : { rows: [{ id: "d", kind: "table", created_at: new Date(0), updated_at: new Date(0) }] };
    },
  };
  assert.deepEqual(await previewRows(db as never, "d", 25), [{ a: 1 }]);
  const read = asked.at(-1)!;
  assert.match(read, /version_id = \(SELECT id .* ORDER BY version DESC LIMIT 1\)/);
  assert.match(read, /ORDER BY r\.id \+ 0\s+LIMIT/, "ordering by the key itself took over 25 seconds in production");
});
