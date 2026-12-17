import type { TwinAlertOp, TwinMetric, WatchedFormula } from "@/lib/platform-api";

import type { UnitFigures } from "../forecast-models-api";
import { formatMetricValue } from "../twin-ui";
import { pointAt } from "./map-moment";
import { ruleForMetric, type BandRule } from "./site-metric";

// ---------------------------------------------------------------------------
// The figures a person can put on the cards of sites and on the one under the
// pointer: the measures of the twin, and the formulas of the project. A formula
// is computed, on a forecast or on readings: it is never called either.
// ---------------------------------------------------------------------------

export interface Figure {
  key: string;
  label: string;
  unit: TwinMetric["unit"];
  /** Computed by a formula of the project, and how. Absent for a measure. */
  formula?: "ahead" | "measured";
}

export const formulaFigures = (formulas: readonly WatchedFormula[]): Figure[] => formulas.map((f) => ({ key: f.metric, label: f.label, unit: "number", formula: f.looks }));

/** A formula gives nurses or gowns, and has no unit to say: a whole number stays whole. */
export const figureText = (v: number, f: Pick<Figure, "unit" | "formula">): string => (f.formula ? v.toLocaleString("en-CA", { maximumFractionDigits: 1 }) : formatMetricValue(v, f.unit));

const isShort = (key: string) => key.startsWith("short:");
const isLeft = (key: string) => key.startsWith("left:");

/** The rule a figure is held against: the project's own, and, for people short or a stock, none to spare. */
export function ruleOf(rules: { metric: string; op: TwinAlertOp; threshold: number }[], key: string): BandRule | null {
  return ruleForMetric(rules, key) ?? (isShort(key) ? { op: ">", threshold: 0 } : isLeft(key) ? { op: "<=", threshold: 0 } : null);
}

/** "Over", "Under", and for what is missing at zero, the plain word. */
export function pastWord(key: string, rule: BandRule | null): string {
  if (rule?.threshold === 0 && isShort(key)) return "Short";
  if (rule?.threshold === 0 && isLeft(key)) return "Out";
  return !rule || rule.op.startsWith(">") ? "Over" : "Under";
}

/**
 * What a formula gives at each site now: on readings, its value; on a forecast,
 * the hour under way. A site is read through its unit when it counts only one.
 */
export function computedNow(sites: readonly { id: string; contributingUnits: readonly { id: string }[] }[], read: UnitFigures | undefined, now: number): Map<string, number> {
  const out = new Map<string, number>();
  if (!read) return out;
  const byUnit = new Map(read.values.map((v) => [v.unit, v.value]));
  for (const f of read.forecasts) {
    const p = pointAt(f, now, now);
    if (p) byUnit.set(f.unit, p.likely);
  }
  for (const s of sites) {
    const v = s.contributingUnits.length === 1 ? byUnit.get(s.contributingUnits[0]!.id) : undefined;
    if (v !== undefined) out.set(s.id, v);
  }
  return out;
}

/** Why a figure is at no site, in words a person can act on. */
export function nowhereText(f: Figure): string {
  if (isShort(f.key) || isLeft(f.key)) return "Nobody has said yet what each hospital has. It is entered on the panel of a hospital, under Staff and supplies.";
  if (f.formula === "ahead") return "No model shown forecasts what this formula reads.";
  return `No site has a value for ${f.label}.`;
}
