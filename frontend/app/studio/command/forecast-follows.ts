import type { ForecastFollow } from "../forecast-models-api";
import { formatMetricValue } from "../twin-ui";

// ---------------------------------------------------------------------------
// What follows from a forecast, as the network page words it. No screen here.
//
// A model forecasts one measure. What a person needs before deciding is what
// that means: how many patients beyond the stretchers, how many nurses. No
// model forecasts those. They are computed on the server by formulas the
// project declared (A15), from the forecast and from what the twin reads.
//
// Nothing is computed here: this file words what came back. A figure that
// rests on a forecast is given with its range, what it rests on is said beside
// it, and what was assumed is said in the institution's own words. A formula
// that could not be run has no figure, and says why.
// ---------------------------------------------------------------------------

type Unit = "percent" | "ratio" | "count" | "number" | "hours";
type Measure = { key: string; label: string; unit: Unit };

/** What the page holds of what follows from one forecast at one instant. */
export type FollowsHeld = { key: string; state: "reading" } | { key: string; state: "failed" } | { key: string; state: "read"; rows: ForecastFollow[] };

/**
 * The measure, the instant and the forecast a list of follows was read for:
 * what tells a stale answer from the one on screen. A forecast made again is
 * another one, even for the same instant.
 */
export const followsKey = (metric: string, at: number, issuedAt = ""): string => `${metric}|${at}|${issuedAt}`;

const plain = (n: number): string => n.toLocaleString("en-CA", { maximumFractionDigits: 2 });

/**
 * The figure of one thing that follows: "80 · 55 to 103". The range is the
 * formula at the two ends of the forecast's range; where both ends give the
 * same number, it is said once. Null when the formula could not be run.
 */
export function followFigure(f: Pick<ForecastFollow, "value" | "low" | "high">): string | null {
  if (f.value === null) return null;
  if (f.low === null || f.high === null || (f.low === f.value && f.high === f.value)) return plain(f.value);
  return `${plain(f.value)} · ${plain(f.low)} to ${plain(f.high)}`;
}

/** What was assumed to get the figure, in the institution's words, or that nothing was. */
export function assumedText(f: Pick<ForecastFollow, "assumed">): { assumed: boolean; text: string } {
  return f.assumed.length > 0 ? { assumed: true, text: `Assumed: ${f.assumed.join("; ")}` } : { assumed: false, text: "Nothing assumed" };
}

/**
 * What the figure was computed from, so that a person can check it: each
 * value the formula read, with whether it was forecast, read or counted.
 * Assumed numbers are not repeated here: they have their own line.
 */
export function restsText(f: Pick<ForecastFollow, "restsOn">, measures: readonly Measure[]): string | null {
  const parts = f.restsOn
    .filter((r) => r.is !== "assumed")
    .map((r) => {
      const def = r.measure ? measures.find((m) => m.key === r.measure) : undefined;
      const what = def?.label ?? r.measure ?? r.name;
      const value = def ? formatMetricValue(r.value, def.unit) : plain(r.value);
      return `${what} ${value} ${r.is === "forecast" ? "forecast" : r.is === "measured" ? "as last read" : "counted in the twin"}`;
    });
  if (parts.length === 0) return null;
  return `From ${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0]}.`;
}
