import type { DbClient } from "../lib/db.js";
import { BadRequest } from "../lib/errors.js";
import { ToolError } from "./analyst-tools.js";
import { STEP_MS } from "./forecast-contract.js";
import { shownForecastsOfMetric, type UnitForecast } from "./forecast-trial.js";
import { isAssumed, listFunctionTypes, readsMeasure, runFunction, type ForecastRead, type FunctionReads, type FunctionType } from "./function-types.js";
import { levelsOf, suppliesOf, type SupplyRead } from "./supplies.js";
import { getUnitTree, metricValue, rollupAllUnits, type UnitMetrics } from "./twin.js";

// ---------------------------------------------------------------------------
// An alert rule on a formula.
//
// A rule names what it watches by a key. A measure is one; any formula of the
// project that can be read at a site is another, under a key of its own:
//
//   fn:<formula>      the formula's result;
//   short:<formula>   the people missing on a shift, for one held against the
//                     staff a hospital plans;
//   left:<formula>    the quantity left, for one held against a stock.
//
// A formula that reads a forecast is watched ahead: its result, hour by hour,
// is given the shape of a forecast, and the same evaluator looks for the hour
// it passes the threshold (alert-ahead.ts). One that reads measures only is
// watched as measured: its value now is set beside the measures of each unit.
//
// Nothing new raises an alert, and nothing here applies an action.
// ---------------------------------------------------------------------------

const HOUR_MS = 3_600_000;
/** What a formula gives ahead is worked out again when the model forecasts again, when something it reads is changed by a person, and at least this often. */
const AGAIN_MS = 10 * 60_000;

export type Watch = "fn" | "short" | "left";
const WATCHED = /^(fn|short|left):([a-z][a-z0-9_]{0,63})$/;

/** The formula a rule's key names, or null when it names a measure. */
export function watchedOf(metric: string): { what: Watch; key: string } | null {
  const m = WATCHED.exec(metric);
  return m ? { what: m[1] as Watch, key: m[2]! } : null;
}

type Formula = FunctionType & { block: "formula" };

/** How a formula can be watched: ahead when it reads a forecast, as measured when it reads measures alone. Null: it is not read at a site, or takes something a rule cannot give. */
export function looksOf(t: FunctionType): "ahead" | "measured" | null {
  if (!t.active || t.block !== "formula") return null;
  const given = [t.config.unit && "input" in t.config.unit ? t.config.unit.input : null, t.config.hoursAhead !== null && typeof t.config.hoursAhead === "object" ? t.config.hoursAhead.input : null];
  if (t.inputs.some((i) => i.required && !given.includes(i.name))) return null;
  const measures = t.config.values.filter(readsMeasure);
  if (measures.some((v) => v.at === "ahead")) return "ahead";
  // What counts objects reads the whole twin: too much for a value wanted every few seconds.
  return measures.length > 0 && t.config.values.every((v) => readsMeasure(v) || isAssumed(v)) ? "measured" : null;
}

export interface Watchable {
  /** What a rule is written with. */
  metric: string;
  label: string;
  looks: "ahead" | "measured";
}

/** What the formulas of a project offer a rule. */
export function watchables(types: readonly FunctionType[]): Watchable[] {
  return types.flatMap((t): Watchable[] => {
    const looks = looksOf(t);
    if (!looks || t.block !== "formula") return [];
    const held = looks === "ahead" ? (t.config.held?.kind ?? null) : null;
    return [
      ...(held === "staff" ? [{ metric: `short:${t.key}`, label: `${t.label}: people short`, looks }] : []),
      ...(held === "stock" ? [{ metric: `left:${t.key}`, label: `${t.label}: quantity left`, looks }] : []),
      { metric: `fn:${t.key}`, label: t.label, looks },
    ];
  });
}

/** Refuses a rule on a formula that cannot be watched, or not that way. A rule on a measure is none of this file's business. */
export function checkFormulaRule(rule: { metric: string; asMeasured: boolean; aheadHours: number | null }, types: readonly FunctionType[]): void {
  if (!watchedOf(rule.metric)) return;
  const w = watchables(types).find((x) => x.metric === rule.metric);
  if (!w) throw BadRequest("FORMULA_NOT_WATCHED", "No formula of this project can be watched under that key: it was removed or switched off, it is no longer held against what a hospital has, or it takes something a rule cannot give.");
  if (w.looks === "ahead" && (rule.asMeasured || rule.aheadHours === null)) throw BadRequest("FORMULA_LOOKS_AHEAD", `“${w.label}” rests on a forecast: a rule looks at it ahead, with hours of notice, and not as measured.`);
  if (w.looks === "measured" && (!rule.asMeasured || rule.aheadHours !== null)) throw BadRequest("FORMULA_AS_MEASURED", `“${w.label}” reads no forecast: a rule looks at it as measured, and not ahead.`);
}

/** A formula's values, as a unit's measures are read: from the roll-up the evaluation already made. */
const readsFrom = (metricsByUnit: ReadonlyMap<string, UnitMetrics>, forecast: FunctionReads["forecast"], more: Partial<FunctionReads> = {}): FunctionReads =>
  ({
    ...more,
    forecast,
    measureNow: async (unitId: string, metric: string) => {
      const m = metricsByUnit.get(unitId);
      const value = m ? metricValue(m, metric) : null;
      return value === null ? null : { value, ageSeconds: null };
    },
  }) as FunctionReads;

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A formula at a unit and an hour, with its range; null where it has no value. A failure of ours is not a missing value. */
async function valueAt(t: Formula, unit: { id: string; name: string }, reads: FunctionReads, now: Date, ahead?: Date): Promise<{ low: number; likely: number; high: number } | null> {
  try {
    const r = await runFunction(t, {}, reads, now, { unit, ahead });
    const likely = num(r[t.config.as]);
    return likely === null ? null : { likely, low: num(r[`${t.config.as}_low`]) ?? likely, high: num(r[`${t.config.as}_high`]) ?? likely };
  } catch (err) {
    if (err instanceof ToolError) return null;
    throw err;
  }
}

/** Sets the value each rule's formula has now beside the measures of every unit, so that the evaluation of the measured alerts reads it like any other. */
export async function addFormulaValues(
  rules: readonly { metric: string; asMeasured: boolean }[],
  types: readonly FunctionType[],
  metricsByUnit: ReadonlyMap<string, UnitMetrics>,
  unitNames: ReadonlyMap<string, string>,
  now: Date = new Date(),
): Promise<void> {
  const keys = new Set(rules.flatMap((r) => (r.asMeasured && watchedOf(r.metric)?.what === "fn" ? [r.metric] : [])));
  if (keys.size === 0) return;
  const reads = readsFrom(metricsByUnit, async () => null);
  for (const metric of keys) {
    const t = types.find((x) => `fn:${x.key}` === metric);
    if (!t || t.block !== "formula" || looksOf(t) !== "measured") continue;
    for (const [id, m] of metricsByUnit) {
      const v = await valueAt(t, { id, name: unitNames.get(id) ?? "this unit" }, reads, now);
      if (v) m.values[metric] = v.likely;
    }
  }
}

/** What a supply gives hour by hour: the people short on the shift of the hour, or what is left at its end. */
export function hoursOf(s: SupplyRead, from: number, n: number): Pick<UnitForecast, "low" | "likely" | "high"> {
  const at = Array.from({ length: n }, (_, i) => from + i * HOUR_MS);
  const figures = at.map((t) => {
    if (s.kind === "staff") {
      const shift = s.shifts.find((x) => Date.parse(x.from) <= t && t < Date.parse(x.to));
      return shift?.short ? { likely: shift.short.value, low: shift.short.low, high: shift.short.high } : null;
    }
    const p = s.stock?.points.find((x) => Date.parse(x.at) === t + HOUR_MS);
    return p ? { likely: p.left, low: p.low, high: p.high } : null;
  });
  return { low: figures.map((f) => f?.low ?? null), likely: figures.map((f) => f?.likely ?? null), high: figures.map((f) => f?.high ?? null) };
}

const kept = new Map<string, { sign: string; list: UnitForecast[] }>();

/**
 * A formula over the hours ahead, at every unit a shown model forecasts for
 * it: in the shape of a forecast, so that the evaluator reads it as one. The
 * model named is the one whose forecast it rests on.
 */
export async function formulaForecasts(
  db: DbClient,
  projectId: string,
  metric: string,
  types: readonly FunctionType[],
  metricsByUnit: ReadonlyMap<string, UnitMetrics>,
  unitNames: ReadonlyMap<string, string>,
  now: Date,
  forecastsOf: (metric: string) => Promise<UnitForecast[]> = (m) => shownForecastsOfMetric(db, { id: projectId }, m, now),
): Promise<UnitForecast[]> {
  const w = watchedOf(metric);
  const t = w ? types.find((x) => x.key === w.key) : undefined;
  if (!w || !t || t.block !== "formula" || looksOf(t) !== "ahead" || !watchables([t]).some((x) => x.metric === metric)) return [];
  const follows = [...new Set(t.config.values.flatMap((v) => (readsMeasure(v) && v.at === "ahead" ? [v.measure] : [])))];
  const byMeasure = new Map<string, Map<string, UnitForecast>>();
  for (const m of follows) byMeasure.set(m, new Map((await forecastsOf(m)).map((f) => [f.unit, f])));
  const main = [...(byMeasure.get(follows[0]!)?.values() ?? [])].filter((f) => unitNames.has(f.unit));
  if (main.length === 0) return [];
  const levels = w.what === "fn" ? null : await levelsOf(db, projectId, t.key);

  const id = `${projectId}|${metric}`;
  const sign = JSON.stringify([t.config, main.length, main.map((f) => f.issuedAt).sort().at(-1), levels ? [...levels.values()].map((l) => l.recorded_at.getTime()).sort().at(-1) : null, Math.floor(now.getTime() / AGAIN_MS)]);
  const before = kept.get(id);
  if (before?.sign === sign) return before.list;

  const { rows } = await db.query<{ organization_id: string }>(`SELECT organization_id FROM app.project WHERE id = $1`, [projectId]);
  const project = { id: projectId, organizationId: rows[0]?.organization_id ?? "" };
  // Objects a formula counts are read once for every unit; measures come from the roll-up already made.
  const reads = readsFrom(
    metricsByUnit,
    async (unitId, m): Promise<ForecastRead | null> => {
      const f = byMeasure.get(m)?.get(unitId);
      return f ? { model: f.model.label, step: f.step, origin: f.origin, issuedAt: f.issuedAt, low: f.low, likely: f.likely, high: f.high } : null;
    },
    // Loaded here and not at the top: that file knows every tool of the analyst, which read the alerts this one feeds.
    (await import("./function-reads.js")).functionReads(db, project),
  );
  const list: UnitForecast[] = [];
  for (const f of main) {
    const unit = { id: f.unit, name: unitNames.get(f.unit)! };
    const said = { unit: f.unit, model: f.model, issuedAt: f.issuedAt };
    if (w.what === "fn") {
      const step = STEP_MS[f.step];
      const values = [];
      for (let h = 0; h < f.likely.length; h += 1) {
        const at = Date.parse(f.origin) + h * step;
        // An hour that is over is not looked at: it is left without a value rather than worked out for nothing.
        values.push(at + step <= now.getTime() ? null : await valueAt(t, unit, reads, now, new Date(at)));
      }
      list.push({ ...said, step: f.step, origin: f.origin, low: values.map((v) => v?.low ?? null), likely: values.map((v) => v?.likely ?? null), high: values.map((v) => v?.high ?? null) });
    } else {
      const level = levels!.get(f.unit);
      // Nobody said what there is: nothing is short, and nothing is enough.
      if (!level && !t.config.held?.measure) continue;
      const [s] = await suppliesOf({ db, project, types: [t], unit, metric: follows[0]!, reads, levels: new Map(level ? [[t.key, level]] : []), zone: "UTC", now });
      if (!s || s.problem || !s.has) continue;
      const from = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS;
      const n = Math.max(0, Math.round((Date.parse(s.until ?? now.toISOString()) - from) / HOUR_MS));
      list.push({ ...said, step: "hour", origin: new Date(from).toISOString(), ...hoursOf(s, from, n), ...(s.has.basis === "example" ? { note: "example figure, not real" } : {}) });
    }
    // A hundred units of seventy hours: the server answers others between two units.
    await new Promise((next) => setImmediate(next));
  }
  kept.set(id, { sign, list });
  return list;
}

export interface FormulaByUnit {
  /** What it gives hour by hour, for one that rests on a forecast. */
  forecasts: UnitForecast[];
  /** What it gives now, for one that reads measures alone. */
  values: { unit: string; value: number }[];
  /** The numbers it takes for granted, in the words of who declared them: a figure that rests on one says so. */
  assumes: string[];
}

/** A formula at every unit at once, as a screen shows it: the same count an alert rule on it looks at. Nothing for a key no formula answers to. */
export async function formulaAtUnits(
  db: DbClient,
  projectId: string,
  metric: string,
  types: readonly FunctionType[],
  metricsByUnit: ReadonlyMap<string, UnitMetrics>,
  unitNames: ReadonlyMap<string, string>,
  now: Date,
  forecastsOf?: (metric: string) => Promise<UnitForecast[]>,
): Promise<FormulaByUnit> {
  const t = types.find((x) => x.key === watchedOf(metric)?.key);
  if (!t || t.block !== "formula" || !watchables([t]).some((x) => x.metric === metric)) return { forecasts: [], values: [], assumes: [] };
  const assumes = t.config.values.filter(isAssumed).map((v) => v.says);
  if (looksOf(t) === "ahead") return { forecasts: await formulaForecasts(db, projectId, metric, types, metricsByUnit, unitNames, now, forecastsOf), values: [], assumes };
  await addFormulaValues([{ metric, asMeasured: true }], types, metricsByUnit, unitNames, now);
  return { forecasts: [], values: [...metricsByUnit].flatMap(([unit, m]) => (typeof m.values[metric] === "number" ? [{ unit, value: m.values[metric]! }] : [])), assumes };
}

const underWay = new Map<string, Promise<FormulaByUnit>>();

/** The same, read from the twin. Two screens that ask for it together wait for one count. */
export function formulaByUnit(db: DbClient, projectId: string, metric: string): Promise<FormulaByUnit> {
  const id = `${projectId}|${metric}`;
  const already = underWay.get(id);
  if (already) return already;
  const count = (async () => {
    const { types } = await listFunctionTypes(db, projectId);
    const [metricsByUnit, { nodes }] = [await rollupAllUnits(db, projectId), await getUnitTree(db, projectId)];
    return formulaAtUnits(db, projectId, metric, types, metricsByUnit, new Map(nodes.map((n) => [n.id, n.name])), new Date());
  })().finally(() => underWay.delete(id));
  underWay.set(id, count);
  return count;
}

/** The function types a set of rules needs: none is read when no rule names a formula. */
export const typesFor = async (db: DbClient, projectId: string, rules: readonly { metric: string }[]): Promise<FunctionType[]> => (rules.some((r) => watchedOf(r.metric)) ? (await listFunctionTypes(db, projectId)).types : []);
