import type { DbClient } from "../lib/db.js";
import { BadRequest, Conflict, NotFound } from "../lib/errors.js";
import type { CountedFollow, Figure, ForecastOption, ForecastOptions } from "./forecast-options.js";
import { stepAt, type ForecastRead } from "./function-types.js";

/**
 * Decisions taken on a forecast: what a person retained before a forecast
 * peak, and what they expected of it.
 *
 * The network page counts each declared action on the forecast of a site
 * (forecast-options.ts). A person picks one and records it. Three rules hold
 * the record honest:
 *
 * - the figures are counted again here, by the server, when the decision is
 *   recorded. The browser names a unit, a measure, an instant, an action and
 *   the forecast it had on screen; it never sends a figure;
 * - what is recorded is what the person saw. If the model has forecast again
 *   since, the decision is refused, and the page reads the figures again;
 * - only an action that was counted, and that would be ready by the instant if
 *   it were decided now, can be recorded. One that comes too late, declares no
 *   delay or has no figure is refused with the reason;
 * - an action is recorded once for an instant on a forecast. The same action on
 *   a forecast made since is a new decision: its figures are not the same.
 *
 * It is not a decision on a tested option (decisions.ts): nothing was run.
 * The two are kept apart, in two tables, so that a count is never read as a
 * run. Later the measure the twin kept at that instant is set beside what was
 * expected, and never subtracted from it: a change measured after a decision
 * is not its effect.
 */

/** What the server counted when the decision was recorded. */
export interface DecisionCounted {
  /** The forecast at the instant as the model gave it, with what follows from it. */
  before: Figure & { follows: CountedFollow[] };
  /** The action retained: its size, where it comes from, what is assumed, the forecast measure with it and what follows with it. */
  option: ForecastOption;
}

export interface ForecastDecisionDraft {
  /** The start of the forecast step that holds the instant asked for, and how long that step is. */
  aimedAt: string;
  stepSeconds: number;
  /** The forecast the count was made on. */
  model: string;
  issuedAt: string;
  action: { key: string; name: string; approver: string; leadHours: number };
  /** When the person placed it. Null: as soon as it is ready, and to the end of the forecast. */
  startsAt: string | null;
  endsAt: string | null;
  counted: DecisionCounted;
}

const hours = (n: number): string => (n === 1 ? "1 hour" : `${n} hours`);

/**
 * The decision a count supports for one of its actions.
 *
 * `options` is the count made now for the unit, the measure and the instant;
 * `forecast` the forecast it was made on; `seen` the time the forecast on the
 * person's screen was made.
 */
export function draftForecastDecision(a: { options: ForecastOptions; forecast: ForecastRead | null; action: string; seen: string; at: Date; now: Date; from?: Date | null; until?: Date | null }): ForecastDecisionDraft {
  const { options, forecast, at, now } = a;
  const step = forecast ? stepAt(forecast, at.getTime()) : null;
  if (!options.before || !forecast || !step) {
    throw BadRequest("NOTHING_COUNTED", options.problem ?? "No forecast a screen may show gives a value for that instant, so there is nothing to decide on.");
  }
  if (Date.parse(forecast.issuedAt) !== Date.parse(a.seen)) {
    throw Conflict("FORECAST_MADE_AGAIN", "The model has forecast again since these figures were shown. Read them again, then record the decision.");
  }
  const stepMs = forecast.step === "day" ? 86_400_000 : 3_600_000;
  if (step.at + stepMs <= now.getTime()) {
    throw BadRequest("INSTANT_PASSED", "That step of the forecast is over. A decision is recorded before the instant it is taken for.");
  }
  const option = options.options.find((o) => o.key === a.action);
  if (!option) {
    throw NotFound("ACTION_NOT_LISTED", "That action type does not apply at this unit: it was removed, switched off, or bounded to other sites.");
  }
  if (option.after === null || option.size === null) {
    throw BadRequest("ACTION_NOT_COUNTED", `“${option.name}” could not be counted on this forecast, so no figure can be kept with a decision. ${option.problem ?? ""}`.trim());
  }
  if (option.leadHours === null || option.inTime === null) {
    throw BadRequest("ACTION_NOT_IN_TIME", `“${option.name}” declares no delay: nothing says it would be in place at that instant.`);
  }
  if (!option.inTime) {
    throw BadRequest("ACTION_NOT_IN_TIME", `“${option.name}” takes ${hours(option.leadHours)} before it can apply: decided now, it would not be ready by that instant.`);
  }
  // Placed sooner than it can be ready, it is recorded from when it can be: the hour on the record is one it can hold.
  const ready = now.getTime() + option.leadHours * 3_600_000;
  const starts = a.from ? Math.max(ready, a.from.getTime()) : a.until ? ready : null;
  const ends = a.until ? a.until.getTime() : null;
  // What adds staff or supplies answers the hours ahead, wherever it stands.
  if (starts !== null && !option.adds && (starts - now.getTime() > Math.max(0, at.getTime() - now.getTime()) || (ends !== null && ends <= at.getTime()))) {
    throw BadRequest("ACTION_NOT_IN_PLACE", `“${option.name}” is placed so that it is not in place at that instant: there is nothing to expect of it then.`);
  }
  return {
    aimedAt: new Date(step.at).toISOString(),
    stepSeconds: stepMs / 1000,
    model: forecast.model,
    issuedAt: new Date(forecast.issuedAt).toISOString(),
    action: { key: option.key, name: option.name, approver: option.approver, leadHours: option.leadHours },
    startsAt: starts === null ? null : new Date(starts).toISOString(),
    endsAt: ends === null ? null : new Date(ends).toISOString(),
    counted: { before: options.before, option },
  };
}

// ---------------------------------------------------------------------------
// Stored decisions.
// ---------------------------------------------------------------------------

export interface ForecastDecision extends ForecastDecisionDraft {
  id: string;
  unit: { id: string; name: string };
  metric: { key: string; label: string; unit: string };
  note: string | null;
  /** Who recorded it, by name; null when the account is gone. */
  decidedBy: string | null;
  decidedAt: string;
  /** When the action is in place: the hour it was placed at, or the decision plus its delay. */
  readyAt: string;
  /**
   * What the twin held of the measure when the instant came: the reading in
   * force then, and when it was written down. Null until the instant has come,
   * and when nothing was kept. A reading can say the measure had no value.
   */
  measured: { value: number | null; recordedAt: string } | null;
  /** When a person closed it: it is no longer followed. Nothing else of the record ever changes. */
  closedAt: string | null;
}

interface Row {
  id: string;
  unit_instance_id: string;
  unit_name: string;
  metric: string;
  metric_label: string;
  metric_unit: string;
  aimed_at: Date;
  step_seconds: number;
  model: string;
  issued_at: Date;
  action_key: string;
  action_name: string;
  approver: string;
  lead_hours: number;
  starts_at?: Date | null;
  ends_at?: Date | null;
  counted: DecisionCounted;
  note: string | null;
  decided_by_name: string | null;
  decided_at: Date;
  measured_value: number | null;
  measured_at: Date | null;
  closed_at?: Date | null;
}

// The reading in force when the instant came: the last one written down at or before it. Read only once the instant has come.
const SELECT = `
  SELECT d.id, d.unit_instance_id, d.unit_name, d.metric, d.metric_label, d.metric_unit, d.aimed_at, d.step_seconds,
         d.model, d.issued_at, d.action_key, d.action_name, d.approver, d.lead_hours, d.starts_at, d.ends_at, d.counted, d.note, d.closed_at,
         u.name AS decided_by_name, d.decided_at, r.value AS measured_value, r.recorded_at AS measured_at
    FROM app.forecast_decision d
    LEFT JOIN app.users u ON u.id = d.decided_by
    LEFT JOIN LATERAL (
      SELECT t.value, t.recorded_at
        FROM app.twin_reading t
       WHERE t.project_id = d.project_id AND t.unit_instance_id = d.unit_instance_id AND t.metric = d.metric
         AND t.recorded_at <= d.aimed_at AND d.aimed_at <= NOW()
       ORDER BY t.recorded_at DESC
       LIMIT 1
    ) r ON TRUE`;

function out(r: Row): ForecastDecision {
  return {
    id: r.id,
    unit: { id: r.unit_instance_id, name: r.unit_name },
    metric: { key: r.metric, label: r.metric_label, unit: r.metric_unit },
    aimedAt: r.aimed_at.toISOString(),
    stepSeconds: r.step_seconds,
    model: r.model,
    issuedAt: r.issued_at.toISOString(),
    action: { key: r.action_key, name: r.action_name, approver: r.approver, leadHours: r.lead_hours },
    startsAt: r.starts_at?.toISOString() ?? null,
    endsAt: r.ends_at?.toISOString() ?? null,
    counted: r.counted,
    note: r.note,
    decidedBy: r.decided_by_name,
    decidedAt: r.decided_at.toISOString(),
    readyAt: (r.starts_at ?? new Date(r.decided_at.getTime() + r.lead_hours * 3_600_000)).toISOString(),
    measured: r.measured_at ? { value: r.measured_value, recordedAt: r.measured_at.toISOString() } : null,
    closedAt: r.closed_at?.toISOString() ?? null,
  };
}

export async function insertForecastDecision(
  db: DbClient,
  row: {
    projectId: string;
    userId: string;
    unit: { id: string; name: string };
    metric: { key: string; label: string; unit: string };
    note: string | null;
    draft: ForecastDecisionDraft;
  },
): Promise<ForecastDecision> {
  const d = row.draft;
  const { rows } = await db
    .query<{ id: string }>(
      `INSERT INTO app.forecast_decision
            (project_id, unit_instance_id, unit_name, metric, metric_label, metric_unit, aimed_at, step_seconds,
             model, issued_at, action_key, action_name, approver, lead_hours, counted, note, decided_by, starts_at, ends_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16, $17, $18, $19)
     RETURNING id`,
      [
        row.projectId,
        row.unit.id,
        row.unit.name,
        row.metric.key,
        row.metric.label,
        row.metric.unit,
        d.aimedAt,
        d.stepSeconds,
        d.model,
        d.issuedAt,
        d.action.key,
        d.action.name,
        d.action.approver,
        d.action.leadHours,
        JSON.stringify(d.counted),
        row.note,
        row.userId,
        d.startsAt,
        d.endsAt,
      ],
    )
    .catch((err: unknown) => {
      // The table keeps one line per action, instant and forecast: a second one is a double click, or two people at once.
      if ((err as { code?: string }).code === "23505") {
        throw Conflict("ALREADY_DECIDED", `“${d.action.name}” is already recorded for that instant on this forecast. It is listed with the decisions recorded.`);
      }
      throw err;
    });
  const { rows: back } = await db.query<Row>(`${SELECT} WHERE d.project_id = $1 AND d.id = $2`, [row.projectId, rows[0]!.id]);
  return out(back[0]!);
}

/**
 * Closes a decision: a person read what was measured, and it is no longer
 * followed. The first one to close it is kept; closing it again changes
 * nothing. What was recorded is not touched.
 */
export async function closeForecastDecision(db: DbClient, projectId: string, id: string, userId: string): Promise<ForecastDecision> {
  await db.query(`UPDATE app.forecast_decision SET closed_at = NOW(), closed_by = $3 WHERE project_id = $1 AND id = $2 AND closed_at IS NULL`, [projectId, id, userId]);
  const { rows } = await db.query<Row>(`${SELECT} WHERE d.project_id = $1 AND d.id = $2`, [projectId, id]);
  if (!rows[0]) throw NotFound("DECISION_NOT_FOUND", "That decision is not in this project.");
  return out(rows[0]);
}

/** How many decisions a unit's list gives: the latest ones. */
export const FORECAST_DECISIONS_LISTED = 20;

/** The decisions taken on the forecasts of one unit, most recent first, each with what the twin held when its instant came. */
export async function listForecastDecisions(db: DbClient, projectId: string, unitId: string, limit: number = FORECAST_DECISIONS_LISTED): Promise<ForecastDecision[]> {
  const { rows } = await db.query<Row>(`${SELECT} WHERE d.project_id = $1 AND d.unit_instance_id = $2 ORDER BY d.decided_at DESC LIMIT $3`, [projectId, unitId, limit]);
  return rows.map(out);
}
