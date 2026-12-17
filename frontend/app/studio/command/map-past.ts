import type { TwinNetworkSite, TwinReadings } from "@/lib/platform-api";

import type { UnitForecast } from "../forecast-models-api";
import type { HourCount } from "./network-overview";
import { wouldFire, type BandRule } from "./site-metric";

// ---------------------------------------------------------------------------
// The network as it was at a moment behind now. No screen here.
//
// The readings of a window are read once for every unit, then each moment is
// answered here: the value in force then, the one the timeline of a hospital
// draws at that hour. Three things are kept apart on purpose:
//
//   measured, not forecast   what is shown of the past is what was read. What a
//                            model had said of that hour is on the timeline;
//   nothing of now           a measure that was not read for the past has no
//                            value there: the reading of now never stands in;
//   no reading is said       a hospital with nothing read then has no value. It
//                            is dimmed, and counted as missing.
// ---------------------------------------------------------------------------

const MINUTE = 60_000;
const HOUR = 3_600_000;

/** The cursor moves by a quarter of an hour. */
export const PAST_STEP_MS = 15 * MINUTE;
/** Closer to now than this, the cursor is at now. */
const NEAR_NOW_MS = 10 * MINUTE;

export const pastKey = (env: string, metric: string, hours: number): string => `${env}|${metric}|${hours}`;

export interface PastRead {
  from: number;
  byUnit: ReadonlyMap<string, { t: readonly number[]; v: readonly (number | null)[] }>;
  /** The last reading that was caught up from a kept copy: the twin did not show those at the time. */
  caughtUpTo: number | null;
}

export const pastOf = (r: TwinReadings): PastRead => ({
  from: Date.parse(r.from),
  byUnit: new Map(r.units.map((u) => [u.unit, u])),
  caughtUpTo: r.caughtUpTo ? Date.parse(r.caughtUpTo) : null,
});

/** A moment the cursor may stand at, between the start of the window and now. Null is now itself. */
export function momentOf(at: number, start: number, now: number): number | null {
  if (at >= now - NEAR_NOW_MS) return null;
  return Math.max(start, Math.round(at / PAST_STEP_MS) * PAST_STEP_MS);
}

/** "Wed, Dec 16, 15:00": a moment behind now is said whole, so that it is never taken for today. */
export function pastSaid(at: number, timeZone?: string): string {
  const d = new Date(at);
  return `${d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone })}, ${d.toLocaleTimeString("en-CA", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone })}`;
}

/** The reading of a unit in force at an instant, and when it was true. Null before the first one, or when the measure had none then. */
export function readingAt(read: PastRead | undefined, unit: string, at: number): { value: number; at: number } | null {
  const u = read?.byUnit.get(unit);
  if (!read || !u) return null;
  const minute = (at - read.from) / MINUTE;
  let [low, high] = [0, u.t.length];
  while (low < high) {
    const mid = (low + high) >> 1;
    if (u.t[mid]! <= minute) low = mid + 1;
    else high = mid;
  }
  const value = low === 0 ? null : u.v[low - 1]!;
  return value === null ? null : { value, at: read.from + u.t[low - 1]! * MINUTE };
}

/** A site is read through its unit when it counts only one: two rates are not added up here. */
const unitOf = (s: Pick<TwinNetworkSite, "contributingUnits">): string | null => (s.contributingUnits.length === 1 ? s.contributingUnits[0]!.id : null);

/** The sites with what was read of them then, and nothing of now: neither their values, nor their open alerts. */
export function sitesAt(sites: readonly TwinNetworkSite[], reads: ReadonlyMap<string, PastRead>, at: number): TwinNetworkSite[] {
  return sites.map((s) => {
    const unit = unitOf(s);
    const values: Record<string, number | null> = {};
    const valueAges: NonNullable<TwinNetworkSite["metrics"]["valueAges"]> = {};
    reads.forEach((read, metric) => {
      const r = unit ? readingAt(read, unit, at) : null;
      values[metric] = r ? r.value : null;
      if (r) valueAges[metric] = { seconds: Math.max(0, (at - r.at) / 1000), basis: "observed" };
    });
    return { ...s, openAlertCount: 0, worstAlertSeverity: null, metrics: { ...s.metrics, values, valueAges } };
  });
}

/** The hours of a site up to a moment, the last one holding it: what its bars and its line are drawn from. */
export function hoursBefore(site: Pick<TwinNetworkSite, "contributingUnits">, read: PastRead | undefined, at: number, hours = 48): { first: number; values: (number | null)[] } {
  const first = Math.floor(at / HOUR) * HOUR - (hours - 1) * HOUR;
  const unit = unitOf(site);
  return { first, values: Array.from({ length: hours }, (_, h) => (unit ? (readingAt(read, unit, Math.min(at, first + (h + 1) * HOUR - 1))?.value ?? null) : null)) };
}

/** How many sites were past the threshold, for each hour of the window: a count of readings, hour by hour. */
export function overBehind(sites: readonly TwinNetworkSite[], read: PastRead | undefined, rule: BandRule | null, now: number): HourCount[] {
  if (!rule || !read) return [];
  const units = sites.map(unitOf).filter((u): u is string => u !== null);
  const out: HourCount[] = [];
  for (let at = Math.ceil(read.from / HOUR) * HOUR; at <= now; at += HOUR) {
    let [over, of] = [0, 0];
    for (const u of units) {
      const r = readingAt(read, u, at);
      if (!r) continue;
      of += 1;
      if (wouldFire(r.value, rule)) over += 1;
    }
    out.push({ at, over, of });
  }
  return out;
}

/** How far after a moment a plan is counted: as far as the server does. */
export const PLAN_HOURS = 72;
/** What is drawn before the moment, so that it is seen where the network came from. */
export const LEAD_IN_HOURS = 24;

/** Where the hours that followed a moment stop: three days later, or the last whole hour before now. */
export const followedTo = (at: number, now: number): number => Math.min(at + PLAN_HOURS * HOUR, Math.floor(now / HOUR) * HOUR);

/**
 * What was measured at a unit after a moment, hour by hour, in the shape of a
 * forecast: a plan can then be built on it as on one. A reading has no range.
 * Null when nothing was read. The name in the place of a model's says what it is.
 */
export function followedBy(read: PastRead | undefined, unit: string, metric: string, at: number, now: number): (UnitForecast & { metric: string }) | null {
  const origin = Math.floor(at / HOUR) * HOUR;
  const n = Math.max(0, Math.round((followedTo(at, now) - origin) / HOUR));
  const values = Array.from({ length: n }, (_, h) => readingAt(read, unit, origin + (h + 1) * HOUR - 1)?.value ?? null);
  if (values.every((v) => v === null)) return null;
  return { unit, metric, model: { key: "measured", label: "what was measured" }, step: "hour", origin: new Date(origin).toISOString(), issuedAt: new Date(at).toISOString(), low: values, likely: values, high: values };
}

/** The same for every site read through one unit: where a plan could have started then. */
export function followedAt(sites: readonly TwinNetworkSite[], read: PastRead | undefined, metric: string, at: number, now: number): Map<string, UnitForecast> {
  const out = new Map<string, UnitForecast>();
  for (const s of sites) {
    const unit = unitOf(s);
    const f = unit ? followedBy(read, unit, metric, at, now) : null;
    if (f) out.set(s.id, f);
  }
  return out;
}
