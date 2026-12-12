/**
 * What an object type carries, and what rests on it.
 *
 * Two pages used to say half of this each: Ontology › Properties listed the
 * properties of a type, and the measures read from them were edited from the
 * Units page. Whoever looks after a type wants both in one table, with where
 * each value comes from, and in one place what would be touched by changing
 * it: the datasets that fill it, the models that forecast its measures, the
 * rules that watch them, the functions that read them, the action types
 * counted in them.
 *
 * Everything here is read from what the project declares. Nothing is counted
 * that a list does not hold: a list that could not be read is named as unread
 * by the caller, never shown as empty.
 */
import type { TwinAlertRule, TwinMetric, TwinMetricSelector } from "@/lib/platform-api";
import type { PropertyDefinition } from "@/lib/property-schema";
import type { ActionType, FunctionType } from "../analyst-api";
import type { Datasource, Sync } from "../connectivity-api";
import type { Pipeline } from "../pipelines-api";
import type { ForecastModel } from "../forecast-models-api";
import { delayLabel } from "./action-types";
import { lookedAt, ruleTitle } from "./alert-rules";
import { readsMeasure } from "./function-types";

/** Where a row's value comes from: kept on the object, read as is, or worked out. */
export type Origin = "stored" | "measured" | "computed";

type Model = Pick<ForecastModel, "label" | "metric" | "state" | "standing">;

export interface AheadSaid {
  model: string;
  /** "shown", "on trial, not shown", "tried on the past", "verified", "imported". */
  said: string;
  shown: boolean;
}

export interface CarriedRow {
  key: string;
  name: string;
  isMeasure: boolean;
  origin: Origin;
  from: string;
  unit: string | null;
  ahead: AheadSaid[];
}

/** What a selector reads, in words: "property civieres_occupees", "sum of beds", "count of Bed in use". */
export function selectorText(s: TwinMetricSelector): string {
  const of = s.ofType ?? (s.ofRole ? `${s.ofRole} capacity` : null);
  if (s.agg === "count") return `count of ${of ?? "objects"}${s.inUse ? " in use" : ""}`;
  const what = s.property ?? of ?? "objects";
  if (s.agg === "only") return s.property ? `property ${s.property}` : what;
  return `${s.agg} of ${what}${s.property && of ? ` on ${of}` : ""}`;
}

/**
 * A measure is read as is when it is one property taken alone; anything
 * summed, counted, averaged or divided is worked out.
 */
export function originOf(m: Pick<TwinMetric, "numerator" | "denominator">): Origin {
  return !m.denominator && m.numerator.agg === "only" && m.numerator.property ? "measured" : "computed";
}

/** How far a model has come, as the Models page says it. */
export function modelSaid(m: Pick<ForecastModel, "state" | "standing">): string {
  if (m.state === "on_trial") return m.standing?.shown ? "shown" : "on trial, not shown";
  if (m.state === "tried") return "tried on the past";
  return m.state;
}

function aheadOf(metric: string, models: readonly Model[]): AheadSaid[] {
  return models
    .filter((m) => m.metric === metric)
    .map((m) => ({ model: m.label, said: modelSaid(m), shown: m.state === "on_trial" && m.standing?.shown === true }));
}

/**
 * The one table: the properties of the type, then the measures read on it.
 * A measure that was retired is left out; a model is named beside the measure
 * it forecasts, whatever its state, with that state said.
 */
export function carriedBy(
  type: { name: string; propertySchema: readonly PropertyDefinition[] },
  metrics: readonly TwinMetric[],
  models: readonly Model[],
): CarriedRow[] {
  const properties: CarriedRow[] = type.propertySchema.map((p) => ({
    key: `property:${p.key}`,
    name: p.label || p.key,
    isMeasure: false,
    origin: "stored",
    from: `Kept on each object, as ${p.type}`,
    unit: p.unit || null,
    ahead: [],
  }));
  const measures: CarriedRow[] = metrics
    .filter((m) => m.objectType === type.name && m.active)
    .map((m) => ({
      key: `measure:${m.key}`,
      name: m.label,
      isMeasure: true,
      origin: originOf(m),
      from: m.denominator ? `${selectorText(m.numerator)} ÷ ${selectorText(m.denominator)}` : selectorText(m.numerator),
      unit: m.unit,
      ahead: aheadOf(m.key, models),
    }));
  return [...properties, ...measures];
}

/** How often a sync runs, in words: "every hour", "every 15 min", "every 2 days". */
export function everyText(seconds: number): string {
  const said = (n: number, one: string, many: string) => (n === 1 ? `every ${one}` : `every ${n} ${many}`);
  if (seconds % 86_400 === 0) return said(seconds / 86_400, "day", "days");
  if (seconds % 3_600 === 0) return said(seconds / 3_600, "hour", "hours");
  if (seconds % 60 === 0) return `every ${seconds / 60} min`;
  return `every ${seconds} s`;
}

/** What else may rest on a type, read from three more lists of the project. */
export interface TypeRestsMore {
  actions?: readonly ActionType[];
  datasources?: readonly Pick<Datasource, "objectTypeName" | "datasetId" | "datasetName">[];
  syncs?: readonly Pick<Sync, "datasetId" | "name" | "status" | "intervalSeconds">[];
  pipelines?: readonly Pick<Pipeline, "name" | "status" | "nodes">[];
}

export interface TypeRests {
  /** One line per dataset mapped onto the type, with the syncs that refresh that dataset. None: nothing refreshes it. */
  fedBy: { dataset: string; syncs: string[] }[];
  /** One line per pipeline that has an output writing objects of the type, with its state: draft, live or paused. */
  builtBy: { pipeline: string; status: string }[];
  /** One line per action type whose size is counted in a measure of the type. */
  actedOnBy: { key: string; action: string; measure: string; delay: string | null; on: boolean }[];
  /** One line per model that forecasts a measure of the type. */
  forecastBy: { model: string; measure: string; said: string; shown: boolean }[];
  /** One line per alert rule on a measure of the type. */
  watchedBy: string[];
  /** One line per function that reads the type or one of its measures. */
  readBy: string[];
}

function readsType(f: FunctionType, type: string, measures: ReadonlySet<string>): boolean {
  if (f.block === "objects" || f.block === "aggregate") return f.config.type === type;
  if (f.block === "history") return measures.has(f.config.metric);
  if (f.block === "formula") {
    return f.config.values.some((v) => (readsMeasure(v) ? measures.has(v.measure) : "type" in v && v.type === type));
  }
  return false;
}

/** What would be touched by changing the type: who forecasts, watches and reads it. */
export function restsOn(
  type: string,
  metrics: readonly TwinMetric[],
  rules: readonly TwinAlertRule[],
  models: readonly Model[],
  functions: readonly FunctionType[],
  more: TypeRestsMore = {},
): TypeRests {
  const mine = metrics.filter((m) => m.objectType === type && m.active);
  const label = new Map(mine.map((m) => [m.key, m.label]));
  // Only the effects that are counted on a forecast name a measure in their bounds.
  const countedIn = (a: ActionType): string | null => {
    const measure = (a.bounds as { measure?: unknown } | undefined)?.measure;
    return typeof measure === "string" ? measure : null;
  };
  return {
    fedBy: (more.datasources ?? [])
      .filter((d) => d.objectTypeName === type)
      .map((d) => ({
        dataset: d.datasetName,
        syncs: (more.syncs ?? [])
          .filter((s) => s.datasetId === d.datasetId)
          .map((s) => `${s.name} · ${s.status}${s.intervalSeconds ? ` · ${everyText(s.intervalSeconds)}` : ""}`),
      })),
    builtBy: (more.pipelines ?? [])
      .filter((p) => p.nodes.some((n) => n.kind === "object_output" && n.config.objectTypeName === type))
      .map((p) => ({ pipeline: p.name, status: p.status })),
    actedOnBy: (more.actions ?? [])
      .filter((a) => label.has(countedIn(a) ?? ""))
      .map((a) => ({ key: a.key, action: a.name, measure: label.get(countedIn(a)!)!, delay: delayLabel(a), on: a.active })),
    forecastBy: models
      .filter((m) => label.has(m.metric))
      .map((m) => ({
        model: m.label,
        measure: label.get(m.metric)!,
        said: modelSaid(m),
        shown: m.state === "on_trial" && m.standing?.shown === true,
      })),
    watchedBy: rules
      .filter((r) => label.has(r.metric))
      .map((r) => `${ruleTitle(r, label.get(r.metric)!)} · ${lookedAt(r)}${r.unitKind ? ` · ${r.unitKind} only` : ""}`),
    readBy: functions.filter((f) => readsType(f, type, new Set(label.keys()))).map((f) => (f.active ? f.label : `${f.label} (off)`)),
  };
}
