import assert from "node:assert/strict";
import { test } from "node:test";

import type { DbClient } from "../lib/db.js";
import { AppError } from "../lib/errors.js";
import { keepAnalysisView, listAnalysisViews, removeAnalysisView, viewDraft } from "./analysis-views.js";

/** A kept view is a question, never its answer. */

const QUESTION = { step: "hour", agg: "mean", period: { days: 7 }, sites: [{ id: "a", slot: 0 }], focus: null, shift: "before", rank: "mean" } as const;
const DRAFT = viewDraft.parse({ name: "  Morning  ", series: "twin:occupancy", question: QUESTION });
const ROW = { id: "v1", name: "Morning", series_key: "twin:occupancy", question: QUESTION, kept_by_name: "A person", kept_at: new Date("2026-12-25T15:00:00.000Z") };

/** A database that answers each query from a list, in order, and keeps what it was asked. */
function fake(answers: unknown[][]): { db: DbClient; asked: { sql: string; params: unknown[] }[] } {
  const asked: { sql: string; params: unknown[] }[] = [];
  const db = {
    query: async (sql: string, params: unknown[] = []) => {
      asked.push({ sql, params });
      return { rows: answers.shift() ?? [] };
    },
  } as unknown as DbClient;
  return { db, asked };
}

test("a view is refused with a value in it, with no name, or over a period that ends before it starts", () => {
  const ok = (over: object) => viewDraft.safeParse({ name: "x", series: "twin:occupancy", question: QUESTION, ...over }).success;
  assert.equal(ok({}), true);
  assert.equal(ok({ name: "   " }), false);
  assert.equal(ok({ question: { ...QUESTION, values: [1, 2] } }), false);
  assert.equal(ok({ question: { ...QUESTION, sites: Array.from({ length: 7 }, (_, i) => ({ id: `s${i}`, slot: 0 })) } }), false);
  const [from, to] = ["2026-12-01T00:00:00.000Z", "2026-12-08T00:00:00.000Z"];
  assert.equal(ok({ question: { ...QUESTION, period: { from, to } } }), true);
  assert.equal(ok({ question: { ...QUESTION, period: { from: to, to: from } } }), false);
});

test("keeping stores the question in the project, under a trimmed name", async () => {
  const { db, asked } = fake([[{ id: "v1" }], [ROW]]);
  const view = await keepAnalysisView(db, "p", "u", DRAFT);
  assert.deepEqual(view, { id: "v1", name: "Morning", series: "twin:occupancy", question: QUESTION, keptBy: "A person", keptAt: "2026-12-25T15:00:00.000Z" });
  assert.deepEqual(asked[0]!.params, ["p", "Morning", "twin:occupancy", JSON.stringify(QUESTION), "u"]);
});

test("a name already taken is refused, and the view under it is left as it was", async () => {
  const { db, asked } = fake([[]]);
  await assert.rejects(
    () => keepAnalysisView(db, "p", "u", DRAFT),
    (e: unknown) => e instanceof AppError && e.code === "VIEW_NAME_TAKEN" && e.statusCode === 409 && /“Morning” already exists/.test(e.message),
  );
  assert.equal(asked.length, 1);
  assert.match(asked[0]!.sql, /DO NOTHING/);
});

test("the list and the removal stay inside the project", async () => {
  const { db, asked } = fake([[ROW], [{ name: "Morning" }], []]);
  assert.deepEqual((await listAnalysisViews(db, "p")).map((v) => v.name), ["Morning"]);
  assert.equal(await removeAnalysisView(db, "p", "v1"), "Morning");
  assert.equal(await removeAnalysisView(db, "p", "v2"), null);
  assert.ok(asked.every((a) => /project_id = \$1/.test(a.sql) && a.params[0] === "p"));
});
