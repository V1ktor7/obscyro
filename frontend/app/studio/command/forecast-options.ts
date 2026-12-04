import type { CountedFigure, CountedFollow, ForecastOption, ForecastOptions } from "../forecast-models-api";
import { formatMetricValue } from "../twin-ui";

// ---------------------------------------------------------------------------
// What a declared action would change on a forecast, as the network page words
// it. No screen here.
//
// A project declares what its establishment can do (action types, A14). The
// server counts each of them on the forecast of a measure at a site, for the
// instant of its peak (A16): the size of the action is added to, or taken
// from, the measure of the site it names, and every formula that follows the
// forecast is run again on the changed values.
//
// Nothing is computed here: this file words what came back. A figure is given
// with the two ends of the forecast's range, beside the same figure as the
// model gave it. Where a size comes from is said under it: a function of the
// project, or the most the type declares, which is an assumption. An action
// that could not be counted has no figure, and says why.
//
// What this never says: which option is better. They come in the order of the
// delay, and the count of all of them together is not a recommendation.
// ---------------------------------------------------------------------------

type Unit = "percent" | "ratio" | "count" | "number" | "hours";

/** What the page holds of the options counted on one forecast at one instant. */
export type OptionsHeld = { key: string; state: "reading" } | { key: string; state: "failed" } | { key: string; state: "read"; options: ForecastOptions };

/**
 * The measure, the instant and the forecast a count was read for: what tells a
 * stale answer from the one on screen. A forecast made again is another one,
 * even for the same instant.
 */
export const optionsKey = (metric: string, at: number, issuedAt: string): string => `${metric}|${at}|${issuedAt}`;

const plain = (n: number): string => n.toLocaleString("en-CA", { maximumFractionDigits: 2 });

/** One figure of a count: the forecast measure itself, or a formula that follows it. */
export interface CountedLine {
  key: string;
  label: string;
  /** "210% · 171% to 248%", "67 · 43 to 91". Null when it could not be computed. */
  figure: string | null;
  /** True when the action leaves this figure as the model's forecast gave it. */
  unchanged: boolean;
  /** Why there is no figure, when there is none. */
  problem: string | null;
}

const same = (a: { value: number | null; low: number | null; high: number | null } | undefined, b: { value: number | null; low: number | null; high: number | null }): boolean =>
  !!a && a.value === b.value && a.low === b.low && a.high === b.high;

/** A value with its range, said once when both ends give the same number. */
function ranged(value: number, low: number | null, high: number | null, say: (n: number) => string): string {
  if (low === null || high === null || (say(low) === say(value) && say(high) === say(value))) return say(value);
  return `${say(value)} · ${say(low)} to ${say(high)}`;
}

/**
 * The lines of one count: the forecast measure first, then each formula that
 * follows it, in the order of the project's list. `before` is the same count
 * without any action: a line that does not move from it is marked unchanged.
 */
export function countedLines(
  measure: { key: string; label: string; unit: Unit },
  figure: CountedFigure,
  follows: readonly CountedFollow[],
  before?: ForecastOptions["before"],
): CountedLine[] {
  const lines: CountedLine[] = [
    {
      key: measure.key,
      label: measure.label,
      figure: ranged(figure.value, figure.low, figure.high, (n) => formatMetricValue(n, measure.unit)),
      unchanged: !!before && same(before, figure),
      problem: null,
    },
  ];
  for (const f of follows) {
    const was = before?.follows.find((b) => b.key === f.key);
    lines.push({
      key: f.key,
      label: f.label,
      figure: f.value === null ? null : ranged(f.value, f.low, f.high, plain),
      unchanged: f.value !== null && same(was, f),
      problem: f.value === null ? (f.problem ?? "It returned no number.") : null,
    });
  }
  return lines;
}

/** "10 units added to “Functional stretchers”", "1 patient taken from “Patients on stretchers”". Null for an option that changes nothing. */
export function changeText(o: Pick<ForecastOption, "changes" | "sizeUnit">): string | null {
  if (!o.changes || o.changes.by === 0) return null;
  const n = Math.abs(o.changes.by);
  const unit = o.sizeUnit ?? "units";
  const word = n === 1 ? unit.replace(/s$/, "") : unit;
  return `${plain(n)} ${word} ${o.changes.by > 0 ? "added to" : "taken from"} “${o.changes.label}”`;
}

/**
 * Where the size of an option comes from, and what its figures assume: the tag
 * under them. A size read from a function of the project is named by it; a
 * size that is only the most the type declares is an assumption, and says so.
 */
export function optionTag(o: Pick<ForecastOption, "sizedBy" | "assumed">): { assumed: boolean; text: string } {
  const by = o.sizedBy ? `Sized by “${o.sizedBy.label}”` : null;
  if (o.assumed.length === 0) return { assumed: false, text: by ? `${by} · nothing assumed` : "Nothing assumed" };
  return { assumed: true, text: by ? `${by} · assumed: ${o.assumed.join("; ")}` : `Assumed: ${o.assumed.join("; ")}` };
}

/** What the count of several options at once is called: "Both together", "All 3 together". */
export function togetherTitle(names: readonly string[]): string {
  return names.length === 2 ? "Both together" : `All ${names.length} together`;
}

/** Names in a sentence: "A", "A and B", "A, B and C". */
export function namesText(names: readonly string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : (names[0] ?? "");
}
