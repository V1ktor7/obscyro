import type { ActionType, StaffUse, Stated } from "./action-types.js";
import { ToolError } from "./analyst-tools.js";
import { followsOf } from "./forecast-follows.js";
import type { PastUses } from "./past-actions.js";
import { givesSize, runFunction, sizesIn, stepAt, type ForecastRead, type FunctionReads, type FunctionType } from "./function-types.js";
import { isCountMeasure, type MetricDef, type MetricSelector } from "./twin-metrics.js";

// ---------------------------------------------------------------------------
// What a declared action would change on a forecast.
//
// A model forecasts one measure of a site: the occupancy of its stretchers at
// 15:00. A project declares what its establishment can do (action types, A14).
// Setting one on the other answers "and if we did this?" without a run and
// without a model of language: it is a count.
//
// An action type that has a size (capacity, a transfer, a release) can say
// which measure of a site that size is counted in: units are added to it,
// patients are taken from it. The twin already says how its measures are made:
// an occupancy is one aggregate over another. So a change to "functional
// stretchers" reaches "stretcher occupancy" through the twin's own definition,
// and every formula that follows the forecast (A15) is run again on the
// changed values. Nothing is recognised by its name.
//
// A transfer goes somewhere. It is counted to the nearest unit around that has
// room at the instant (A19), among those the type may send to, and never for
// more patients than the room counted there. Where no such unit is found it
// has no figure: patients are not counted as gone when nothing says where.
//
// What this does not do:
//   no run          nothing is simulated: no patient is routed, no stay ends
//                   sooner. The change is counted at one instant;
//   no ranking      options come in the order of the project's list;
//   no decision     a figure here is what a count gives, for a person to read.
// ---------------------------------------------------------------------------

export type Def = Pick<MetricDef, "key" | "label" | "unit" | "numerator" | "denominator">;

/** A size counted in a measure of a site: added to it when positive, taken from it when negative. */
export interface MeasureChange {
  measure: string;
  by: number;
  /** What the measure is multiplied by first: an event that brings a fifth more patients. Absent: by nothing. */
  times?: number;
}

const text = (v: string | null | undefined): string => (v ?? "").trim().toLowerCase();

/** A selector as one string: two selectors that keep and aggregate the same things give the same one. */
function selectorKey(s: MetricSelector): string {
  const where = (s.where ?? []).map((f) => `${text(f.property)}=${text(f.equals)}`).sort();
  return JSON.stringify([s.ofType ?? null, s.ofRole ?? null, where, s.inUse === true, s.agg, s.property ?? null]);
}

/** How a change to one measure reaches another: it is that measure, or what it is counted from, or what it is counted over. */
export type Part = "itself" | "numerator" | "denominator";

/**
 * How a change counted in `changed` reaches the measure `of`, by the twin's
 * own definitions. Null when it does not.
 *
 * A size is a count: it can be added to a measure that is one aggregate, and
 * not to a ratio. It reaches a ratio when the measure it is counted in is
 * what the ratio is counted from, or over: the same selection of the twin's
 * objects, aggregated the same way.
 */
export function partOf(defs: readonly Def[], changed: string, of: string): Part | null {
  const from = defs.find((d) => d.key === changed);
  const to = defs.find((d) => d.key === of);
  // A size is added to a count or to a total, and to nothing else: not to a ratio, nor to a mean.
  if (!from || !to || !isCountMeasure(from)) return null;
  if (!to.denominator) return changed === of ? "itself" : null;
  const key = selectorKey(from.numerator);
  if (key === selectorKey(to.numerator)) return "numerator";
  if (key === selectorKey(to.denominator)) return "denominator";
  return null;
}

/**
 * The two counts a ratio is made of, when the twin defines measures that read
 * them: what it is counted from, and what it is counted over. Each is null
 * when no measure reads the same selection, aggregated the same way.
 */
export function partsOf(defs: readonly Def[], def: Def): { from: Def | null; over: Def | null } {
  if (!def.denominator) return { from: null, over: null };
  const reading = (s: MetricSelector): Def | null => defs.find((d) => !d.denominator && selectorKey(d.numerator) === selectorKey(s)) ?? null;
  return { from: reading(def.numerator), over: reading(def.denominator) };
}

/**
 * What a ratio is counted over at a unit, as the twin reads it now: the
 * measure that reads it or, when none does, what it is counted from divided
 * by the ratio. Throws when neither can be read: nothing is put in its place.
 */
export async function countedOver(reads: Pick<FunctionReads, "measureNow">, defs: readonly Def[], unit: { id: string; name: string }, def: Def): Promise<number> {
  const scale = def.unit === "percent" ? 100 : 1;
  const { from, over } = partsOf(defs, def);
  const read = over ? await reads.measureNow(unit.id, over.key) : null;
  if (read) return read.value;
  // No measure reads what it is counted over: it is what it is counted from, divided by the ratio.
  const [n, r] = from ? await Promise.all([reads.measureNow(unit.id, from.key), reads.measureNow(unit.id, def.key)]) : [null, null];
  if (n && r && r.value > 0) return (n.value * scale) / r.value;
  throw new ToolError(`${unit.name} has no reading of what “${def.label}” is counted over, so a change cannot be counted on it.`);
}

/**
 * The same reads, with changes counted on the measures of one unit.
 *
 * A measure the changes are counted in moves by their sum. A ratio they reach
 * is made again from its two parts: what it is counted over is read as the
 * twin reads it now, since nothing forecasts it, and what it is counted from
 * is the ratio times that. A forecast is changed at every step, at its likely
 * value and at both ends of its range. Everything else is read as it is.
 */
export function changedReads(reads: FunctionReads, defs: readonly Def[], unit: { id: string; name: string }, changes: readonly MeasureChange[]): FunctionReads {
  const live = changes.filter((c) => c.by !== 0 || (c.times !== undefined && c.times !== 1));
  if (live.length === 0) return reads;
  const sum = (metric: string, part: Part): number => live.reduce((n, c) => (partOf(defs, c.measure, metric) === part ? n + c.by : n), 0);
  const factor = (metric: string, part: Part): number => live.reduce((n, c) => (partOf(defs, c.measure, metric) === part ? n * (c.times ?? 1) : n), 1);
  const bases = new Map<string, Promise<number>>();

  // What a ratio is counted over at this unit, as the twin reads it now.
  const basisOf = (def: Def): Promise<number> => {
    let p = bases.get(def.key);
    if (!p) {
      p = countedOver(reads, defs, unit, def);
      bases.set(def.key, p);
    }
    return p;
  };

  /** The function that takes a value of `metric` to its value with the changes, or null when they do not reach it. */
  const changeOf = async (metric: string): Promise<((v: number) => number) | null> => {
    const def = defs.find((d) => d.key === metric);
    if (!def) return null;
    if (!def.denominator) {
      const [by, times] = [sum(metric, "itself"), factor(metric, "itself")];
      // A count does not go under zero: more cannot be taken than there is.
      return by === 0 && times === 1 ? null : (v) => Math.max(0, v * times + by);
    }
    const [from, over] = [sum(metric, "numerator"), sum(metric, "denominator")];
    const [fromTimes, overTimes] = [factor(metric, "numerator"), factor(metric, "denominator")];
    if (from === 0 && over === 0 && fromTimes === 1 && overTimes === 1) return null;
    const basis = await basisOf(def);
    const left = basis * overTimes + over;
    if (left <= 0) throw new ToolError(`It would leave nothing for “${def.label}” to be counted over at ${unit.name}.`);
    const scale = def.unit === "percent" ? 100 : 1;
    return (v) => (Math.max(0, ((v * basis) / scale) * fromTimes + from) / left) * scale;
  };

  return {
    ...reads,
    async measureNow(unitId, metric) {
      const read = await reads.measureNow(unitId, metric);
      if (!read || unitId !== unit.id) return read;
      const change = await changeOf(metric);
      if (!change) return read;
      const value = change(read.value);
      return { ...read, value, changedBy: value - read.value };
    },
    async forecast(unitId, metric) {
      const f = await reads.forecast(unitId, metric);
      if (!f || unitId !== unit.id) return f;
      const change = await changeOf(metric);
      if (!change) return f;
      const each = (values: (number | null)[]) => values.map((v) => (typeof v === "number" ? change(v) : v));
      return { ...f, low: each(f.low), likely: each(f.likely), high: each(f.high), changed: true } satisfies ForecastRead;
    },
  };
}

/**
 * Units, with those above and under each: what an action type bounded to a
 * site is matched against. A type bounded to a hospital applies at its
 * emergency room, and one bounded to a ward applies at the hospital above it.
 */
export function unitsAround(nodes: readonly { id: string; parentId: string | null }[], id: string): Set<string> {
  const parentOf = new Map(nodes.map((n) => [n.id, n.parentId]));
  const childrenOf = new Map<string, string[]>();
  for (const n of nodes) if (n.parentId) childrenOf.set(n.parentId, [...(childrenOf.get(n.parentId) ?? []), n.id]);
  const around = new Set<string>([id]);
  // Both walks stop at a unit already seen: a twin whose links loop must not hang the request.
  for (let up = parentOf.get(id) ?? null; up && !around.has(up); up = parentOf.get(up) ?? null) around.add(up);
  const under = [...(childrenOf.get(id) ?? [])];
  while (under.length) {
    const next = under.pop()!;
    if (around.has(next)) continue;
    around.add(next);
    under.push(...(childrenOf.get(next) ?? []));
  }
  return around;
}

/** Whether an action type can be done at a unit: switched on, and bounded to no site or to one around it. */
export function appliesAt(t: ActionType, around: ReadonlySet<string>): boolean {
  if (!t.active) return false;
  const here = (ids: readonly string[] | null) => ids === null || ids.some((id) => around.has(id));
  if (t.effect === "capacity" || t.effect === "release" || t.effect === "supply") return here(t.bounds.sites);
  // A transfer relieves the site patients leave from.
  if (t.effect === "transfer") return here(t.bounds.from);
  return true;
}

/** The most action types a list may be restricted to: as many as a rule may name. */
export const ONLY_MOST = 24;

/** The keys a list is restricted to, as they were sent: separated by commas, each once. Nothing sent, or nothing in it: no restriction. */
export function readOnly(text: string | undefined): string[] {
  if (text === undefined) return [];
  return [...new Set(text.split(",").map((k) => k.trim()).filter(Boolean))];
}


/**
 * A unit near the one asked about, where a transfer could send patients: what
 * `aroundOf` (A19) read of it, and what the bounds of a type are matched
 * against there.
 */
export interface Receiver {
  id: string;
  name: string;
  /** Kilometres from the unit patients leave, in a straight line. */
  km: number | null;
  /** Whole units left there at the instant. Null: no room could be counted. */
  room: number | null;
  /** What the room was counted on: a shown model's forecast for the instant, or the last reading. */
  roomOn: "forecast" | "measured" | null;
  /** The unit, those above it and those under it. */
  around: ReadonlySet<string>;
}

/** Where a transfer is counted to: the nearest unit with room at the instant. */
export interface SentTo {
  id: string;
  name: string;
  km: number | null;
  /** The room counted there before this transfer. */
  room: number;
  roomOn: "forecast" | "measured";
}

/** A value with the two ends of the forecast's range. */
export interface Figure {
  value: number;
  low: number;
  high: number;
}

/** A formula that follows the forecast, run again with an option's change. */
export interface CountedFollow {
  key: string;
  label: string;
  value: number | null;
  low: number | null;
  high: number | null;
  /** Why there is no figure, when there is none. */
  problem: string | null;
}

export interface ForecastOption {
  /** The action type, by its key and in the institution's words. */
  key: string;
  name: string;
  effect: ActionType["effect"];
  /** Hours before it can apply, counted from the decision. Null: none declared. */
  leadHours: number | null;
  /** Whether it would be ready at the instant asked for if it were decided now. Null: it declares no delay. */
  inTime: boolean | null;
  approver: string;
  /** Its size here, and what that is counted in ("units", "patients"). Null when it has none. */
  size: number | null;
  sizeUnit: string | null;
  /** The function of the project that gave the size. Null: the size is the most its bounds declare, which is assumed. */
  sizedBy: { key: string; label: string } | null;
  /** The measure the size is counted in, and what it was and becomes at this instant. */
  changes: { measure: string; label: string; by: number } | null;
  /**
   * Staff or supplies it adds, counted against what will be missing (supplies.ts) and never on the measure, which
   * stays as forecast. `every`: on each shift that starts once it is ready; false: on the one furthest short.
   */
  adds?: { supply: string; label: string; kind: "staff" | "stock"; by: number; every: boolean } | null;
  /** The staff it keeps busy while it is in place, as the type declares it. Absent from a decision recorded before it could be said. */
  uses?: StaffUse[];
  /** Where its delay, its size and its staff come from. Null: nobody said. */
  stated?: Stated | null;
  /** For a transfer with a figure: the unit it is counted to. Null for anything else. */
  to: SentTo | null;
  /** The forecast measure at this instant with the change counted on it. */
  after: Figure | null;
  /** Each formula that follows the forecast, with the change. */
  follows: CountedFollow[];
  /** What the figures assume, in words: a declared size, what the sizing function assumed. */
  assumed: string[];
  /** Why there is no figure, when there is none. */
  problem: string | null;
  /**
   * What its past uses gave on this measure (past-actions.ts): estimated, and set beside the count. The count keeps
   * the size the type declares. Absent when it was not read, and from a decision recorded before it existed.
   */
  past?: PastUses;
}

export interface ForecastOptions {
  /** The forecast at this instant as the model gave it, with what follows from it. Null: no forecast a screen may show here. */
  before: (Figure & { follows: CountedFollow[] }) | null;
  options: ForecastOption[];
  /** Every option that has a figure and would be ready in time, counted at once. Null when fewer than two are. */
  together: { of: string[]; after: Figure; follows: CountedFollow[]; assumed: string[] } | null;
  /** Why nothing is counted, when nothing is. */
  problem: string | null;
}

const SIZE_UNIT = { capacity: "units", transfer: "patients", release: "patients" } as const;
type SupplyType = Extract<ActionType, { effect: "supply" }>;
type SizedType = Extract<ActionType, { effect: "capacity" | "transfer" | "release" }>;
const isSized = (t: ActionType): t is SizedType => t.effect === "capacity" || t.effect === "transfer" || t.effect === "release";

const NOT_COUNTED: Record<Exclude<ActionType["effect"], "capacity" | "transfer" | "release" | "supply">, string> = {
  measure: "Only a run can say what a measure on contacts does: it is not counted on a forecast.",
  response: "Only a run can say what a recorded response does: it is not counted on a forecast.",
  unmodelled: "The twin does not hold what it acts on: it is listed with its delay, never with a figure.",
};

const plural = (n: number, unit: string): string => (Math.abs(n) === 1 ? `${n} ${unit === "people" ? "person" : unit.replace(/s$/, "")}` : `${n} ${unit}`);

interface Sized {
  size: number;
  sizedBy: { key: string; label: string } | null;
  assumed: string[];
}

/**
 * The size of an action type at a unit and an instant: what its function
 * returns there, or the most its bounds declare. For a transfer, `unit` is
 * where the patients arrive: that is where it is sized (A14).
 */
async function sizeOf(t: SizedType | SupplyType, functions: readonly FunctionType[], unit: { id: string; name: string }, at: Date, reads: FunctionReads, now: Date, word = "units"): Promise<Sized | { problem: string }> {
  const most = t.effect === "capacity" ? t.bounds.maxUnits : t.effect === "transfer" ? t.bounds.maxPerDay : t.effect === "supply" ? t.bounds.maxAmount : t.bounds.maxPatients;
  const least = t.effect === "capacity" ? t.bounds.minUnits : null;
  const unitWord = t.effect === "supply" ? word : SIZE_UNIT[t.effect];
  if (t.sizedBy === null) {
    if (most === null) return { problem: "It has no size here: it names no function, and its bounds declare no most. Either is set under Ontology, Action types." };
    if (most === 0) return { problem: "The most its bounds declare is 0: there is nothing to count." };
    return { size: most, sizedBy: null, assumed: [`${plural(most, unitWord)}, the most this type declares`] };
  }
  const fn = functions.find((f) => f.key === t.sizedBy);
  if (!fn) return { problem: `The function it is sized by ("${t.sizedBy}") is no longer in this project, so its size cannot be read.` };
  if (!fn.active || !givesSize(fn)) {
    return { problem: `The function it is sized by, “${fn.label}”, ${!fn.active ? "is switched off" : "no longer returns a size"}, so its size cannot be read.` };
  }
  const own = fn.block === "formula" ? [fn.config.unit && "input" in fn.config.unit ? fn.config.unit.input : null, fn.config.hoursAhead !== null && typeof fn.config.hoursAhead === "object" ? fn.config.hoursAhead.input : null] : [];
  const asked = fn.inputs.filter((i) => i.required && !own.includes(i.name));
  if (asked.length > 0) {
    return { problem: `“${fn.label}”, which sizes it, takes ${asked.map((i) => `"${i.name}"`).join(", ")}: this screen has only the site and the hour to give, so its size cannot be read here.` };
  }
  let result: Record<string, unknown>;
  try {
    result = await runFunction(fn, {}, reads, now, { unit, ahead: at });
  } catch (err) {
    // A refusal is something the screen says. A failure of ours is not dressed up as one.
    if (!(err instanceof ToolError)) throw err;
    return { problem: `Its size could not be read from “${fn.label}”: ${err.message}` };
  }
  const sizes = sizesIn(fn, result);
  const perSite = sizes.some((s) => s.site !== null);
  let here = sizes.slice(0, 1);
  if (perSite) {
    const site = (await reads.standing()).siteOf(unit.id)?.name ?? unit.name;
    here = sizes.filter((s) => s.site !== null && text(s.site) === text(site));
  }
  // Two sites can carry one name: the smaller size stands, so neither is promised what only the other has.
  const read = here.length ? here.reduce((a, c) => (c.value < a.value ? c : a)) : undefined;
  if (!read) return { problem: `“${fn.label}”, which sizes it, returned no size for ${unit.name}.` };
  // A size is a number of whole units or patients: what is left of one does not open a place.
  const whole = Math.max(0, Math.floor(read.value));
  if (whole === 0) return { problem: `“${fn.label}”, which sizes it, gives ${read.value} here: there is nothing to size it on.` };
  if (least !== null && whole < least) {
    return { problem: `“${fn.label}”, which sizes it, gives ${whole} here, under the fewest units this type allows (${least}).` };
  }
  const size = most !== null && whole > most ? most : whole;
  const assumed = Array.isArray(result.assumed) ? result.assumed.filter((s): s is string => typeof s === "string") : [];
  return { size, sizedBy: { key: fn.key, label: fn.label }, assumed };
}

const counted = (f: { key: string; label: string; value: number | null; low: number | null; high: number | null; problem: string | null }): CountedFollow => ({
  key: f.key,
  label: f.label,
  value: f.value,
  low: f.low,
  high: f.high,
  problem: f.problem,
});

/**
 * The action types of a project counted on the forecast of `metric` at `unit`,
 * for the instant `at`: each that applies there, in the order of the list.
 *
 * `around` are the unit, those above it and those under it: what the bounds of
 * a type are matched against. `defs` are the measures the organisation
 * defined: they say what a change counted in one measure does to another.
 * `receivers` reads the units near this one, nearest first, with the room each
 * has at the instant: it is asked once, and only when a transfer is counted.
 *
 * `only` names the action types to list: an alert rule may name them, and the
 * alert it raises then lists those and no other. Every type is still counted,
 * so that the figure of an action is the same wherever it is read (a transfer
 * leaves less room to the next one, listed or not); what is not named is left
 * out of the list and of the total. Empty or absent: every type is listed.
 */
export async function optionsOf(a: {
  actions: readonly ActionType[];
  functions: readonly FunctionType[];
  defs: readonly Def[];
  unit: { id: string; name: string };
  around: ReadonlySet<string>;
  metric: string;
  at: Date;
  reads: FunctionReads;
  receivers?: () => Promise<readonly Receiver[]>;
  only?: readonly string[];
  now?: Date;
}): Promise<ForecastOptions> {
  const { actions, functions, defs, unit, around, metric, at, reads } = a;
  const now = a.now ?? new Date();
  const label = (key: string) => defs.find((d) => d.key === key)?.label ?? key;

  let near: Promise<readonly Receiver[]> | null = null;
  // Room already counted to a transfer listed before: two transfers never count the same room.
  const taken = new Map<string, number>();
  /** Where a transfer would send patients: the nearest unit it may send to that still has room. Words when there is none. */
  const receiverOf = async (t: Extract<ActionType, { effect: "transfer" }>): Promise<{ to: Receiver; left: number } | string> => {
    if (!a.receivers) return "Nothing here says where the patients would go: it has no figure.";
    const all = await (near ??= a.receivers());
    if (all.length === 0) return `No unit near ${unit.name} reports “${label(metric)}”, so nothing says where the patients would go: it has no figure here.`;
    const allowed = all.filter((r) => t.bounds.to === null || t.bounds.to.some((id) => r.around.has(id)));
    if (allowed.length === 0) return `This type does not send patients to any of the ${all.length} units nearest to ${unit.name}: it has no figure here.`;
    for (const r of allowed) {
      const left = (r.room ?? 0) - (taken.get(r.id) ?? 0);
      if (left >= 1) return { to: r, left };
    }
    const one = allowed.length === 1;
    if (allowed.every((r) => r.room === null)) {
      return `Room could not be counted at ${one ? "the nearest unit" : `any of the ${allowed.length} nearest units`} it can send to: it has no figure here.`;
    }
    // Room another transfer of the list already counts is not room.
    const left = allowed.some((r) => taken.has(r.id)) ? "room left" : "room";
    return `${one ? `The nearest unit it can send to has no ${left}` : `None of the ${allowed.length} nearest units it can send to has ${left}`} at that instant: it has no figure here.`;
  };

  /** The forecast measure and what follows from it at the instant, through some reads. */
  const figuresWith = async (through: FunctionReads): Promise<{ figure: Figure; follows: CountedFollow[] } | { problem: string }> => {
    try {
      const f = await through.forecast(unit.id, metric);
      const step = f ? stepAt(f, at.getTime()) : null;
      if (!step) return { problem: f ? `The forecast of “${label(metric)}” at ${unit.name} gives no value for that instant.` : `No model is shown for “${label(metric)}” at ${unit.name}.` };
      const follows = await followsOf(functions, unit, metric, at, through, now);
      return { figure: { value: step.likely, low: step.low, high: step.high }, follows: follows.map(counted) };
    } catch (err) {
      if (!(err instanceof ToolError)) throw err;
      return { problem: err.message };
    }
  };

  const base = await figuresWith(reads);
  if ("problem" in base) return { before: null, options: [], together: null, problem: base.problem };

  const aheadMs = Math.max(0, at.getTime() - now.getTime());
  const options: ForecastOption[] = [];
  const changesOf = new Map<string, MeasureChange>();
  for (const t of actions) {
    if (!appliesAt(t, around)) continue;
    const said = {
      key: t.key,
      name: t.name,
      effect: t.effect,
      leadHours: t.leadHours,
      inTime: t.leadHours === null ? null : t.leadHours * 3_600_000 <= aheadMs,
      approver: t.approver.trim(),
      ...(t.uses.length > 0 ? { uses: t.uses } : {}),
      ...(t.stated ? { stated: t.stated } : {}),
    };
    const none = (problem: string, more: Partial<ForecastOption> = {}): ForecastOption => ({
      ...said,
      size: null,
      sizeUnit: null,
      sizedBy: null,
      changes: null,
      to: null,
      after: null,
      follows: [],
      assumed: [],
      ...more,
      problem,
    });
    if (t.effect === "supply") {
      const fn = functions.find((f) => f.key === t.bounds.supply);
      const held = fn?.block === "formula" ? (fn.config.held ?? null) : null;
      if (!fn || !fn.active || !held) {
        options.push(none(`${fn ? `“${fn.label}”, which it adds to, ${fn.active ? "is not held against what a hospital has" : "is switched off"}` : "It names no staff and no stock to add to"}: it has no figure here.`));
        continue;
      }
      const found = await sizeOf(t, functions, unit, at, reads, now, held.kind === "staff" ? "people" : "units");
      if ("problem" in found) {
        options.push(none(found.problem));
        continue;
      }
      // It answers what will be missing, at any hour of the forecast, and not the peak alone: it is in time when it is ready before the forecast ends.
      const f = await reads.forecast(unit.id, metric);
      const end = f ? Date.parse(f.origin) + f.likely.length * (f.step === "day" ? 86_400_000 : 3_600_000) : now.getTime();
      options.push({
        ...said,
        inTime: t.leadHours === null ? null : now.getTime() + t.leadHours * 3_600_000 < end,
        size: found.size,
        sizeUnit: held.kind === "staff" ? "people" : "units",
        sizedBy: found.sizedBy,
        changes: null,
        adds: { supply: fn.key, label: fn.label, kind: held.kind, by: found.size, every: held.kind === "staff" && t.bounds.every },
        to: null,
        after: base.figure,
        follows: base.follows,
        assumed: found.assumed,
        problem: null,
      });
      continue;
    }
    if (!isSized(t)) {
      options.push(none(NOT_COUNTED[t.effect]));
      continue;
    }
    const measure = t.bounds.measure;
    if (measure === null) {
      options.push(none("It does not say which measure of a site its size is counted in, so it is not counted on a forecast. That is said under Ontology, Action types."));
      continue;
    }
    if (partOf(defs, measure, metric) === null) {
      const known = defs.find((d) => d.key === measure);
      options.push(
        none(
          !known
            ? `Its size is counted in a measure ("${measure}") the organisation no longer defines, so it is not counted on a forecast.`
            : !isCountMeasure(known)
              ? `Its size is counted in “${label(measure)}”, which is not a count nor a total: a size cannot be added to it, so it is not counted on a forecast.`
              : `Its size is counted in “${label(measure)}”, which “${label(metric)}” is not counted from: it is not counted on this forecast.`,
        ),
      );
      continue;
    }
    // A transfer goes somewhere: without a unit that has room, no patient is counted as gone.
    const sent = t.effect === "transfer" ? await receiverOf(t) : null;
    if (typeof sent === "string") {
      options.push(none(sent));
      continue;
    }
    const found = await sizeOf(t, functions, sent ? { id: sent.to.id, name: sent.to.name } : unit, at, reads, now);
    if ("problem" in found) {
      options.push(none(found.problem));
      continue;
    }
    let sized = found;
    let to: SentTo | null = null;
    if (sent) {
      const where = `sent to ${sent.to.name}${sent.to.km === null ? "" : ` (${sent.to.km} km)`}, the nearest unit with room at that instant`;
      // No more patients than the room counted there. The size is then that room, whatever gave more.
      sized =
        found.size > sent.left
          ? { size: sent.left, sizedBy: null, assumed: [where, `${plural(sent.left, "patients")}, the room counted there on its ${sent.to.roomOn === "forecast" ? "forecast" : "last reading"}`] }
          : { ...found, assumed: [...found.assumed, where] };
      to = { id: sent.to.id, name: sent.to.name, km: sent.to.km, room: sent.to.room ?? sent.left, roomOn: sent.to.roomOn ?? "measured" };
    }
    // Units are added to the measure; patients who leave or are sent elsewhere are taken from it.
    const change: MeasureChange = { measure, by: t.effect === "capacity" ? sized.size : -sized.size };
    const sizeSaid = { size: sized.size, sizeUnit: SIZE_UNIT[t.effect], sizedBy: sized.sizedBy, changes: { measure, label: label(measure), by: change.by }, to, assumed: sized.assumed };
    const after = await figuresWith(changedReads(reads, defs, unit, [change]));
    if ("problem" in after) {
      options.push(none(after.problem, sizeSaid));
      continue;
    }
    if (to) taken.set(to.id, (taken.get(to.id) ?? 0) + sized.size);
    changesOf.set(t.key, change);
    options.push({ ...said, ...sizeSaid, after: after.figure, follows: after.follows, problem: null });
  }

  // What a rule names is what is listed: the others were counted, and are left out here and of the total.
  const named = a.only && a.only.length > 0 ? new Set(a.only) : null;
  const listed = named ? options.filter((o) => named.has(o.key)) : options;
  // What is ready in time, counted at once. An action with no declared delay cannot be said to be.
  // What adds staff or supplies leaves the measure as it is: it is not part of that total.
  const ready = listed.filter((o) => o.problem === null && o.inTime === true && !o.adds);
  let together: ForecastOptions["together"] = null;
  if (ready.length >= 2) {
    const all = await figuresWith(
      changedReads(
        reads,
        defs,
        unit,
        ready.map((o) => changesOf.get(o.key)!),
      ),
    );
    if (!("problem" in all)) {
      together = { of: ready.map((o) => o.key), after: all.figure, follows: all.follows, assumed: [...new Set(ready.flatMap((o) => o.assumed))] };
    }
  }
  return { before: { ...base.figure, follows: base.follows }, options: listed, together, problem: null };
}
