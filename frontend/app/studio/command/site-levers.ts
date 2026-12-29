import type { ActionType } from "../analyst-api";
import type { ShownForecast } from "../forecast-models-api";
import { delayLabel } from "../manager/action-types";
import { formatMetricValue } from "../twin-ui";
import { pointsAhead, whenText, type ForecastPoint } from "./site-forecast";
import { wouldFire, type BandRule } from "./site-metric";

// ---------------------------------------------------------------------------
// What may still be done before a forecast peak. No screen here.
//
// A project declares what its establishment can do, each with the hours it
// takes before it can apply (action types, A14). A forecast says when the
// measure of a unit is furthest past its alert threshold. Setting one beside
// the other answers the question a forecast is bought for: of what we can do,
// what can still be ready in time?
//
// Three things this file does not do:
//
//   no effect      nothing here says what an action would change. No run was
//                  made, so no figure is given;
//   no ranking     the order is the delay, soonest first. It is not advice;
//   no decision    "ready at" is counted from a decision taken now, which
//                  nobody has taken. The list shows; a person decides.
// ---------------------------------------------------------------------------

type Shape = Pick<ShownForecast, "origin" | "step" | "low" | "likely" | "high">;
type Unit = Parameters<typeof formatMetricValue>[1];

const MINUTE = 60_000;
const HOUR = 3_600_000;

/** The step, among those ahead, where the forecast is furthest past the alert threshold. */
export interface Peak {
  point: ForecastPoint;
  /** How far ahead of now that step starts. Zero when it is the one running. */
  aheadMs: number;
  /**
   * True when that step is the last one forecast: the value may go on past it,
   * and the forecast does not say. Not a peak then, only the furthest it sees.
   */
  atTheEnd: boolean;
}

/**
 * The peak a forecast holds ahead of now, or null when its likely value never
 * passes the threshold: no shortage is forecast, and there is nothing to be
 * ready for. Null too without a threshold, which is what makes a value a
 * shortage.
 */
export function peakAhead(f: Shape, rule: BandRule | null, now: number): Peak | null {
  if (!rule) return null;
  const ahead = pointsAhead(f, now);
  const past = ahead.filter((p) => wouldFire(p.likely, rule));
  if (past.length === 0) return null;
  const lowIsBad = rule.op === "<" || rule.op === "<=";
  // Of equal steps, the first: the earliest the worst is forecast.
  const point = past.reduce((worst, p) => ((lowIsBad ? p.likely < worst.likely : p.likely > worst.likely) ? p : worst));
  return { point, aheadMs: Math.max(0, point.at - now), atTheEnd: ahead.length > 1 && point === ahead[ahead.length - 1] };
}

/**
 * Units, with those above and under each: what an action type bounded to a
 * site is matched against. A type bounded to a hospital applies at its
 * emergency room, and one bounded to a ward applies at the hospital that
 * counts it.
 */
export function unitsAround(nodes: readonly { id: string; parentId: string | null }[], ids: readonly string[]): Set<string> {
  const parentOf = new Map(nodes.map((n) => [n.id, n.parentId]));
  const childrenOf = new Map<string, string[]>();
  for (const n of nodes) if (n.parentId) childrenOf.set(n.parentId, [...(childrenOf.get(n.parentId) ?? []), n.id]);
  const around = new Set<string>(ids);
  for (const id of ids) {
    // Both walks stop at a unit already seen: a twin whose links loop must not hang the page.
    const above = new Set<string>([id]);
    for (let up = parentOf.get(id) ?? null; up && !above.has(up); up = parentOf.get(up) ?? null) above.add(up);
    above.forEach((a) => around.add(a));
    const under = [...(childrenOf.get(id) ?? [])];
    const seen = new Set<string>([id]);
    while (under.length) {
      const next = under.pop()!;
      if (seen.has(next)) continue;
      seen.add(next);
      around.add(next);
      under.push(...(childrenOf.get(next) ?? []));
    }
  }
  return around;
}

/**
 * The action types that can be done at a site: those switched on, bounded to no
 * site or to one of `units` (the unit the site counts, and those above and
 * under it).
 *
 * A transfer is kept by where patients leave from: it relieves that site, and
 * the site they arrive at is not what is asked here. A measure, a recorded
 * response and what the twin does not hold are bounded to no site.
 */
export function leversAt(types: readonly ActionType[], units: ReadonlySet<string>): ActionType[] {
  const here = (ids: readonly string[] | null) => ids === null || ids.some((id) => units.has(id));
  return types.filter((t) => {
    if (!t.active) return false;
    // What adds staff or supplies answers what will be missing, not the peak: it is listed there, under "Staff and supplies".
    if (t.effect === "supply") return false;
    if (t.effect === "capacity" || t.effect === "release") return here(t.bounds.sites);
    if (t.effect === "transfer") return here(t.bounds.from);
    return true;
  });
}

/** What may be done at a site, as the page read it. */
export interface SiteLevers {
  /** `reading`: not read yet. `failed`: the read failed, and the panel says so. */
  state: "reading" | "read" | "failed";
  /** The project's action types that are switched on and apply at this site. */
  types: ActionType[];
}

/** What the page holds of a project's action types. `types` is null when the read failed and nothing was read before. */
export interface LeversHeld {
  env: string;
  types: ActionType[] | null;
}

/**
 * What the inspector of a site is given, from what the page holds.
 *
 * Kept with the project it was read for: one project's list never shows under
 * another's. `units` are the unit the site counts and those around it.
 */
export function siteLeversOf(held: LeversHeld | null, env: string, units: ReadonlySet<string>): SiteLevers {
  if (!held || held.env !== env) return { state: "reading", types: [] };
  if (!held.types) return { state: "failed", types: [] };
  return { state: "read", types: leversAt(held.types, units) };
}

/** A length of time, to the minute: "45 min", "5 h 45 min", "2 d 3 h". */
export function spanText(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / MINUTE));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  return hours % 24 ? `${Math.floor(hours / 24)} d ${hours % 24} h` : `${hours / 24} d`;
}

/**
 * An instant as a clock says it, from where `now` stands: "at 12:15" the same
 * day, "Fri 12:15" within the week, "Dec 12, 12:15" beyond. On the clock of the
 * person looking; `timeZone` is for tests.
 */
export function clockText(at: number, now: number, timeZone?: string): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString("en-CA", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone });
  const day = (t: number) => new Date(t).toLocaleDateString("en-CA", { timeZone });
  if (day(at) === day(now)) return `at ${time}`;
  if (Math.abs(at - now) < 6 * 24 * HOUR) return `${d.toLocaleDateString("en-CA", { weekday: "short", timeZone })} ${time}`;
  return `${d.toLocaleDateString("en-CA", { day: "numeric", month: "short", timeZone })}, ${time}`;
}

/** What the forecast peaks at, and when: the sentence the list of actions is read against. */
export function peakText(peak: Peak, f: Pick<ShownForecast, "step">, unit: Unit, now: number, timeZone?: string): string {
  const value = formatMetricValue(peak.point.likely, unit);
  if (peak.aheadMs === 0) return `The forecast is at its highest now: ${value}. Only what is ready at once comes before it.`;
  const when = f.step === "day" ? whenText(peak.point.at, "day", timeZone) : clockText(peak.point.at, now, timeZone);
  const ahead = `${when}, in ${spanText(peak.aheadMs)}`;
  return peak.atTheEnd
    ? `The forecast is still rising at its last step: ${value}, ${ahead}. What follows is not forecast.`
    : `The forecast peaks at ${value}, ${ahead}.`;
}

export interface LeverRow {
  key: string;
  name: string;
  /** "Ready at once", "Takes 3 hours": the delay as the project declared it. */
  delay: string;
  /** When it would be ready, counted from a decision taken now. */
  readyAt: number;
  inTime: boolean;
  /** "Ready now · 5 h 45 min before the peak", "Ready at 12:15 · 2 h 45 min before the peak", "Ready at 21:15 · too late for this peak". */
  says: string;
  /** Who can approve it, in the project's words; empty when none is declared. */
  approver: string;
  /** Its figures were declared as an example, and not by the establishment. */
  example: boolean;
  /** The share of the track its delay covers, from now: 0 to 1. */
  bar: number;
}

export interface LeverBoard {
  /** The types that declare a delay, soonest first. */
  rows: LeverRow[];
  /** The names of those that declare none: they cannot be set against the peak. */
  undated: string[];
  /** How many of the rows can be ready before the peak. */
  inTime: number;
  /** Where the peak stands on the track, from now: 0 to 1. */
  peakAt: number;
}

/**
 * The action types of a site, set against a peak: which can be ready before
 * it, counted from a decision taken at `now`.
 *
 * In time means ready when the peak step starts, at the latest. The track
 * every bar is drawn on runs from now to a little past the longest delay, and
 * never more than three times the way to the peak: a type that takes a month
 * would flatten every other bar.
 */
export function leverBoard(types: readonly ActionType[], peak: Peak, now: number, timeZone?: string): LeverBoard {
  const dated = types.filter((t) => t.leadHours !== null).sort((a, b) => a.leadHours! - b.leadHours! || a.name.localeCompare(b.name));
  const longest = dated.length ? dated[dated.length - 1]!.leadHours! * HOUR : 0;
  const track = Math.max(Math.min(Math.max(peak.aheadMs, longest) * 1.1, Math.max(peak.aheadMs * 3, 6 * HOUR)), HOUR);
  const rows = dated.map((t): LeverRow => {
    const lead = t.leadHours! * HOUR;
    const readyAt = now + lead;
    const inTime = lead <= peak.aheadMs;
    const ready = lead === 0 ? "Ready now" : `Ready ${clockText(readyAt, now, timeZone)}`;
    const margin = peak.aheadMs - lead;
    const says = !inTime ? `${ready} · too late for this peak` : margin < MINUTE ? `${ready} · as the peak begins` : `${ready} · ${spanText(margin)} before the peak`;
    return { key: t.key, name: t.name, delay: delayLabel(t)!, readyAt, inTime, says, approver: t.approver.trim(), example: t.stated === "example", bar: Math.min(1, lead / track) };
  });
  return {
    rows,
    undated: types.filter((t) => t.leadHours === null).map((t) => t.name),
    inTime: rows.filter((r) => r.inTime).length,
    peakAt: Math.min(1, peak.aheadMs / track),
  };
}

/** Until when a shortage can still be answered. `late`: no declared action would be ready before it starts. */
export type LastCall = { state: "open"; at: number; name: string } | { state: "late" };

/**
 * The next moment an action is lost: the slowest of those that can still be
 * ready when the threshold is passed has to be decided by then. Null when no
 * action declares a delay: nothing is known, and nothing is said.
 */
export function lastCall(types: readonly Pick<ActionType, "name" | "leadHours">[], crossesAt: number, now: number): LastCall | null {
  const dated = types.filter((t) => t.leadHours !== null);
  if (dated.length === 0) return null;
  const calls = dated.map((t) => ({ at: crossesAt - t.leadHours! * HOUR, name: t.name })).filter((c) => c.at >= now);
  if (calls.length === 0) return { state: "late" };
  return { state: "open", ...calls.reduce((first, c) => (c.at < first.at ? c : first)) };
}

/** How many of the dated actions can be ready before the peak, in a sentence. */
export function countText(board: Pick<LeverBoard, "rows" | "inTime">): string {
  const n = board.rows.length;
  if (board.inTime === n) return n === 1 ? "It can be ready before the peak, if decided now." : `All ${n} can be ready before the peak, if decided now.`;
  if (board.inTime === 0) return n === 1 ? "It cannot be ready before the peak, even decided now." : `None of the ${n} can be ready before the peak, even decided now.`;
  return `${board.inTime} of ${n} can be ready before the peak, if decided now.`;
}
