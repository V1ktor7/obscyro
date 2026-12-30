import type { TwinNetworkSite, TwinValueAge } from "@/lib/platform-api";

import type { UnitForecast } from "../forecast-models-api";
import { STEP_MS } from "./site-forecast";
import type { LastCall } from "./site-levers";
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

/**
 * The hours that can be drawn, in unbroken runs. An hour read at fewer than half
 * as many sites as the best one is a hole: its few sites past the threshold are
 * not a calm network, they are readings that were not kept.
 */
export function runsOf(hours: readonly HourCount[]): number[][] {
  const most = Math.max(0, ...hours.map((h) => h.of));
  const runs: number[][] = [];
  let open = false;
  hours.forEach((h, i) => {
    if (h.of === 0 || h.of < most / 2) {
      open = false;
      return;
    }
    if (!open) runs.push([]);
    open = true;
    runs[runs.length - 1]!.push(i);
  });
  return runs;
}

/** The hour with the most sites past the threshold, the first of equals. */
export const busiest = (hours: readonly HourCount[]): HourCount | null => hours.reduce<HourCount | null>((m, h) => (h.over > (m?.over ?? -1) ? h : m), null);

/** What decides which sites the cards show. */
export type CardOrder = "soonest" | "peak" | "highest" | "lowest" | "chosen";

/** A coming shift of eight hours, on the clock of the person reading: night from 0, day from 8, evening from 16. */
export interface ShiftBar {
  key: "N" | "D" | "E";
  at: number;
  /** The worst hour forecast in it: the highest, or the lowest when the rule watches a floor. Null where the model left a hole. */
  peak: number | null;
}

export interface SiteCard {
  id: string;
  name: string;
  value: number | null;
  /** How old the value is. Null when the server does not date it. */
  age: TwinValueAge | null;
  over: boolean;
  /** The first hour it is forecast past the threshold, when it is not past it now. */
  crossesAt: number | null;
  /** Until when that crossing can still be answered. Null when it is not known, or nothing is about to cross. */
  call: LastCall | null;
  /** The worst hour of the forecast. */
  peak: number | null;
  /** The forecast, hour by hour from now: what its line is drawn from. */
  ahead: (number | null)[];
  /** The same by shift. Empty for a forecast that is not hourly: a day has no shift. */
  shifts: ShiftBar[];
  /** What the figures have to say of themselves: that they rest on an example. */
  note: string | null;
}

const worse = (a: number | null, b: number | null, high: boolean) => (a === null ? b : b === null ? a : high ? Math.max(a, b) : Math.min(a, b));

/** The worst forecast hour of each coming shift, the one under way counted from now. */
export function shiftsAhead(ahead: readonly (number | null)[], first: number, high: boolean, most = 6): ShiftBar[] {
  const out: ShiftBar[] = [];
  for (let h = 0; h < ahead.length; h += 1) {
    const at = first + h * HOUR;
    const key = (["N", "D", "E"] as const)[Math.floor(new Date(at).getHours() / 8)]!;
    const last = out[out.length - 1];
    if (last && last.key === key) last.peak = worse(last.peak, ahead[h]!, high);
    else if (out.length === most) break;
    else out.push({ key, at, peak: ahead[h]! });
  }
  return out;
}

/**
 * The sites to show. "soonest": those that are fine now and forecast past the
 * threshold while something can still be done, the first to decide on first;
 * then those where nothing can be ready in time, then those past it, the
 * furthest first. With no delay declared, the crossing itself is the order.
 * "chosen": the ones a person named, in their order, with or without a value.
 */
export function cardsOf(
  sites: readonly TwinNetworkSite[],
  forecasts: ReadonlyMap<string, UnitForecast>,
  metric: string,
  rule: BandRule | null,
  now: number,
  { order, ids, most }: { order: CardOrder; ids: readonly string[]; most: number },
  /** For a formula, what it gives now at each site: nothing of it is a reading. */
  computed?: ReadonlyMap<string, number>,
  /** At a moment behind now, the hours read before it: they take the place of a forecast, and nothing is said to cross a threshold ahead. */
  before?: (site: TwinNetworkSite) => { first: number; values: (number | null)[] },
  callOf?: (siteId: string, crossesAt: number) => LastCall | null,
): SiteCard[] {
  const first = Math.floor(now / HOUR) * HOUR;
  const high = !rule || rule.op.startsWith(">");
  const cards = sites.flatMap((s): SiteCard[] => {
    const value = computed ? (computed.get(s.id) ?? null) : siteValue(s, metric);
    const f = forecasts.get(s.id);
    if (order === "chosen" ? !ids.includes(s.id) : value === null && !f) return [];
    const behind = before?.(s);
    const ahead = behind ? behind.values : f ? Array.from({ length: 72 }, (_, h) => valueAt(f, first + h * HOUR)) : [];
    const over = value !== null && !!rule && wouldFire(value, rule);
    const h = over || !rule || behind ? -1 : ahead.findIndex((v) => v !== null && wouldFire(v, rule));
    const crossesAt = h < 0 ? null : first + h * HOUR;
    return [
      {
        id: s.id,
        name: s.name,
        value,
        age: s.metrics.valueAges?.[metric] ?? null,
        over,
        crossesAt,
        call: crossesAt === null ? null : (callOf?.(s.id, crossesAt) ?? null),
        peak: ahead.reduce<number | null>((m, v) => worse(m, v, high), null),
        ahead,
        shifts: behind ? shiftsAhead(ahead, behind.first, high, 99).slice(-6) : f?.step === "hour" ? shiftsAhead(ahead, first, high) : [],
        note: f?.note ?? null,
      },
    ];
  });
  // A site without the figure the order reads comes last, whichever way it is read.
  const by = (of: (c: SiteCard) => number | null, down: boolean) => (a: SiteCard, b: SiteCard) => {
    const [x, y] = [of(a), of(b)];
    return x === null || y === null ? Number(x === null) - Number(y === null) : down ? y - x : x - y;
  };
  const rank = (c: SiteCard) => (c.crossesAt !== null ? (c.call?.state === "late" ? 1 : 0) : c.over ? 2 : 3);
  const due = (c: SiteCard) => (c.call?.state === "open" ? c.call.at : (c.crossesAt ?? 0));
  const compare: Record<CardOrder, (a: SiteCard, b: SiteCard) => number> = {
    soonest: (a, b) => rank(a) - rank(b) || due(a) - due(b) || by((c) => c.value, high)(a, b),
    peak: by((c) => c.peak, high),
    highest: by((c) => c.value, true),
    lowest: by((c) => c.value, false),
    chosen: (a, b) => ids.indexOf(a.id) - ids.indexOf(b.id),
  };
  return cards.sort(compare[order]).slice(0, most);
}

const SMALL = new Set(["de", "du", "des", "la", "le", "les", "et", "d", "l", "à", "en", "sur"]);

/** A name written in capitals by its source, as a person writes it: "HÔPITAL NOTRE-DAME" is "Hôpital Notre-Dame". Any other is left as it is. */
export function calmName(name: string): string {
  if (name !== name.toUpperCase() || name.length < 6) return name;
  return name
    .toLowerCase()
    .replace(/[a-zà-öø-ÿœ0-9]+/g, (w, i: number) => (i > 0 && SMALL.has(w) ? w : /^(chum|cusm|chu|chsld|clsc|chus|ciusss)$/.test(w) ? w.toUpperCase() : w[0]!.toUpperCase() + w.slice(1)));
}

/** An alert starts with the name of its unit, as its source writes it: "HÔPITAL DE VERDUN — 130 %" is read "Hôpital de Verdun — 130 %". */
export const calmLead = (message: string): string => message.replace(/^[^—]+(?= — )/, calmName);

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
