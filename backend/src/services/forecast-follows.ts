import { ToolError } from "./analyst-tools.js";
import { readsMeasure, runFunction, type FunctionReads, type FunctionType } from "./function-types.js";

// ---------------------------------------------------------------------------
// What follows from a forecast.
//
// A model forecasts one measure: the occupancy of the stretchers at 15:00.
// What a person needs before deciding is what that means: how many patients
// beyond the stretchers, how many nurses. Those are not forecast by any model.
// They are computed, by formulas the project declared (A15), from the forecast
// and from what the twin reads.
//
// A formula follows a forecast when one of its names reads that measure
// "ahead". This file runs each of them at the site and the instant on screen.
//
// Nothing here is a model of language, and nothing is guessed:
//   a result that rests on a forecast is a forecast, with a range: the formula
//   at the two ends of the range the model gave;
//   what a formula assumed is returned in the institution's own words;
//   a formula that cannot be run says why, and gives no figure.
// ---------------------------------------------------------------------------

/** What one name of a formula stood for when it was run. */
export interface RestsOn {
  name: string;
  /** Read by the twin, forecast by a model, declared as assumed, or counted over the twin's objects. */
  is: "measured" | "forecast" | "assumed" | "read";
  value: number;
  /** The measure read, for a reading or a forecast. */
  measure?: string;
  /** What an assumed number stands for, in the institution's words. */
  says?: string;
}

export interface Follow {
  key: string;
  label: string;
  /** With the likely value of the forecast. Null when the formula could not be run. */
  value: number | null;
  /** With the low and the high end of the forecast's range. */
  low: number | null;
  high: number | null;
  restsOn: RestsOn[];
  /** What was assumed, in the institution's words. Empty: nothing was. */
  assumed: string[];
  formula: string;
  /** Why there is no figure, when there is none. */
  problem: string | null;
}

/** Whether a function type is a formula with a name that reads this measure ahead. Only active ones follow. */
export function followsForecast(t: FunctionType, metric: string): boolean {
  return t.active && t.block === "formula" && t.config.values.some((v) => readsMeasure(v) && v.at === "ahead" && v.measure === metric);
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * Every formula of the project that follows the forecast of `metric`, run at
 * `unit` for the instant `at`, in the order of the list.
 *
 * A screen has a site and an instant to give, and nothing else: a formula that
 * asks for another input is listed with that as its problem.
 */
export async function followsOf(
  types: readonly FunctionType[],
  unit: { id: string; name: string },
  metric: string,
  at: Date,
  reads: FunctionReads,
  now: Date = new Date(),
): Promise<Follow[]> {
  const out: Follow[] = [];
  for (const t of types) {
    if (!followsForecast(t, metric) || t.block !== "formula") continue;
    const base = { key: t.key, label: t.label, formula: t.config.expression };
    const none = (problem: string): Follow => ({ ...base, value: null, low: null, high: null, restsOn: [], assumed: [], problem });
    const given = new Set([t.config.unit && "input" in t.config.unit ? t.config.unit.input : null, t.config.hoursAhead !== null && typeof t.config.hoursAhead === "object" ? t.config.hoursAhead.input : null]);
    const asked = t.inputs.filter((i) => i.required && !given.has(i.name));
    if (asked.length > 0) {
      out.push(none(`It takes ${asked.map((i) => `"${i.name}"`).join(", ")}, which this screen has no value for: here a formula is run at the site and the hour on screen, and nothing else.`));
      continue;
    }
    try {
      const r = await runFunction(t, {}, reads, now, { unit, ahead: at });
      const value = num(r[t.config.as]);
      if (value === null) {
        out.push(none("It returned no number."));
        continue;
      }
      const rests = Array.isArray(r.rests_on) ? (r.rests_on as Record<string, unknown>[]) : [];
      out.push({
        ...base,
        value,
        low: num(r[`${t.config.as}_low`]),
        high: num(r[`${t.config.as}_high`]),
        restsOn: rests.flatMap((x): RestsOn[] => {
          const v = num(x.value);
          if (v === null || typeof x.name !== "string") return [];
          const is = x.is === "measured" || x.is === "forecast" || x.is === "assumed" ? x.is : "read";
          return [{ name: x.name, is, value: v, ...(typeof x.measure === "string" ? { measure: x.measure } : {}), ...(typeof x.says === "string" ? { says: x.says } : {}) }];
        }),
        assumed: Array.isArray(r.assumed) ? r.assumed.filter((s): s is string => typeof s === "string") : [],
        problem: null,
      });
    } catch (err) {
      // A refusal is something the screen says. A failure of ours is not dressed up as one.
      if (!(err instanceof ToolError)) throw err;
      out.push(none(err.message));
    }
  }
  return out;
}
