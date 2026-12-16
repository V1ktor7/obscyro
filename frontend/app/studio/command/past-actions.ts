import type { MeasureUnit, PastAction, PastEstimate, PastUses, Ranged } from "../past-actions-api";
import { formatMetricValue } from "../twin-ui";
import { whenText } from "./site-forecast";

// ---------------------------------------------------------------------------
// Past actions, in words and in lines. No screen here, and no figure made up:
// every number comes from the server's estimate.
// ---------------------------------------------------------------------------

/** "−15.3 pts", "+0.4 pts", "−7.7": a change, with its sign. A share of something moves in points, not in percent. */
export function changeSaid(v: number, unit: MeasureUnit | null): string {
  const size = Math.abs(v).toFixed(unit === "ratio" ? 2 : 1);
  const sign = Number(size) === 0 ? "" : v > 0 ? "+" : "−";
  return `${sign}${size}${unit === "percent" ? " pts" : unit === "hours" ? " h" : ""}`;
}

/** "−17.1 to −12.1 pts". */
export function rangeSaid(r: Pick<Ranged, "low" | "high">, unit: MeasureUnit | null): string {
  const word = unit === "percent" ? " pts" : unit === "hours" ? " h" : "";
  const bare = (v: number) => changeSaid(v, unit).replace(word, "");
  return `${bare(r.low)} to ${bare(r.high)}${word}`;
}

/** "Tue, Nov 3, 14:20 to 22:00". Without an end, the start alone. */
export function spanSaid(a: Pick<PastAction, "startedAt" | "endedAt">, timeZone?: string): string {
  const from = whenText(a.startedAt, "hour", timeZone);
  if (!a.endedAt) return from;
  const to = whenText(a.endedAt, "hour", timeZone);
  const day = (s: string) => s.slice(0, s.lastIndexOf(","));
  return `${from} to ${day(from) === day(to) ? to.slice(to.lastIndexOf(",") + 2) : to}`;
}

/** What the margin says of an effect, in one line. */
export const verdictSaid = (e: Pick<PastEstimate, "beyond">): string => (e.beyond ? "More than similar hospitals moved" : "No clear effect: similar hospitals moved as much");

/**
 * "4 past uses: −12.4 pts", for the chip beside a declared size. With one use
 * it says one. Null when nothing is estimated on a measure.
 */
export function usesSaid(u: Pick<PastUses, "estimated" | "effect" | "unit" | "beyond"> | null | undefined): string | null {
  if (!u || !u.effect) return null;
  return `${u.estimated} past use${u.estimated === 1 ? "" : "s"}: ${u.beyond ? changeSaid(u.effect.value, u.unit) : "no clear effect"}`;
}

/** The whole of it, for whoever asks: the mean, its margin, and the same in patients. */
export function usesDetail(u: PastUses): string {
  if (!u.effect) return "";
  const count = u.count ? ` ${u.count.label}: ${changeSaid(u.count.value, "number")} (${rangeSaid(u.count, "number")}).` : "";
  return `Estimated on ${u.label ?? "the measure"}: ${changeSaid(u.effect.value, u.unit)} on average (${rangeSaid(u.effect, u.unit)}).${count}`;
}

/** The figures of one estimate, line by line. */
export function estimateRows(e: PastEstimate): { label: string; value: string }[] {
  const f = (v: number) => formatMetricValue(v, e.unit ?? "number");
  return [
    ...(e.count ? [{ label: e.count.label, value: `${changeSaid(e.count.value, "number")} (${rangeSaid(e.count, "number")})` }] : []),
    { label: "Measured, on average", value: f(e.measured) },
    { label: "Expected without it", value: f(e.forecast + e.moved) },
  ];
}

// --- the drawing --------------------------------------------------------------------------------

export const EFFECT = { width: 300, height: 92, left: 4, right: 4, top: 14, bottom: 16 };

export interface EffectChart {
  /** One polyline per stretch with a reading. */
  measured: string[];
  /** What was expected without the action, from its start. */
  expected: string[];
  /** Between the two: what the action is taken to have done. */
  between: string[];
  startX: number;
  low: number;
  high: number;
}

const ok = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

/** The day before and the hours after: what was measured, and what was expected without the action. Null with nothing to draw. */
export function effectChart(line: PastEstimate["line"], startedAt: string): EffectChart | null {
  const n = line.measured.length;
  const all = [...line.measured, ...line.expected].filter(ok);
  if (n < 2 || all.length === 0) return null;
  const [low, high] = [Math.min(...all), Math.max(...all)];
  const [x0, x1, y0, y1] = [EFFECT.left, EFFECT.width - EFFECT.right, EFFECT.top, EFFECT.height - EFFECT.bottom];
  const x = (i: number) => x0 + ((x1 - x0) * i) / n;
  const y = (v: number) => (high === low ? (y0 + y1) / 2 : y1 - ((y1 - y0) * (v - low)) / (high - low));
  /** A value holds over its step: a staircase, cut where there is none. */
  const stairs = (values: readonly (number | null)[]): string[] => {
    const out: string[] = [];
    let run: string[] = [];
    const end = () => {
      if (run.length) out.push(run.join(" "));
      run = [];
    };
    values.forEach((v, i) => {
      if (!ok(v)) return end();
      run.push(`${x(i).toFixed(1)},${y(v).toFixed(1)}`, `${x(i + 1).toFixed(1)},${y(v).toFixed(1)}`);
    });
    end();
    return out;
  };
  const between = line.measured.flatMap((m, i) => {
    const e = line.expected[i];
    return ok(m) && ok(e) ? [`${x(i).toFixed(1)},${y(m).toFixed(1)} ${x(i + 1).toFixed(1)},${y(m).toFixed(1)} ${x(i + 1).toFixed(1)},${y(e).toFixed(1)} ${x(i).toFixed(1)},${y(e).toFixed(1)}`] : [];
  });
  const at = (Date.parse(startedAt) - Date.parse(line.from)) / (line.stepSeconds * 1000);
  return { measured: stairs(line.measured), expected: stairs(line.expected), between, startX: x(Math.min(n, Math.max(0, at))), low, high };
}

/** An instant as a `datetime-local` field holds it, on the clock of the person looking. */
export function localField(at: number | string): string {
  const d = new Date(at);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
