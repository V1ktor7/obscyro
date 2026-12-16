import type { DbClient } from "../lib/db.js";
import { BadRequest, Conflict, NotFound } from "../lib/errors.js";
import { STEP_MS, type Cell, type ForecastStep } from "./forecast-contract.js";
import { COLUMNS, askModel, buildRequest, floorTo, gridFor, modelOf, unitOf, type CallDeps, type ForecastModel, type ModelRow } from "./forecast-models.js";
import { partsOf, type Def } from "./forecast-options.js";
import { BEFORE_STEPS, READ_STEPS, READ_STEPS_LEAST, effectOf, pooled, type Effect, type Ranged, type UnitAround } from "./past-effect.js";
import { TWIN_PREFIX } from "./series.js";

// ---------------------------------------------------------------------------
// Past actions: what an establishment really did, and what it changed.
//
// A person notes it: which action type, at which unit, when it started, when
// it ended if they know. The platform estimates what it did (past-effect.ts)
// on the measure a shown model forecasts. The figures are the program's: a
// person types a time and a note, never an effect.
//
// The uses of one action type add up: "estimated from 4 past uses" stands
// beside the size its type declares, which is assumed. It never takes its
// place: changing the size of a type is for a person to do.
// ---------------------------------------------------------------------------

const DAY_MS = 86_400_000;

/** The most past actions read for a project's summary, and listed for a unit. */
const PROJECT_MOST = 2000;
export const PAST_ACTIONS_LISTED = 50;

interface Project {
  id: string;
  organizationId: string;
}

/** An effect as it was estimated for one measure. */
export interface PastEstimate extends Effect {
  metric: string;
  /** The measure's unit, as the twin defines it. */
  unit: string | null;
  model: { key: string; label: string };
  /** The last hour the model was shown: everything before it, nothing after. */
  origin: string;
  /** The stretch read after the action. */
  from: string;
  to: string;
  /** The same effect in what the measure is counted from: patients on stretchers, for an occupancy. Null when nothing reads it. */
  count: (Ranged & { label: string }) | null;
  /** What is drawn: one value per step from `from`. `expected` is the forecast moved by what moved the units alike; null before the action. */
  line: { from: string; stepSeconds: number; measured: Cell[]; expected: Cell[] };
  estimatedAt: string;
}

export interface PastAction {
  id: string;
  unit: { id: string; name: string };
  action: { key: string; name: string };
  startedAt: string;
  endedAt: string | null;
  note: string | null;
  recordedBy: string | null;
  recordedAt: string;
  /** The effect estimated, by the key of the measure. Empty until it is asked for. */
  estimates: Record<string, PastEstimate>;
  /** The other actions noted at that unit over the same hours, by name. With one, the effect is theirs together. */
  alongside: string[];
}

interface Row {
  id: string;
  unit_instance_id: string;
  unit_name: string;
  action_key: string;
  action_name: string;
  started_at: Date;
  ended_at: Date | null;
  note: string | null;
  estimates: Record<string, PastEstimate>;
  recorded_by_name: string | null;
  recorded_at: Date;
}

const SELECT = `
  SELECT a.id, a.unit_instance_id, a.unit_name, a.action_key, a.action_name, a.started_at, a.ended_at, a.note,
         a.estimates, u.name AS recorded_by_name, a.recorded_at
    FROM app.past_action a
    LEFT JOIN app.users u ON u.id = a.recorded_by`;

type Span = { id: string; unit: string; from: number; to: number; name: string };

/** The hours an action is taken to weigh on: until it ended, and a day at least. */
const spanOf = (r: Pick<Row, "id" | "unit_instance_id" | "started_at" | "ended_at" | "action_name">): Span => {
  const from = r.started_at.getTime();
  return { id: r.id, unit: r.unit_instance_id, from, to: Math.max(from + DAY_MS, r.ended_at?.getTime() ?? 0), name: r.action_name };
};

/** The other actions of the same unit whose hours cross those of `one`, by name, each once. */
export function alongsideOf(one: Span, all: readonly Span[]): string[] {
  return [...new Set(all.filter((o) => o.id !== one.id && o.unit === one.unit && o.from < one.to && o.to > one.from).map((o) => o.name))];
}

const out = (r: Row, all: readonly Span[]): PastAction => ({
  id: r.id,
  unit: { id: r.unit_instance_id, name: r.unit_name },
  action: { key: r.action_key, name: r.action_name },
  startedAt: r.started_at.toISOString(),
  endedAt: r.ended_at ? r.ended_at.toISOString() : null,
  note: r.note,
  recordedBy: r.recorded_by_name,
  recordedAt: r.recorded_at.toISOString(),
  estimates: r.estimates ?? {},
  alongside: alongsideOf(spanOf(r), all),
});

/** The actions noted at one unit, the latest first. */
export async function listPastActions(db: DbClient, projectId: string, unitId: string): Promise<PastAction[]> {
  const { rows } = await db.query<Row>(`${SELECT} WHERE a.project_id = $1 AND a.unit_instance_id = $2 ORDER BY a.started_at DESC LIMIT $3`, [projectId, unitId, PAST_ACTIONS_LISTED]);
  const spans = rows.map(spanOf);
  return rows.map((r) => out(r, spans));
}

async function getPastAction(db: DbClient, projectId: string, id: string): Promise<PastAction> {
  const { rows } = await db.query<{ unit_instance_id: string }>(`SELECT unit_instance_id FROM app.past_action WHERE project_id = $1 AND id = $2`, [projectId, id]);
  const { rows: here } = rows[0]
    ? await db.query<Row>(`${SELECT} WHERE a.project_id = $1 AND a.unit_instance_id = $2`, [projectId, rows[0].unit_instance_id])
    : { rows: [] as Row[] };
  const one = here.find((r) => r.id === id);
  if (!one) throw NotFound("PAST_ACTION_NOT_FOUND", "This project holds no past action by that identifier.");
  return out(one, here.map(spanOf));
}

/** Checks what a person typed: an action is past, and it ends after it starts. */
export function checkTimes(startedAt: Date, endedAt: Date | null, now: Date): void {
  if (startedAt.getTime() > now.getTime()) throw BadRequest("NOT_PAST", "That start is in the future. A past action is one that has started.");
  if (endedAt && endedAt.getTime() <= startedAt.getTime()) throw BadRequest("ENDS_BEFORE_IT_STARTS", "The action ends before it starts.");
  if (endedAt && endedAt.getTime() > now.getTime()) throw BadRequest("NOT_PAST", "That end is in the future. Leave it empty while the action goes on.");
}

export async function notePastAction(
  db: DbClient,
  row: { projectId: string; userId: string; unit: { id: string; name: string }; action: { key: string; name: string }; startedAt: Date; endedAt: Date | null; note: string | null },
): Promise<PastAction> {
  const { rows } = await db
    .query<{ id: string }>(
      `INSERT INTO app.past_action (project_id, unit_instance_id, unit_name, action_key, action_name, started_at, ended_at, note, recorded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id`,
      [row.projectId, row.unit.id, row.unit.name, row.action.key, row.action.name, row.startedAt.toISOString(), row.endedAt?.toISOString() ?? null, row.note, row.userId],
    )
    .catch((err: unknown) => {
      if ((err as { code?: string }).code === "23505") throw Conflict("ALREADY_NOTED", `“${row.action.name}” is already noted at ${row.unit.name} for that start.`);
      throw err;
    });
  return getPastAction(db, row.projectId, rows[0]!.id);
}

/** Removes a past action. Gives back what it was, or null when the project holds none by that identifier. */
export async function removePastAction(db: DbClient, projectId: string, id: string): Promise<{ unitId: string; action: string } | null> {
  const { rows } = await db.query<{ unit_instance_id: string; action_key: string }>(`DELETE FROM app.past_action WHERE project_id = $1 AND id = $2 RETURNING unit_instance_id, action_key`, [projectId, id]);
  return rows[0] ? { unitId: rows[0].unit_instance_id, action: rows[0].action_key } : null;
}

// --- what one did -------------------------------------------------------------------------------

/** The stretch an action is read over: from the first whole step after it started. */
export function stretchOf(startedAt: Date, endedAt: Date | null, step: ForecastStep, horizon: number): { origin: Date; skipped: number; steps: number; to: Date } {
  const stepMs = STEP_MS[step];
  const origin = floorTo(startedAt, step);
  // The step the action started in holds both a before and an after: it is not read.
  const skipped = origin.getTime() === startedAt.getTime() ? 0 : 1;
  const from = origin.getTime() + skipped * stepMs;
  const until = endedAt ? Math.ceil((endedAt.getTime() - from) / stepMs) : Infinity;
  const steps = Math.min(READ_STEPS[step], Math.max(READ_STEPS_LEAST[step], until), horizon - skipped);
  return { origin, skipped, steps, to: new Date(from + steps * stepMs) };
}

/** The model a screen may show for a measure: the first the display rule lets through. */
async function shownModel(db: DbClient, projectId: string, metric: string): Promise<ForecastModel | null> {
  const { rows } = await db.query<ModelRow>(`SELECT ${COLUMNS} FROM app.forecast_model WHERE project_id = $1 AND metric = $2 AND state = 'on_trial' ORDER BY created_at ASC`, [projectId, metric]);
  return rows.map(modelOf).find((m) => m.source !== "reference" && (m.standing as { shown?: unknown } | null)?.shown === true) ?? null;
}

export type EstimateAnswer = { estimate: PastEstimate; why: null; ready: null } | { estimate: null; why: string; /** When it can be asked again, when time is what is missing. */ ready: string | null };
const no = (why: string, ready: Date | null = null): EstimateAnswer => ({ estimate: null, why, ready: ready?.toISOString() ?? null });

/**
 * Estimates what a past action did to a measure, and keeps it with the action.
 * A refusal is an answer, with its reason; nothing is kept then.
 *
 * The model is asked once, for every unit it reads, from the hour before the
 * action. One question, so that the unit and those it is held against are
 * forecast by the same model from the same instant.
 */
export async function estimatePastAction(
  db: DbClient,
  project: Project,
  id: string,
  metric: string,
  defs: readonly Def[],
  deps: CallDeps & { now?: () => Date } = {},
): Promise<EstimateAnswer> {
  const now = (deps.now ?? (() => new Date()))();
  const past = await getPastAction(db, project.id, id);
  const def = defs.find((d) => d.key === metric);
  const label = def?.label ?? metric;
  const model = await shownModel(db, project.id, metric);
  if (!model) return no(`No model is shown for “${label}”, so nothing says what would have happened without the action.`);

  const stepMs = STEP_MS[model.step];
  const started = new Date(past.startedAt);
  const ended = past.endedAt ? new Date(past.endedAt) : null;
  const { origin, skipped, steps, to } = stretchOf(started, ended, model.step, model.horizonSteps);
  if (steps < READ_STEPS_LEAST[model.step]) return no("This model does not forecast far enough ahead to read what follows an action.");
  if (to.getTime() > floorTo(now, model.step).getTime()) return no("The hours after the action are not all measured yet.", to);

  // The history ends at the origin: nothing measured after it is shown to the model.
  const built = await buildRequest(db, project, model, origin, null);
  const here = built.units.find((u) => u.unitId === past.unit.id);
  if (!here) return no(built.leftOut.find((l) => l.unitId === past.unit.id)?.why ?? `The model does not read “${label}” at ${past.unit.name}.`);
  const asked = await askModel(model, built.request, await unitOf(db, project, metric), deps);
  if (!asked.ok) return no(asked.why);

  const from = new Date(origin.getTime() + skipped * stepMs);
  const [measured, noted] = await Promise.all([
    gridFor(db, project, `${TWIN_PREFIX}${metric}`, built.units.map((u) => u.unitId), origin, to, model.step, null, model.holdHours),
    // A unit that noted an action over those hours is not one that did nothing.
    db.query<{ unit: string }>(
      `SELECT DISTINCT unit_instance_id AS unit FROM app.past_action
        WHERE project_id = $1 AND started_at < $2 AND GREATEST(COALESCE(ended_at, started_at), started_at + INTERVAL '1 day') > $3`,
      [project.id, to.toISOString(), origin.toISOString()],
    ),
  ]);
  const acted = new Set(noted.rows.map((r) => r.unit));
  const measuredBy = new Map(measured.map((m) => [m.entity, m.values]));
  const historyBy = new Map(built.request.series.map((s) => [s.id, s.target]));
  const likelyBy = new Map(asked.series.map((s) => [s.id, s.likely]));
  const around = (u: { label: string; unitId: string }): UnitAround => ({
    id: u.unitId,
    before: (historyBy.get(u.label) ?? []).slice(-BEFORE_STEPS[model.step]),
    likely: (likelyBy.get(u.label) ?? []).slice(skipped, skipped + steps),
    measured: (measuredBy.get(u.unitId) ?? []).slice(skipped, skipped + steps),
  });
  const own = around(here);
  const effect = effectOf(own, built.units.filter((u) => u.unitId !== here.unitId && !acted.has(u.unitId)).map(around));
  if ("why" in effect) return no(effect.why);

  const drawnBefore = READ_STEPS[model.step];
  const history = historyBy.get(here.label) ?? [];
  const at = now.toISOString();
  const estimate: PastEstimate = {
    ...effect,
    metric,
    unit: def?.unit ?? null,
    model: { key: model.key, label: model.label },
    origin: origin.toISOString(),
    from: from.toISOString(),
    to: to.toISOString(),
    count: await countOfEffect(db, project, model, defs, def, past.unit.id, from, to, effect),
    line: {
      from: new Date(origin.getTime() - Math.min(drawnBefore, history.length) * stepMs).toISOString(),
      stepSeconds: stepMs / 1000,
      measured: [...history.slice(-drawnBefore), ...(measuredBy.get(here.unitId) ?? []).slice(0, skipped + steps)],
      expected: [...Array.from({ length: Math.min(drawnBefore, history.length) + skipped }, () => null), ...own.likely.map((v) => (v === null ? null : Math.round((v + effect.moved) * 1000) / 1000))],
    },
    estimatedAt: at,
  };
  await db.query(`UPDATE app.past_action SET estimates = estimates || jsonb_build_object($3::text, $4::jsonb) WHERE project_id = $1 AND id = $2`, [project.id, id, metric, JSON.stringify(estimate)]);
  return { estimate, why: null, ready: null };
}

/**
 * The effect in what the measure is counted from. An occupancy that went down
 * by 4 points over 50 stretchers is 2 patients fewer on them: the mean of what
 * it is counted over, as it was read over those hours.
 */
async function countOfEffect(db: DbClient, project: Project, model: ForecastModel, defs: readonly Def[], def: Def | undefined, unitId: string, from: Date, to: Date, e: Effect): Promise<PastEstimate["count"]> {
  if (!def) return null;
  const parts = partsOf(defs, def);
  if (!parts.from || !parts.over) return null;
  const [line] = await gridFor(db, project, `${TWIN_PREFIX}${parts.over.key}`, [unitId], from, to, model.step, null, model.holdHours);
  const read = (line?.values ?? []).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (read.length === 0) return null;
  const each = read.reduce((s, v) => s + v, 0) / read.length / (def.unit === "percent" ? 100 : 1);
  const r = (v: number) => Math.round(v * each * 100) / 100 + 0;
  return { label: parts.from.label, value: r(e.effect), low: r(e.low), high: r(e.high) };
}

// --- what the uses of an action type add up to ------------------------------------------------------

/** The past uses of one action type, held on one measure. */
export interface PastUses {
  key: string;
  name: string;
  /** How many times it was noted, at every unit of the project. */
  noted: number;
  /** Among them, those estimated on the measure with no other action over the same hours: what the figures rest on. */
  estimated: number;
  metric: string | null;
  label: string | null;
  unit: string | null;
  /** The mean effect on the measure, with its margin. Null when none is estimated. */
  effect: Ranged | null;
  /** True when the margin does not hold zero. */
  beyond: boolean;
  /** The same in what the measure is counted from, over the uses that have it. */
  count: (Ranged & { label: string }) | null;
}

/** Adds up the uses of each action type on each measure. A type with no estimate is listed once, with how often it was noted. */
export function usesOf(rows: readonly Pick<Row, "id" | "unit_instance_id" | "action_key" | "action_name" | "started_at" | "ended_at" | "estimates">[], label: (metric: string) => string): PastUses[] {
  const spans = rows.map(spanOf);
  const byKey = new Map<string, (typeof rows)[number][]>();
  for (const r of rows) byKey.set(r.action_key, [...(byKey.get(r.action_key) ?? []), r]);
  return [...byKey].flatMap(([key, uses]): PastUses[] => {
    const base = { key, name: uses[0]!.action_name, noted: uses.length };
    const alone = uses.filter((u) => alongsideOf(spanOf(u), spans).length === 0);
    const metrics = [...new Set(alone.flatMap((u) => Object.keys(u.estimates ?? {})))];
    if (metrics.length === 0) return [{ ...base, estimated: 0, metric: null, label: null, unit: null, effect: null, beyond: false, count: null }];
    return metrics.map((metric) => {
      const read = alone.flatMap((u) => (u.estimates[metric] ? [u.estimates[metric]!] : []));
      const effect = pooled(read.map((e) => ({ value: e.effect, low: e.low, high: e.high })));
      const counts = read.flatMap((e) => (e.count ? [e.count] : []));
      const count = pooled(counts);
      return {
        ...base,
        estimated: read.length,
        metric,
        label: label(metric),
        unit: read[0]!.unit,
        effect,
        beyond: !!effect && (effect.low > 0 || effect.high < 0),
        count: count && counts.length === read.length ? { ...count, label: counts[0]!.label } : null,
      };
    });
  });
}

/** The past actions of a project, read once; what the uses of each type add up to is worked out when the measures are known. */
export async function listPastUses(db: DbClient, projectId: string): Promise<(defs: readonly Pick<Def, "key" | "label">[]) => PastUses[]> {
  const { rows } = await db.query<Row>(`${SELECT} WHERE a.project_id = $1 ORDER BY a.started_at DESC LIMIT $2`, [projectId, PROJECT_MOST]);
  return (defs) => usesOf(rows, (metric) => defs.find((d) => d.key === metric)?.label ?? metric);
}
