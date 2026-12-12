import type { ForecastPast, NetworkReplay, ShownForecast } from "../forecast-models-api";
import { errorText } from "../lab/imported-models";
import { formatMetricValue } from "../twin-ui";
import type { LanePastSteps } from "./series-lane";
import { STEP_MS, whenText } from "./site-forecast";
import { wouldFire, type BandRule } from "./site-metric";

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

/**
 * The lead a model is looked back at with: the one a person picked while it is
 * still offered, the one a block opens on otherwise. The inspector and the
 * timeline both read it here, so that they never show two different leads.
 */
export function leadPicked(leads: readonly Lead[], picked: number | null | undefined): Lead | null {
  return leads.find((l) => l.hours === picked) ?? defaultLead(leads);
}

// --- the same comparison, behind the series on the timeline --------------------------------

/** The widest window the server compares over, in days: the widest the timeline offers. */
export const PAST_DAYS_MOST = 30;

/** What the timeline asks the server for: one unit, one model, one lead, one window. */
export interface LaneAsk {
  /** What the answer is shown under: the project, the unit, the model, the lead, the forecast on screen and the window. */
  key: string;
  /**
   * The step of the model's clock the answer is read in. The server's window
   * ends at the start of the running step, so what was read in one step is
   * read again in the next: the band keeps up with the measure.
   */
  through: number;
  unitId: string;
  model: string;
  leadHours: number;
  days: number;
}

/**
 * What the timeline reads to draw a model's past forecasts behind the series,
 * or null when it reads nothing: the timeline is folded, no unit's series is
 * drawn, no model is shown for the measure, or its horizon is too short for
 * any lead.
 *
 * The lead is the one picked in the inspector for that model. The window is
 * the timeline's own, in whole days: the server counts by the day.
 */
export function laneAsk(input: {
  env: string | null | undefined;
  /** The timeline is unfolded. */
  open: boolean;
  /** The unit whose series the lane draws. Null when no site that counts one unit is selected, or when the measure is not kept over time. */
  unitId: string | null;
  /** The forecast of a shown model for the measure the lane draws. Null when there is none. */
  forecast: Pick<ShownForecast, "model" | "origin" | "step" | "likely"> | null;
  /** The lead picked for each model, in hours, by the model's key. */
  leadsPicked: Readonly<Record<string, number>>;
  windowHours: number;
  /** The instant the page draws at, in milliseconds. */
  now: number;
}): LaneAsk | null {
  const { env, unitId, forecast } = input;
  if (!env || !input.open || !unitId || !forecast) return null;
  const lead = leadPicked(leadsOf(forecast), input.leadsPicked[forecast.model.key]);
  if (!lead) return null;
  const days = Math.min(PAST_DAYS_MOST, Math.max(1, Math.ceil(input.windowHours / 24)));
  // A forecast made again has another origin: it is read again, once.
  const key = `${env}|${unitId}|${pastKey(forecast.model.key, lead.hours, forecast.origin)}|${days}`;
  return { key, through: Math.floor(input.now / STEP_MS[forecast.step]), unitId, model: forecast.model.key, leadHours: lead.hours, days };
}

/**
 * What reads an ask from the server: the unit, the model, the lead and the
 * window asked for, in the project of the page, and of what comes back the
 * comparison alone.
 */
export function laneReader(
  env: string,
  fetchPast: (env: string, unitId: string, model: string, leadHours: number, days: number) => Promise<{ past: ForecastPast | null }>,
): (ask: LaneAsk) => Promise<ForecastPast | null> {
  return (ask) => fetchPast(env, ask.unitId, ask.model, ask.leadHours, ask.days).then((r) => r.past);
}

/** What the timeline shows of a comparison, as far as the page has read it. */
export type LanePast = { state: "reading" } | { state: "failed" } | { state: "read"; past: ForecastPast };

/**
 * What the timeline shows of the answer the page holds: only one read for what
 * is asked now. An answer for another unit, model, lead or window is not
 * shown under this one: until its own comes, the lane says it is reading.
 * Null when nothing is asked, and when the display rule no longer lets the
 * model through: nothing is drawn, and nothing is said.
 */
export function lanePast(held: PastHeld | null, key: string | null): LanePast | null {
  if (key === null) return null;
  if (!held || held.key !== key) return { state: "reading" };
  if (held.state !== "read") return { state: held.state };
  return held.past ? { state: "read", past: held.past } : null;
}

/** The steps of a comparison, as the lane of the timeline places them: nothing is changed, a hole stays a hole. */
export function laneSteps(past: Pick<ForecastPast, "from" | "step" | "low" | "likely" | "high">): LanePastSteps {
  return { from: Date.parse(past.from), stepMs: STEP_MS[past.step], low: past.low, likely: past.likely, high: past.high };
}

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
/** A count of steps, in the model's own: "140 hours", "1 day". */
const stepsCount = (past: Pick<ForecastPast, "step">, n: number): string => `${n.toLocaleString("en-CA")} ${stepWord(past)}${n === 1 ? "" : "s"}`;

/** The window a comparison covers, as a label beside its title: "the last 7 days". */
export const pastOver = (past: Pick<ForecastPast, "from" | "to">): string => windowText(past);

/**
 * The key of the drawing, as short labels: what the line in ink is, what the
 * band and the line inside it are, and what the bars of the strip are. What
 * stays under the drawing; the sentences are behind the fold.
 */
export const PAST_KEY = { measured: "measured", range: "range forecast", likely: "likely", gap: "gap" } as const;

/** Said in place of the figures when no step has both a forecast and a reading. The whole sentence is behind the fold. */
export const NOTHING_YET = "Nothing to compare yet.";

/**
 * What the drawing shows, in one sentence: read by a screen reader, and
 * written behind the fold of the block. The Studio is drawn on a dark
 * surface, so what was measured, in ink, is the light line.
 */
export function pastText(past: Worded & Shape, format: (v: number) => string, rule: BandRule | null): string {
  const extent = extentOf(stepsOf(past), rule);
  const over = `${capital(windowText(past))}.`;
  if (!extent) return `${over} No reading and no forecast to draw.`;
  const says = `${over} The light line is what was measured; the band is the range forecast ${leadText(past)} before, with the likely value inside it, between ${format(extent.low)} and ${format(extent.high)} on this drawing.`;
  return rule ? `${says} The dashed line is the alert threshold, ${format(rule.threshold)}.` : says;
}

/** How the strip under the drawing is read: what a bar is, and which way is up. Behind the fold of the block. */
export function gapsHow(past: Pick<ForecastPast, "step">): string {
  return `Below: the gap for each ${stepWord(past)}, as a share of what was measured. Up, the forecast was too high; down, too low.`;
}

/**
 * What the strip does not draw as it is, each said only when it applies: a bar
 * cut at the edge of the strip, and a step whose gap has no share because
 * nothing was measured above zero. Limits of the drawing: they stay on screen.
 */
export function gapLimits(past: Pick<ForecastPast, "step" | "gap" | "gapShare">, gaps?: { most: number; cut: number } | null): string[] {
  const word = stepWord(past);
  const limits: string[] = [];
  if (gaps && gaps.cut > 0) limits.push(`${gaps.cut === 1 ? "One bar is" : `${gaps.cut.toLocaleString("en-CA")} bars are`} wider than ${shareText(gaps.most)} and cut at the edge.`);
  const unshared = past.gap.filter((g, i) => value(g) !== null && value(past.gapShare[i]) === null).length;
  if (unshared > 0) limits.push(`${unshared === 1 ? `One ${word}` : `${unshared.toLocaleString("en-CA")} ${word}s`} measured at zero ${unshared === 1 ? "has" : "have"} no bar: a gap is no share of nothing.`);
  return limits;
}

/** The strip in whole sentences, how it is read then what it leaves out: the label of the drawing carries them. */
export function gapsText(past: Pick<ForecastPast, "step" | "gap" | "gapShare">, gaps?: { most: number; cut: number } | null): string {
  return [gapsHow(past), ...gapLimits(past, gaps)].join(" ");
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
  const count = (n: number) => stepsCount(past, n);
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

// --- the words of the timeline ----------------------------------------------------------------

/**
 * Whose forecast is drawn behind the measure on the timeline, how far ahead it
 * was made, and that it is not a measurement: the title of the band, or of the
 * line inside it.
 */
export function laneTitle(past: Pick<ForecastPast, "model" | "step" | "leadSteps">, part: "range" | "likely"): string {
  return `Forecast of ${past.model.label}, made at least ${leadText(past)} before each ${stepWord(past)}: its ${part === "range" ? "range" : "likely value"}. Not a measurement.`;
}

/**
 * What the band behind the series is, in one sentence: said behind the fold
 * under the timeline, beside the sentence that says what stands past the mark
 * of now.
 */
export function laneHow(past: Pick<ForecastPast, "model" | "step" | "leadSteps">): string {
  return `Behind the series, lighter: what ${past.model.label} had forecast at least ${leadText(past)} before each ${stepWord(past)}, its likely value inside its range. A forecast, not a measurement.`;
}

/** What the label of the timeline adds once the comparison is drawn, after it has named the series. */
export function laneAria(past: Pick<ForecastPast, "model" | "step" | "leadSteps">): string {
  return `with what ${past.model.label} had forecast ${leadText(past)} before drawn behind it`;
}

export interface LaneFigures {
  /** Whose forecast is held against the measure, and how far ahead it was made. */
  made: string;
  /** The server's figures, each written as it came; or the few words said when there is nothing to compare. */
  figures: string[];
}

/**
 * The comparison in one line, under the lane of the timeline. Every number is
 * the server's summary: the page writes them and counts nothing. The line
 * names the model: what stands behind the measure is its word, not a reading.
 * The window is the timeline's own, which the server compares over whole.
 */
export function laneFigures(past: Pick<ForecastPast, "model" | "step" | "leadSteps" | "unit" | "summary">): LaneFigures {
  const s = past.summary;
  const made = `Forecast of ${past.model.label} made ${leadText(past)} before`;
  if (s.n === 0) return { made, figures: ["nothing to compare yet"] };
  const unit = unitOf(past.unit);
  const figures = [`${s.inside.toLocaleString("en-CA")} of ${stepsCount(past, s.n)} inside its range${s.insideShare !== null ? ` (${shareText(s.insideShare)})` : ""}`];
  if (s.meanGap !== null) figures.push(`mean gap ${gapText(s.meanGap, unit)}${s.gapShare !== null ? ` (${shareText(s.gapShare)})` : ""}`);
  return { made, figures };
}

/**
 * Said when a forecast kept here is older than the model's rhythm allows: a
 * run was missed, and the forecast before it stands in. The lead on the button
 * then says less than how old those forecasts are, so it stays on screen. Null
 * when no run was missed.
 */
export function pastMissed(past: Pick<ForecastPast, "step" | "leadSteps" | "everyHours" | "madeBefore">): string | null {
  const kept = past.madeBefore.map((m) => value(m)).filter((m): m is number => m !== null);
  if (kept.length === 0) return null;
  // A model that runs every 6 h freezes a forecast at most 5 h after the latest one a lead lets through.
  const every = past.step === "hour" ? Math.max(1, Math.round(past.everyHours)) : Math.max(1, Math.ceil(past.everyHours / 24));
  return Math.max(...kept) > past.leadSteps + every - 1 ? "Where a run was missed, the forecast before it is kept." : null;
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
    const missed = pastMissed(past);
    made = `: the model runs every ${past.everyHours} h, and the forecasts kept here were made ${furthest > soonest ? `${soonest} to ${stepsText(past, furthest)}` : stepsText(past, soonest)} before.${missed ? ` ${missed}` : ""}`;
  }
  // What was measured is read the way the model's score reads it: a reading stays in force for a while.
  const holds = past.holdHours !== null && past.holdHours !== undefined ? ` A reading holds until the next one, for ${past.holdHours} h at most.` : " A reading holds until the next one.";
  return `${rule}${made}${holds} ${word === "hour" ? "An hour" : "A day"} with no forecast, or with no reading in force, is left out, never filled in.`;
}

// --- the replay: would the threshold's crossings have been seen coming? --------------------

/**
 * The past, read as a question a person in charge asks: each time the measure
 * passed the alert threshold, had the forecast frozen the lead before said so?
 *
 * This is the one tally the page makes itself, and only because the threshold
 * is the page's: the rule of the measure, which the server's comparison does
 * not read. It counts over the server's arrays and invents nothing. A step
 * with no reading, or no forecast kept, is never guessed.
 */
export interface Replay {
  /** Times the measure passed the threshold, read just before on the other side of it. */
  crossings: number;
  /** Of those, how many the forecast kept for that very step had past the threshold too. */
  announced: number;
  /** Of those, how many had no forecast kept for the step: neither announced nor missed. */
  unforecast: number;
  /** Times the forecast passed the threshold at a step the measure, read, did not. */
  notHappened: number;
  /** True when every step read is past the threshold: there was nothing to see coming. */
  alwaysPast: boolean;
  /** How many steps have a reading. */
  read: number;
}

type Replayed = Pick<ForecastPast, "measured" | "likely">;

export function replayOf(past: Replayed, rule: BandRule): Replay {
  const fires = (v: number | null | undefined): boolean | null => (v === null || v === undefined ? null : wouldFire(v, rule));
  const r: Replay = { crossings: 0, announced: 0, unforecast: 0, notHappened: 0, alwaysPast: false, read: 0 };
  let pastAll = true;
  for (let i = 0; i < past.measured.length; i += 1) {
    const now = fires(past.measured[i]);
    const said = fires(past.likely[i]);
    if (now !== null) {
      r.read += 1;
      if (!now) pastAll = false;
    }
    if (i === 0) continue;
    // A crossing needs both sides read: a hole before it could hide when it began.
    if (now === true && fires(past.measured[i - 1]) === false) {
      r.crossings += 1;
      if (said === null) r.unforecast += 1;
      else if (said) r.announced += 1;
    }
    // The same on the forecast's side: it said the threshold would be passed, and the reading says it was not.
    if (said === true && fires(past.likely[i - 1]) === false && now === false) r.notHappened += 1;
  }
  r.alwaysPast = r.read > 0 && pastAll;
  return r;
}

export interface ReplayLines {
  /** The figures, in the order they are read. Empty when one sentence says it all. */
  rows: { label: string; value: string }[];
  /** Said instead of rows: the threshold was never passed, or the measure never left the far side of it. */
  nothing: string | null;
  /** How the tally is made, for the fold. */
  how: string;
}

const times = (n: number): string => (n === 1 ? "once" : `${n.toLocaleString("en-CA")} times`);

/** The replay in words. `limit` is the threshold as the page writes it: "100%". */
export function replayLines(past: Replayed & Pick<ForecastPast, "from" | "to" | "step" | "leadSteps">, rule: BandRule, limit: string): ReplayLines {
  const r = replayOf(past, rule);
  const lead = leadText(past);
  const how = `A crossing is ${past.step === "hour" ? "an hour" : "a day"} read past ${limit} right after one read on the other side of it. It is announced when the forecast frozen at least ${lead} before had the likely value past ${limit} for that very ${stepWord(past)}. A crossing with no forecast kept is set apart, never counted as missed.`;
  if (r.read === 0) return { rows: [], nothing: null, how };
  if (r.crossings === 0) {
    const nothing = r.alwaysPast ? `Past ${limit} at every ${stepWord(past)} read over ${windowText(past)}: no crossing to see coming.` : `Never passed ${limit} over ${windowText(past)}.`;
    return { rows: r.notHappened > 0 ? [{ label: "Announced, did not happen", value: times(r.notHappened) }] : [], nothing, how };
  }
  const judged = r.crossings - r.unforecast;
  const rows = [{ label: `Passed ${limit}`, value: times(r.crossings) }];
  if (judged > 0) rows.push({ label: `Announced ${lead} before`, value: `${r.announced} of ${judged}` });
  if (r.unforecast > 0) rows.push({ label: "No forecast kept for it", value: times(r.unforecast) });
  rows.push({ label: "Announced, did not happen", value: r.notHappened === 0 ? "never" : times(r.notHappened) });
  return { rows, nothing: null, how };
}

export interface NetworkReplayLines {
  /** What the tally covers: "107 units, the last 7 days". */
  over: string;
  rows: { label: string; value: string }[];
  nothing: string | null;
  how: string;
}

const unitsText = (n: number): string => `${n.toLocaleString("en-CA")} ${n === 1 ? "unit" : "units"}`;

/**
 * The network's replay in words: the server's counts, written. The one figure
 * made here is the share announced, of the crossings a forecast was kept for.
 */
export function networkReplayLines(r: NetworkReplay, limit: string): NetworkReplayLines {
  const lead = leadText(r);
  const step = stepWord(r);
  const over = `${unitsText(r.units)}, ${windowText(r)}`;
  const how =
    `Each unit the model forecasts is replayed as on a site's card, and the counts are added. A crossing is ${step === "hour" ? "an hour" : "a day"} read past ${limit} right after one read on the other side of it. ` +
    `It is announced when the forecast frozen at least ${lead} before had the likely value past ${limit} for that very ${step}. A unit with no forecast is not counted. ` +
    `This says what was seen coming over a past window, not what will be.` +
    (r.capped ? ` More units had forecasts than one tally reads: these figures cover ${unitsText(r.units)} only.` : "");
  const always = r.unitsAlwaysPast > 0 ? [{ label: `Past ${limit} throughout`, value: unitsText(r.unitsAlwaysPast) }] : [];
  if (r.unitsRead === 0) return { over, rows: [], nothing: `No unit the model forecasts was read over ${windowText(r)}.`, how };
  if (r.crossings === 0) {
    const rows = [...(r.notHappened > 0 ? [{ label: "Announced, did not happen", value: times(r.notHappened) }] : []), ...always];
    return { over, rows, nothing: `No unit passed ${limit} after being under it.`, how };
  }
  const judged = r.crossings - r.unforecast;
  const rows = [{ label: `Passed ${limit}`, value: `${times(r.crossings)} · ${unitsText(r.unitsCrossed)}` }];
  if (judged > 0) rows.push({ label: `Announced ${lead} before`, value: `${r.announced.toLocaleString("en-CA")} of ${judged.toLocaleString("en-CA")} · ${Math.round((100 * r.announced) / judged)}%` });
  if (r.unforecast > 0) rows.push({ label: "No forecast kept for it", value: times(r.unforecast) });
  rows.push({ label: "Announced, did not happen", value: r.notHappened === 0 ? "never" : times(r.notHappened) });
  return { over, rows: [...rows, ...always], nothing: null, how };
}
