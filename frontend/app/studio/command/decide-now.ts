import type { SupplyRead } from "../supplies-api";
import type { ForecastDecision, ForecastOption, ShownForecast } from "../forecast-models-api";
import { formatMetricValue } from "../twin-ui";
import { decidedFor } from "./forecast-decisions";
import type { OptionsHeld } from "./forecast-options";
import { staffSaid } from "./forecast-scenario";
import { atText } from "./map-moment";
import { calmName } from "./network-overview";
import { forecastEnd, pointsAhead } from "./site-forecast";
import { clockText, leverBoard, spanText, type Peak, type SiteLevers } from "./site-levers";
import { wouldFire, type BandRule } from "./site-metric";

// ---------------------------------------------------------------------------
// What a person has to do at a site now, in as few words as it takes. No
// screen here.
//
// Three steps, one at a time: decide before a forecast peak, follow what was
// decided until the peak, close it once the peak was measured. The step is
// read from what is recorded, never chosen by hand: with nothing followed there
// is a peak to decide on, or nothing to do.
//
// Nothing is computed here. A row carries the figure the server counted, when
// the action would be ready, and the one or two things that weaken it: where
// the patients go, who it keeps busy, what is assumed. The rows come in the
// order of the delay, and none is said to be better.
// ---------------------------------------------------------------------------

type Unit = "percent" | "ratio" | "count" | "number" | "hours";
const HOUR = 3_600_000;

export type Stage = "decide" | "follow" | "close";

/** How long after its peak a decision nobody closed is still put in front: past that, it is in the list and no more. */
export const FOLLOWED_FOR_MS = 24 * HOUR;

/**
 * The decisions to follow now, most recent first: not closed, and whose peak
 * is ahead or was within the last day. What adds staff or supplies is followed
 * where the shortage is listed, not against the peak.
 */
export function followedNow(decisions: readonly ForecastDecision[], now: number): ForecastDecision[] {
  return decisions.filter((d) => !d.closedAt && !d.counted.option.adds && Date.parse(d.aimedAt) + FOLLOWED_FOR_MS > now);
}

/** Where a decision stands: its peak is ahead, or it came and what was measured is to be read. */
export const stageOf = (d: ForecastDecision | null, now: number): Stage => (d === null ? "decide" : Date.parse(d.aimedAt) > now ? "follow" : "close");

/** The note that says a decided action was done: the first of that action since the decision. Null when nobody noted it. */
export function notedFor<T extends { action: { key: string }; startedAt: string }>(d: ForecastDecision, done: readonly T[]): T | null {
  // Noted to the minute: one noted in the minute it was decided starts before the decision.
  const from = Math.floor(Date.parse(d.decidedAt) / 60_000) * 60_000;
  const since = done.filter((a) => a.action.key === d.action.key && Date.parse(a.startedAt) >= from);
  return since.length > 0 ? since.reduce((first, a) => (Date.parse(a.startedAt) < Date.parse(first.startedAt) ? a : first)) : null;
}

/** Since when a decided action is in place, as a person noted it. Null when nobody did. */
export function inPlaceSince(d: ForecastDecision, done: readonly { action: { key: string }; startedAt: string }[]): number | null {
  const noted = notedFor(d, done);
  return noted ? Date.parse(noted.startedAt) : null;
}

const WORD: Record<BandRule["op"], string> = { ">": "over", ">=": "at or over", "<": "under", "<=": "at or under", "==": "at" };
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** "3 h" for 3 h 24 min: rounded down, never more time than there is. The exact hour is said beside it. */
const wholeHours = (ms: number) => spanText(ms < 3_600_000 ? ms : ms - (ms % 3_600_000));

/**
 * When the threshold is passed, and the worst the forecast holds: the two
 * lines beside the figure now. The second is always said to be a forecast.
 */
export function aheadSaid(a: { forecast: ShownForecast | null; rule: BandRule | null; peak: Peak | null; valueNow: number | null; unit: Unit; now: number; timeZone?: string }): { lead: string; detail: string | null } {
  const { forecast: f, rule, peak, now } = a;
  if (!rule) return { lead: "No alert threshold on this measure", detail: null };
  const limit = formatMetricValue(rule.threshold, a.unit);
  const words = capital(`${WORD[rule.op]} ${limit}`);
  const past = a.valueNow !== null && wouldFire(a.valueNow, rule);
  const said = (rest: string) => (past ? { lead: `${words} now`, detail: rest } : { lead: rest, detail: null });
  if (!f) return said("No forecast of this measure here");
  const ahead = pointsAhead(f, now);
  if (ahead.length === 0) return said("Its last forecast is over");
  if (!peak) return said(`Forecast does not pass ${limit} in the next ${spanText(forecastEnd(f) - now)}`);
  const when = (t: number) => atText(t, f.step, now, a.timeZone);
  const top = formatMetricValue(peak.point.likely, a.unit);
  const detail =
    peak.aheadMs === 0 ? `Forecast peak ${top}, now` : peak.atTheEnd ? `Forecast reaches ${top} ${when(peak.point.at)}, its last step` : `Forecast peak ${top} ${when(peak.point.at)}, in ${wholeHours(peak.aheadMs)}`;
  if (past) return { lead: `${words} now`, detail };
  const first = ahead.find((p) => wouldFire(p.likely, rule))!;
  return { lead: first.at <= now ? `${words} within the ${f.step}` : `${words} ${when(first.at)}`, detail };
}

/** "111 → 104%": the forecast at its peak, then with the action. The unit is said once when it is a sign. */
export function fromTo(before: number, after: number, unit: Unit): string {
  const [a, b] = [formatMetricValue(before, unit), formatMetricValue(after, unit)];
  if (a === b) return `${b}, no change`;
  return `${a.endsWith("%") && b.endsWith("%") ? a.slice(0, -1) : a} → ${b}`;
}

export interface OptionRow {
  key: string;
  name: string;
  /** "111 → 104%". Null when the server gave no figure, or has not yet. */
  figure: string | null;
  /** "ready now", "ready 18:30", "ready 21:15, too late". */
  ready: string;
  /** What weakens it, or what became of it: one short line. */
  weak: { text: string; tone: "plain" | "warn" | "decided" } | null;
  /** It has a figure, would be ready in time, and is not already decided on this forecast. */
  can: boolean;
}

/** How many options the panel lists: the rest are in its details. */
export const OPTIONS_SHOWN = 5;

/**
 * The actions of a site against a peak, a line or two each. `pickedCount` is
 * the count of the one picked with the staff it takes held against who is
 * planned: only then can a row say that a shift would be short.
 */
export function optionRows(a: {
  levers: SiteLevers;
  peak: Peak;
  held: OptionsHeld | null;
  decisions: readonly ForecastDecision[];
  issuedAt: string;
  unit: Unit;
  now: number;
  picked?: { key: string; supplies: readonly SupplyRead[] | undefined } | null;
  /** The name of what an action keeps busy, by its key. */
  supplyName?: (key: string) => string;
  timeZone?: string;
}): OptionRow[] {
  if (a.levers.state !== "read") return [];
  const read = a.held?.state === "read" ? a.held.options : null;
  return leverBoard(a.levers.types, a.peak, a.now, a.timeZone).rows.map((r): OptionRow => {
    const o = read?.options.find((x) => x.key === r.key) ?? null;
    const clock = r.readyAt <= a.now ? "ready now" : `ready ${clockText(r.readyAt, a.now, a.timeZone).replace(/^at /, "")}`;
    const decided = decidedFor(a.decisions, r.key, a.peak.point.at);
    const same = !!decided && Date.parse(decided.issuedAt) === Date.parse(a.issuedAt);
    const counted = r.inTime && read?.before && o?.after ? fromTo(read.before.value, o.after.value, a.unit) : null;
    return {
      key: r.key,
      name: r.name,
      figure: counted,
      ready: r.inTime ? clock : `${clock}, too late`,
      weak: decided
        ? { text: `Decided ${clockText(Date.parse(decided.decidedAt), a.now, a.timeZone)}${same ? "" : ", on an earlier forecast"}`, tone: "decided" }
        : r.inTime && counted === null
          ? read || a.held?.state === "failed" || a.held === null
            ? { text: "Its effect is not counted", tone: "plain" }
            : null
          : counted
            ? weakOf(o!, r.example, { ...a, readyAt: r.readyAt, supplies: a.picked?.key === r.key ? a.picked.supplies : undefined })
            : null,
      can: counted !== null && !same,
    };
  });
}

/** What weakens an option that was counted: where patients go, who it keeps busy, and whether its size rests on an assumption. */
function weakOf(o: ForecastOption, example: boolean, a: { now: number; readyAt: number; supplies: readonly SupplyRead[] | undefined; supplyName?: (key: string) => string }): OptionRow["weak"] {
  const parts: string[] = [];
  if (o.to) parts.push(`To ${calmName(o.to.name)}, room for ${o.to.room}`);
  const uses = o.uses ?? [];
  const short = uses.length > 0 && a.supplies !== undefined && staffSaid({ from: new Date(a.readyAt).toISOString(), until: null, uses }, a.supplies, a.now).some((s) => s.state === "short");
  if (uses.length > 0) parts.push(`Needs ${uses.map((u) => `${u.amount} ${a.supplyName?.(u.supply) ?? u.supply}`).join(", ")}${short ? ", short on a shift" : ""}`);
  const assumed = example || o.assumed.length > 0;
  if (assumed) parts.push(example ? "example figures" : "size assumed");
  return parts.length > 0 ? { text: capital(parts.join(" · ")), tone: assumed || short ? "warn" : "plain" } : null;
}

/** "Divert ambulances" inside a sentence: "divert ambulances". An acronym keeps its capitals. */
export function inSentence(name: string): string {
  const second = name.charAt(1);
  const word = second !== "" && second === second.toLowerCase() && second !== second.toUpperCase();
  return word ? name.charAt(0).toLowerCase() + name.slice(1) : name;
}
