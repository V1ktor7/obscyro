import type { TwinUnitHistory } from "@/lib/platform-api";

import type { ShownForecast } from "../forecast-models-api";
import { STEP_MS, pointsAhead, type ForecastPoint } from "./site-forecast";
import type { BandRule } from "./site-metric";

// ---------------------------------------------------------------------------
// One drawing for what was measured and what is forecast. No screen here.
//
// To the left of "now", the readings the twin kept: a staircase, each value
// holding until the next reading. To the right, the forecast: the likely value
// step by step, inside the range the model gave. The alert threshold crosses
// both, because it is what makes a value a shortage.
//
// Nothing joins the two lines. The last reading and the first forecast step
// are two different things, and a segment between them would be neither.
// ---------------------------------------------------------------------------

/** The drawing box, in the units of the SVG's viewBox. */
export const CHART = { width: 316, height: 130, left: 8, right: 8, top: 16, bottom: 10 };

type Shape = Pick<ShownForecast, "origin" | "step" | "low" | "likely" | "high">;

export interface ForecastChart {
  /** The staircase of readings, one polyline per stretch where the measure had a value. */
  measured: string[];
  /** The range the model gave: a closed outline, high forward then low back. Null with nothing ahead. */
  range: string | null;
  /** The likely value, step by step. Null with nothing ahead. */
  likely: string | null;
  /** Where "now" stands. */
  nowX: number;
  /** The alert threshold, when the measure has one. */
  thresholdY: number | null;
  /** The step singled out: the peak, or the instant aimed at. */
  mark: { x: number; y: number } | null;
  /** The lowest and highest value drawn, threshold included. */
  low: number;
  high: number;
  /** How many hours of readings are drawn behind now, and of forecast ahead. */
  behindHours: number;
  aheadHours: number;
  /** Readings with a value, among those drawn. */
  readings: number;
}

const p = (x: number, y: number): string => `${x.toFixed(1)},${y.toFixed(1)}`;

/**
 * The drawing for one forecast, with the readings kept of the same measure
 * when there are some. Null when the forecast has no step left ahead: there
 * is nothing to draw a forecast of.
 */
export function forecastChart(input: {
  forecast: Shape;
  /** The readings kept of the same measure for the same unit, or null when none were read. */
  history: TwinUnitHistory | null;
  rule: BandRule | null;
  /** The step to single out, when there is one. */
  mark: ForecastPoint | null;
  now: number;
}): ForecastChart | null {
  const { forecast: f, history, rule, now } = input;
  const ahead = pointsAhead(f, now);
  if (ahead.length === 0) return null;
  const step = STEP_MS[f.step];

  const behindMs = history ? history.hours * 3_600_000 : 0;
  const start = now - behindMs;
  const end = ahead[ahead.length - 1]!.at + step;
  const readings = (history?.readings ?? [])
    .map((r) => ({ at: Date.parse(r.observedAt ?? r.recordedAt), value: r.value }))
    .filter((r) => r.at <= now);
  const valued = readings.filter((r): r is { at: number; value: number } => r.value !== null);

  const values = [...valued.map((r) => r.value), ...ahead.flatMap((a) => [a.low, a.likely, a.high]), ...(rule ? [rule.threshold] : [])];
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high > low ? high - low : 1;
  const innerW = CHART.width - CHART.left - CHART.right;
  const innerH = CHART.height - CHART.top - CHART.bottom;
  const x = (ms: number) => CHART.left + ((Math.min(end, Math.max(start, ms)) - start) / (end - start)) * innerW;
  const y = (v: number) => (high === low ? CHART.top + innerH / 2 : CHART.top + (1 - (v - low) / span) * innerH);
  const nowX = x(now);

  // Readings: each value holds until the next one, the last until now. A reading with no value breaks the line.
  const measured: string[] = [];
  let points: string[] = [];
  let lastX = x(start);
  let lastY: number | null = null;
  const close = (untilX: number) => {
    if (lastY !== null) points.push(p(untilX, lastY));
    if (points.length > 1) measured.push(points.join(" "));
    points = [];
    lastY = null;
  };
  for (const r of readings) {
    // A source can date a reading before the one kept just before it: the line never goes back.
    const here = Math.max(lastX, x(r.at));
    if (r.value === null) close(here);
    else {
      const level = y(r.value);
      if (lastY !== null) points.push(p(here, lastY));
      points.push(p(here, level));
      lastY = level;
    }
    lastX = here;
  }
  close(nowX);

  // The forecast: a point at the start of each step, the running step from now, the last one held to its end.
  const at = (a: ForecastPoint) => x(Math.max(now, a.at));
  const endX = x(end);
  const line = (pick: (a: ForecastPoint) => number) => [...ahead.map((a) => p(at(a), y(pick(a)))), p(endX, y(pick(ahead[ahead.length - 1]!)))];
  const likely = line((a) => a.likely).join(" ");
  const range = [...line((a) => a.high), ...line((a) => a.low).reverse()].join(" ");

  const marked = input.mark && ahead.find((a) => a.at === input.mark!.at);
  return {
    measured,
    range,
    likely,
    nowX,
    thresholdY: rule ? y(rule.threshold) : null,
    mark: marked ? { x: at(marked), y: y(marked.likely) } : null,
    low,
    high,
    behindHours: history ? history.hours : 0,
    aheadHours: Math.max(1, Math.round((end - now) / 3_600_000)),
    readings: valued.length,
  };
}

/**
 * The span and the scale of the drawing, as short labels: "Last 24 h · next
 * 67 h · 65% to 209%". The drawing has no axis of its own, so this line is
 * what stays under it; the sentence that explains it is behind the fold.
 */
export function chartScale(c: ForecastChart, format: (v: number) => string): string {
  const span = c.readings > 0 ? `Last ${c.behindHours} h · next ${c.aheadHours} h` : `Next ${c.aheadHours} h`;
  return `${span} · ${format(c.low)} to ${format(c.high)}`;
}

/** What the drawing shows, in one sentence: read by a screen reader, and behind the fold of the block. */
export function chartText(c: ForecastChart, format: (v: number) => string, rule: BandRule | null): string {
  const behind = c.readings > 0 ? `Measured over the last ${c.behindHours} h, then forecast` : "Forecast";
  const span = `${behind} for the next ${c.aheadHours} h, between ${format(c.low)} and ${format(c.high)} on this drawing.`;
  return rule ? `${span} The dashed line is the alert threshold, ${format(rule.threshold)}.` : span;
}
