import type { TwinNetworkSite } from "@/lib/platform-api";

import type { UnitForecast } from "../forecast-models-api";
import { STEP_MS } from "./site-forecast";
import { siteValue, wouldFire, type BandRule } from "./site-metric";

// ---------------------------------------------------------------------------
// The network at a glance: how many sites are past the threshold now, how many
// are forecast to be hour by hour, and the few to look at first.
//
// Sites are counted, and nothing else is worked out here: no mean of rates, no
// total a server did not give. A site with no reading is in no count.
// ---------------------------------------------------------------------------

const HOUR = 3_600_000;

export interface Tally {
  over: number;
  under: number;
}

/** The sites read now, each side of the threshold. Null when no rule says what a shortage is. */
export function tallyNow(sites: readonly TwinNetworkSite[], metric: string, rule: BandRule | null): Tally | null {
  if (!rule) return null;
  const t: Tally = { over: 0, under: 0 };
  for (const s of sites) {
    const v = siteValue(s, metric);
    if (v !== null) t[wouldFire(v, rule) ? "over" : "under"] += 1;
  }
  return t;
}

export interface HourCount {
  at: number;
  over: number;
  /** The sites with a value for that hour: what the count is out of. */
  of: number;
}

/** The value a forecast gives for the hour that starts at `at`; null outside it, or where the model left a hole. */
function valueAt(f: UnitForecast, at: number): number | null {
  const v = f.likely[Math.floor((at - Date.parse(f.origin)) / STEP_MS[f.step])];
  return typeof v === "number" ? v : null;
}

/** How many sites are forecast past the threshold, for each hour from now to the end of the longest forecast, 72 at most. */
export function overAhead(forecasts: ReadonlyMap<string, UnitForecast>, rule: BandRule | null, now: number): HourCount[] {
  if (!rule || forecasts.size === 0) return [];
  const first = Math.floor(now / HOUR) * HOUR;
  const out: HourCount[] = [];
  for (let h = 0; h < 72; h += 1) {
    const at = first + h * HOUR;
    let [over, of] = [0, 0];
    for (const f of Array.from(forecasts.values())) {
      const v = valueAt(f, at);
      if (v === null) continue;
      of += 1;
      if (wouldFire(v, rule)) over += 1;
    }
    if (of > 0) out.push({ at, over, of });
  }
  return out;
}

/** The hour with the most sites past the threshold, the first of equals. */
export const busiest = (hours: readonly HourCount[]): HourCount | null => hours.reduce<HourCount | null>((m, h) => (h.over > (m?.over ?? -1) ? h : m), null);

export interface SiteCard {
  id: string;
  name: string;
  value: number | null;
  over: boolean;
  /** The first hour it is forecast past the threshold, when it is not past it now. */
  crossesAt: number | null;
  /** The forecast, hour by hour from now: what its line is drawn from. */
  ahead: (number | null)[];
}

/**
 * The sites to look at first: the one selected, then those that are fine now
 * and forecast past the threshold, the soonest first, then those past it, the
 * furthest first.
 */
export function cardsOf(sites: readonly TwinNetworkSite[], forecasts: ReadonlyMap<string, UnitForecast>, metric: string, rule: BandRule | null, selectedId: string | null, now: number, most = 4): SiteCard[] {
  const first = Math.floor(now / HOUR) * HOUR;
  const high = !rule || rule.op.startsWith(">");
  const cards = sites.flatMap((s): SiteCard[] => {
    const value = siteValue(s, metric);
    const f = forecasts.get(s.id);
    if (value === null && !f && s.id !== selectedId) return [];
    const ahead = f ? Array.from({ length: 72 }, (_, h) => valueAt(f, first + h * HOUR)) : [];
    const over = value !== null && !!rule && wouldFire(value, rule);
    const h = over || !rule ? -1 : ahead.findIndex((v) => v !== null && wouldFire(v, rule));
    return [{ id: s.id, name: s.name, value, over, crossesAt: h < 0 ? null : first + h * HOUR, ahead }];
  });
  const rank = (c: SiteCard) => (c.id === selectedId ? 0 : c.crossesAt !== null ? 1 : c.over ? 2 : 3);
  return cards
    .sort((a, b) => rank(a) - rank(b) || (a.crossesAt ?? 0) - (b.crossesAt ?? 0) || (high ? (b.value ?? 0) - (a.value ?? 0) : (a.value ?? 0) - (b.value ?? 0)))
    .slice(0, most);
}

const SMALL = new Set(["de", "du", "des", "la", "le", "les", "et", "d", "l", "à", "en", "sur"]);

/** A name written in capitals by its source, as a person writes it: "HÔPITAL NOTRE-DAME" is "Hôpital Notre-Dame". Any other is left as it is. */
export function calmName(name: string): string {
  if (name !== name.toUpperCase() || name.length < 6) return name;
  return name
    .toLowerCase()
    .replace(/[a-zà-öø-ÿœ0-9]+/g, (w, i: number) => (i > 0 && SMALL.has(w) ? w : /^(chum|cusm|chu|chsld|clsc|chus|ciusss)$/.test(w) ? w.toUpperCase() : w[0]!.toUpperCase() + w.slice(1)));
}

/** The point with the most others around it, some twenty kilometres away at most: where a map of the network opens. Null with no point. */
export function heartOf(points: readonly (readonly [number, number])[]): [number, number] | null {
  let best: { near: (readonly [number, number])[] } | null = null;
  for (const p of points) {
    const near = points.filter((q) => Math.abs(q[0] - p[0]) < 0.22 && Math.abs(q[1] - p[1]) < 0.16);
    if (!best || near.length > best.near.length) best = { near };
  }
  if (!best) return null;
  const mean = (i: 0 | 1) => best!.near.reduce((s, q) => s + q[i], 0) / best!.near.length;
  return [mean(0), mean(1)];
}
