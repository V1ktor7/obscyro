import type { DbClient } from "../lib/db.js";

import { AHEAD_EVERY_MS, evaluateAhead, type AheadResult } from "./alert-ahead.js";
import { shownForecastsOfMetric } from "./forecast-trial.js";
import { addFormulaValues, formulaForecasts, typesFor, watchedOf } from "./formula-rules.js";
import {
  compareOp,
  evaluateAlerts,
  getUnitTree,
  listAlertRules,
  metricValue,
  rollupAllUnits,
  type TwinAlertRuleRow,
  type UnitMetrics,
} from "./twin.js";
import { habitFor, standingsOf, type Standing, type Standings } from "./usual.js";

// ---------------------------------------------------------------------------
// The twin evaluates its own alerts, with or without an audience.
//
// `evaluateAlerts` lives inside `getTwinTreeSnapshot`, which is a read path:
// the REST call and the five-second SSE tick. So a rule only ever fired while
// somebody had the page open. An emergency ward crossing capacity at 03:00
// raised nothing, and the signal it should have produced appeared hours later,
// stamped with the hour someone opened a browser rather than the hour it
// happened.
//
// Two halves, and the second is the one that could not exist before:
//
//   opened    a condition that now holds and did not before
//   resolved  a condition that held and now demonstrably does not
//
// Resolution only belongs here, never in the read path, and the reason is
// sharper than tidiness: `getTwinTreeSnapshot` takes a read lens. Under a lens
// that hides units, their metrics are simply absent from the rollup — which is
// indistinguishable, to a resolver, from a ward that emptied. One analyst with
// a narrow lens would close every alert outside it. This scheduler runs
// unlensed, over the whole project, which is the only footing from which
// "no longer firing" can be asserted.
// ---------------------------------------------------------------------------

/**
 * How long to wait between two evaluations when one is quick.
 *
 * This is what bounds the time between a reading that crosses a threshold and
 * the alert it opens: nobody acts on a ward that overflowed half a minute ago
 * and has not been noticed yet. It was thirty seconds, which was fine for a
 * map somebody glances at and is not for a banner somebody acts on.
 */
export const TARGET_GAP_MS = 5_000;

/** However slow an evaluation gets, the next one is not put off longer than this. */
export const MAX_GAP_MS = 30_000;

/**
 * The wait before the next evaluation, given how long the last one took.
 *
 * The loop paces itself instead of ticking on a clock: an evaluation never
 * starts before the last one has finished, and the wait is at least twice the
 * time the last one took, so the evaluator cannot spend more than a third of
 * the database's attention however large the twin grows. A quick evaluation
 * keeps the five-second cadence; a slow one slows itself down and says so.
 */
export function nextEvaluationDelay(lastMs: number): number {
  const twice = Number.isFinite(lastMs) && lastMs > 0 ? Math.round(lastMs * 2) : 0;
  return Math.min(MAX_GAP_MS, Math.max(TARGET_GAP_MS, twice));
}

/** When alerts were last evaluated here, and how often they are: what "live" means on a screen. */
export interface EvaluationPulse {
  /** The end of the last evaluation; null before the first one, or where no scheduler runs. */
  lastAt: string | null;
  /** How long it took. */
  lastMs: number | null;
  /** The time from one evaluation's start to the next one's: the cadence, measured. */
  everyMs: number | null;
}

let pulse: EvaluationPulse = { lastAt: null, lastMs: null, everyMs: null };

export function evaluationPulse(): EvaluationPulse {
  return pulse;
}

/**
 * Past this many projects a tick costs more than it is worth, and the cure is
 * rotation rather than a bigger loop. Crossing it is logged rather than
 * silently absorbed, so it is known before it hurts.
 */
const BUSY_PROJECTS = 20;

let started = false;

export interface EvalResult {
  projectId: string;
  opened: number;
  resolved: number;
  /** Alerts left open because the metric could not be read at all. */
  unreadable: number;
  /**
   * What looking ahead opened and ended, when this evaluation looked: the
   * forecasts are read once a minute, not at every evaluation. `failed` when
   * they could not be read; the measured alerts were evaluated all the same.
   */
  ahead?: AheadResult | "failed";
}

/** When each project was last looked at ahead, on this server's clock. */
const lookedAheadAt = new Map<string, number>();

/** Is it time to look at this project's forecasts again? Says yes once per `AHEAD_EVERY_MS`. */
export function aheadIsDue(projectId: string, nowMs: number, seen: Map<string, number> = lookedAheadAt): boolean {
  const last = seen.get(projectId);
  if (last !== undefined && nowMs - last < AHEAD_EVERY_MS) return false;
  seen.set(projectId, nowMs);
  return true;
}

/**
 * Projects worth evaluating: the ones that have at least one rule.
 *
 * A project with no rule has nothing an evaluation could discover, and a
 * rollup over its whole ontology to learn that would be the most expensive way
 * to compute zero.
 */
export async function projectsWithAlertRules(db: DbClient): Promise<string[]> {
  const { rows } = await db.query<{ project_id: string }>(
    `SELECT DISTINCT project_id FROM app.twin_alert_rule ORDER BY project_id`,
  );
  return rows.map((r) => r.project_id);
}

export interface OpenAlertRef {
  id: string;
  unitInstanceId: string;
  ruleId: string | null;
}

/**
 * Which alerts on file, open or acknowledged, have demonstrably stopped firing.
 *
 * Three outcomes, and the third is the one worth being careful about:
 *
 *   resolve     the rule still applies here and the metric reads a number
 *               that no longer crosses the threshold
 *   unreadable  the unit stopped reporting, so the metric is null — absent is
 *               not calm, and closing on silence would turn a hospital we have
 *               lost sight of into a hospital that is fine
 *   keep        everything else
 *
 * An alert whose rule was deleted is never resolved here. The delete dialog
 * promises "open alerts it already raised stay where they are", and a
 * scheduler quietly sweeping them up an hour later would make that a lie.
 * Same for a rule whose `unitKind` no longer covers this unit: that is a human
 * changing the configuration, not a condition clearing.
 */
export function alertsToResolve(
  open: OpenAlertRef[],
  rules: TwinAlertRuleRow[],
  metricsByUnit: Map<string, UnitMetrics>,
  unitKinds: Map<string, string>,
  standings?: Standings,
): { resolve: string[]; unreadable: string[] } {
  const ruleById = new Map(rules.map((r) => [r.id, r]));
  const resolve: string[] = [];
  const unreadable: string[] = [];

  for (const a of open) {
    if (!a.ruleId) continue;
    const rule = ruleById.get(a.ruleId);
    if (!rule) continue;

    // The same test evaluateAlerts makes, so a rule cannot open an alert the
    // resolver then refuses to consider.
    const kind = unitKinds.get(a.unitInstanceId) ?? null;
    if (rule.unitKind && rule.unitKind !== kind) continue;
    // A rule somebody switched to looking ahead only no longer evaluates the
    // measure: that too is a person changing the configuration.
    if (!rule.asMeasured) continue;

    const metrics = metricsByUnit.get(a.unitInstanceId);
    if (!metrics) {
      unreadable.push(a.id);
      continue;
    }
    const value = metricValue(metrics, rule.metric);
    if (value == null) {
      unreadable.push(a.id);
      continue;
    }
    if (rule.usual) {
      // Back to its habit closes it. A past that could not be read, or is too short to say, closes nothing.
      const stands = standings?.get(rule.id)?.get(a.unitInstanceId)?.state ?? "unknown";
      if (stands === "usual") resolve.push(a.id);
      else if (stands === "unknown") unreadable.push(a.id);
      continue;
    }
    if (!compareOp(rule.op, value, rule.threshold)) resolve.push(a.id);
  }

  return { resolve, unreadable };
}

/**
 * Where every unit stands for the rules that compare with the habit, and how
 * each measure is written. A rule whose past cannot be read is left out: it
 * opens nothing and closes nothing, and the other rules do not wait for it.
 */
export async function habitsFor(
  db: DbClient,
  projectId: string,
  rules: readonly TwinAlertRuleRow[],
  unitKinds: ReadonlyMap<string, string>,
): Promise<{ standings: Standings; suffixes: Map<string, string> }> {
  const standings = new Map<string, ReadonlyMap<string, Standing>>();
  const suffixes = new Map<string, string>();
  for (const rule of rules) {
    if (!rule.usual || !rule.asMeasured) continue;
    try {
      const habit = await habitFor(db, projectId, rule.metric, rule.unitKind, unitsOfKind(unitKinds, rule.unitKind));
      standings.set(rule.id, standingsOf(habit, { ...rule.usual, op: rule.op, threshold: rule.threshold }));
      suffixes.set(rule.metric, habit.suffix);
    } catch {
      // Left out: see above.
    }
  }
  return { standings, suffixes };
}

/** The units a rule covers. */
export const unitsOfKind = (unitKinds: ReadonlyMap<string, string>, kind: string | null): string[] => [...unitKinds].flatMap(([id, k]) => (kind === null || k === kind ? [id] : []));

/**
 * One project, evaluated whole: open what now holds, close what demonstrably
 * stopped.
 *
 * No lens, on purpose — see the note at the top of the file.
 */
export async function evaluateProject(db: DbClient, projectId: string): Promise<EvalResult> {
  const rules = await listAlertRules(db, projectId);
  if (rules.length === 0) {
    return { projectId, opened: 0, resolved: 0, unreadable: 0 };
  }

  // The roll-up dates every measure a rule thresholds on, so each alert gets
  // the age of its own value and not the age of everything under its unit.
  const metricsByUnit = await rollupAllUnits(
    db,
    projectId,
    undefined,
    rules.map((r) => r.metric).filter((m) => !watchedOf(m)),
  );

  // The tree, for the same reason the read path builds one: a unit's kind is
  // `properties.kind ?? "org"` and its name falls back through code to a UUID
  // prefix. Re-deriving that here would work today and drift the day either
  // rule changes, and a rule that fires for a viewer but not for the scheduler
  // is the worst shape this bug could take. Thirty milliseconds to have one
  // definition instead of two.
  const { nodes } = await getUnitTree(db, projectId);
  const unitKinds = new Map(nodes.map((n) => [n.id, n.kind]));
  const unitNames = new Map(nodes.map((n) => [n.id, n.name]));

  // A rule may name a formula instead of a measure: its value now joins the measures, and what it gives ahead is read as a forecast.
  const types = await typesFor(db, projectId, rules);
  await addFormulaValues(rules, types, metricsByUnit, unitNames);

  const { standings, suffixes } = await habitsFor(db, projectId, rules, unitKinds);
  const firing = await evaluateAlerts(db, projectId, metricsByUnit, unitKinds, unitNames, rules, standings, suffixes);
  const opened = firing.filter((a) => a.isNew).length;

  const stillFiring = new Set(firing.map((a) => a.id));
  const { resolve, unreadable } = alertsToResolve(
    (await alertsOnFile(db, projectId)).filter((a) => !stillFiring.has(a.id)),
    rules,
    metricsByUnit,
    unitKinds,
    standings,
  );
  await resolveAlerts(db, resolve);

  // Then what a shown forecast says of the same rules, on the same reading of
  // the measures. Its failure costs nothing above: the measured alerts are
  // already opened and resolved.
  let ahead: EvalResult["ahead"];
  if (aheadIsDue(projectId, Date.now())) {
    const now = new Date();
    const forecastsOf = (metric: string) => (watchedOf(metric) ? formulaForecasts(db, projectId, metric, types, metricsByUnit, unitNames, now) : shownForecastsOfMetric(db, { id: projectId }, metric, now));
    ahead = await evaluateAhead(db, projectId, rules, metricsByUnit, unitKinds, unitNames, now, forecastsOf).catch(() => "failed" as const);
  }

  return { projectId, opened, resolved: resolve.length, unreadable: unreadable.length, ...(ahead ? { ahead } : {}) };
}

/**
 * The alerts that still stand for a condition: the open ones, and the ones
 * somebody acknowledged.
 *
 * An acknowledgement says "seen", not "over". The alert still stands for a
 * condition that holds, and it is the evaluator that says when it stops. Read
 * without them, an acknowledged alert never resolved, and its signal could
 * never be told its alert had cleared.
 */
export async function alertsOnFile(db: DbClient, projectId: string): Promise<OpenAlertRef[]> {
  const { rows } = await db.query<{
    id: string;
    unit_instance_id: string;
    rule_id: string | null;
  }>(
    `SELECT id, unit_instance_id, rule_id
       FROM app.twin_alert
      WHERE project_id = $1 AND status IN ('open', 'ack')`,
    [projectId],
  );
  return rows.map((r) => ({ id: r.id, unitInstanceId: r.unit_instance_id, ruleId: r.rule_id }));
}

/** Mark as resolved the alerts whose condition demonstrably stopped, open or acknowledged. */
export async function resolveAlerts(db: DbClient, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await db.query(
    `UPDATE app.twin_alert
        SET status = 'resolved', resolved_at = NOW()
      WHERE id = ANY($1::uuid[]) AND status IN ('open', 'ack')`,
    [ids],
  );
}

export async function runTwinAlertEvaluation(db: DbClient): Promise<EvalResult[]> {
  const out: EvalResult[] = [];
  for (const projectId of await projectsWithAlertRules(db)) {
    // One project's failure must not cost the others their evaluation.
    try {
      out.push(await evaluateProject(db, projectId));
    } catch {
      // Counted by its absence from the result; the caller logs the tick.
    }
  }
  return out;
}

/** An evaluation slower than this is worth a line in the log: it is what stretches the cadence. */
const SLOW_EVALUATION_MS = 2_500;

export function startTwinAlertScheduler(
  pool: { query: DbClient["query"] },
  log: { info: (o: unknown, m?: string) => void; warn: (o: unknown, m?: string) => void },
  /**
   * Called when an evaluation opened or closed an alert, before the next one
   * is scheduled. The bridge to signals hangs here, so a new alert becomes a
   * signal in the same breath instead of waiting for the bridge's own clock.
   */
  afterChange?: () => Promise<unknown>,
): void {
  if (started || process.env.TWIN_ALERT_SCHEDULER_DISABLED === "1") return;
  started = true;
  log.info({ targetGapMs: TARGET_GAP_MS, maxGapMs: MAX_GAP_MS }, "twin alert scheduler started");

  const evaluate = async (): Promise<void> => {
    const startedAt = Date.now();
    const db = pool as DbClient;
    try {
      const results = await runTwinAlertEvaluation(db);
      if (results.length > BUSY_PROJECTS) {
        log.warn(
          { projects: results.length, limit: BUSY_PROJECTS },
          "twin alert evaluation is walking more projects than a tick was sized for",
        );
      }
      const opened = results.reduce((n, r) => n + r.opened, 0);
      const resolved = results.reduce((n, r) => n + r.resolved, 0);
      const unreadable = results.reduce((n, r) => n + r.unreadable, 0);
      const ahead = results.map((r) => r.ahead).filter((a) => a !== undefined);
      const aheadOpened = ahead.reduce((n, a) => n + (a === "failed" ? 0 : a.opened), 0);
      const aheadEnded = ahead.reduce((n, a) => n + (a === "failed" ? 0 : a.ended), 0);
      if (aheadOpened > 0 || aheadEnded > 0) log.info({ opened: aheadOpened, ended: aheadEnded }, "alerts raised ahead evaluated");
      if (ahead.some((a) => a === "failed")) log.warn({}, "looking ahead failed for a project: its forecasts could not be read");
      if (opened > 0 || resolved > 0) {
        log.info({ opened, resolved, unreadable }, "twin alerts evaluated");
        if (afterChange) await afterChange().catch((err) => log.warn({ err }, "after-evaluation hook failed"));
      }
    } catch (err) {
      log.warn({ err }, "twin alert scheduler tick failed");
    }
    const ms = Date.now() - startedAt;
    const wait = nextEvaluationDelay(ms);
    if (ms > SLOW_EVALUATION_MS) log.warn({ ms, nextInMs: wait }, "twin alert evaluation is slow: alerts open later");
    pulse = { lastAt: new Date().toISOString(), lastMs: ms, everyMs: ms + wait };
    // Scheduled once the evaluation is over, never on a clock: two evaluations
    // cannot overlap, however long one takes.
    setTimeout(() => void evaluate(), wait).unref?.();
  };
  setTimeout(() => void evaluate(), TARGET_GAP_MS).unref?.();
}
