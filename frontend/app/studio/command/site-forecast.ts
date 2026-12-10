import type { ShownForecast } from "../forecast-models-api";
import { NOT_IN_THE_TWIN, TWIN_LACKS, errorLines, type ErrorLine } from "../lab/imported-models";
import { ruleInWords } from "../live/units-list";
import { formatMetricValue } from "../twin-ui";
import { bandFor, type BandRule } from "./site-metric";

// ---------------------------------------------------------------------------
// A forecast, as the network page reads it. No screen here.
//
// The server only hands over the forecast of a model the display rule lets
// through (C6): there is nothing here to decide about that. What this file
// decides is what is left of a forecast once time has passed: a forecast made
// six hours ago for three days has sixty-six hours ahead of it, and one whose
// last step is behind us has nothing left to say.
//
// A forecast is not a measurement, and nothing here turns one into the other:
// no value is rounded into a band of colour, and the alert threshold is only
// ever compared with what the model said, in a sentence.
// ---------------------------------------------------------------------------

export const STEP_MS = { hour: 3_600_000, day: 86_400_000 } as const;

type Unit = "percent" | "ratio" | "count" | "number" | "hours";
type Shape = Pick<ShownForecast, "origin" | "step" | "low" | "likely" | "high">;

/** One step of a forecast: when it starts, and the three values the model gave for it. */
export interface ForecastPoint {
  at: number;
  low: number;
  likely: number;
  high: number;
}

/**
 * The steps of a forecast that are not over at `now`: the one running, and
 * those to come. A step with a value missing is left out, never filled in.
 */
export function pointsAhead(f: Shape, now: number): ForecastPoint[] {
  const step = STEP_MS[f.step];
  const origin = Date.parse(f.origin);
  const out: ForecastPoint[] = [];
  for (let h = 0; h < f.likely.length; h++) {
    const at = origin + h * step;
    if (at + step <= now) continue;
    const [low, likely, high] = [f.low[h], f.likely[h], f.high[h]];
    if (typeof low !== "number" || typeof likely !== "number" || typeof high !== "number") continue;
    out.push({ at, low, likely, high });
  }
  return out;
}

/** Where a forecast stops: the end of its last step. */
export const forecastEnd = (f: Pick<Shape, "origin" | "step" | "likely">): number => Date.parse(f.origin) + f.likely.length * STEP_MS[f.step];

export interface Aim {
  /** How far ahead of now, as a button says it: "24 h", "3 d". */
  label: string;
  point: ForecastPoint;
}

/**
 * The instants a person can aim at: a few distances ahead of now, and the last
 * step of the forecast when none of them reaches it.
 *
 * Distances are counted from now, not from when the forecast was made: "in 24
 * hours" is what a person means. Only those the forecast still covers are
 * offered.
 */
export function aimsOf(f: Shape, now: number): Aim[] {
  const step = STEP_MS[f.step];
  const points = pointsAhead(f, now);
  if (points.length === 0) return [];
  const targets = f.step === "hour" ? [6, 24, 48, 72].map((h) => ({ ms: h * 3_600_000, label: `${h} h` })) : [1, 3, 7, 14].map((d) => ({ ms: d * 86_400_000, label: `${d} d` }));
  const aims: Aim[] = [];
  for (const t of targets) {
    const point = points.find((p) => p.at <= now + t.ms && now + t.ms < p.at + step);
    if (point) aims.push({ label: t.label, point });
  }
  const last = points[points.length - 1]!;
  if (!aims.some((a) => a.point === last)) {
    const ahead = Math.max(0, last.at - now);
    const label = f.step === "hour" ? `${Math.max(1, Math.floor(ahead / 3_600_000))} h` : `${Math.max(1, Math.floor(ahead / 86_400_000))} d`;
    // The same distance twice would be two buttons with one name: the end of the forecast keeps it.
    aims.push({ label, point: last });
  }
  const seen = new Set<string>();
  return aims.reverse().filter((a) => (seen.has(a.label) ? false : (seen.add(a.label), true))).reverse();
}

/** The aim a block opens on: a day ahead when the forecast reaches that far, its last step otherwise. */
export function defaultAim(aims: readonly Aim[]): Aim | null {
  return aims.find((a) => a.label === "24 h" || a.label === "1 d") ?? aims[aims.length - 1] ?? null;
}

const DAY: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" };
const HOUR: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hour12: false };

/** "Sun, Nov 29, 13:00": an instant, on the clock of the person looking. `timeZone` is for tests. */
export function whenText(at: number | string, step: "hour" | "day" = "hour", timeZone?: string): string {
  const d = new Date(at);
  const day = d.toLocaleDateString("en-CA", { ...DAY, timeZone });
  return step === "day" ? day : `${day}, ${d.toLocaleTimeString("en-CA", { ...HOUR, timeZone })}`;
}

/** The range of a step, in the measure's own unit: "96% to 141%". */
export function rangeText(p: Pick<ForecastPoint, "low" | "high">, unit: Unit): string {
  return `${formatMetricValue(p.low, unit)} to ${formatMetricValue(p.high, unit)}`;
}

/**
 * What the model said, held beside the alert threshold of the measure.
 *
 * A sentence, never a colour: red on this page means a measure crossed its
 * threshold, and a forecast has crossed nothing.
 */
export function againstRule(p: ForecastPoint, rule: BandRule | null, measure: { unit: Unit }): string | null {
  if (!rule) return null;
  const words = ruleInWords(rule, measure as Parameters<typeof ruleInWords>[1]);
  if (bandFor(p.likely, rule) === "over") return `The likely value is past the alert threshold (${words}).`;
  if (bandFor(p.low, rule) === "over" || bandFor(p.high, rule) === "over") return `The range reaches the alert threshold (${words}); the likely value does not.`;
  return `The whole range stays short of the alert threshold (${words}).`;
}

/** Which model made the forecast, when, and from what was known at which instant. */
export function madeText(f: Pick<ShownForecast, "model" | "issuedAt" | "origin" | "step">, timeZone?: string): string {
  return `Made ${whenText(f.issuedAt, "hour", timeZone)} by ${f.model.label}, from what was known at ${whenText(f.origin, f.step, timeZone)}.`;
}

/**
 * Which model made the forecast, and when: the part of `madeText` that stays
 * on screen. What it was made from, and the version that answered, are behind
 * the fold of the block.
 */
export function madeBy(f: Pick<ShownForecast, "model" | "issuedAt">, timeZone?: string): string {
  return `Made ${whenText(f.issuedAt, "hour", timeZone)} by ${f.model.label}.`;
}

/** What answered, in its own words: the name and the version the model gave. Null when it gave none. */
export function saidText(f: Pick<ShownForecast, "model">): string | null {
  const said = f.model.said;
  if (!said?.name && !said?.version) return null;
  return [said.name, said.version].filter(Boolean).join(" · ");
}

export interface ForecastRecord {
  /** The three errors, side by side: the model and the two rules it is held to. */
  lines: ErrorLine[];
  /** What the three figures are and over what they were counted, as a short label: "Mean error · 1,284 steps, last 14 days". */
  over: string;
  /** How often a measure fell inside the range, as a figure: "80%". Null when the server gave none. */
  inside: string | null;
  /** Over what they were counted, and how often a measure fell inside the range: the sentence, behind the fold. */
  says: string;
}

/** The model's record: its frozen forecasts of the last days, held against what was measured since. */
export function recordOf(f: Pick<ShownForecast, "model" | "record" | "unit">): ForecastRecord {
  const { overall, windowDays } = f.record;
  const steps = overall.n.toLocaleString("en-CA");
  // The share is the server's: the page rounds it, and counts nothing.
  const share = overall.inside === null ? null : `${Math.round(overall.inside * 100)}%`;
  return {
    lines: errorLines(overall, f.unit, f.model.label),
    over: `Mean error · ${steps} step${overall.n === 1 ? "" : "s"}, last ${windowDays} days`,
    inside: share,
    says: `Mean error over the ${steps} steps of its frozen forecasts measured in the last ${windowDays} days.${share === null ? "" : ` ${share} of them fell inside its range.`}`,
  };
}

/** How much of the measure a model was shown, and what with: "14 days", and the names of what came with it. */
function shownOf(f: Pick<ShownForecast, "shown" | "step">): { history: string; companions: string[] } {
  const n = f.shown.historySteps;
  const history = f.step === "hour" ? (n % 24 === 0 ? `${n / 24} day${n === 24 ? "" : "s"}` : `${n} hours`) : `${n} day${n === 1 ? "" : "s"}`;
  return { history, companions: f.shown.companions.map((c) => c.name) };
}

/** What the forecast was made from, and so what it does not see. */
export function blindText(f: Pick<ShownForecast, "shown" | "step">, measureLabel: string): string {
  const { history, companions } = shownOf(f);
  const shown = companions.length ? `The model was shown ${history} of ${measureLabel}, with ${companions.join(", ")}` : `The model was shown ${history} of ${measureLabel} and nothing else`;
  return `${shown}. Nothing that happened after it was made is in it. ${NOT_IN_THE_TWIN}`;
}

/**
 * The same limit in two short lines, for what stays on screen: what the model
 * was shown, and what the twin does not hold. The sentences of `blindText` are
 * behind the fold of the block.
 */
export function blindLines(f: Pick<ShownForecast, "shown" | "step">, measureLabel: string): string[] {
  const { history, companions } = shownOf(f);
  return [`Shown ${history} of ${measureLabel}, ${companions.length ? `with ${companions.join(", ")}` : "nothing else"}.`, TWIN_LACKS];
}

/** A forecast whose last step is behind us: said, rather than shown as if it still looked ahead. */
export function overText(f: Pick<ShownForecast, "model" | "issuedAt" | "origin" | "step" | "likely">, timeZone?: string): string {
  return `The last forecast of ${f.model.label} was made ${whenText(f.issuedAt, "hour", timeZone)} and stopped at ${whenText(forecastEnd(f), f.step, timeZone)}. Nothing ahead of now is forecast.`;
}

/** A forecast as the timeline draws it: what is ahead of now, no further than the window is wide. */
export interface LaneForecast {
  modelLabel: string;
  issuedAt: string;
  stepMs: number;
  points: ForecastPoint[];
  /** How much of the forecast is left out because the window is narrower: its steps, not drawn. */
  beyond: number;
}

/**
 * The part of a forecast the timeline draws beside a window of `windowMs`.
 *
 * The lane shows as much ahead as it shows behind, at most: three days of
 * forecast beside one day of history would leave the measure a sliver.
 */
export function laneForecast(f: ShownForecast, now: number, windowMs: number): LaneForecast | null {
  const stepMs = STEP_MS[f.step];
  const ahead = pointsAhead(f, now);
  const points = ahead.filter((p) => p.at < now + windowMs);
  if (points.length === 0) return null;
  return { modelLabel: f.model.label, issuedAt: f.issuedAt, stepMs, points, beyond: ahead.length - points.length };
}
