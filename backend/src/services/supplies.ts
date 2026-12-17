import { z } from "zod";

import type { DbClient } from "../lib/db.js";
import { BadRequest, NotFound } from "../lib/errors.js";
import { ToolError } from "./analyst-tools.js";
import { followsForecast } from "./forecast-follows.js";
import { STEP_MS } from "./forecast-contract.js";
import { gridFor } from "./forecast-models.js";
import { changedReads, type Def, type ForecastOption } from "./forecast-options.js";
import { inPlace, type Placed } from "./forecast-scenario.js";
import { runFunction, stepAt, type ForecastRead, type FunctionReads, type FunctionType, type Held } from "./function-types.js";
import { TWIN_PREFIX } from "./series.js";
import { SHIFTS, shiftsOf, stockOf, worstShift, type Figure, type NeedHour, type ShiftRead, type StaffLevel, type StockAhead } from "./supply-count.js";

// ---------------------------------------------------------------------------
// Staff and supplies at a unit, over the hours a model forecasts.
//
// What is needed is a formula of the project that follows the forecast (A15)
// and says, in its own declaration (`held`), that it counts people on a shift
// or a stock that is used up. What there is comes from a measure of the twin
// when the formula names one, and otherwise from what a person typed for that
// unit. A typed figure is real or an example, and says which: everything
// computed from an example says it too.
// ---------------------------------------------------------------------------

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** A stock counted longer ago than this is to be counted again: too much happened since that nobody wrote down. */
export const COUNT_DAYS_MOST = 30;
/** How long a reading stands for the hours after it, when what was used is computed on the past. */
const HOLD_HOURS = 6;
const MOST = 1_000_000;

interface Project {
  id: string;
  organizationId: string;
}

// --- what a unit has ----------------------------------------------------------------------------

const planned = z.number().int().min(0).max(MOST).nullable();
const staffLevel = z.object({ night: planned, day: planned, evening: planned }).strict();
const stockLevel = z.object({ quantity: z.number().min(0).max(MOST) }).strict();

/** What a person types: people on each shift, or a quantity counted. Null: it is not known any more. */
export const levelDraft = z.object({
  unit: z.string().uuid(),
  function: z.string().trim().min(1).max(64),
  level: z.union([staffLevel, stockLevel]).nullable(),
  basis: z.enum(["reported", "example"]),
  countedAt: z.string().datetime().nullable().default(null),
  note: z.string().trim().max(500).nullable().default(null),
  /** The clock its shifts are said on: an IANA name. */
  zone: z.string().trim().min(1).max(64).nullable().default(null),
});
export type LevelDraft = z.infer<typeof levelDraft>;

interface LevelRow {
  function_key: string;
  level: unknown;
  basis: "reported" | "example";
  counted_at: Date;
  note: string | null;
  recorded_by_name: string | null;
  recorded_at: Date;
  /** The clock its shifts are said on. Null for one typed before it was kept. */
  zone?: string | null;
}

/** What was last typed at a unit, by the key of the formula. */
export async function levelsAt(db: DbClient, projectId: string, unitId: string): Promise<Map<string, LevelRow>> {
  const { rows } = await db.query<LevelRow>(
    `SELECT DISTINCT ON (l.function_key) l.function_key, l.level, l.basis, l.counted_at, l.note, u.name AS recorded_by_name, l.recorded_at, l.zone
       FROM app.supply_level l
       LEFT JOIN app.users u ON u.id = l.recorded_by
      WHERE l.project_id = $1 AND l.unit_instance_id = $2
      ORDER BY l.function_key, l.recorded_at DESC`,
    [projectId, unitId],
  );
  return new Map(rows.map((r) => [r.function_key, r]));
}

/** What was last typed for one formula, at every unit of the project. */
export async function levelsOf(db: DbClient, projectId: string, key: string): Promise<Map<string, LevelRow>> {
  const { rows } = await db.query<LevelRow & { unit: string }>(
    `SELECT DISTINCT ON (l.unit_instance_id) l.unit_instance_id AS unit, l.function_key, l.level, l.basis, l.counted_at, l.note, NULL AS recorded_by_name, l.recorded_at, l.zone
       FROM app.supply_level l
      WHERE l.project_id = $1 AND l.function_key = $2
      ORDER BY l.unit_instance_id, l.recorded_at DESC`,
    [projectId, key],
  );
  return new Map(rows.map((r) => [r.unit, r]));
}

/** The formula a level is typed for: one of the project's, that says it counts staff or a stock. */
export function checkLevel(draft: LevelDraft, types: readonly FunctionType[], now: Date): { type: FunctionType; held: Held; countedAt: Date } {
  const type = types.find((t) => t.key === draft.function);
  if (!type) throw NotFound("FUNCTION_TYPE_NOT_FOUND", "That formula is not in this project.");
  const held = heldOf(type);
  if (!held) throw BadRequest("NOT_HELD", `“${type.label}” is not held against what a hospital has. That is set on the formula, under Ontology, Functions.`);
  if (draft.level !== null) {
    if ((held.kind === "staff") !== "night" in draft.level) {
      throw BadRequest("LEVEL_KIND", held.kind === "staff" ? "This formula counts staff: give how many people are on each shift." : "This formula counts a stock: give the quantity there is.");
    }
    if ("night" in draft.level && SHIFTS.every((s) => (draft.level as StaffLevel)[s.key] === null)) throw BadRequest("LEVEL_EMPTY", "Give at least one shift.");
  }
  const countedAt = draft.countedAt ? new Date(draft.countedAt) : now;
  if (countedAt.getTime() > now.getTime()) throw BadRequest("COUNTED_LATER", "That count is in the future. A stock is counted before it is typed here.");
  if (held.kind === "stock" && now.getTime() - countedAt.getTime() > COUNT_DAYS_MOST * DAY_MS) throw BadRequest("COUNTED_TOO_LONG_AGO", `That count is more than ${COUNT_DAYS_MOST} days old. Count it again.`);
  return { type, held, countedAt };
}

export async function saveLevel(db: DbClient, row: { projectId: string; userId: string; unit: { id: string; name: string }; type: FunctionType; draft: LevelDraft; countedAt: Date }): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO app.supply_level (project_id, unit_instance_id, unit_name, function_key, function_label, level, basis, counted_at, note, recorded_by, zone)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11)
     RETURNING id`,
    [row.projectId, row.unit.id, row.unit.name, row.type.key, row.type.label, row.draft.level === null ? null : JSON.stringify(row.draft.level), row.draft.basis, row.countedAt.toISOString(), row.draft.note || null, row.userId, row.draft.zone],
  );
  return rows[0]!.id;
}

// --- what is needed, hour by hour ----------------------------------------------------------------

export const heldOf = (t: FunctionType): Held | null => (t.block === "formula" ? (t.config.held ?? null) : null);

/** The formulas of a project held against what a unit has, that follow the forecast of a measure. */
export const suppliedBy = (types: readonly FunctionType[], metric: string): FunctionType[] => types.filter((t) => heldOf(t) !== null && followsForecast(t, metric));

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

interface Needs {
  hours: NeedHour[];
  assumed: string[];
  /** Why nothing could be computed, when nothing was. */
  problem: string | null;
}

/** A formula run at a unit for each hour, through the reads that hold at that hour. An hour it refuses is a gap. */
async function needsOver(t: FunctionType & { block: "formula" }, unit: { id: string; name: string }, hours: readonly number[], readsAt: (at: number) => FunctionReads, now: Date): Promise<Needs> {
  const out: Needs = { hours: [], assumed: [], problem: null };
  let refused: string | null = null;
  for (const at of hours) {
    try {
      const r = await runFunction(t, {}, readsAt(at), now, { unit, ahead: new Date(at) });
      const value = num(r[t.config.as]);
      out.hours.push({ at, need: value === null ? null : { value, low: num(r[`${t.config.as}_low`]) ?? value, high: num(r[`${t.config.as}_high`]) ?? value } });
      if (Array.isArray(r.assumed)) out.assumed = r.assumed.filter((s): s is string => typeof s === "string");
    } catch (err) {
      // A refusal is a gap at that hour. A failure of ours is not dressed up as one.
      if (!(err instanceof ToolError)) throw err;
      refused ??= err.message;
      out.hours.push({ at, need: null });
    }
  }
  if (out.hours.every((h) => h.need === null)) out.problem = refused ?? "Its formula gave no figure for any hour ahead.";
  return out;
}

/** What was measured since `from`, then the forecast: one series a formula can be run over, from a count to the end of the forecast. */
function measuredThenForecast(db: DbClient, project: Project, reads: FunctionReads, from: number, nowHour: number): FunctionReads {
  const series = new Map<string, Promise<ForecastRead | null>>();
  return {
    ...reads,
    forecast(unitId, metric) {
      const id = `${unitId}|${metric}`;
      let p = series.get(id);
      if (!p) {
        p = (async () => {
          const f = await reads.forecast(unitId, metric);
          if (!f) return null;
          const [line] = nowHour > from ? await gridFor(db, project, `${TWIN_PREFIX}${metric}`, [unitId], new Date(from), new Date(nowHour), "hour", null, HOLD_HOURS) : [];
          const past = Array.from({ length: Math.round((nowHour - from) / HOUR_MS) }, (_, i) => num(line?.values[i]));
          const end = Date.parse(f.origin) + f.likely.length * HOUR_MS;
          const ahead = Array.from({ length: Math.max(0, Math.round((end - nowHour) / HOUR_MS)) }, (_, i) => stepAt(f, nowHour + i * HOUR_MS));
          return { ...f, origin: new Date(from).toISOString(), low: [...past, ...ahead.map((s) => s?.low ?? null)], likely: [...past, ...ahead.map((s) => s?.likely ?? null)], high: [...past, ...ahead.map((s) => s?.high ?? null)] };
        })();
        series.set(id, p);
      }
      return p;
    },
  };
}

/** What a unit has of something: where the figure comes from, always. */
export interface HasRead {
  /** `measured`: the twin reads it. `reported`: a person gave a real figure. `example`: a person typed an example. */
  basis: "measured" | "reported" | "example";
  staff: StaffLevel | null;
  quantity: number | null;
  /** When it was read, counted or typed. */
  at: string;
  note: string | null;
  by: string | null;
}

export interface SupplyRead {
  /** The formula that says what is needed. */
  key: string;
  label: string;
  kind: "staff" | "stock";
  /** What the formula assumes, in the institution's words. */
  assumed: string[];
  has: HasRead | null;
  /** Staff: each shift ahead, and the one furthest short. */
  shifts: ShiftRead[];
  worst: ShiftRead | null;
  /** Stock: what is left hour by hour. Null when nobody said what there is. */
  stock: StockAhead | null;
  perHours: number | null;
  deliveryHours: number | null;
  /** The last hour the forecast covers. */
  until: string | null;
  /** Why there is no figure, when there is none. */
  problem: string | null;
  /** The declared actions that add to it, each counted alone. Only where they were asked for. */
  fills?: SupplyFill[];
}

/** An action that adds staff or supplies, and what would still be missing with it alone. */
export interface SupplyFill {
  key: string;
  name: string;
  approver: string;
  leadHours: number | null;
  by: number | null;
  every: boolean;
  assumed: string[];
  /** Null when it could not be counted: `problem` says why. */
  with: SupplyRead | null;
  problem: string | null;
}

/** What actions add to a supply, from the hour each is ready. */
export interface Added {
  supply: string;
  by: number;
  every: boolean;
  readyAt: number;
}

/** What actions keep busy of a supply while they are in place. */
export interface Busy {
  supply: string;
  by: number;
  from: number;
  until: number | null;
}

async function hasOf(t: FunctionType, held: Held, unit: { id: string }, reads: FunctionReads, typed: LevelRow | undefined, now: Date): Promise<HasRead | null> {
  if (held.measure) {
    const read = await reads.measureNow(unit.id, held.measure);
    // What the twin reads comes before what someone typed.
    if (read) {
      const at = new Date(now.getTime() - (read.ageSeconds ?? 0) * 1000).toISOString();
      const n = Math.max(0, Math.floor(read.value));
      return { basis: "measured", staff: held.kind === "staff" ? { night: n, day: n, evening: n } : null, quantity: held.kind === "stock" ? Math.max(0, read.value) : null, at, note: null, by: null };
    }
  }
  if (!typed || typed.level === null) return null;
  const said = { basis: typed.basis, at: (held.kind === "stock" ? typed.counted_at : typed.recorded_at).toISOString(), note: typed.note, by: typed.recorded_by_name };
  if (held.kind === "staff") {
    const l = staffLevel.safeParse(typed.level);
    return l.success ? { ...said, staff: l.data, quantity: null } : null;
  }
  const l = stockLevel.safeParse(typed.level);
  return l.success ? { ...said, staff: null, quantity: l.data.quantity } : null;
}

/**
 * What will be missing at a unit over the hours the forecast of `metric`
 * covers, for each formula held against what the unit has.
 *
 * `readsAt` gives the reads that hold at an hour: those of a scenario, whose
 * actions change the forecast from the hour each is ready. Left out, the
 * forecast as the model gave it.
 */
export async function suppliesOf(a: {
  db: DbClient;
  project: Project;
  types: readonly FunctionType[];
  unit: { id: string; name: string };
  metric: string;
  reads: FunctionReads;
  readsAt?: (at: number) => FunctionReads;
  levels: ReadonlyMap<string, LevelRow>;
  /** What actions add: people on a shift, a delivery. Left out: nothing. */
  adds?: readonly Added[];
  /** The staff actions keep busy. Left out: none. */
  busy?: readonly Busy[];
  zone: string;
  now: Date;
}): Promise<SupplyRead[]> {
  const { db, project, unit, metric, reads, zone, now } = a;
  const held = suppliedBy(a.types, metric);
  if (held.length === 0) return [];
  const forecast = await reads.forecast(unit.id, metric);
  const nowHour = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS;
  const end = forecast ? Date.parse(forecast.origin) + forecast.likely.length * STEP_MS[forecast.step] : null;
  const hours = end !== null && forecast!.step === "hour" ? Array.from({ length: Math.max(0, Math.round((end - nowHour) / HOUR_MS)) }, (_, i) => nowHour + i * HOUR_MS) : [];
  const ahead = a.readsAt ?? (() => reads);

  const out: SupplyRead[] = [];
  for (const t of held) {
    if (t.block !== "formula") continue;
    const h = heldOf(t)!;
    const adds = (a.adds ?? []).filter((x) => x.supply === t.key);
    const has = await hasOf(t, h, unit, reads, a.levels.get(t.key), now);
    const base: SupplyRead = { key: t.key, label: t.label, kind: h.kind, assumed: [], has, shifts: [], worst: null, stock: null, perHours: h.perHours ?? null, deliveryHours: h.deliveryHours ?? null, until: end === null ? null : new Date(end).toISOString(), problem: null };
    if (hours.length === 0) {
      out.push({ ...base, problem: !forecast ? `No model is shown for this measure at ${unit.name}: nothing says what will be needed.` : forecast.step === "day" ? "This model forecasts by the day: what a shift or an hour needs cannot be read from it." : "The last forecast is over: nothing is forecast from now." });
      continue;
    }
    if (h.kind === "staff") {
      const n = await needsOver(t, unit, hours, ahead, now);
      const shifts = shiftsOf(n.hours, has?.staff ?? null, a.levels.get(t.key)?.zone ?? zone, adds, (a.busy ?? []).filter((x) => x.supply === t.key));
      out.push({ ...base, assumed: n.assumed, shifts, worst: worstShift(shifts), problem: n.problem });
      continue;
    }
    // A stock is followed from the hour after its count: what was measured since, then the forecast.
    const countedAt = has ? Date.parse(has.at) : now.getTime();
    if (now.getTime() - countedAt > COUNT_DAYS_MOST * DAY_MS) {
      out.push({ ...base, problem: `It was counted more than ${COUNT_DAYS_MOST} days ago. Count it again.` });
      continue;
    }
    const from = Math.min(nowHour, Math.ceil(countedAt / HOUR_MS) * HOUR_MS);
    const since = from < nowHour ? measuredThenForecast(db, project, reads, from, nowHour) : reads;
    const past = Array.from({ length: Math.round((nowHour - from) / HOUR_MS) }, (_, i) => from + i * HOUR_MS);
    const [before, after] = [await needsOver(t, unit, past, () => since, now), await needsOver(t, unit, hours, ahead, now)];
    out.push({
      ...base,
      assumed: after.assumed,
      stock: after.problem || !has || has.quantity === null ? null : stockOf({ hours: [...before.hours, ...after.hours], counted: has.quantity, countedAt, perHours: h.perHours ?? 24, deliveryHours: h.deliveryHours ?? null, now: now.getTime(), adds: adds.map((x) => ({ by: x.by, at: x.readyAt })) }),
      problem: after.problem,
    });
  }
  return out;
}

/** The reads of a scenario at an hour: the forecast with the actions in place then counted on it. */
export function scenarioReads(a: { options: readonly ForecastOption[]; placed: readonly Placed[]; reads: FunctionReads; /** The reads that hold at an hour, when events strike the forecast. */ readsAt?: (at: number) => FunctionReads; defs: readonly Def[]; unit: { id: string; name: string }; now: Date }): (at: number) => FunctionReads {
  const now = a.now.getTime();
  const kept = a.placed.flatMap((p) => {
    const o = a.options.find((x) => x.key === p.key);
    return o?.changes ? [{ ...p, change: { measure: o.changes.measure, by: o.changes.by } }] : [];
  });
  const held = new Map<FunctionReads, Map<string, FunctionReads>>();
  return (at) => {
    const base = a.readsAt?.(at) ?? a.reads;
    const here = held.get(base) ?? new Map<string, FunctionReads>();
    held.set(base, here);
    const ready = kept.filter((k) => inPlace(k, at, now));
    const id = ready.map((k) => k.key).join(",");
    let r = here.get(id);
    if (!r) here.set(id, (r = changedReads(base, a.defs, a.unit, ready.map((k) => k.change))));
    return r;
  };
}

/** What the actions of a scenario add to staff and supplies, each from the hour it is placed at. */
export const addedBy = (options: readonly ForecastOption[], placed: readonly Pick<Placed, "key" | "from">[]): Added[] =>
  placed.flatMap((p) => {
    const o = options.find((x) => x.key === p.key);
    return o?.adds ? [{ supply: o.adds.supply, by: o.adds.by, every: o.adds.every, readyAt: p.from }] : [];
  });

/** The staff the actions of a scenario keep busy, each while it is in place. */
export const busyBy = (options: readonly ForecastOption[], placed: readonly Placed[]): Busy[] =>
  placed.flatMap((p) => (options.find((x) => x.key === p.key)?.uses ?? []).map((u) => ({ supply: u.supply, by: u.amount, from: p.from, until: p.until })));

/** Whether something will be missing at the likely value of the forecast. */
export const isShort = (s: SupplyRead): boolean => s.worst !== null || !!s.stock?.runsOut?.at;

/** A supply without its hours: what a scenario and the analyst are given. */
export const inShort = (s: SupplyRead): SupplyRead => ({ ...s, stock: s.stock ? { ...s.stock, points: [] } : null });

export type { Figure };
