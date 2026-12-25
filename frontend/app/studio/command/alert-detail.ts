import type { FeedAhead, TwinAlert } from "@/lib/platform-api";

import { duration } from "../alert-feed-state";
import type { AroundUnit, CountedFigure, ForecastAround, ForecastDecision, ForecastOption, ForecastOptions, ShownForecast } from "../forecast-models-api";
import { formatMetricValue } from "../twin-ui";
import { decidedFor } from "./forecast-decisions";
import { whenText } from "./site-forecast";
import { clockText, spanText, type LeverBoard, type Peak } from "./site-levers";

// ---------------------------------------------------------------------------
// One alert, opened beside the map: what the network page says of it. No
// screen here.
//
// An alert used to be a line in a list: a click selected its site and the
// reading went on in the inspector. Opened, it now holds its own account, in
// four parts a person reads in order: what is measured now, what a shown
// model forecasts ahead, where there is room around it at that hour, and what
// the establishment declared it can do before the peak.
//
// Nothing is computed here: this file words what the page read. The measure
// now is the twin's reading, the forecast is a shown model's (C6), the room
// around is counted by the server (A19) and so is what each action would
// change (A16). Measured and forecast are never said in the same words.
//
// What this never says: which action to take. The units around come nearest
// first and the actions soonest first: a reading order, not a recommendation.
// A transfer names the unit the server counted it to (the nearest with room):
// that is what its figure assumes, and it is said as such.
// ---------------------------------------------------------------------------

type Unit = "percent" | "ratio" | "count" | "number" | "hours";

const plain = (n: number): string => n.toLocaleString("en-CA", { maximumFractionDigits: 2 });
const patients = (n: number): string => `${plain(n)} ${n === 1 ? "patient" : "patients"}`;

/**
 * What the explorer says on its button while it is folded: the open alerts
 * first, counted, since an alert is where the work often starts. The panel
 * stays folded on arrival, so the count has to be readable without opening it.
 */
export function railLabel(open: number, ahead = 0): string {
  return `${alertsTab(open, ahead)} · explorer · layers · views`;
}

/**
 * The tab of the alerts: "Alerts", "Alerts · 53", "Alerts · 53 · 2 ahead".
 * The first number is what was measured; what a forecast raised ahead is
 * counted beside it and named, never added to it.
 */
export function alertsTab(open: number, ahead = 0): string {
  return ["Alerts", open > 0 ? String(open) : null, ahead > 0 ? `${ahead} ahead` : null].filter(Boolean).join(" · ");
}

/**
 * An alert raised ahead, in the shape the detail reads an alert: its unit, the
 * severity and the words of its rule. Its value is what a model forecast, and
 * the detail never prints it as a reading.
 */
export function aheadAsAlert(a: FeedAhead): TwinAlert {
  return {
    id: a.id,
    unitInstanceId: a.unitId,
    ruleId: null,
    severity: a.severity,
    metric: a.metric,
    value: a.likely,
    message: a.message,
    recommendation: a.recommendation,
    status: "open",
    createdAt: a.openedAt,
  };
}

/**
 * The action types the rule behind an alert names, by key: what its detail
 * lists, and no other. Null when the alert has no rule, when the rule is gone,
 * or when it names none: every action type that applies is then listed.
 */
export function listedBy(rules: readonly { id: string; actionKeys?: readonly string[] | null }[], ruleId: string | null): readonly string[] | null {
  if (!ruleId) return null;
  const keys = rules.find((r) => r.id === ruleId)?.actionKeys ?? null;
  return keys && keys.length > 0 ? keys : null;
}

const PASSES: Record<string, string> = { ">": "past", ">=": "at or past", "<": "under", "<=": "at or under", "==": "at" };

/** "at 15:00, in 5 h 40 min", "Fri 09:00, in 1 d 3 h", and "in the hour running" once the step has begun. */
export function crossesWhen(a: Pick<FeedAhead, "crossesAt" | "step">, now: number, timeZone?: string): string {
  const at = Date.parse(a.crossesAt);
  if (!Number.isFinite(at)) return "at a time that could not be read";
  if (at <= now) return a.step === "day" ? "today" : "in the hour running";
  return `${instantText(at, a.step, now, timeZone)}, in ${spanText(at - now)}`;
}

export interface AheadHead {
  /** "Raised ahead 20 min ago · 5 h 40 min of notice then". */
  raised: string;
  /** "Likely past 100% at 15:00, in 5 h 20 min". */
  crosses: string;
  /** "104% · 94% to 114%": what the model gave for that step. */
  value: string;
  /** "Chronos-2, forecast made 15 min ago". */
  by: string;
}

/** What the detail of an alert raised ahead says under its message: all of it a forecast, and said as one. */
export function aheadHead(a: FeedAhead, unit: Unit, now: number, timeZone?: string): AheadHead {
  const opened = Date.parse(a.openedAt);
  const made = Date.parse(a.issuedAt);
  const raised = Number.isFinite(opened) ? `Raised ahead ${duration(now - opened)} ago` : "Raised ahead";
  return {
    raised: `${raised} · ${spanText(a.noticeHours * 3_600_000)} of notice then`,
    crosses: `Likely ${PASSES[a.op] ?? "past"} ${formatMetricValue(a.threshold, unit)} ${crossesWhen(a, now, timeZone)}`,
    value: `${formatMetricValue(a.likely, unit)} · ${formatMetricValue(a.low, unit)} to ${formatMetricValue(a.high, unit)}`,
    by: `${a.model.label}${Number.isFinite(made) ? `, forecast made ${duration(now - made)} ago` : ""}`,
  };
}

/** One line of the list for an alert raised ahead: when it is likely, and which model said so. */
export function aheadLine(a: Pick<FeedAhead, "crossesAt" | "step" | "model">, now: number, timeZone?: string): string {
  return `likely past its threshold ${crossesWhen(a, now, timeZone)} · ${a.model.label}`;
}

/** "Opened 83 d ago by the rule on “Stretcher occupancy”". Without a date, only what opened it. */
export function openedText(alert: Pick<TwinAlert, "createdAt" | "ruleId">, measureLabel: string, now: number): string {
  const opened = alert.createdAt ? Date.parse(alert.createdAt) : NaN;
  const since = Number.isFinite(opened) ? `Opened ${duration(now - opened)} ago` : "Open";
  // An alert whose rule was removed since is still open: it says what it reads, not a rule that is gone.
  return alert.ruleId ? `${since} by the rule on “${measureLabel}”` : `${since}, on “${measureLabel}”`;
}

/** "z −3.8": how many spreads a value is from the usual level of its unit. */
export const zText = (z: number): string => `z ${z < 0 ? "−" : "+"}${Math.abs(z).toFixed(1)}`;

/** What the page holds of what is around a unit at an instant. */
export type AroundHeld = { key: string; state: "reading" } | { key: string; state: "failed" } | { key: string; state: "read"; around: ForecastAround };

/**
 * The unit, the measure, the instant and the forecast an answer was read for:
 * what tells a stale answer from the one on screen. `at` is null when the
 * question is about now.
 */
export const aroundKey = (unitId: string, metric: string, at: number | null, issuedAt: string | null): string => `${unitId}|${metric}|${at ?? "now"}|${issuedAt ?? ""}`;

/** The instant the detail speaks about, as a clock says it: "at 15:00", "Sun 09:00", "now". */
export function instantText(at: number | null, step: "hour" | "day", now: number, timeZone?: string): string {
  if (at === null) return "now";
  return step === "day" ? whenText(at, "day", timeZone) : clockText(at, now, timeZone);
}

export interface NowSaid {
  /** "192%". Null when the page holds no reading of the measure at the site. */
  value: string | null;
  /** "Counted over 53, “Functional stretchers”". Null when the measure is one count, or nothing reads what it is counted over. */
  over: string | null;
  /** "Read 1 h ago". Null when the reading does not say when it was true. */
  read: string | null;
}

/** "Now · measured": the reading, what it is counted over, and how old it is. */
export function nowSaid(a: { value: number | null; unit: Unit; here: AroundUnit | null }): NowSaid {
  const value = a.here?.now?.value ?? a.value;
  const over = a.here?.over ?? null;
  const age = a.here?.now?.ageSeconds ?? null;
  return {
    value: value === null ? null : formatMetricValue(value, a.unit),
    over: over ? `Counted over ${plain(over.value)}${over.label ? `, “${over.label}”` : ""}` : null,
    read: age === null ? null : `Read ${duration(age * 1000)} ago`,
  };
}

/** What the heading of "Ahead · forecast" says without being opened. */
export function aheadSummary(a: { forecast: Pick<ShownForecast, "step"> | null; peak: Peak | null; unit: Unit; now: number; timeZone?: string }): { text: string; past: boolean } {
  if (!a.forecast) return { text: "no forecast shown", past: false };
  if (!a.peak) return { text: "stays under its threshold", past: false };
  return { text: `${formatMetricValue(a.peak.point.likely, a.unit)} ${instantText(a.peak.point.at, a.forecast.step, a.now, a.timeZone)}`, past: true };
}

/** What the heading of "Around it" says without being opened. `room` is true when at least one unit has room. */
export function aroundSummary(around: Pick<ForecastAround, "placed" | "units" | "withRoom">, when: string): { text: string; room: boolean } {
  if (!around.placed) return { text: "no place on the map", room: false };
  if (around.units.length === 0) return { text: "no other unit reports it", room: false };
  if (around.units.every((u) => u.room === null)) return { text: `${around.units.length} nearby, room not counted`, room: false };
  return { text: around.withRoom === 0 ? `none with room ${when}` : `${around.withRoom} with room ${when}`, room: around.withRoom > 0 };
}

export interface AroundRow {
  id: string;
  name: string;
  /** "6 km". */
  km: string;
  /** "79% at 15:00" for a forecast, "74% now" for a reading. Null when the unit has neither. */
  value: string | null;
  /** What `value` is: a shown model's forecast for the instant, or the twin's last reading. */
  on: "forecast" | "measured" | null;
  /** "room for 5", "no room". Null when no room could be counted. */
  room: string | null;
  hasRoom: boolean;
  /** Why no room is counted, when none is. */
  why: string | null;
}

/** The units around, nearest first, as the server listed them: what each is at, and the room that leaves. */
export function aroundRows(around: Pick<ForecastAround, "units">, unit: Unit, when: string): AroundRow[] {
  return around.units.map((u): AroundRow => {
    const value = u.ahead ? `${formatMetricValue(u.ahead.value, unit)} ${when}` : u.now ? `${formatMetricValue(u.now.value, unit)} now` : null;
    return {
      id: u.id,
      name: u.name,
      km: u.km === null ? "" : `${plain(u.km)} km`,
      value,
      on: u.ahead ? "forecast" : u.now ? "measured" : null,
      room: u.room === null ? null : u.room === 0 ? "no room" : `room for ${plain(u.room)}`,
      hasRoom: (u.room ?? 0) >= 1,
      why: u.room === null ? u.why : null,
    };
  });
}

/**
 * What the forecast becomes: "260% → 241% at 15:00". What follows from it
 * (patients beyond, staff needed) is read in the site's panel and in Scenario
 * mode, where each figure has its line.
 */
function countedText(before: CountedFigure, after: CountedFigure, unit: Unit, when: string): string {
  return `${formatMetricValue(before.value, unit)} → ${formatMetricValue(after.value, unit)} ${when}`;
}

export interface OptionCard {
  key: string;
  name: string;
  /** "Ready now", "Ready at 12:15", "Too late". */
  chip: string;
  /** `ready`: in place at once. `later`: in time, after a delay. `late`: after the peak. */
  tone: "ready" | "later" | "late";
  /** "260% → 241% at 15:00": as forecast, then with the action. Null when there is no figure. */
  counted: string | null;
  /** For a transfer with a figure: "5 patients to Hôpital de Verdun · 6 km, the nearest with room". Null otherwise. */
  sent: string | null;
  /** Why there is no figure, or what the row says of its delay when nothing was counted. */
  says: string | null;
  /** Only what can be ready, has a figure and was not already recorded on this forecast can be picked. */
  canPick: boolean;
  /** True when it was already retained for this peak. */
  decided: boolean;
}

/**
 * The actions of the project set against the peak, soonest first, each with
 * what the server counted of it. `options` is null while nothing was counted:
 * the cards then say when each would be ready and no figure.
 */
export function optionCards(a: {
  board: Pick<LeverBoard, "rows">;
  options: ForecastOptions | null;
  decisions: readonly ForecastDecision[];
  forecast: Pick<ShownForecast, "issuedAt">;
  peakAt: number;
  unit: Unit;
  when: string;
  canPick: boolean;
}): OptionCard[] {
  const before = a.options?.before ?? null;
  return a.board.rows.map((r): OptionCard => {
    const option = a.options?.options.find((o) => o.key === r.key) ?? null;
    const decided = decidedFor(a.decisions, r.key, a.peakAt);
    const onThisForecast = !!decided && Date.parse(decided.issuedAt) === Date.parse(a.forecast.issuedAt);
    const figure = r.inTime && before && option?.after ? option.after : null;
    const ready = r.says.split(" · ")[0]!;
    return {
      key: r.key,
      name: r.name,
      chip: r.inTime ? ready : "Too late",
      tone: !r.inTime ? "late" : ready === "Ready now" ? "ready" : "later",
      counted: figure ? countedText(before!, figure, a.unit, a.when) : null,
      sent: figure ? sentText(option!) : null,
      says: figure ? null : !r.inTime ? `${ready}: after the peak.` : option ? (option.problem ?? "It has no figure here.") : null,
      canPick: a.canPick && !!figure && !onThisForecast,
      decided: !!decided,
    };
  });
}

/** Where a transfer is counted to, and for how many: "5 patients to Hôpital de Verdun · 6 km, the nearest with room". */
function sentText(o: Pick<ForecastOption, "to" | "size">): string | null {
  if (!o.to || o.size === null) return null;
  return `${patients(o.size)} to ${o.to.name} · ${o.to.km === null ? "" : `${plain(o.to.km)} km, `}the nearest with room`;
}

/** What an opened alert puts on the map: a tag under each unit around, and the line of the transfer picked. */
export interface AroundOnMap {
  /** The unit the alert is about. */
  from: string;
  /** One per unit around that has something to say: "79% at 15:00 · room for 5". */
  tags: { unitId: string; text: string; room: boolean }[];
  /** The transfer picked: where it is counted to, and what the line carries ("5 patients"). Null when what is picked is not a transfer. */
  sent: { to: string; text: string } | null;
}

/**
 * The same account as the detail, for the map: the units around in the words
 * of their rows, and the transfer picked. Null when nothing was read around
 * and no transfer is picked: the map then shows nothing more.
 */
export function aroundOnMap(a: { unitId: string; around: Pick<ForecastAround, "units"> | null; unit: Unit; when: string; picked: Pick<ForecastOption, "to" | "size"> | null }): AroundOnMap | null {
  const tags = a.around
    ? aroundRows(a.around, a.unit, a.when)
        .filter((r) => r.value !== null)
        .map((r) => ({ unitId: r.id, text: r.room ? `${r.value} · ${r.room}` : r.value!, room: r.hasRoom }))
    : [];
  const sent = a.picked?.to && a.picked.size !== null ? { to: a.picked.to.id, text: patients(a.picked.size) } : null;
  return tags.length === 0 && !sent ? null : { from: a.unitId, tags, sent };
}

/** "All 3 together: 171% at 15:00 · …". Null when fewer than two actions were counted at once. */
export function togetherSaid(options: ForecastOptions | null, unit: Unit, when: string): string | null {
  const t = options?.together;
  if (!t || !options?.before) return null;
  const lead = t.of.length === 2 ? "Both together" : `All ${t.of.length} together`;
  return `${lead}: ${countedText(options.before, t.after, unit, when)}.`;
}

/** How far ahead the peak is, for the line under the heading: "in 5 h 45 min". Empty for the step running. */
export const aheadText = (peak: Peak): string => (peak.aheadMs === 0 ? "" : `in ${spanText(peak.aheadMs)}`);
