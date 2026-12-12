import assert from "node:assert/strict";
import { test } from "node:test";

import type { DbClient } from "../lib/db.js";
import { AppError } from "../lib/errors.js";
import { draftKeptScenario, keepScenario, listKeptScenarios, removeKeptScenario } from "./kept-scenarios.js";

/**
 * A kept scenario: the actions a person chose, with the names of the day, and
 * no figure.
 */

const TYPES = [
  { key: "open_overflow", name: "Open overflow stretchers" },
  { key: "move_up", name: "Move admitted patients up to a ward" },
];

const refused = (run: () => unknown, code: string) =>
  assert.throws(run, (err: unknown) => err instanceof AppError && err.code === code);

test("a kept scenario names each action once, in the order it was added, by the name the project gives it today", () => {
  assert.deepEqual(draftKeptScenario(["move_up", "open_overflow", "move_up"], TYPES), [
    { key: "move_up", name: "Move admitted patients up to a ward" },
    { key: "open_overflow", name: "Open overflow stretchers" },
  ]);
});

test("a scenario with no action is the forecast itself: there is nothing to keep", () => {
  refused(() => draftKeptScenario([], TYPES), "SCENARIO_EMPTY");
});

test("a key that is not an action type of the project is refused, and so is a list too long", () => {
  refused(() => draftKeptScenario(["open_overflow", "invented"], TYPES), "ACTION_UNKNOWN");
  const many = Array.from({ length: 13 }, (_, i) => ({ key: `k${i}`, name: `Action ${i}` }));
  refused(() => draftKeptScenario(many.map((t) => t.key), many), "SCENARIO_TOO_LONG");
});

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

const ROW = {
  id: "5b0c7a52-0f4f-4d55-9a43-1f2d0a7c0001",
  unit_instance_id: "5b0c7a52-0f4f-4d55-9a43-1f2d0a7c0002",
  unit_name: "Site A",
  metric: "occupancy",
  metric_label: "Stretcher occupancy",
  actions: [{ key: "open_overflow", name: "Open overflow stretchers" }],
  kept_by_name: "A person",
  kept_at: new Date("2026-12-12T15:00:00.000Z"),
};
const KEEP = { projectId: "p", userId: "u", unit: { id: ROW.unit_instance_id, name: "Site A" }, metric: { key: "occupancy", label: "Stretcher occupancy" }, actions: ROW.actions };

test("keeping stores the keys and the names, and no figure", async () => {
  const { db, asked } = fake([[{ id: ROW.id }], [ROW]]);
  const { scenario, created } = await keepScenario(db, KEEP);
  assert.equal(created, true);
  assert.deepEqual(scenario, {
    id: ROW.id,
    unit: { id: ROW.unit_instance_id, name: "Site A" },
    metric: { key: "occupancy", label: "Stretcher occupancy" },
    actions: ROW.actions,
    keptBy: "A person",
    keptAt: "2026-12-12T15:00:00.000Z",
  });
  assert.deepEqual(asked[0]!.params, ["p", ROW.unit_instance_id, "Site A", "occupancy", "Stretcher occupancy", ["open_overflow"], JSON.stringify(ROW.actions), "u"]);
});

test("the same actions kept again give back the scenario already kept", async () => {
  // The insert finds the row already there and returns nothing: the row is read by its keys.
  const { db, asked } = fake([[], [ROW]]);
  const { scenario, created } = await keepScenario(db, KEEP);
  assert.equal(created, false);
  assert.equal(scenario.id, ROW.id);
  assert.match(asked[1]!.sql, /action_keys = \$4::text\[\]/);
  assert.deepEqual(asked[1]!.params, ["p", ROW.unit_instance_id, "occupancy", ["open_overflow"]]);
});

test("the list is read for one unit and one measure of the project, most recent first", async () => {
  const { db, asked } = fake([[ROW]]);
  const list = await listKeptScenarios(db, "p", ROW.unit_instance_id, "occupancy");
  assert.equal(list.length, 1);
  assert.match(asked[0]!.sql, /ORDER BY s\.kept_at DESC/);
  assert.deepEqual(asked[0]!.params, ["p", ROW.unit_instance_id, "occupancy", 20]);
});

test("removing is held to the project, and says when there was nothing to remove", async () => {
  const one = fake([[{ unit_instance_id: ROW.unit_instance_id, metric: "occupancy" }]]);
  assert.deepEqual(await removeKeptScenario(one.db, "p", ROW.id), { unitId: ROW.unit_instance_id, metric: "occupancy" });
  assert.deepEqual(one.asked[0]!.params, ["p", ROW.id]);
  const none = fake([[]]);
  assert.equal(await removeKeptScenario(none.db, "p", ROW.id), null);
});
