import type { StruckUnitRead, UnitGroups, UnitsAsked } from "../events-api";
import { eventsAt, eventsText, touches, type Hits, type TriedEvent } from "./events-ahead";
import type { BandRule } from "./site-metric";

// ---------------------------------------------------------------------------
// One event, several sites.
//
// A person sets an event on the forecast of a site, then says where else it
// hits: a site, a region, the whole network. Each site takes the amount of
// the event, or one of its own. The server counts each of them alone and says
// what is usual there; here the answers are put in order and nothing is
// computed.
//
// A site is held against itself. The one that goes the highest is not the one
// to look at first: the one furthest from where it always is, is.
// ---------------------------------------------------------------------------

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** A site an event can be counted at: it counts one unit, and something is forecast there. */
export interface Reachable {
  siteId: string;
  unitId: string;
  name: string;
}

/** Every unit the events hit. */
export const unitsHit = (hits: Hits): string[] => Array.from(new Set((hits.events ?? []).flatMap((e) => Object.keys(e.at ?? {})))).sort();

/** The sites the events hit, each with its events as the server reads them. An event nobody gave an amount to is not asked. */
export function unitsAsked(hits: Hits): UnitsAsked[] {
  return unitsHit(hits).flatMap((unit) => {
    const events = eventsText({ events: eventsAt(hits, unit) });
    return events ? [{ unit, events }] : [];
  });
}

/** Is there something to compare: a site beside the one on screen? */
export const several = (asked: readonly UnitsAsked[], unitId: string | null): boolean => asked.some((a) => a.unit !== unitId);

/** The groups an event can be spread to: their sites it can be counted at, and none that is left empty. */
export function groupsWithin(groups: readonly UnitGroups[], sites: readonly Reachable[]): UnitGroups[] {
  const can = new Set(sites.map((s) => s.unitId));
  return groups.map((g) => ({ ...g, groups: g.groups.map((v) => ({ ...v, units: v.units.filter((u) => can.has(u)) })).filter((v) => v.units.length > 0) })).filter((g) => g.groups.length > 1);
}

/** Do these units make up exactly what an event hits? */
export const reaches = (e: Pick<TriedEvent, "at">, units: readonly string[]): boolean => units.length > 0 && Object.keys(e.at ?? {}).length === units.length && units.every((u) => touches(e, u));

export interface LaneStep {
  at: number;
  before: number | null;
  after: number | null;
  low: number | null;
  high: number | null;
  /** Past what is usual there, with the events. */
  out: boolean;
}

/** One site an event hits, as the timeline lists it. */
export interface StruckRow {
  unitId: string;
  siteId: string | null;
  name: string;
  steps: LaneStep[];
  /** How long each of them lasts. */
  stepMs: number;
  /** The hour the events make the worst, with the forecast of that same hour. Null when it is not counted. */
  peak: { at: number; before: number; after: number } | null;
  /**
   * `out`: past what is usual there because of the events. `already`: it was as forecast. `usual`: it stays where it
   * always is. `unknown`: too little of its past is known to say.
   */
  state: "out" | "already" | "usual" | "unknown";
  /** How far past what is usual, against how wide that is: what the list is ordered by. */
  beyond: number;
  problem: string | null;
}

const past = (v: number | null, low: number | null, high: number | null, lowIsBad: boolean): boolean => v !== null && (lowIsBad ? low !== null && v < low : high !== null && v > high);

/** The sites the events hit, the furthest from what is usual there first. Those that could not be counted come last. */
export function struckRows(read: readonly StruckUnitRead[], hits: Hits, sites: readonly Reachable[], rule: BandRule | null): StruckRow[] {
  const lowIsBad = !!rule && rule.op.startsWith("<");
  const rows = read.map((u): StruckRow => {
    const site = sites.find((s) => s.unitId === u.unit) ?? null;
    const base = { unitId: u.unit, siteId: site?.siteId ?? null, name: site?.name ?? u.name };
    if (u.problem !== null || u.origin === null) return { ...base, steps: [], stepMs: HOUR, peak: null, state: "unknown", beyond: -Infinity, problem: u.problem ?? "It could not be counted." };
    const from = Date.parse(u.origin);
    const long = u.step === "day" ? 24 * HOUR : HOUR;
    const mine = eventsAt(hits, u.unit).filter((e) => e.amount !== null);
    let peak: StruckRow["peak"] = null;
    let beyond = -Infinity;
    let was = false;
    let out = false;
    const steps = u.after.map((after, i): LaneStep => {
      const at = from + i * long;
      const before = u.before[i] ?? null;
      const [low, high] = [u.usual?.low[i] ?? null, u.usual?.high[i] ?? null];
      const there = mine.some((e) => e.from < at + long && (e.until === null || e.until > at));
      const isOut = there && past(after, low, high, lowIsBad);
      if (there && after !== null) {
        if (before !== null && (peak === null || (lowIsBad ? after < peak.after : after > peak.after))) peak = { at, before, after };
        if (low !== null && high !== null && high > low) beyond = Math.max(beyond, (lowIsBad ? low - after : after - high) / (high - low));
        out ||= isOut;
        was ||= past(before, low, high, lowIsBad);
      }
      return { at, before, after, low, high, out: isOut };
    });
    return { ...base, steps, stepMs: long, peak, state: beyond === -Infinity ? "unknown" : was ? "already" : out ? "out" : "usual", beyond, problem: null };
  });
  return rows.sort((a, b) => Number(a.problem !== null) - Number(b.problem !== null) || b.beyond - a.beyond || a.name.localeCompare(b.name));
}

/** "2 of 3 sites become unusual", then what that leaves out. */
export function struckSaid(rows: readonly StruckRow[]): { head: string; rest: string[] } {
  const counted = rows.filter((r) => r.problem === null);
  const of = (state: StruckRow["state"]) => counted.filter((r) => r.state === state).length;
  const [out, already, unknown, left] = [of("out"), of("already"), of("unknown"), rows.length - counted.length];
  const sites = `${counted.length} site${counted.length === 1 ? "" : "s"}`;
  return {
    head: counted.length === 0 ? "No site could be counted" : `${out} of ${sites} ${out === 1 ? "becomes" : "become"} unusual`,
    rest: [...(already > 0 ? [`${already} already ${already === 1 ? "was" : "were"}`] : []), ...(unknown > 0 ? [`${unknown} with too little past`] : []), ...(left > 0 ? [`${left} not counted`] : [])],
  };
}

/** The midnights between two instants, on the clock of whoever looks: what the axis is marked with. */
export function midnights(from: number, to: number): number[] {
  const at = new Date(from);
  at.setHours(24, 0, 0, 0);
  const out: number[] = [];
  while (at.getTime() < to && out.length < 14) {
    out.push(at.getTime());
    at.setDate(at.getDate() + 1);
  }
  return out;
}

/** What one press adds to an amount: five points of a share, one of a number. */
export const pressOf = (unit: "units" | "percent"): number => (unit === "percent" ? 5 : 1);
/** The amount a press leads to: on the round numbers of the press, and never under zero. */
export const pressed = (amount: number, by: number): number => Math.max(0, by > 0 ? Math.floor(amount / by) * by + by : Math.ceil(amount / -by) * -by + by);

/** What a site says under its dot while events hit it, and how it is ringed. */
export interface HitTag {
  text: string;
  room: boolean;
  ring: "hit" | "out";
}
/** Past this many sites, only those that leave what is usual there are written on the map. */
const TAGS_MOST = 12;

/** The sites the events hit, by site: every one is ringed, and the figure is written where there is room for it. */
export function hitTags(hits: Hits, rows: readonly StruckRow[], sites: readonly Reachable[], say: (v: number) => string): Map<string, HitTag> {
  const tags = new Map<string, HitTag>();
  const units = new Set(unitsHit(hits));
  const written = new Set((units.size <= TAGS_MOST ? rows : rows.filter((r) => r.state === "out").slice(0, TAGS_MOST)).map((r) => r.unitId));
  for (const s of sites) {
    if (!units.has(s.unitId)) continue;
    const row = rows.find((r) => r.unitId === s.unitId);
    tags.set(s.siteId, { text: row?.peak && written.has(s.unitId) ? say(row.peak.after) : "", room: false, ring: row?.state === "out" || row?.state === "already" ? "out" : "hit" });
  }
  return tags;
}
