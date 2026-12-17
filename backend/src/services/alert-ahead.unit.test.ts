import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { DbClient } from "../lib/db.js";
import { AHEAD_PREFIX, NO_AHEAD_OUTCOME, aheadOutcomes, crossingOf, dismissAhead, evaluateAhead, feedAheadOf, listOpenAhead, lookAhead, type FeedAheadRow } from "./alert-ahead.js";
import type { UnitForecast } from "./forecast-trial.js";
import { RULE_ACTIONS_MOST, checkLooksAt, listedActions, type TwinAlertRuleRow, type UnitMetrics } from "./twin.js";

// ---------------------------------------------------------------------------
// An alert raised ahead is a forecast said early, and never a measure.
//
// What these tests hold: it opens only with the notice its rule asks for, it
// holds while the forecast passes the threshold, it ends the moment the measure
// speaks for itself, and nothing here writes to the table of measured alerts.
// ---------------------------------------------------------------------------

const NOW = new Date("2026-12-04T09:20:00.000Z");
const hour = (h: number): string => new Date(Date.parse("2026-12-04T09:00:00.000Z") + h * 3_600_000).toISOString();

const RULE: TwinAlertRuleRow = {
  id: "r1",
  environmentId: "p1",
  unitKind: null,
  metric: "occupancy",
  op: ">",
  threshold: 100,
  severity: "critical",
  messageTemplate: "{unit} — {value} % of {threshold}",
  recommendationTemplate: "Open the overflow at {unit}",
  asMeasured: true,
  aheadHours: 6,
  actionKeys: null,
};

/** A forecast that starts at 09:00 (the hour running at NOW), one value an hour. */
const forecast = (likely: (number | null)[], over: Partial<UnitForecast> = {}): UnitForecast => ({
  unit: "u1",
  model: { key: "chronos", label: "Chronos-2" },
  step: "hour",
  origin: hour(0),
  issuedAt: "2026-12-04T09:05:00.000Z",
  low: likely.map((v) => (v === null ? null : v - 10)),
  likely,
  high: likely.map((v) => (v === null ? null : v + 10)),
  ...over,
});

const metrics = (occupancy: number | null): UnitMetrics =>
  ({
    unitId: "u1",
    instanceCountByType: {},
    values: { occupancy },
    occupancyPct: occupancy,
    numericMeans: {},
    freshnessSeconds: null,
    freshnessBasis: "undeclared",
    valueAges: {},
    fetchedAgeSeconds: null,
    linkedInstanceCount: 0,
  }) as unknown as UnitMetrics;

/** Records every statement and answers each by what it is, not by its order. */
function fakeDb(answer: (sql: string, params: unknown[]) => unknown[] = () => []): { db: DbClient; calls: { sql: string; params: unknown[] }[] } {
  const calls: { sql: string; params: unknown[] }[] = [];
  const db = {
    query: async (q: string, p?: unknown[]) => {
      const sql = q.replace(/\s+/g, " ").trim();
      calls.push({ sql, params: p ?? [] });
      const rows = answer(sql, p ?? []);
      return { rows, rowCount: rows.length };
    },
  } as unknown as DbClient;
  return { db, calls };
}

const KINDS = new Map([["u1", "hospital"]]);
const NAMES = new Map([["u1", "Hôpital A"]]);
const reads = (f: UnitForecast[]) => async () => f;

describe("where a forecast first passes a threshold", () => {
  it("is the first step not over whose likely value passes it, with what the model gave for that step", () => {
    // 09:00 is running, 15:00 is the first past 100.
    const c = crossingOf(forecast([90, 92, 95, 97, 99, 100, 104, 131]), RULE, NOW);
    assert.equal(c?.at.toISOString(), hour(6));
    assert.deepEqual([c?.low, c?.likely, c?.high], [94, 104, 114]);
    // 15:00 is 5 h 40 min after 09:20.
    assert.ok(Math.abs(c!.noticeHours - (5 + 40 / 60)) < 1e-9);
  });

  it("counts the step that is running, with no notice, and leaves out the steps that are over", () => {
    // A forecast made three hours ago: its 06:00 to 08:00 steps are over, however high they were.
    const old = forecast([180, 180, 180, 120, 90], { origin: hour(-3) });
    const c = crossingOf(old, RULE, NOW);
    assert.equal(c?.at.toISOString(), hour(0));
    assert.equal(c?.noticeHours, 0);
    // Every step over: it says nothing of what is ahead.
    assert.equal(crossingOf(forecast([180, 180], { origin: hour(-5) }), RULE, NOW), null);
  });

  it("is on the likely value alone: a high range past the threshold opens nothing", () => {
    assert.equal(crossingOf(forecast([95, 96, 97]), RULE, NOW), null);
  });

  it("leaves out a step with a value missing, and never fills it in", () => {
    const f = forecast([90, 150, 150, 90]);
    f.low[1] = null;
    f.likely[2] = null;
    assert.equal(crossingOf(f, RULE, NOW), null);
  });

  it("follows the rule's own comparison", () => {
    const low = { op: "<" as const, threshold: 10 };
    assert.equal(crossingOf(forecast([14, 12, 9, 8]), low, NOW)?.at.toISOString(), hour(2));
    assert.equal(crossingOf(forecast([14, 12, 10]), low, NOW), null);
    assert.equal(crossingOf(forecast([14, 12, 10]), { op: "<=", threshold: 10 }, NOW)?.at.toISOString(), hour(2));
  });
});

describe("one unit and one rule, looked at ahead", () => {
  const rising = forecast([90, 92, 95, 97, 99, 100, 104]);

  it("says the forecast crosses when the measure is still under the threshold", () => {
    const looked = lookAhead(RULE, "hospital", metrics(92), rising, NOW);
    assert.equal(looked.state, "crosses");
  });

  it("is quiet once the measure itself passes the threshold: nothing is ahead any more", () => {
    assert.deepEqual(lookAhead(RULE, "hospital", metrics(101), rising, NOW), { state: "quiet", why: "measured" });
    // Even for a rule that only looks ahead: it is no longer a forecast.
    assert.deepEqual(lookAhead({ ...RULE, asMeasured: false }, "hospital", metrics(101), rising, NOW), { state: "quiet", why: "measured" });
  });

  it("looks at the forecast when the measure cannot be read", () => {
    assert.equal(lookAhead(RULE, "hospital", metrics(null), rising, NOW).state, "crosses");
    assert.equal(lookAhead(RULE, "hospital", undefined, rising, NOW).state, "crosses");
  });

  it("says why it is quiet: the rule, no shown forecast, or a forecast that stays under", () => {
    assert.deepEqual(lookAhead(undefined, "hospital", metrics(92), rising, NOW), { state: "quiet", why: "rule" });
    assert.deepEqual(lookAhead({ ...RULE, aheadHours: null }, "hospital", metrics(92), rising, NOW), { state: "quiet", why: "rule" });
    assert.deepEqual(lookAhead({ ...RULE, unitKind: "ward" }, "hospital", metrics(92), rising, NOW), { state: "quiet", why: "rule" });
    assert.deepEqual(lookAhead(RULE, "hospital", metrics(92), undefined, NOW), { state: "quiet", why: "not_shown" });
    assert.deepEqual(lookAhead(RULE, "hospital", metrics(92), forecast([90, 91, 92]), NOW), { state: "quiet", why: "cleared" });
  });
});

describe("a project looked at ahead", () => {
  const rising = forecast([90, 92, 95, 97, 99, 100, 104, 131]);

  it("opens an alert when the crossing is at least as far as the rule asks, kept apart from the measured ones", async () => {
    // Six hours of notice asked, 5 h 40 min given: one hour less asked, and it opens.
    const rule = { ...RULE, aheadHours: 5 };
    const { db, calls } = fakeDb((sql) => (sql.startsWith("INSERT INTO app.twin_alert_ahead") ? [{ id: "new" }] : []));
    const result = await evaluateAhead(db, "p1", [rule], new Map([["u1", metrics(92)]]), KINDS, NAMES, NOW, reads([rising]));
    assert.deepEqual(result, { opened: 1, ended: 0 });

    const insert = calls.find((c) => c.sql.startsWith("INSERT INTO app.twin_alert_ahead"))!;
    assert.match(insert.sql, /ON CONFLICT \(project_id, unit_instance_id, rule_id\) WHERE status IN \('open', 'dismissed'\) DO NOTHING/);
    const [project, unit, ruleId, severity, metric, op, threshold, crossesAt, step, low, likely, high, modelKey, modelLabel, issuedAt, message, recommendation, notice] = insert.params;
    assert.deepEqual([project, unit, ruleId, severity, metric, op, threshold], ["p1", "u1", "r1", "critical", "occupancy", ">", 100]);
    assert.equal((crossesAt as Date).toISOString(), hour(6));
    assert.deepEqual([step, low, likely, high], ["hour", 94, 104, 114]);
    assert.deepEqual([modelKey, modelLabel, issuedAt], ["chronos", "Chronos-2", "2026-12-04T09:05:00.000Z"]);
    // The rule's own words, filled with the forecast value, and said to be a forecast.
    assert.equal(message, `${AHEAD_PREFIX}Hôpital A — 104 % of 100`);
    assert.equal(recommendation, "Open the overflow at Hôpital A");
    assert.ok(Math.abs((notice as number) - (5 + 40 / 60)) < 1e-9);
    // Nothing is written where the measured alerts are.
    assert.equal(calls.some((c) => /app\.twin_alert\b(?!_ahead)/.test(c.sql)), false);
  });

  it("opens nothing when the crossing is nearer than the notice the rule asks for", async () => {
    const { db, calls } = fakeDb();
    const result = await evaluateAhead(db, "p1", [RULE], new Map([["u1", metrics(92)]]), KINDS, NAMES, NOW, reads([rising]));
    assert.deepEqual(result, { opened: 0, ended: 0 });
    assert.equal(calls.some((c) => c.sql.startsWith("INSERT")), false);
  });

  it("keeps an alert that stands while the forecast still crosses, however near, and follows the forecast", async () => {
    const onFile = [{ id: "a1", unit_instance_id: "u1", rule_id: "r1" }];
    const { db, calls } = fakeDb((sql) => (sql.startsWith("SELECT id, unit_instance_id, rule_id") ? onFile : sql.startsWith("UPDATE app.twin_alert_ahead SET severity") ? [{ id: "a1" }] : []));
    // One hour from the crossing: far less than the six hours the rule asks to open one.
    const near = forecast([99, 104, 131]);
    const result = await evaluateAhead(db, "p1", [RULE], new Map([["u1", metrics(98)]]), KINDS, NAMES, NOW, reads([near]));
    assert.deepEqual(result, { opened: 0, ended: 0 });
    const update = calls.find((c) => c.sql.startsWith("UPDATE app.twin_alert_ahead SET severity"))!;
    // Open or dismissed: a dismissed alert is refreshed, and not opened again.
    assert.match(update.sql, /status IN \('open', 'dismissed'\)/);
    assert.equal((update.params[7] as Date).toISOString(), hour(1));
    assert.equal(calls.some((c) => c.sql.startsWith("INSERT") || /status = 'ended'/.test(c.sql)), false);
  });

  it("ends what stood and no longer does, and says why", async () => {
    const onFile = [
      { id: "measured", unit_instance_id: "u1", rule_id: "r1" },
      { id: "cleared", unit_instance_id: "u2", rule_id: "r1" },
      { id: "not-shown", unit_instance_id: "u3", rule_id: "r1" },
      { id: "rule-gone", unit_instance_id: "u4", rule_id: "r-deleted" },
      { id: "stands", unit_instance_id: "u5", rule_id: "r1" },
    ];
    const { db, calls } = fakeDb((sql, params) => {
      if (sql.startsWith("SELECT id, unit_instance_id, rule_id")) return onFile;
      if (sql.startsWith("UPDATE app.twin_alert_ahead SET severity")) return params[1] === "u5" ? [{ id: "stands" }] : [];
      if (/status = 'ended'/.test(sql)) return (params[0] as string[]).map((id) => ({ id }));
      return [];
    });
    const units = ["u1", "u2", "u3", "u4", "u5"];
    const result = await evaluateAhead(
      db,
      "p1",
      [RULE],
      new Map([
        ["u1", metrics(140)],
        ["u2", metrics(80)],
        ["u3", metrics(80)],
        ["u5", metrics(92)],
      ]),
      new Map(units.map((u) => [u, "hospital"])),
      new Map(units.map((u) => [u, u])),
      NOW,
      reads([rising, forecast([80, 81, 82], { unit: "u2" }), { ...rising, unit: "u4" }, { ...rising, unit: "u5" }]),
    );
    assert.equal(result.ended, 4);
    const ended = Object.fromEntries(calls.filter((c) => /status = 'ended'/.test(c.sql)).map((c) => [c.params[1], c.params[0]]));
    assert.deepEqual(ended, { measured: ["measured"], cleared: ["cleared"], not_shown: ["not-shown"], rule: ["rule-gone"] });
  });

  it("reads no forecast where no rule looks ahead and nothing stands", async () => {
    const { db, calls } = fakeDb();
    let read = 0;
    const result = await evaluateAhead(db, "p1", [{ ...RULE, aheadHours: null }], new Map(), KINDS, NAMES, NOW, async () => {
      read++;
      return [];
    });
    assert.deepEqual(result, { opened: 0, ended: 0 });
    assert.equal(read, 0);
    assert.equal(calls.length, 1);
  });

  it("looks only at units the twin's tree names", async () => {
    const { db, calls } = fakeDb();
    const rule = { ...RULE, aheadHours: 1 };
    await evaluateAhead(db, "p1", [rule], new Map(), KINDS, NAMES, NOW, reads([{ ...rising, unit: "gone" }]));
    assert.equal(calls.some((c) => c.sql.startsWith("INSERT") || c.sql.startsWith("UPDATE")), false);
  });
});

describe("what a screen is given, and what a person may do", () => {
  const ROW: FeedAheadRow = {
    id: "a1",
    rule_id: "r1",
    unit_instance_id: "u1",
    unit_name: "Hôpital A",
    severity: "critical",
    metric: "occupancy",
    op: ">",
    threshold: "100",
    crosses_at: new Date(hour(6)),
    step: "hour",
    low: 94,
    likely: 104,
    high: 114,
    model_key: "chronos",
    model_label: "Chronos-2",
    issued_at: new Date("2026-12-04T09:05:00.000Z"),
    message: "Forecast: Hôpital A — 104 % of 100",
    recommendation: "",
    created_at: new Date("2026-12-04T09:06:00.000Z"),
    notice_hours: 5.9,
  };

  it("gives each alert with its crossing, its range, its model and the notice it gave", () => {
    assert.deepEqual(feedAheadOf(ROW), {
      id: "a1",
      // The rule that raised it: it says which action types to list.
      ruleId: "r1",
      unitId: "u1",
      unitName: "Hôpital A",
      severity: "critical",
      metric: "occupancy",
      op: ">",
      threshold: 100,
      crossesAt: hour(6),
      step: "hour",
      low: 94,
      likely: 104,
      high: 114,
      model: { key: "chronos", label: "Chronos-2" },
      issuedAt: "2026-12-04T09:05:00.000Z",
      message: "Forecast: Hôpital A — 104 % of 100",
      recommendation: "",
      openedAt: "2026-12-04T09:06:00.000Z",
      noticeHours: 5.9,
      formula: null,
    });
  });

  it("lists the open ones only, the nearest crossing first", async () => {
    const { db, calls } = fakeDb(() => [ROW]);
    assert.equal((await listOpenAhead(db, "p1")).length, 1);
    assert.match(calls[0]!.sql, /FROM app\.twin_alert_ahead a/);
    assert.match(calls[0]!.sql, /a\.status = 'open' ORDER BY a\.crosses_at ASC/);
  });

  it("dismisses an open alert, changes nothing for one already dismissed, and refuses one that does not exist", async () => {
    const open = fakeDb((sql) => (sql.startsWith("UPDATE") ? [{}] : []));
    assert.deepEqual(await dismissAhead(open.db, "p1", "a1"), { dismissed: true });
    assert.match(open.calls[0]!.sql, /SET status = 'dismissed', dismissed_at = NOW\(\) WHERE id = \$1 AND project_id = \$2 AND status = 'open'/);

    const already = fakeDb((sql) => (sql.startsWith("SELECT 1") ? [{}] : []));
    assert.deepEqual(await dismissAhead(already.db, "p1", "a1"), { dismissed: false });

    await assert.rejects(dismissAhead(fakeDb().db, "p1", "nope"), /not found/i);
  });
});

describe("what a rule looks at", () => {
  it("is the measure, a shown forecast, or both, and never neither", () => {
    checkLooksAt(true, null);
    checkLooksAt(true, 6);
    checkLooksAt(false, 6);
    assert.throws(() => checkLooksAt(false, null), /neither/);
  });

  it("takes whole hours of notice, from 1 to 336", () => {
    checkLooksAt(true, 1);
    checkLooksAt(true, 336);
    for (const bad of [0, 337, 2.5, -1]) assert.throws(() => checkLooksAt(true, bad), /whole number from 1 to 336/);
  });
});

describe("the action types a rule lists", () => {
  it("are every one that applies when it names none", () => {
    assert.equal(listedActions(null), null);
    assert.equal(listedActions(undefined), null);
  });

  it("are kept each once, in the order given", () => {
    assert.deepEqual(listedActions(["divert-ambulances", " open-overflow-stretchers ", "divert-ambulances"]), ["divert-ambulances", "open-overflow-stretchers"]);
  });

  it("are one at least: only these, naming none, is refused", () => {
    assert.throws(() => listedActions([]), /names one at least/);
    assert.throws(() => listedActions(["", "  "]), /names one at least/);
  });

  it("are not more than a rule may name", () => {
    const many = Array.from({ length: RULE_ACTIONS_MOST + 1 }, (_, i) => `action-${i}`);
    assert.equal(listedActions(many.slice(0, RULE_ACTIONS_MOST))!.length, RULE_ACTIONS_MOST);
    assert.throws(() => listedActions(many), /at most 24 actions/);
  });
});

describe("what became of the alerts a rule raised ahead", () => {
  it("is counted per rule, in the table of alerts raised ahead and in no other", async () => {
    const { db, calls } = fakeDb(() => [
      { rule_id: "r1", raised: 12, open: 2, dismissed: 1, ended: 9, measured: 5, cleared: 3, not_shown: 1, by_rule: 0 },
      { rule_id: "r2", raised: 1, open: 1, dismissed: 0, ended: 0, measured: 0, cleared: 0, not_shown: 0, by_rule: 0 },
    ]);

    assert.deepEqual(await aheadOutcomes(db, "p1"), [
      { ruleId: "r1", raised: 12, open: 2, dismissed: 1, ended: 9, endedAs: { measured: 5, cleared: 3, notShown: 1, rule: 0 } },
      { ruleId: "r2", raised: 1, open: 1, dismissed: 0, ended: 0, endedAs: { measured: 0, cleared: 0, notShown: 0, rule: 0 } },
    ]);
    assert.equal(calls.length, 1);
    assert.match(calls[0]!.sql, /FROM app\.twin_alert_ahead WHERE project_id = \$1 GROUP BY rule_id/);
    // Neither the measured alerts nor the signals are read: the two counts cannot mix.
    assert.doesNotMatch(calls[0]!.sql, /app\.twin_alert[^_]|app\.signal/);
    assert.deepEqual(calls[0]!.params, ["p1"]);
  });

  it("counts each alert in one state, and an ended one under the reason it ended", async () => {
    const { db, calls } = fakeDb();
    assert.deepEqual(await aheadOutcomes(db, "p1"), []);
    const sql = calls[0]!.sql;
    assert.match(sql, /FILTER \(WHERE status = 'open'\)/);
    assert.match(sql, /FILTER \(WHERE status = 'dismissed'\)/);
    assert.match(sql, /FILTER \(WHERE status = 'ended'\)/);
    for (const why of ["measured", "cleared", "not_shown", "rule"]) {
      assert.match(sql, new RegExp(`FILTER \\(WHERE status = 'ended' AND ended_as = '${why}'\\)`));
    }
  });

  it("has zeros for a rule that raised none", () => {
    assert.deepEqual(NO_AHEAD_OUTCOME, { raised: 0, open: 0, dismissed: 0, ended: 0, endedAs: { measured: 0, cleared: 0, notShown: 0, rule: 0 } });
  });
});
