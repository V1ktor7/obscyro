import type { ForecastPast, ShownForecast } from "../forecast-models-api";
import { errorText } from "../lab/imported-models";
import { formatMetricValue } from "../twin-ui";
import { whenText } from "./site-forecast";
import type { BandRule } from "./site-metric";

// ---------------------------------------------------------------------------
// What a model said in the past, held against what was measured since.
// No screen here.
//
// The rule, in one sentence: for each step of the last days at one unit, the
// server keeps the LATEST forecast the model froze AT LEAST the lead before
// that step, and holds its low, likely and high value for that step against
// what the twin measured for it. With a model that runs every 6 h and a lead
// of 24 h, the forecast kept for an hour was made 24 to 29 h before it.
//
// Nothing is counted here. The arrays and the summary come from the server;
// this file places them on a drawing and words them. What was measured and
// what was forecast stay two things: a staircase on one side, a band with the
// likely value inside it on the other. A step with no forecast or no reading
// is a hole in the drawing and is left out of the figures, never filled in.
// ---------------------------------------------------------------------------

type Unit = "percent" | "ratio" | "count" | "number" | "hours";
const UNITS: readonly string[] = ["percent", "ratio", "count", "number", "hours"];
/** The unit a value is written in. One the page does not know is written as a plain number. */
const unitOf = (unit: string | null | undefined): Unit => (unit && UNITS.includes(unit) ? (unit as Unit) : "number");

const DAY_MS = 86_400_000;

// --- how far ahead the forecast was made --------------------------------------------------

/** A lead a person can pick: how long before a step its forecast was made, at least. */
export interface Lead {
  /** What the server is asked for. */
  hours: number;
  /** "24 h", "1 d". */
  label: string;
}

/**
 * The leads a person can pick for a model, from the step and the horizon of
 * its forecast. Only those the horizon reaches past: a forecast that stops at
 * 72 hours says nothing 72 hours ahead of its last step.
 */
export function leadsOf(f: Pick<ShownForecast, "step" | "likely">): Lead[] {
  const horizon = f.likely.length;
  const offered = f.step === "hour" ? [6, 24, 48, 72].map((h) => ({ steps: h, hours: h, label: `${h} h` })) : [1, 3, 7, 14].map((d) => ({ steps: d, hours: d * 24, label: `${d} d` }));
  return offered.filter((l) => l.steps < horizon).map(({ hours, label }) => ({ hours, label }));
}

/** The lead a block opens on: a day ahead when it is offered, the shortest otherwise. */
export function defaultLead(leads: readonly Lead[]): Lead | null {
  return leads.find((l) => l.hours === 24) ?? leads[0] ?? null;
}

/** What the page holds of what a model said in the past, for one lead. */
export type PastHeld = { key: string; state: "reading" } | { key: string; state: "failed" } | { key: string; state: "read"; past: ForecastPast | null };

/**
 * The model, the lead and the forecast on screen an answer was read for: what
 * tells a stale answer from the one to show. A forecast made again is read
 * again: an hour more has been measured since.
 */
export const pastKey = (model: string, leadHours: number, issuedAt = ""): string => `${model}|${leadHours}|${issuedAt}`;

// --- the drawing ------------------------------------------------------------------------------

/**
 * The drawing box, in the units of the SVG's viewBox. The values are drawn
 * between `top` and `bottom`, the day labels under them down to `height`, and
 * the strip of gaps, when there is one, from `stripTop` to `stripBottom`. The
 * gutter on the right holds the scales.
 */
export const PAST = { width: 316, left: 8, right: 34, top: 8, bottom: 92, height: 108, stripTop: 114, stripBottom: 150 };

type Shape = Pick<ForecastPast, "from" | "to" | "measured" | "low" | "likely" | "high" | "gapShare"> & Partial<Pick<ForecastPast, "step">>;

/**
 * The widest share the strip of gaps is drawn to, either way. Past it a bar is
 * cut at the edge: one hour measured near zero would otherwise set the scale
 * for all the others, and leave them too short to see.
 */
export const GAP_CAP = 1;

/**
 * The clock days are named on. A model that forecasts by the day counts its
 * days from midnight UTC, on the server: its days are named on that clock, so
 * that the day written is the day the server means. An hour is named on the
 * clock of the person looking (`timeZone` is for tests).
 */
const zoneOf = (step: ForecastPast["step"] | undefined, timeZone?: string): string | undefined => (step === "day" ? "UTC" : timeZone);

export interface PastChart {
  /** What was measured: a staircase, one flat segment per step, one polyline per stretch of steps with a reading. */
  measured: string[];
  /** The range forecast: one closed outline per stretch of steps that have a forecast, high forward then low back. */
  ranges: string[];
  /** The likely value forecast, one polyline per stretch. */
  likely: string[];
  /** The alert threshold, when the measure has one. */
  thresholdY: number | null;
  /** One tick per local midnight inside the window. */
  days: { x: number; label: string }[];
  /** The lowest and highest value drawn, threshold included. */
  low: number;
  high: number;
  /**
   * The strip under the drawing: one bar per step from a zero line, up when
   * the forecast was too high, down when too low. `most` is the share the
   * strip is as tall as, either way: the widest gap of the window, and
   * `GAP_CAP` at most. `cut` counts the bars wider than that, drawn to the
   * edge and no further. Null when no step has a gap to draw.
   */
  gaps: { bars: { x: number; y: number; width: number; height: number }[]; zeroY: number; most: number; cut: number } | null;
}

const p = (x: number, y: number): string => `${x.toFixed(1)},${y.toFixed(1)}`;
const r2 = (v: number): number => Math.round(v * 100) / 100;
const value = (v: number | null | undefined): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

interface Step {
  measured: number | null;
  /** The three values of the forecast kept for the step. Null unless all three are there. */
  forecast: { low: number; likely: number; high: number } | null;
}

function stepsOf(past: Shape): Step[] {
  return past.measured.map((m, i) => {
    const [low, likely, high] = [value(past.low[i]), value(past.likely[i]), value(past.high[i])];
    return { measured: value(m), forecast: low !== null && likely !== null && high !== null ? { low, likely, high } : null };
  });
}

/** The lowest and highest value a drawing holds, threshold included. Null when no step has a value. */
function extentOf(steps: readonly Step[], rule: BandRule | null): { low: number; high: number } | null {
  const values = steps.flatMap((s) => [...(s.measured !== null ? [s.measured] : []), ...(s.forecast ? [s.forecast.low, s.forecast.likely, s.forecast.high] : [])]);
  if (values.length === 0) return null;
  if (rule) values.push(rule.threshold);
  return { low: Math.min(...values), high: Math.max(...values) };
}

/**
 * The local midnights from `from` to `to`, on the clock of a zone: the
 * viewer's when none is named. A day the clock changes is still one tick.
 */
function midnights(from: number, to: number, timeZone?: string): number[] {
  const clock = new Intl.DateTimeFormat("en-CA", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  // What the clock of the zone reads at an instant, written as if it were UTC.
  const wall = (ms: number): number => {
    const part: Record<string, number> = {};
    for (const { type, value: v } of clock.formatToParts(new Date(ms))) part[type] = Number(v);
    return Date.UTC(part.year!, part.month! - 1, part.day!, part.hour!, part.minute!, part.second!);
  };
  const offset = (ms: number): number => wall(ms) - Math.floor(ms / 1000) * 1000;
  const out: number[] = [];
  let reads = Math.floor(wall(from) / DAY_MS) * DAY_MS;
  for (let i = 0; i < 400; i++, reads += DAY_MS) {
    // The instant at which the clock reads that midnight: twice, for a day the offset changes.
    let at = reads - offset(reads);
    at = reads - offset(at);
    if (at >= to) break;
    if (at >= from) out.push(at);
  }
  return out;
}

/**
 * The drawing of what a model said, held against what was measured. Null when
 * no step of the window has a reading or a forecast: there is nothing to draw.
 */
export function pastChart(past: Shape, rule: BandRule | null, timeZone?: string): PastChart | null {
  const from = Date.parse(past.from);
  const to = Date.parse(past.to);
  const steps = stepsOf(past);
  const n = steps.length;
  const extent = extentOf(steps, rule);
  if (!extent || n === 0 || !(to > from)) return null;
  const { low, high } = extent;
  const span = high > low ? high - low : 1;
  const innerW = PAST.width - PAST.left - PAST.right;
  const innerH = PAST.bottom - PAST.top;
  /** Where a step starts; `n` is where the last one ends. */
  const x = (i: number) => PAST.left + (i / n) * innerW;
  const y = (v: number) => (high === low ? PAST.top + innerH / 2 : PAST.top + (1 - (v - low) / span) * innerH);

  // What was measured: each step is flat over its own hour. A step with no reading breaks the line.
  const measured: string[] = [];
  let run: string[] = [];
  for (let i = 0; i <= n; i++) {
    const v = i < n ? steps[i]!.measured : null;
    if (v === null) {
      if (run.length > 0) measured.push(run.join(" "));
      run = [];
    } else run.push(p(x(i), y(v)), p(x(i + 1), y(v)));
  }

  // What was forecast: a point at the start of each step, the last of a stretch held to its end.
  // A step with no forecast ends the stretch: nothing is drawn across it.
  const ranges: string[] = [];
  const likely: string[] = [];
  let stretch: { i: number; low: number; likely: number; high: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const f = i < n ? steps[i]!.forecast : null;
    if (f) {
      stretch.push({ i, ...f });
      continue;
    }
    if (stretch.length > 0) {
      const last = stretch[stretch.length - 1]!;
      const line = (pick: (s: (typeof stretch)[number]) => number) => [...stretch.map((s) => p(x(s.i), y(pick(s)))), p(x(last.i + 1), y(pick(last)))];
      likely.push(line((s) => s.likely).join(" "));
      ranges.push([...line((s) => s.high), ...line((s) => s.low).reverse()].join(" "));
    }
    stretch = [];
  }

  const zone = zoneOf(past.step, timeZone);
  const label = new Intl.DateTimeFormat("en-CA", { timeZone: zone, weekday: "short", day: "numeric" });
  const days = midnights(from, to, zone).map((at) => {
    const parts = label.formatToParts(new Date(at));
    const part = (type: string) => parts.find((q) => q.type === type)?.value ?? "";
    return { x: r2(PAST.left + ((at - from) / (to - from)) * innerW), label: `${part("weekday")} ${part("day")}` };
  });

  // The gaps, as the server gave them: a share of what was measured, signed. The scale is the same up and down.
  const shares = steps.map((_, i) => value(past.gapShare[i]));
  const drawn = shares.filter((s): s is number => s !== null);
  let gaps: PastChart["gaps"] = null;
  if (drawn.length > 0) {
    // As tall as the widest gap, between a tenth and the cap: a gap wider than the cap is drawn to the edge.
    const most = Math.min(GAP_CAP, Math.max(0.1, ...drawn.map(Math.abs)));
    const half = (PAST.stripBottom - PAST.stripTop) / 2;
    const zeroY = PAST.stripTop + half;
    const bars = shares.flatMap((s, i) => {
      if (s === null) return [];
      const height = r2((Math.min(Math.abs(s), most) / most) * half);
      return [{ x: r2(x(i)), y: r2(s > 0 ? zeroY - height : zeroY), width: r2(x(i + 1) - x(i)), height }];
    });
    gaps = { bars, zeroY, most, cut: drawn.filter((s) => Math.abs(s) > most).length };
  }

  return { measured, ranges, likely, thresholdY: rule ? y(rule.threshold) : null, days, low, high, gaps };
}

// --- the words --------------------------------------------------------------------------------

type Worded = Pick<ForecastPast, "from" | "to" | "step" | "leadSteps">;

const stepWord = (past: Pick<ForecastPast, "step">): "hour" | "day" => (past.step === "hour" ? "hour" : "day");
/** A length in steps, as a button says it: "24 h", "1 d". */
const stepsText = (past: Pick<ForecastPast, "step">, n: number): string => `${n} ${past.step === "hour" ? "h" : "d"}`;
/** The lead that was asked for, as the server answered it. */
const leadText = (past: Pick<ForecastPast, "step" | "leadSteps">): string => stepsText(past, past.leadSteps);
/** "the last 7 days" */
function windowText(past: Pick<ForecastPast, "from" | "to">): string {
  const days = Math.max(1, Math.round((Date.parse(past.to) - Date.parse(past.from)) / DAY_MS));
  return days === 1 ? "the last day" : `the last ${days} days`;
}
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** A share, as a whole percentage: 0.31 is "31%". */
export const shareText = (share: number): string => `${Math.round(Math.abs(share) * 100)}%`;

/**
 * What the drawing shows, in one sentence: read by a screen reader, and
 * written under the drawing. The Studio is drawn on a dark surface, so what
 * was measured, in ink, is the light line.
 */
export function pastText(past: Worded & Shape, format: (v: number) => string, rule: BandRule | null): string {
  const extent = extentOf(stepsOf(past), rule);
  const over = `${capital(windowText(past))}.`;
  if (!extent) return `${over} No reading and no forecast to draw.`;
  const says = `${over} The light line is what was measured; the band is the range forecast ${leadText(past)} before, with the likely value inside it, between ${format(extent.low)} and ${format(extent.high)} on this drawing.`;
  return rule ? `${says} The dashed line is the alert threshold, ${format(rule.threshold)}.` : says;
}

/**
 * What the strip under the drawing shows, and what it leaves out: a bar cut at
 * the edge of the strip, and a step whose gap has no share because nothing was
 * measured above zero.
 */
export function gapsText(past: Pick<ForecastPast, "step" | "gap" | "gapShare">, gaps?: { most: number; cut: number } | null): string {
  const word = stepWord(past);
  const says = `Below: the gap for each ${word}, as a share of what was measured. Up, the forecast was too high; down, too low.`;
  const cut = gaps && gaps.cut > 0 ? ` ${gaps.cut === 1 ? "One bar is" : `${gaps.cut.toLocaleString("en-CA")} bars are`} wider than ${shareText(gaps.most)} and cut at the edge.` : "";
  const unshared = past.gap.filter((g, i) => value(g) !== null && value(past.gapShare[i]) === null).length;
  const none = unshared > 0 ? ` ${unshared === 1 ? `One ${word}` : `${unshared.toLocaleString("en-CA")} ${word}s`} measured at zero ${unshared === 1 ? "has" : "have"} no bar: a gap is no share of nothing.` : "";
  return `${says}${cut}${none}`;
}

/** The scale of the strip, as written at its two ends: "+31%" and "-31%". */
export function gapScale(most: number): { top: string; bottom: string } {
  return { top: `+${shareText(most)}`, bottom: `-${shareText(most)}` };
}

export interface PastFigures {
  /** The figures, each taken from the server's summary. Empty when nothing could be compared. */
  rows: { label: string; value: string }[];
  /** Which way the model was off on average. Null when it was not, to one decimal. */
  bias: string | null;
  /** Said instead of the figures when no step has both a forecast and a reading. */
  nothing: string | null;
}

/**
 * The figures of a comparison, in words. Every number is the server's: the
 * page only writes them. `timeZone` is for tests.
 */
export function pastLines(past: Pick<ForecastPast, "from" | "to" | "step" | "leadSteps" | "unit" | "summary">, timeZone?: string): PastFigures {
  const s = past.summary;
  const word = stepWord(past);
  if (s.n === 0) {
    return { rows: [], bias: null, nothing: `No ${word} of ${windowText(past)} has both a forecast frozen ${leadText(past)} before it and a reading: nothing to compare yet.` };
  }
  const count = (n: number) => `${n.toLocaleString("en-CA")} ${word}${n === 1 ? "" : "s"}`;
  const unit = unitOf(past.unit);
  const rows = [
    // The share is the server's too: the page divides nothing.
    { label: "Measured inside the range", value: `${s.inside.toLocaleString("en-CA")} of ${count(s.n)}${s.insideShare !== null ? ` · ${shareText(s.insideShare)}` : ""}` },
    { label: "Above the range", value: count(s.above) },
    { label: "Below the range", value: count(s.below) },
  ];
  if (s.meanGap !== null) {
    rows.push({ label: "Mean gap", value: `${gapText(s.meanGap, unit)}${s.gapShare !== null ? ` · ${shareText(s.gapShare)} of what was measured` : ""}` });
  }
  if (s.widest) {
    const w = s.widest;
    rows.push({
      label: "Widest gap",
      value: `${gapText(Math.abs(w.gap), unit)}${w.share !== null ? ` (${shareText(w.share)})` : ""}, ${whenText(w.at, past.step, zoneOf(past.step, timeZone))}: ${formatMetricValue(w.likely, unit)} forecast, ${formatMetricValue(w.measured, unit)} measured`,
    });
  }
  // The same rounding as the figure written: a bias that reads as zero is not said to lean either way.
  const leans = s.bias !== null && Number(Math.abs(s.bias).toFixed(gapDecimals(unit))) > 0;
  return { rows, bias: leans ? `On average it forecast ${gapText(Math.abs(s.bias!), unit)} too ${s.bias! > 0 ? "high" : "low"}.` : null, nothing: null };
}

/** How many decimals a gap is written with: two for a ratio, whose values are under one, one for anything else. */
const gapDecimals = (unit: Unit): number => (unit === "ratio" ? 2 : 1);

/**
 * A gap, in the measure's own words: "14.2 points" for an occupancy, which is
 * off by points and not by percent of itself, "0.04" for a ratio. Written with
 * enough decimals for the unit: a gap of a ratio rounded to one would read 0.
 */
function gapText(v: number, unit: Unit): string {
  if (unit !== "ratio") return errorText(v, unit);
  return v.toLocaleString("en-CA", { maximumFractionDigits: gapDecimals(unit) });
}

/**
 * How the comparison was put together: which forecast is kept for a step, how
 * long before it that forecast was made, and what is left out.
 */
export function pastHow(past: Pick<ForecastPast, "step" | "leadSteps" | "everyHours" | "madeBefore" | "holdHours">): string {
  const word = stepWord(past);
  const rule = `For each ${word}, the latest forecast frozen at least ${leadText(past)} before it`;
  // How far back the forecasts kept were made is the server's word, step by step: said from what it kept, not from what a rhythm promises.
  const kept = past.madeBefore.map((m) => value(m)).filter((m): m is number => m !== null);
  let made = `: the model runs every ${past.everyHours} h.`;
  if (kept.length > 0) {
    const [soonest, furthest] = [Math.min(...kept), Math.max(...kept)];
    // A model that runs every 6 h freezes a forecast at most 5 h after the latest one a lead lets through.
    const every = past.step === "hour" ? Math.max(1, Math.round(past.everyHours)) : Math.max(1, Math.ceil(past.everyHours / 24));
    const missed = furthest > past.leadSteps + every - 1 ? " Where a run was missed, the forecast before it is kept." : "";
    made = `: the model runs every ${past.everyHours} h, and the forecasts kept here were made ${furthest > soonest ? `${soonest} to ${stepsText(past, furthest)}` : stepsText(past, soonest)} before.${missed}`;
  }
  // What was measured is read the way the model's score reads it: a reading stays in force for a while.
  const holds = past.holdHours !== null && past.holdHours !== undefined ? ` A reading holds until the next one, for ${past.holdHours} h at most.` : " A reading holds until the next one.";
  return `${rule}${made}${holds} ${word === "hour" ? "An hour" : "A day"} with no forecast, or with no reading in force, is left out, never filled in.`;
}
