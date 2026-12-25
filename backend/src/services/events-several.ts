import type { DbClient } from "../lib/db.js";
import { ToolError } from "./analyst-tools.js";
import { listEventTypes, struckOf, struckReads, type EventCapability, type Struck } from "./event-types.js";
import type { Cell, ForecastStep } from "./forecast-contract.js";
import type { Def } from "./forecast-options.js";
import { shownForecastsOfMetric } from "./forecast-trial.js";
import { functionReads } from "./function-reads.js";
import type { FunctionReads } from "./function-types.js";
import type { EnvironmentRow } from "./ontology.js";
import { pastEnd, pastReads } from "./past-reads.js";
import { unitsOfKind } from "./twin-alert-scheduler.js";
import { listTwinMetrics } from "./twin-metrics.js";
import { getUnitTree, listAlertRules } from "./twin.js";
import { USUAL_DAYS, habitFor, limitsAt, mostConfidence, usualAhead, type Habit, type Limits } from "./usual.js";

// ---------------------------------------------------------------------------
// One event, several sites.
//
// A storm does not stop at one hospital. The same events are counted at every
// unit a person says they hit, each with its own amount, and each unit is held
// against itself: what is usual there, at that hour (`usual.ts`). A site that
// lives at 150 % and goes to 155 % is where it always is; one that goes from
// 70 % to 85 % may never have been there.
//
// The count at a unit is the one of `event-types.ts`, so that the figure of a
// site here is the figure of that site opened alone.
//
// What this does not do: no patient moves from one unit to another. Each is
// counted as if it were alone.
// ---------------------------------------------------------------------------

/** The most units counted at once. */
export const UNITS_MOST = 400;
/** How sure to be that a value is not chance, when no rule of the project says it. */
export const CONFIDENCE_UNSAID = 99;

export interface AskedUnit {
  unit: string;
  events: Struck[];
}

export interface StruckUnit {
  unit: string;
  name: string;
  /** When its values start, and what separates them. Null when it has none. */
  origin: string | null;
  step: ForecastStep | null;
  /** The likely values, step by step: as forecast, then with the events. */
  before: Cell[];
  after: Cell[];
  /** What is usual there at each step. Null when too little of its past was kept to say. */
  usual: { low: Cell[]; high: Cell[] } | null;
  /** Why it is not counted. Null when it is. */
  problem: string | null;
}

/** The habit the units are held against. `upto`: nothing read after it is known. */
export interface Known {
  habit: Habit;
  limits: Limits;
  upto: number;
}

/** A value as it is sent: a screen draws it, and writes it with one decimal at most. */
const short = (v: Cell): Cell => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
const stepMs = (step: ForecastStep): number => (step === "day" ? 86_400_000 : 3_600_000);

/** The same events, counted unit by unit. A unit that cannot be counted says why, and stops no other. */
export async function strikeUnits(a: {
  asked: readonly AskedUnit[];
  nameOf: (id: string) => string | null;
  reads: FunctionReads;
  types: readonly { id: string; name: string; event: EventCapability }[];
  defs: readonly Def[];
  metric: string;
  now: Date;
  known: Known | null;
}): Promise<StruckUnit[]> {
  const { defs, metric, now, known } = a;
  const out: StruckUnit[] = [];
  for (const { unit, events } of a.asked) {
    const name = a.nameOf(unit);
    const none = (problem: string): StruckUnit => ({ unit, name: name ?? unit, origin: null, step: null, before: [], after: [], usual: null, problem });
    if (name === null) {
      out.push(none("It is not in this project."));
      continue;
    }
    const { said, placed } = struckOf(events, a.types, defs, metric);
    if (placed.length === 0) {
      out.push(none(said.find((s) => s.problem)?.problem ?? "Nothing hits it."));
      continue;
    }
    try {
      const calm = await a.reads.forecast(unit, metric);
      const hit = calm ? await struckReads({ reads: a.reads, defs, unit: { id: unit, name }, placed, now })(now.getTime()).forecast(unit, metric) : null;
      if (!calm || !hit) {
        out.push(none("Nothing is forecast there."));
        continue;
      }
      const from = Date.parse(calm.origin);
      const usual = known && calm.step === "hour" ? usualAhead(known.habit, known.limits, unit, from, calm.likely.length, known.upto) : null;
      out.push({
        unit,
        name,
        origin: calm.origin,
        step: calm.step,
        before: calm.likely.map(short),
        after: hit.likely.map(short),
        usual: usual ? { low: usual.low.map(short), high: usual.high.map(short) } : null,
        problem: null,
      });
    } catch (err) {
      // A unit whose parts cannot be read is said to be so: the others are still counted.
      if (!(err instanceof ToolError)) throw err;
      out.push(none(err.message));
    }
  }
  return out;
}

/** Units that share a value of one of their properties: a region, an establishment, a floor. */
export interface UnitGroups {
  /** The property, as the ontology names it. */
  by: string;
  groups: { name: string; units: string[] }[];
}

/**
 * The groups the units make by themselves, from what is written on them. A
 * property groups when its values are shared: one that says the same of every
 * unit, or something else of nearly each, does not. No name is recognised.
 * Two properties that cut the units the same way, a code and its name, are one
 * group, under the one that is written in words.
 */
export function groupsOf(units: readonly { id: string; properties: Record<string, unknown> }[]): UnitGroups[] {
  const held = new Map<string, Map<string, string[]>>();
  for (const u of units) {
    for (const [by, raw] of Object.entries(u.properties)) {
      const name = typeof raw === "string" ? raw.trim() : "";
      if (!name || name.length > 120) continue;
      const values = held.get(by) ?? new Map<string, string[]>();
      values.set(name, [...(values.get(name) ?? []), u.id]);
      held.set(by, values);
    }
  }
  const cuts = new Map<string, { letters: number; of: UnitGroups }>();
  for (const [by, values] of held) {
    if (values.size < 2 || values.size > units.length / 2) continue;
    const groups = [...values].map(([name, of]) => ({ name, units: of.sort() })).sort((a, b) => a.name.localeCompare(b.name));
    const cut = groups.map((g) => g.units.join(",")).sort().join(";");
    const letters = groups.reduce((n, g) => n + g.name.replace(/[^\p{L}]/gu, "").length, 0);
    const other = cuts.get(cut);
    if (!other || letters > other.letters) cuts.set(cut, { letters, of: { by, groups } });
  }
  return [...cuts.values()].map((c) => c.of).sort((a, b) => a.groups.length - b.groups.length);
}

/** The groups of the units something is forecast at, for a measure. */
export async function listUnitGroups(db: DbClient, env: EnvironmentRow, metric: string, clock = new Date()): Promise<UnitGroups[]> {
  const ids = (await shownForecastsOfMetric(db, env, metric, clock)).map((f) => f.unit);
  if (ids.length === 0) return [];
  const { rows } = await db.query<{ id: string; properties: Record<string, unknown> | null }>(`SELECT id, properties FROM app.ontology_object_instances WHERE id = ANY($1::uuid[])`, [ids]);
  return groupsOf(rows.map((r) => ({ id: r.id, properties: r.properties ?? {} })));
}

/** What the units were held against, said with them. */
export interface HeldAgainst {
  /** In percent. */
  confidence: number;
  days: number;
}

/** The same, from the database: the forecasts a screen may show, or what was measured after a moment behind now. */
export async function strikeSeveral(a: { db: DbClient; env: EnvironmentRow; metric: string; asked: readonly AskedUnit[]; asOf?: Date; clock?: Date }): Promise<{ units: StruckUnit[]; usual: HeldAgainst | null }> {
  const { db, env, metric } = a;
  const clock = a.clock ?? new Date();
  const now = a.asOf ?? clock;
  const [tree, defs, types, rules] = await Promise.all([getUnitTree(db, env.id), listTwinMetrics(db, env.organizationId), listEventTypes(db, env.id), listAlertRules(db, env.id)]);
  const today = functionReads(db, env);
  let reads = today;
  if (a.asOf) reads = pastReads(db, env.id, today, a.asOf, pastEnd(a.asOf, clock));
  else {
    // Every unit's forecast in one read, and not one read by unit.
    const shown = new Map((await shownForecastsOfMetric(db, env, metric, clock)).map((f) => [f.unit, f]));
    reads = {
      ...today,
      forecast: async (unit, of) => {
        if (of !== metric) return today.forecast(unit, of);
        const f = shown.get(unit);
        return f ? { model: f.model.label, step: f.step, origin: f.origin, issuedAt: f.issuedAt, low: f.low, likely: f.likely, high: f.high } : null;
      },
    };
  }
  // The project's own rule on the measure says how sure to be; the habit it reads is then the one its alerts are raised on.
  const rule = rules.find((r) => r.metric === metric && r.asMeasured && r.usual) ?? null;
  const kind = rule?.unitKind ?? null;
  const habit = await habitFor(db, env.id, metric, kind, unitsOfKind(new Map(tree.nodes.map((n) => [n.id, n.kind])), kind), clock);
  const asked = rule?.usual?.confidence ?? CONFIDENCE_UNSAID;
  const limits = limitsAt(habit.sorted, asked);
  const names = new Map(tree.nodes.map((n) => [n.id, n.name]));
  const units = await strikeUnits({ asked: a.asked, nameOf: (id) => names.get(id) ?? null, reads, types, defs, metric, now, known: limits ? { habit, limits, upto: now.getTime() } : null });
  return { units, usual: limits ? { confidence: Math.min(asked, mostConfidence(habit.sorted.length)!), days: USUAL_DAYS } : null };
}
