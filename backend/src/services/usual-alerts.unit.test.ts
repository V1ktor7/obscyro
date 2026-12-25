import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { DbClient } from "../lib/db.js";
import { alertsToResolve, unitsOfKind } from "./twin-alert-scheduler.js";
import { evaluateAlerts, updateAlertRule, type TwinAlertRuleRow, type UnitMetrics } from "./twin.js";
import type { Standing, Standings } from "./usual.js";

// ---------------------------------------------------------------------------
// What the evaluator does with a rule that compares a site with its own habit:
// it opens on where the site stands, never on the threshold alone, and a site
// quieter than usual is said without being called an emergency.
// ---------------------------------------------------------------------------

const RULE: TwinAlertRuleRow = {
  id: "r1",
  environmentId: "p1",
  unitKind: null,
  metric: "occupancy",
  op: ">",
  threshold: 100,
  severity: "critical",
  messageTemplate: "{unit} — {value} %, usually {usual} %",
  recommendationTemplate: "Open the overflow room",
  asMeasured: true,
  aheadHours: null,
  actionKeys: null,
  usual: { confidence: 99, side: "both", readings: 2 },
};

const metrics = (occupancy: number | null): UnitMetrics =>
  ({ unitId: "u1", instanceCountByType: {}, values: { occupancy }, qualifiers: {}, occupancyPct: occupancy, numericMeans: {}, freshnessSeconds: null, freshnessBasis: "undeclared", valueAges: {}, fetchedAgeSeconds: null, linkedInstanceCount: 0 }) as unknown as UnitMetrics;

const KINDS = new Map([["u1", "org"]]);
const NAMES = new Map([["u1", "LAKESHORE"]]);
const stands = (s: Standing): Standings => new Map([["r1", new Map([["u1", s]])]]);

const HIGH: Standing = { state: "out", side: "high", calm: false, usual: 73.4, z: 3.5 };
const CALM: Standing = { state: "out", side: "low", calm: true, usual: 206.6, z: -3.8 };

/** Nothing is on file: every firing rule inserts. */
function fileDb(): { db: DbClient; writes: unknown[][] } {
  const writes: unknown[][] = [];
  const db = {
    query: async (q: string, p?: unknown[]) => {
      if (!/INSERT INTO app\.twin_alert\b/.test(q)) return { rows: [], rowCount: 0 };
      writes.push(p ?? []);
      return { rows: [{ id: `a${writes.length}`, created_at: new Date(), written_at: null, inserted: true }], rowCount: 1 };
    },
  } as unknown as DbClient;
  return { db, writes };
}

const evaluate = async (value: number, s?: Standings) => {
  const { db, writes } = fileDb();
  const fired = await evaluateAlerts(db, "p1", new Map([["u1", metrics(value)]]), KINDS, NAMES, [RULE], s, new Map([["occupancy", " %"]]));
  return { fired, writes };
};

describe("an alert on what is unusual here", () => {
  it("opens where the site is past its limits, with its usual level beside the value", async () => {
    const { fired, writes } = await evaluate(225, stands(HIGH));
    assert.equal(fired.length, 1);
    assert.equal(fired[0]!.severity, "critical");
    assert.equal(fired[0]!.message, "LAKESHORE — 225 %, usually 73 %");
    assert.equal(fired[0]!.recommendation, "Open the overflow room");
    assert.deepEqual([fired[0]!.usualValue, fired[0]!.usualZ, fired[0]!.calm], [73.4, 3.5, false]);
    assert.deepEqual(writes[0]!.slice(-3), [73.4, 3.5, false]);
  });

  it("does not open on a site past the number and as usual", async () => {
    assert.equal((await evaluate(210, stands({ state: "usual" }))).fired.length, 0);
    assert.equal((await evaluate(210, stands({ state: "unknown" }))).fired.length, 0);
  });

  it("says a site quieter than usual in its own words, and never as an emergency", async () => {
    const { fired } = await evaluate(103.2, stands(CALM));
    assert.equal(fired[0]!.severity, "info");
    assert.equal(fired[0]!.calm, true);
    assert.equal(fired[0]!.message, "LAKESHORE — 103 %, lower than usual (207 %)");
    // What the rule recommends was written for an overflow.
    assert.equal(fired[0]!.recommendation, "");
  });

  it("opens nothing when the past was not read, as on a viewer's read", async () => {
    assert.equal((await evaluate(225)).fired.length, 0);
  });

  it("leaves a rule with a fixed number as it was", async () => {
    const { db, writes } = fileDb();
    const fired = await evaluateAlerts(db, "p1", new Map([["u1", metrics(132)]]), KINDS, NAMES, [{ ...RULE, usual: null, messageTemplate: "{unit} — {value} %" }]);
    assert.equal(fired[0]!.message, "LAKESHORE — 132 %");
    assert.deepEqual(writes[0]!.slice(-3), [null, null, false]);
  });
});

describe("closing an alert on what is unusual", () => {
  const open = [{ id: "a1", unitInstanceId: "u1", ruleId: "r1" }];
  const closing = (value: number | null, s?: Standings) => alertsToResolve(open, [RULE], new Map([["u1", metrics(value)]]), KINDS, s);

  it("closes once the site is back to its habit, even past the number", () => {
    assert.deepEqual(closing(180, stands({ state: "usual" })), { resolve: ["a1"], unreadable: [] });
  });

  it("does not close while it stands", () => {
    assert.deepEqual(closing(90, stands(CALM)), { resolve: [], unreadable: [] });
  });

  it("closes nothing on a past it could not read, nor on a site that stopped reporting", () => {
    assert.deepEqual(closing(90), { resolve: [], unreadable: ["a1"] });
    assert.deepEqual(closing(90, stands({ state: "unknown" })), { resolve: [], unreadable: ["a1"] });
    assert.deepEqual(closing(null, stands({ state: "usual" })), { resolve: [], unreadable: ["a1"] });
  });
});

describe("the rule itself", () => {
  const row = { id: "r1", project_id: "p1", unit_kind: null, metric: "occupancy", op: ">", threshold: "100", severity: "critical", message_template: "m", recommendation_template: "", as_measured: true, ahead_hours: null, action_keys: null, usual_confidence: "99.00", usual_side: "both", usual_readings: 2 };
  const ruleDb = (updates: unknown[][]) =>
    ({
      query: async (q: string, p?: unknown[]) => {
        if (/^\s*UPDATE/.test(q)) updates.push(p ?? []);
        return { rows: [row], rowCount: 1 };
      },
    }) as unknown as DbClient;

  it("is checked on what it becomes: it cannot look ahead while it compares with the habit", async () => {
    await assert.rejects(updateAlertRule(ruleDb([]), "p1", "r1", { aheadHours: 6 }), /fixed number/);
    const updates: unknown[][] = [];
    await updateAlertRule(ruleDb(updates), "p1", "r1", { aheadHours: 6, usual: null });
    assert.deepEqual(updates[0]!.slice(-4), [true, null, null, null]);
  });

  it("keeps what it compares with when nothing is said of it", async () => {
    const updates: unknown[][] = [];
    const r = await updateAlertRule(ruleDb(updates), "p1", "r1", { threshold: 110 });
    assert.equal(updates[0]!.at(-4), false);
    assert.deepEqual(r.usual, { confidence: 99, side: "both", readings: 2 });
  });

  it("covers the units of its kind", () => {
    const kinds = new Map([["a", "hospital"], ["b", "ward"]]);
    assert.deepEqual(unitsOfKind(kinds, "ward"), ["b"]);
    assert.deepEqual(unitsOfKind(kinds, null), ["a", "b"]);
  });
});
