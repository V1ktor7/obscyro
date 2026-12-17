import type { DbClient } from "../lib/db.js";
import { NotFound } from "../lib/errors.js";
import { STEP_MS, type ForecastStep } from "./forecast-contract.js";
import { shownForecastsOfMetric, type UnitForecast } from "./forecast-trial.js";
import { compareOp, fillTemplate, metricValue, type TwinAlertRuleRow, type TwinAlertSeverity, type UnitMetrics } from "./twin.js";

// ---------------------------------------------------------------------------
// An alert raised ahead: a shown model forecasts that a measure will pass the
// threshold of a rule, and a person is told while there is still time.
//
// A rule says whether it also looks ahead, and with how many hours of notice
// at least (`aheadHours`). For each unit a shown model forecasts, the first
// step ahead whose likely value passes the threshold is the crossing. An alert
// opens when that crossing is at least `aheadHours` away, and holds for as
// long as the forecast still passes the threshold ahead.
//
// Four things this file holds to:
//
//   never a measure   an alert raised ahead is kept in its own table
//                     (`app.twin_alert_ahead`), not with the measured ones. The
//                     count of open alerts, the rings of the map, the signals
//                     and their rates read the other table and cannot count
//                     it. Its message starts with "Forecast:";
//   only what is      the forecasts are those of `shownForecastsOfMetric`: a
//   shown             model the display rule does not let through raises
//                     nothing, and an alert ends when its model stops being
//                     shown;
//   the measure       once the measure itself passes the threshold, nothing is
//   speaks first      "ahead" any more: the alert ends, and the measured alert
//                     of the same rule takes over if the rule looks at the
//                     measure;
//   no figure made    the value is the one the model gave for the step. Nothing
//                     is interpolated, and a step with a value missing is left
//                     out.
// ---------------------------------------------------------------------------

/** How often the forecasts are looked at. They change when a model runs, hourly at most: every evaluation would be waste. */
export const AHEAD_EVERY_MS = 60_000;

/** Alerts raised ahead listed in full by the feed. */
export const AHEAD_LIMIT = 200;

/** What a message of an alert raised ahead starts with, so that no screen reads it as a measure. */
export const AHEAD_PREFIX = "Forecast: ";

type Shape = Pick<UnitForecast, "origin" | "step" | "low" | "likely" | "high">;

/** Where a forecast first passes a threshold, among its steps that are not over. */
export interface Crossing {
  /** The start of the first step whose likely value passes the threshold. */
  at: Date;
  /** What the model gave for that step. */
  low: number;
  likely: number;
  high: number;
  /** How far ahead that step starts, in hours. Zero when it is the one running. */
  noticeHours: number;
}

/**
 * The first step, among those not over at `now`, whose likely value passes the
 * threshold; null when none does.
 *
 * "Likely" is the model's middle value: the range around it is given with the
 * alert, and does not open one. A step with a value missing is left out, as the
 * drawing of the forecast leaves it out.
 */
export function crossingOf(f: Shape, rule: Pick<TwinAlertRuleRow, "op" | "threshold">, now: Date): Crossing | null {
  const step = STEP_MS[f.step];
  const origin = Date.parse(f.origin);
  if (!Number.isFinite(origin)) return null;
  for (let h = 0; h < f.likely.length; h++) {
    const at = origin + h * step;
    if (at + step <= now.getTime()) continue;
    const [low, likely, high] = [f.low[h], f.likely[h], f.high[h]];
    if (typeof low !== "number" || typeof likely !== "number" || typeof high !== "number") continue;
    if (!compareOp(rule.op, likely, rule.threshold)) continue;
    return { at: new Date(at), low, likely, high, noticeHours: Math.max(0, at - now.getTime()) / 3_600_000 };
  }
  return null;
}

/** Why nothing is raised ahead at a unit for a rule, in the words the table keeps. */
export type EndedAs = "measured" | "cleared" | "not_shown" | "rule";

export type Looked = { state: "crosses"; crossing: Crossing } | { state: "quiet"; why: EndedAs };

/**
 * One unit, one rule, looked at ahead.
 *
 * Quiet, in this order: the rule does not look ahead at this unit (`rule`); the
 * measure already passes the threshold, so nothing is ahead any more
 * (`measured`); no shown model forecasts the measure here (`not_shown`); the
 * forecast does not pass the threshold over what it has left (`cleared`).
 */
export function lookAhead(
  rule: TwinAlertRuleRow | undefined,
  kind: string | null,
  metrics: UnitMetrics | undefined,
  forecast: Shape | undefined,
  now: Date,
): Looked {
  if (!rule || rule.aheadHours === null || (rule.unitKind && rule.unitKind !== kind)) return { state: "quiet", why: "rule" };
  const measured = metrics ? metricValue(metrics, rule.metric) : null;
  if (measured !== null && compareOp(rule.op, measured, rule.threshold)) return { state: "quiet", why: "measured" };
  if (!forecast) return { state: "quiet", why: "not_shown" };
  const crossing = crossingOf(forecast, rule, now);
  return crossing ? { state: "crosses", crossing } : { state: "quiet", why: "cleared" };
}

/** An alert raised ahead that still stands: open, or dismissed by a person. */
export interface StandingAhead {
  id: string;
  unitInstanceId: string;
  ruleId: string;
}

export async function aheadOnFile(db: DbClient, projectId: string): Promise<StandingAhead[]> {
  const { rows } = await db.query<{ id: string; unit_instance_id: string; rule_id: string }>(
    `SELECT id, unit_instance_id, rule_id
       FROM app.twin_alert_ahead
      WHERE project_id = $1 AND status IN ('open', 'dismissed')`,
    [projectId],
  );
  return rows.map((r) => ({ id: r.id, unitInstanceId: r.unit_instance_id, ruleId: r.rule_id }));
}

export interface AheadResult {
  opened: number;
  ended: number;
}

const pairOf = (unitId: string, ruleId: string): string => `${unitId}|${ruleId}`;

/**
 * One project, looked at ahead: open what a shown forecast now passes with
 * enough notice, refresh what still stands, end what no longer does.
 *
 * It is given what the evaluation of the measured alerts already read (the
 * rules, the metrics of each unit, their kinds and names), so both speak of the
 * same instant. Only units the twin's tree names are looked at.
 *
 * An alert opens only with the notice its rule asks for. Once open it holds
 * while the forecast passes the threshold ahead, however near: an alert that
 * closed three hours before the crossing because it was no longer "six hours
 * ahead" would be the opposite of what it is for.
 */
export async function evaluateAhead(
  db: DbClient,
  projectId: string,
  rules: readonly TwinAlertRuleRow[],
  metricsByUnit: ReadonlyMap<string, UnitMetrics>,
  unitKinds: ReadonlyMap<string, string>,
  unitNames: ReadonlyMap<string, string>,
  now: Date = new Date(),
  /** The forecasts a screen may show of one measure, every unit at once. Given by a test; read from the base otherwise. */
  forecastsOf: (metric: string) => Promise<UnitForecast[]> = (metric) => shownForecastsOfMetric(db, { id: projectId }, metric, now),
): Promise<AheadResult> {
  const looking = rules.filter((r) => r.aheadHours !== null);
  const onFile = await aheadOnFile(db, projectId);
  // A project where no rule looks ahead and nothing stands has nothing to read.
  if (looking.length === 0 && onFile.length === 0) return { opened: 0, ended: 0 };

  const byMetric = new Map<string, Map<string, UnitForecast>>();
  for (const metric of new Set(looking.map((r) => r.metric))) {
    const forecasts = await forecastsOf(metric);
    byMetric.set(metric, new Map(forecasts.map((f) => [f.unit, f])));
  }

  const standing = new Set<string>();
  let opened = 0;
  for (const rule of looking) {
    for (const [unitId, forecast] of byMetric.get(rule.metric) ?? []) {
      if (!unitNames.has(unitId)) continue;
      const looked = lookAhead(rule, unitKinds.get(unitId) ?? null, metricsByUnit.get(unitId), forecast, now);
      if (looked.state !== "crosses") continue;
      const { crossing } = looked;
      standing.add(pairOf(unitId, rule.id));

      const ctx = { unit: unitNames.get(unitId) ?? "this unit", value: crossing.likely, threshold: rule.threshold };
      const said = [
        rule.severity,
        rule.metric,
        rule.op,
        rule.threshold,
        crossing.at,
        forecast.step,
        crossing.low,
        crossing.likely,
        crossing.high,
        forecast.model.key,
        forecast.model.label,
        forecast.issuedAt,
        AHEAD_PREFIX + fillTemplate(rule.messageTemplate, ctx) + (forecast.note ? ` (${forecast.note})` : ""),
        fillTemplate(rule.recommendationTemplate, ctx),
      ];

      // The alert that already stands for this unit and this rule, open or
      // dismissed, follows the forecast: the crossing moves as the model runs.
      const { rows: held } = await db.query<{ id: string }>(
        `UPDATE app.twin_alert_ahead
            SET severity = $4, metric = $5, op = $6, threshold = $7, crosses_at = $8, step = $9,
                low = $10, likely = $11, high = $12, model_key = $13, model_label = $14, issued_at = $15,
                message = $16, recommendation = $17
          WHERE project_id = $1 AND unit_instance_id = $2 AND rule_id = $3 AND status IN ('open', 'dismissed')
        RETURNING id`,
        [projectId, unitId, rule.id, ...said],
      );
      if (held.length > 0) continue;

      // Nothing stands: a new alert, when it still gives the notice the rule asks for.
      if (crossing.noticeHours < rule.aheadHours!) continue;
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO app.twin_alert_ahead
           (project_id, unit_instance_id, rule_id, severity, metric, op, threshold, crosses_at, step,
            low, likely, high, model_key, model_label, issued_at, message, recommendation, notice_hours)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
         ON CONFLICT (project_id, unit_instance_id, rule_id) WHERE status IN ('open', 'dismissed') DO NOTHING
         RETURNING id`,
        [projectId, unitId, rule.id, ...said, crossing.noticeHours],
      );
      opened += rows.length;
    }
  }

  // What stood and no longer does ends, with the reason.
  const ruleById = new Map(rules.map((r) => [r.id, r]));
  const ending = new Map<EndedAs, string[]>();
  for (const a of onFile) {
    if (standing.has(pairOf(a.unitInstanceId, a.ruleId))) continue;
    const rule = ruleById.get(a.ruleId);
    const looked = lookAhead(
      rule,
      unitKinds.get(a.unitInstanceId) ?? null,
      metricsByUnit.get(a.unitInstanceId),
      rule ? byMetric.get(rule.metric)?.get(a.unitInstanceId) : undefined,
      now,
    );
    // A unit the tree no longer names is not looked at: its alert ends with the forecast it cannot be read against.
    const why: EndedAs = looked.state === "quiet" ? looked.why : "not_shown";
    ending.set(why, [...(ending.get(why) ?? []), a.id]);
  }
  let ended = 0;
  for (const [why, ids] of ending) {
    const { rowCount } = await db.query(
      `UPDATE app.twin_alert_ahead
          SET status = 'ended', ended_as = $2, ended_at = NOW()
        WHERE id = ANY($1::uuid[]) AND status IN ('open', 'dismissed')`,
      [ids, why],
    );
    ended += rowCount ?? 0;
  }
  return { opened, ended };
}

/** An alert raised ahead, as the feed gives it to a screen. */
export interface FeedAhead {
  id: string;
  /** The rule that raised it: it says which action types to list. */
  ruleId: string;
  unitId: string;
  /** The unit's name as the twin gives it. */
  unitName: string;
  severity: TwinAlertSeverity;
  metric: string;
  /** The formula's name, when the rule watches a formula and not a measure. */
  formula: string | null;
  op: string;
  threshold: number;
  /** The start of the first step whose likely value passes the threshold. */
  crossesAt: string;
  step: ForecastStep;
  /** What the model gave for that step. */
  low: number;
  likely: number;
  high: number;
  /** Which model said so, and when that forecast was made. */
  model: { key: string; label: string };
  issuedAt: string;
  /** The rule's message filled with the forecast value. It starts with "Forecast:". */
  message: string;
  recommendation: string;
  openedAt: string;
  /** How far ahead the crossing was when the alert opened, in hours. */
  noticeHours: number;
}

export interface FeedAheadRow {
  id: string;
  rule_id: string;
  unit_instance_id: string;
  unit_name: string;
  severity: TwinAlertSeverity;
  metric: string;
  formula?: string | null;
  op: string;
  threshold: string;
  crosses_at: Date;
  step: ForecastStep;
  low: number;
  likely: number;
  high: number;
  model_key: string;
  model_label: string;
  issued_at: Date;
  message: string;
  recommendation: string;
  created_at: Date;
  notice_hours: number;
}

export function feedAheadOf(r: FeedAheadRow): FeedAhead {
  return {
    id: r.id,
    ruleId: r.rule_id,
    unitId: r.unit_instance_id,
    unitName: r.unit_name,
    severity: r.severity,
    metric: r.metric,
    formula: r.formula ?? null,
    op: r.op,
    threshold: Number(r.threshold),
    crossesAt: r.crosses_at.toISOString(),
    step: r.step,
    low: Number(r.low),
    likely: Number(r.likely),
    high: Number(r.high),
    model: { key: r.model_key, label: r.model_label },
    issuedAt: r.issued_at.toISOString(),
    message: r.message,
    recommendation: r.recommendation,
    openedAt: r.created_at.toISOString(),
    noticeHours: Number(r.notice_hours),
  };
}

/** The open alerts raised ahead of a project, the nearest crossing first. Dismissed ones are not listed. */
export async function listOpenAhead(db: DbClient, projectId: string, limit = AHEAD_LIMIT): Promise<FeedAhead[]> {
  const { rows } = await db.query<FeedAheadRow>(
    // Named the way the twin's tree names a unit, as the measured alerts are.
    `SELECT a.id, a.rule_id, a.unit_instance_id, a.severity, a.metric, a.op, a.threshold::text AS threshold, a.crosses_at, a.step,
            a.low, a.likely, a.high, a.model_key, a.model_label, a.issued_at, a.message, a.recommendation,
            a.created_at, a.notice_hours, ft.label AS formula,
            COALESCE(NULLIF(oi.properties ->> 'name', ''), NULLIF(oi.properties ->> 'code', ''),
                     left(a.unit_instance_id::text, 8)) AS unit_name
       FROM app.twin_alert_ahead a
       LEFT JOIN app.ontology_object_instances oi ON oi.id = a.unit_instance_id
       LEFT JOIN app.function_type ft ON ft.project_id = a.project_id AND a.metric LIKE '%:%' AND ft.key = split_part(a.metric, ':', 2)
      WHERE a.project_id = $1 AND a.status = 'open'
      ORDER BY a.crosses_at ASC, a.created_at DESC
      LIMIT $2`,
    [projectId, limit],
  );
  return rows.map(feedAheadOf);
}

/**
 * Dismiss an alert raised ahead: "seen", said by a person.
 *
 * It leaves the list and stays on file as dismissed for as long as the
 * forecast passes the threshold: the evaluator refreshes it instead of opening
 * another. It says nothing of the measure: if the threshold is then crossed
 * for real, the measured alert opens as it would have.
 *
 * Only an open alert changes state; dismissing one already dismissed or ended
 * changes nothing.
 */
export async function dismissAhead(db: DbClient, projectId: string, id: string): Promise<{ dismissed: boolean }> {
  const { rowCount } = await db.query(
    `UPDATE app.twin_alert_ahead SET status = 'dismissed', dismissed_at = NOW()
      WHERE id = $1 AND project_id = $2 AND status = 'open'`,
    [id, projectId],
  );
  if (rowCount) return { dismissed: true };
  const { rows } = await db.query(`SELECT 1 FROM app.twin_alert_ahead WHERE id = $1 AND project_id = $2`, [id, projectId]);
  if (rows.length === 0) throw NotFound("ALERT_NOT_FOUND", "Alert raised ahead not found.");
  return { dismissed: false };
}

/**
 * What became of the alerts a rule raised ahead.
 *
 * Counted apart from the rule's signals, which are raised by measured alerts
 * only: these are forecasts said early. An alert is in one state at a time:
 * open, dismissed by a person while the forecast still passes the threshold,
 * or ended, with the reason it ended.
 */
export interface AheadOutcome {
  ruleId: string;
  raised: number;
  open: number;
  dismissed: number;
  ended: number;
  /** Why the ended ones ended. They add up to `ended`. */
  endedAs: { measured: number; cleared: number; notShown: number; rule: number };
}

export const NO_AHEAD_OUTCOME: Omit<AheadOutcome, "ruleId"> = {
  raised: 0,
  open: 0,
  dismissed: 0,
  ended: 0,
  endedAs: { measured: 0, cleared: 0, notShown: 0, rule: 0 },
};

/**
 * The count, per rule, of the alerts raised ahead in a project.
 *
 * A rule that raised none has no row here. An alert that ended because the
 * forecast no longer passed the threshold (`cleared`) is counted as that and
 * as nothing else: the table does not know whether the forecast was wrong or
 * whether something was done in time, so neither is claimed.
 */
export async function aheadOutcomes(db: DbClient, projectId: string): Promise<AheadOutcome[]> {
  const { rows } = await db.query<{
    rule_id: string;
    raised: number;
    open: number;
    dismissed: number;
    ended: number;
    measured: number;
    cleared: number;
    not_shown: number;
    by_rule: number;
  }>(
    `SELECT rule_id,
            count(*)::int AS raised,
            (count(*) FILTER (WHERE status = 'open'))::int AS open,
            (count(*) FILTER (WHERE status = 'dismissed'))::int AS dismissed,
            (count(*) FILTER (WHERE status = 'ended'))::int AS ended,
            (count(*) FILTER (WHERE status = 'ended' AND ended_as = 'measured'))::int AS measured,
            (count(*) FILTER (WHERE status = 'ended' AND ended_as = 'cleared'))::int AS cleared,
            (count(*) FILTER (WHERE status = 'ended' AND ended_as = 'not_shown'))::int AS not_shown,
            (count(*) FILTER (WHERE status = 'ended' AND ended_as = 'rule'))::int AS by_rule
       FROM app.twin_alert_ahead
      WHERE project_id = $1
      GROUP BY rule_id`,
    [projectId],
  );
  return rows.map((r) => ({
    ruleId: r.rule_id,
    raised: r.raised,
    open: r.open,
    dismissed: r.dismissed,
    ended: r.ended,
    endedAs: { measured: r.measured, cleared: r.cleared, notShown: r.not_shown, rule: r.by_rule },
  }));
}
