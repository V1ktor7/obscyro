import type { UnitForecast } from "../forecast-models-api";
import { formatMetricValue } from "../twin-ui";
import { STEP_MS, pointsAhead, whenText, type ForecastPoint } from "./site-forecast";
import { clockText, peakAhead } from "./site-levers";
import type { BandRule } from "./site-metric";

// ---------------------------------------------------------------------------
// The moment a map is painted at. No screen here.
//
// The map paints each site from its last reading. A model that earned its
// place says what the same measure is likely to be some hours ahead, unit by
// unit. Painting the map from that answers a question the last reading cannot:
// where will it be tight at 15:00?
//
// Three things are kept apart on purpose:
//
//   a forecast is not a reading   a site painted ahead says so, and the page
//                                 says which hour it is painted at;
//   no forecast is not "calm"     a site no shown model forecasts keeps its
//                                 last reading and is dimmed. It is not
//                                 forecast to stay as it is;
//   one unit, one forecast        a site that counts several units has no
//                                 forecast of its own: two forecasts are not
//                                 added up here.
// ---------------------------------------------------------------------------

type Unit = Parameters<typeof formatMetricValue>[1];

/** The moments on offer: the last reading, or so many hours ahead of now. */
export const MOMENTS = [0, 6, 24, 48] as const;
export type Moment = (typeof MOMENTS)[number];

export const momentLabel = (m: Moment): string => (m === 0 ? "Now" : `+${m} h`);

/** The step of a forecast that holds an instant, or null when the forecast does not reach it. */
export function pointAt(f: Pick<UnitForecast, "origin" | "step" | "low" | "likely" | "high">, at: number, now: number): ForecastPoint | null {
  const step = STEP_MS[f.step];
  return pointsAhead(f, now).find((p) => p.at <= at && at < p.at + step) ?? null;
}

/**
 * The forecast each site may be painted from: the one of the unit it counts,
 * when it counts exactly one. A site that counts none, or several, has none.
 */
export function forecastBySite(sites: readonly { id: string; contributingUnits: readonly { id: string }[] }[], forecasts: readonly UnitForecast[]): Map<string, UnitForecast> {
  const byUnit = new Map(forecasts.map((f) => [f.unit, f]));
  const out = new Map<string, UnitForecast>();
  for (const s of sites) {
    if (s.contributingUnits.length !== 1) continue;
    const f = byUnit.get(s.contributingUnits[0]!.id);
    if (f) out.set(s.id, f);
  }
  return out;
}

/** What each site is forecast to read at the moment picked. Empty for "now": the map then paints readings. */
export function paintedAhead(bySite: ReadonlyMap<string, UnitForecast>, moment: Moment, now: number): Map<string, ForecastPoint> {
  const out = new Map<string, ForecastPoint>();
  if (moment === 0) return out;
  const at = now + moment * 3_600_000;
  bySite.forEach((f, siteId) => {
    const p = pointAt(f, at, now);
    if (p) out.set(siteId, p);
  });
  return out;
}

/** What one site's dot is painted from. */
export interface DotPaint {
  /** The value the fill is judged on, against the alert threshold. Null paints "no reading". */
  value: number | null;
  /** A dot painted from a forecast is outlined as one: its fill is not a measurement. */
  from: "reading" | "forecast" | "scenario";
  /** A site the map could not paint ahead: it keeps its last reading, and steps back. */
  dimmed: boolean;
}

/**
 * How a site's dot is painted at the moment picked.
 *
 * With a forecast that reaches the moment, the dot is filled by the likely
 * value there. Without one it keeps its last reading; on a map painted ahead
 * it is dimmed, because a reading is not what the map is showing then.
 */
export function dotPaint(shown: number | null, ahead: ForecastPoint | null, moment: Moment): DotPaint {
  if (moment > 0 && ahead) return { value: ahead.likely, from: "forecast", dimmed: false };
  return { value: shown, from: "reading", dimmed: moment > 0 };
}

/** What a scenario says of the one site it is counted for: the measure at its peak, with the scenario's actions on it. */
export interface ScenarioOnMap {
  siteId: string;
  /** The scenario's letter, as its tab names it. Null on the live map, for an option picked and not decided. */
  letter: string | null;
  /** The measure with the actions counted: a count on a forecast, not a reading. */
  value: number;
  /** The instant it is counted at: the peak the scenario answers. */
  at: number;
}

/**
 * In Scenario mode, the site a scenario is counted for is painted from it.
 *
 * Its fill is the band the counted value falls in, under the same threshold as
 * a reading, and the paint says "scenario": the outline is then the colour of
 * the copy, not of a forecast nor of an alert. Every other site, and this one
 * while its scenario holds no counted action, keeps the paint it had.
 *
 * On the live map, an option picked outlines its site the same way and leaves
 * its fill alone: the fill there is what was read, and nothing was done yet.
 */
export function scenarioPaint(base: DotPaint, on: ScenarioOnMap | null): DotPaint {
  if (!on) return base;
  return on.letter === null ? { ...base, from: "scenario", dimmed: false } : { value: on.value, from: "scenario", dimmed: false };
}

/** What that site's label adds, after its reading and its forecast: "in A 69% Tue 12:00", or "with it 69% Tue 12:00" for an option picked. */
export function scenarioLabel(on: ScenarioOnMap, step: UnitForecast["step"], now: number, unit: Unit, timeZone?: string): string {
  return `${on.letter === null ? "with it" : `in ${on.letter}`} ${formatMetricValue(on.value, unit)} ${atText(on.at, step, now, timeZone)}`;
}

/** An instant ahead, as a label says it: "at 15:00", "Fri 16:00", or a date for a daily step. */
export function atText(at: number, step: UnitForecast["step"], now: number, timeZone?: string): string {
  return step === "day" ? whenText(at, "day", timeZone) : clockText(at, now, timeZone);
}

/**
 * What a site's label says of its forecast, after its reading.
 *
 * Painted ahead, it is the value at the moment picked. Painted from readings,
 * it is the peak, when the forecast passes the alert threshold somewhere ahead:
 * "192% · 250% at 15:00" is the reading, then what is coming. Null when there
 * is nothing to add.
 */
export function aheadLabel(f: UnitForecast | undefined, rule: BandRule | null, moment: Moment, now: number, unit: Unit, timeZone?: string): string | null {
  if (!f) return null;
  if (moment === 0) {
    const peak = peakAhead(f, rule, now);
    return peak ? `forecast ${formatMetricValue(peak.point.likely, unit)} ${atText(peak.point.at, f.step, now, timeZone)}` : null;
  }
  const p = pointAt(f, now + moment * 3_600_000, now);
  return p ? `forecast ${formatMetricValue(p.likely, unit)} ${atText(p.at, f.step, now, timeZone)}` : null;
}

/**
 * The sentence the page shows while the map is painted ahead: which hour,
 * that it is not a measurement, and how many of the sites drawn it covers.
 */
export function momentText(moment: Moment, now: number, painted: number, drawn: number, timeZone?: string): string {
  if (moment === 0) return "";
  const when = clockText(now + moment * 3_600_000, now, timeZone);
  const count = (n: number) => n.toLocaleString("en-CA");
  if (painted === 0) return `Forecast ${when}, not a measurement. No site drawn has a forecast that reaches that far: all keep their last reading, dimmed.`;
  if (painted === drawn) return `Forecast ${when}, not a measurement. Every site drawn is painted from its forecast.`;
  return `Forecast ${when}, not a measurement. ${count(painted)} of ${count(drawn)} sites are painted from a forecast; the others keep their last reading, dimmed.`;
}
