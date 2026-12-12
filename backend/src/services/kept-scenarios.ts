import type { DbClient } from "../lib/db.js";
import { BadRequest } from "../lib/errors.js";
import { SCENARIO_ACTIONS_MOST } from "./forecast-scenario.js";

/**
 * Kept scenarios: a list of actions a person built against a forecast peak, and
 * wants to find again.
 *
 * The network page has a scenario counted on the forecast of a site
 * (forecast-scenario.ts) and held it in the page alone. Keeping one stores what
 * the person chose and nothing the server counted:
 *
 * - a kept scenario is a list of actions, not a result. The forecast moves from
 *   one hour to the next: figures kept here would be read later as if they
 *   still held. Opening a kept scenario has it counted again on the forecast of
 *   the moment;
 * - it is not a decision (forecast-decisions.ts): nothing was retained;
 * - the row keeps the names of the day, so it stays readable when an action
 *   type is renamed or removed.
 */

/** As many actions as one scenario keeps. */
export const KEPT_ACTIONS_MOST = 12;
/** How many kept scenarios a unit's list gives: the latest ones. */
export const KEPT_SCENARIOS_LISTED = 20;

export interface KeptAction {
  key: string;
  name: string;
}

export interface KeptScenario {
  id: string;
  unit: { id: string; name: string };
  metric: { key: string; label: string };
  /** In the order the person added them. */
  actions: KeptAction[];
  keptBy: string | null;
  keptAt: string;
}

/**
 * What is kept of the keys a page names: each once, in their order, with the
 * name the project gives it today. Refused when there is nothing to keep, or
 * when a key is not one of the project's action types.
 */
export function draftKeptScenario(keys: readonly string[], types: readonly KeptAction[]): KeptAction[] {
  const once = keys.filter((k, i) => keys.indexOf(k) === i);
  if (once.length === 0) throw BadRequest("SCENARIO_EMPTY", "A scenario with no action is the forecast itself: there is nothing to keep.");
  if (once.length > SCENARIO_ACTIONS_MOST) throw BadRequest("SCENARIO_TOO_LONG", `A scenario holds ${SCENARIO_ACTIONS_MOST} actions at most.`);
  return once.map((key) => {
    const type = types.find((t) => t.key === key);
    if (!type) throw BadRequest("ACTION_UNKNOWN", `“${key}” is not one of this project's action types.`);
    return { key, name: type.name };
  });
}

interface Row {
  id: string;
  unit_instance_id: string;
  unit_name: string;
  metric: string;
  metric_label: string;
  actions: KeptAction[];
  kept_by_name: string | null;
  kept_at: Date;
}

const SELECT = `
  SELECT s.id, s.unit_instance_id, s.unit_name, s.metric, s.metric_label, s.actions, s.kept_at,
         u.name AS kept_by_name
    FROM app.forecast_scenario s
    LEFT JOIN app.users u ON u.id = s.kept_by`;

function out(r: Row): KeptScenario {
  return {
    id: r.id,
    unit: { id: r.unit_instance_id, name: r.unit_name },
    metric: { key: r.metric, label: r.metric_label },
    actions: r.actions,
    keptBy: r.kept_by_name,
    keptAt: r.kept_at.toISOString(),
  };
}

/**
 * Keeps a scenario. The same actions kept again for the same unit and measure
 * give back the row that is already there: `created` says which it was.
 */
export async function keepScenario(
  db: DbClient,
  row: { projectId: string; userId: string; unit: { id: string; name: string }; metric: { key: string; label: string }; actions: KeptAction[] },
): Promise<{ scenario: KeptScenario; created: boolean }> {
  const keys = row.actions.map((a) => a.key);
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO app.forecast_scenario (project_id, unit_instance_id, unit_name, metric, metric_label, action_keys, actions, kept_by)
     VALUES ($1, $2, $3, $4, $5, $6::text[], $7::jsonb, $8)
     ON CONFLICT (project_id, unit_instance_id, metric, action_keys) DO NOTHING
     RETURNING id`,
    [row.projectId, row.unit.id, row.unit.name, row.metric.key, row.metric.label, keys, JSON.stringify(row.actions), row.userId],
  );
  const created = rows.length > 0;
  const { rows: back } = created
    ? await db.query<Row>(`${SELECT} WHERE s.project_id = $1 AND s.id = $2`, [row.projectId, rows[0]!.id])
    : await db.query<Row>(`${SELECT} WHERE s.project_id = $1 AND s.unit_instance_id = $2 AND s.metric = $3 AND s.action_keys = $4::text[]`, [row.projectId, row.unit.id, row.metric.key, keys]);
  return { scenario: out(back[0]!), created };
}

/** The scenarios kept for one unit on one measure, most recent first. */
export async function listKeptScenarios(db: DbClient, projectId: string, unitId: string, metric: string, limit: number = KEPT_SCENARIOS_LISTED): Promise<KeptScenario[]> {
  const { rows } = await db.query<Row>(`${SELECT} WHERE s.project_id = $1 AND s.unit_instance_id = $2 AND s.metric = $3 ORDER BY s.kept_at DESC LIMIT $4`, [projectId, unitId, metric, limit]);
  return rows.map(out);
}

/** Removes a kept scenario of the project. Gives back what it was, or null when the project holds none by that identifier. */
export async function removeKeptScenario(db: DbClient, projectId: string, id: string): Promise<{ unitId: string; metric: string } | null> {
  const { rows } = await db.query<{ unit_instance_id: string; metric: string }>(`DELETE FROM app.forecast_scenario WHERE project_id = $1 AND id = $2 RETURNING unit_instance_id, metric`, [projectId, id]);
  return rows[0] ? { unitId: rows[0].unit_instance_id, metric: rows[0].metric } : null;
}
