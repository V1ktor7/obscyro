import type { ForecastDecision, ShownForecast } from "../forecast-models-api";
import { formatMetricValue } from "../twin-ui";
import { pointsAhead } from "./site-forecast";
import { clockText, leverBoard, peakAhead, type SiteLevers } from "./site-levers";
import type { BandRule } from "./site-metric";

// ---------------------------------------------------------------------------
// A decision taken on a forecast, as the network page words and draws it. No
// screen here.
//
// A person picks one of the actions counted on a forecast and records it
// (A17). The server keeps what it counted then: the forecast as it was, and
// the action with its figures. Once the instant the decision was taken for has
// come, it also gives what the twin held of the measure then.
//
// This file words a recorded decision for the inspector, and places on the
// timeline what was picked, what was decided, and the other actions that can
// still be ready. Nothing is computed here, and nothing is subtracted: what
// was measured is written beside what was expected. A change measured after a
// decision is not its effect.
// ---------------------------------------------------------------------------

type Unit = "percent" | "ratio" | "count" | "number" | "hours";
const UNITS: readonly string[] = ["percent", "ratio", "count", "number", "hours"];
const unitOf = (u: string): Unit => (UNITS.includes(u) ? (u as Unit) : "number");

/** Where the recording of a decision stands. `again` says the figures are being read again, because the forecast changed. */
export type Recording = { state: "idle" } | { state: "recording" } | { state: "refused"; says: string; again: boolean };

/**
 * What a refused recording says. A refusal of the server is said in its own
 * words: it knows why. A forecast made again is read again by the page, and the
 * person is told the figures will change under their eyes.
 */
export function refusalOf(err: unknown): Extract<Recording, { state: "refused" }> {
  const code = typeof err === "object" && err !== null && "code" in err ? String((err as { code: unknown }).code) : "";
  const said = code && err instanceof Error ? err.message.trim() : "";
  return {
    state: "refused",
    says: said || "The decision could not be recorded: the server did not answer. Nothing was kept.",
    again: code === "FORECAST_MADE_AGAIN",
  };
}

/** How many decisions the inspector lists under a forecast: the latest ones. */
export const DECISIONS_SHOWN = 3;

/**
 * The latest decision that retained an action for the forecast step holding an
 * instant, or null. `decisions` are those of one measure, most recent first.
 */
export function decidedFor(decisions: readonly ForecastDecision[], action: string, at: number): ForecastDecision | null {
  return (
    decisions.find((d) => {
      const aimed = Date.parse(d.aimedAt);
      return d.action.key === action && aimed <= at && at < aimed + d.stepSeconds * 1000;
    }) ?? null
  );
}

/**
 * The actions of a scenario, parted: those already recorded for the step of
 * the peak, and those left to record. Read from the decisions of the unit, so
 * that what was recorded in two goes, or from the site's panel, counts.
 */
export function partDecided(actions: readonly string[], decisions: readonly ForecastDecision[], at: number): { recorded: ForecastDecision[]; left: string[] } {
  const recorded: ForecastDecision[] = [];
  const left: string[] = [];
  for (const key of actions) {
    const d = decidedFor(decisions, key, at);
    if (d) recorded.push(d);
    else left.push(key);
  }
  return { recorded, left };
}

/** The decisions taken on one measure, as the list gives them: most recent first. */
export function decisionsOf(decisions: readonly ForecastDecision[] | null | undefined, metric: string): ForecastDecision[] {
  return (decisions ?? []).filter((d) => d.metric.key === metric);
}

/**
 * Why a reading is set beside what was expected, and no difference is written.
 * True of every decision measured, so it is said once, behind the fold of the
 * list, and not under each of them. Its last clause stays on screen (below).
 */
export const BESIDE_NOT_SUBTRACTED = "What was measured is set beside what was expected, not subtracted from it: a change measured after a decision is not its effect.";

/**
 * The short form of it, on screen under the list whenever a decision in it was
 * measured: what a reading set beside a decision does not say.
 */
export const NOT_ITS_EFFECT = "A change measured after a decision is not its effect.";

// ---------------------------------------------------------------------------
// What happens once a decision is recorded, step by step.
// ---------------------------------------------------------------------------

/** Where a step stands: it happened, it is for a person to do now, it has not come, or its hour passed and nothing here says whether it was done. */
export type StepState = "done" | "now" | "ahead" | "passed";

export interface DecisionStep {
  key: string;
  label: string;
  value: string;
  state: StepState;
}

type Followed = Pick<ForecastDecision, "action" | "aimedAt" | "decidedAt" | "decidedBy" | "readyAt" | "metric" | "measured" | "counted">;

/** What was expected at the peak, already worded: as forecast, then with the actions, and the range of the second. */
export interface Expected {
  before: string;
  after: string;
  range?: string | null;
}

/** How long after the peak the page may still be waiting for the reading: it reads the decisions again every five minutes. */
const READ_AGAIN_MS = 6 * 60_000;
/** For an action that is ready at once, how long starting it is still said to be the thing to do when its peak is already running. */
const START_FOR_MS = 60 * 60_000;

/**
 * What a recorded decision sets in motion, and what it does not: it was
 * decided, a person starts it (nothing is sent from here), it should be in
 * place, the peak comes with what was expected of it, and what was measured
 * is set beside that, with the time it was read.
 *
 * Several decisions taken together are followed together: one line says when
 * each is due. What is expected at the peak is then the figure of the whole,
 * as the server counted it (`expected`), and never a sum made here. One
 * decision among others taken for the same peak says its figure is its own
 * (`amongOthers`): the others are not in it.
 */
export function decisionSteps(
  decisions: readonly Followed[],
  now: number,
  { expected, amongOthers = false, timeZone }: { expected?: Expected | null; amongOthers?: boolean; timeZone?: string } = {},
): DecisionStep[] {
  if (decisions.length === 0) return [];
  const clock = (t: number) => clockText(t, now, timeZone);
  const first = decisions[0]!;
  const aimed = Date.parse(first.aimedAt);
  const unit = unitOf(first.metric.unit);
  const said = (v: number) => formatMetricValue(v, unit);
  const readies = [...decisions].sort((a, b) => Date.parse(a.readyAt) - Date.parse(b.readyAt));
  const lastReady = Date.parse(readies[readies.length - 1]!.readyAt);
  const decidedAt = Math.max(...decisions.map((d) => Date.parse(d.decidedAt)));
  const approvers = Array.from(new Set(decisions.map((d) => d.action.approver).filter(Boolean)));
  const own = decisions.length === 1 ? first.counted.option.after : null;
  const figures: Expected | null = expected ?? (own ? { before: said(first.counted.before.value), after: said(own.value), range: `${said(own.low)} to ${said(own.high)}` } : null);
  // What adds staff or supplies changes neither the peak nor the measure: it is followed for what it adds.
  const adds = decisions.length === 1 ? (first.counted.option.adds ?? null) : null;
  const alone = !expected && amongOthers ? " with it alone" : "";
  // Taken in two goes, or by two people: each hour with the name that goes with it.
  const taken = Array.from(new Set([...decisions].sort((a, b) => Date.parse(a.decidedAt) - Date.parse(b.decidedAt)).map((d) => `${clock(Date.parse(d.decidedAt))}${d.decidedBy ? ` by ${d.decidedBy}` : ""}`)));
  const last: DecisionStep[] = adds
    ? [
        { key: "adds", label: "Adds", value: `${adds.by} ${adds.kind === "stock" ? "brought" : adds.by === 1 ? "person" : "people"} for “${adds.label}”`, state: lastReady > now ? "ahead" : "passed" },
        { key: "update", label: "Then change what there is", value: "nothing here knows whether it came", state: lastReady > now ? "ahead" : "now" },
      ]
    : [
        {
          key: "peak",
          label: `Peak ${clock(aimed)}`,
          value: figures ? `${figures.before} → ${figures.after} expected${alone}${figures.range ? `, ${figures.range}` : ""}` : "",
          state: aimed > now ? "ahead" : "passed",
        },
        measuredStep(first, { aimed, decidedAt, now, said, clock }),
      ];
  return [
    { key: "decided", label: "Decided", value: taken.join(", "), state: "done" },
    {
      key: "start",
      label: "Start it with your team",
      value: approvers.length > 0 ? `approval: ${approvers.join(", ")}` : "nothing is sent from here",
      // Until the peak: nothing tells the page whether it was started, so it keeps saying that it is to be.
      state: now < Math.max(lastReady, aimed, decidedAt + START_FOR_MS) ? "now" : "passed",
    },
    ...readies.map((d): DecisionStep => {
      const ready = Date.parse(d.readyAt);
      const when = ready <= Date.parse(d.decidedAt) ? "at once" : clock(ready);
      return { key: `ready:${d.action.key}`, label: decisions.length === 1 ? "Should be in place" : d.action.name, value: decisions.length === 1 ? when : `due ${when}`, state: ready > now ? "ahead" : "passed" };
    }),
    ...last,
  ];
}

/**
 * The last step. The server gives the last reading made at or before the peak,
 * however old: its time is written with it, and one read before the decision
 * was taken is said to be, and is not ticked.
 */
function measuredStep(d: Followed, a: { aimed: number; decidedAt: number; now: number; said: (v: number) => string; clock: (t: number) => string }): DecisionStep {
  const step = (value: string, state: StepState): DecisionStep => ({ key: "measured", label: "Measured", value, state });
  if (!d.measured) return a.aimed > a.now ? step("shown here after the peak", "ahead") : a.now < a.aimed + READ_AGAIN_MS ? step("being read", "ahead") : step("no reading was kept", "passed");
  if (d.measured.value === null) return step("the measure had no value then", "passed");
  const read = Date.parse(d.measured.recordedAt);
  return read < a.decidedAt ? step(`${a.said(d.measured.value)}, read ${a.clock(read)}, before the decision`, "passed") : step(`${a.said(d.measured.value)}, read ${a.clock(read)}`, "done");
}

// ---------------------------------------------------------------------------
// The lanes of the timeline.
// ---------------------------------------------------------------------------

/** "decide by 09:20", "decide now", and for a plan on the past, the same once it is over. */
export function decideSaid(by: number, now: number, past: boolean, timeZone?: string): string {
  const at = clockText(by, now, timeZone).replace(/^at /, "");
  if (past) return by - now < 60_000 ? "decided at that moment" : `decided by ${at}`;
  return by - now < 60_000 ? "decide now" : `decide by ${at}`;
}

/** An action on a row of its own. In a scenario it can be placed in time. */
export interface PlanItem {
  key: string;
  name: string;
  /** When it is in place: as soon as it is ready, or the hour it was placed at. */
  readyAt: number;
  /** When it stops. Left out or null: at the end of the forecast. */
  until?: number | null;
  /** Its delay, and the last moment to decide it: to be in place at the peak or, in a scenario, at its own hour. */
  leadMs?: number;
  decideBy?: number;
  /** Somebody is missing to carry it out, with the plan in place. */
  short?: boolean;
}

/** What the timeline is given to draw under a forecast. */
export interface TimelinePlan {
  /** The peak of the forecast drawn: the start of its step, and how long a step is. Null when it passes no threshold. */
  peak: { at: number; stepMs: number } | null;
  /** The action picked in the inspector and not recorded yet. */
  picked: { key: string; name: string; readyAt: number } | null;
  /** The other actions that can be ready before the peak. */
  others: readonly PlanItem[];
  /** The decisions recorded on the measure drawn. */
  decisions: readonly ForecastDecision[];
  /** In Scenario mode, the letter of the scenario on screen: `others` are then its actions, and nothing is picked. */
  scenario?: string | null;
  /** The measure with the actions of that scenario counted, step by step, or with the one picked. Null when none is counted. */
  curve?: { stepMs: number; points: { at: number; value: number }[] } | null;
  /** In Scenario mode, the forecast once the events set on it have hit, step by step, before any action. */
  hit?: { stepMs: number; points: { at: number; value: number }[] } | null;
  /** The plan starts from a moment behind now: what had to be decided is said as over. */
  past?: boolean;
}

/**
 * What the timeline is given for the measure it draws at a unit: the peak of
 * its forecast, the action picked on it, the other actions that would be ready
 * before that peak if decided now, and the decisions recorded on that measure.
 *
 * Without a peak there is nothing to be ready for: no pick and no other action
 * is given, only what was decided. An action is "ready in time" by its declared
 * delay alone, as in the inspector's list. An action already decided for the
 * step of the peak is drawn as that decision, and no longer among the others.
 */
export function timelinePlan(a: {
  /** The forecast shown for the measure drawn, or null. */
  forecast: Pick<ShownForecast, "origin" | "step" | "low" | "likely" | "high"> | null;
  rule: BandRule | null;
  levers: SiteLevers | undefined;
  /** The key of the action picked on that measure, or null. */
  picked: string | null;
  /** That action counted alone on the forecast, step by step, once the server gave it. */
  pickedSteps?: readonly { at: string; after: { value: number } }[] | null;
  /** The decisions recorded on that measure. */
  decisions: readonly ForecastDecision[];
  /** In Scenario mode: the scenario on screen, by its letter and the keys of its actions. */
  scenario?: { letter: string; actions: readonly string[]; placed?: Record<string, { from: number; until: number | null }>; short?: readonly string[]; counted?: { of: readonly string[]; placed?: readonly unknown[]; steps: readonly { at: string; after: { value: number } }[] } | null } | null;
  /** In Scenario mode: the forecast given is the one events have hit. */
  hit?: boolean;
  now: number;
}): TimelinePlan {
  const peak = a.forecast ? peakAhead(a.forecast, a.rule, a.now) : null;
  const all = peak && a.levers?.state === "read" ? leverBoard(a.levers.types, peak, a.now).rows : [];
  const rows = all.filter((r) => r.inTime);
  const bar = (r: { key: string; name: string; readyAt: number }): PlanItem => ({ key: r.key, name: r.name, readyAt: r.readyAt, leadMs: r.readyAt - a.now, ...(peak ? { decideBy: peak.point.at - (r.readyAt - a.now) } : {}) });
  const picked = rows.find((r) => r.key === a.picked) ?? null;
  const decided = (key: string) => !!peak && decidedFor(a.decisions, key, peak.point.at) !== null;
  // A scenario draws its own actions, in the order they were added, and no pick. One already decided for the peak is
  // drawn as that decision, and no longer as an action of the scenario.
  if (a.scenario) {
    const { placed, short } = a.scenario;
    // Placed, an action is drawn where the person put it, and never before it can be ready.
    const chosen = a.scenario.actions
      .filter((key) => !decided(key))
      .flatMap((key) => (placed?.[key] ? all : rows).filter((r) => r.key === key))
      .map((r): PlanItem => {
        const from = Math.max(r.readyAt, placed?.[r.key]?.from ?? 0);
        return { key: r.key, name: r.name, readyAt: from, until: placed?.[r.key]?.until ?? null, leadMs: r.readyAt - a.now, decideBy: from - (r.readyAt - a.now), ...(short?.includes(r.key) ? { short: true } : {}) };
      });
    return {
      peak: peak && a.forecast ? { at: peak.point.at, stepMs: a.forecast.step === "day" ? 86_400_000 : 3_600_000 } : null,
      picked: null,
      others: chosen,
      decisions: a.decisions,
      scenario: a.scenario.letter,
      hit: a.hit && a.forecast ? { stepMs: a.forecast.step === "day" ? 86_400_000 : 3_600_000, points: pointsAhead(a.forecast, a.now).map((p) => ({ at: p.at, value: p.likely })) } : null,
      // Only a scenario that counts an action has a line of its own: an empty one is the forecast itself.
      curve:
        a.forecast && a.scenario.counted && (a.scenario.counted.of.length > 0 || (a.scenario.counted.placed?.length ?? 0) > 0)
          ? { stepMs: a.forecast.step === "day" ? 86_400_000 : 3_600_000, points: a.scenario.counted.steps.map((s) => ({ at: Date.parse(s.at), value: s.after.value })) }
          : null,
    };
  }
  const stepMs = a.forecast?.step === "day" ? 86_400_000 : 3_600_000;
  return {
    peak: peak ? { at: peak.point.at, stepMs } : null,
    picked: picked ? bar(picked) : null,
    ...(picked && a.pickedSteps && a.pickedSteps.length > 0 ? { curve: { stepMs, points: a.pickedSteps.map((s) => ({ at: Date.parse(s.at), value: s.after.value })) } } : {}),
    others: rows.filter((r) => r !== picked && !decided(r.key)).map(bar),
    decisions: a.decisions,
  };
}

export interface LaneBar {
  key: string;
  kind: "picked" | "decided" | "review" | "other" | "scenario" | "event";
  x: number;
  width: number;
  /** What is written on the bar, cut to what the lane has room for. */
  label: string;
  /** The whole of it, for the pointer and a screen reader. */
  title: string;
  /** The last moment to decide it, on the axis. Absent when that is now, or off the axis. */
  decideX?: number;
  /** For a bar that can be moved: where it stands in time, and its delay. */
  at?: { from: number; until: number | null; leadMs: number };
  short?: boolean;
}

export interface DecisionLanes {
  /** What was picked or decided, and the review that follows a decision. */
  picked: LaneBar[];
  /** The other actions, one row each. */
  others: LaneBar[];
  /** How many other actions were left out for want of rows. */
  more: number;
  /** Where the peak stands on the axis. Null when there is none, or it is off the axis. */
  peakX: number | null;
  /** The letter of the scenario whose actions the second lane holds, in Scenario mode. */
  scenario: string | null;
}

/** Rows the lane of the other actions may take, and those a plan may: what a person builds is drawn further than a list. */
export const OTHER_ROWS = 3;
export const PLAN_ROWS = 5;
/** The width one character takes at the lane's font size, for cutting a label. */
const CHAR = 6.1;

const cut = (text: string, room: number): string => {
  const fits = Math.floor(room / CHAR);
  if (text.length <= fits) return text;
  return fits >= 4 ? `${text.slice(0, fits - 1).trimEnd()}…` : "";
};

/**
 * Where the plan stands on the timeline's axis, from `start` to `end`, drawn
 * between `x0` and `x1`. Null when there is nothing to draw.
 *
 * A pick runs from when the action would be ready to the peak. A decision
 * runs from when its action is ready to the instant it was taken for, then its
 * review holds the step of that instant: where what is measured is set beside
 * what was expected. Another action runs, in grey, from when it would be ready
 * to the end of the axis.
 */
export function decisionLanes(a: TimelinePlan & { /** Where the plan stops, when the axis goes further. */ last?: number; start: number; end: number; now: number; x0: number; x1: number; timeZone?: string }): DecisionLanes | null {
  const { start, end, now, x0, x1 } = a;
  if (end <= start) return null;
  const x = (t: number) => x0 + (x1 - x0) * Math.max(0, Math.min(1, (t - start) / (end - start)));
  const clock = (t: number) => clockText(t, now, a.timeZone);
  const on = (from: number, to: number) => to > start && from < end;
  const bar = (key: string, kind: LaneBar["kind"], from: number, to: number, text: string, title: string, least: number): LaneBar => {
    const left = x(from);
    const width = Math.max(least, x(to) - left);
    // A label may run past its bar, but not past the axis. On a lane that holds several bars it is cut again below.
    return { key, kind, x: left, width, label: cut(text, x1 - left - 18), title };
  };
  /** The bars of one lane, each label cut so that it never runs into the bar that starts after it. */
  const onOneLane = (bars: { bar: LaneBar; text: string }[]): LaneBar[] =>
    bars.map(({ bar: b, text }) => {
      const next = bars.map((o) => o.bar.x).filter((left) => left > b.x + 0.5).sort((p, q) => p - q)[0];
      return { ...b, label: cut(text, (next ?? x1) - b.x - 18) };
    });

  const picked: { bar: LaneBar; text: string }[] = [];
  // Oldest first, so that the latest decision is drawn over the ones before it.
  for (const d of [...a.decisions].reverse()) {
    const aimed = Date.parse(d.aimedAt);
    const ready = Date.parse(d.readyAt);
    const stepMs = d.stepSeconds * 1000;
    if (!on(Math.min(ready, aimed), aimed + stepMs)) continue;
    // Placed with an end, it is drawn to it: the review stays at the instant it was taken for.
    const until = Math.max(aimed, ready);
    picked.push({
      text: d.action.name,
      bar: bar(d.id, "decided", ready, until, d.action.name, `${d.action.name}: decided ${clock(Date.parse(d.decidedAt))}, ready ${clock(ready)}, for the forecast ${clock(aimed)}.`, 3),
    });
    const measured = d.measured && d.measured.value !== null ? formatMetricValue(d.measured.value, unitOf(d.metric.unit)) : null;
    const after = d.counted.option.after;
    const expected = after ? formatMetricValue(after.value, unitOf(d.metric.unit)) : null;
    picked.push({
      text: "Review",
      bar: bar(
        `${d.id}:review`,
        "review",
        until,
        Math.max(until, aimed + stepMs),
        "Review",
        measured && expected
          ? `Review ${clock(aimed)}: ${measured} measured, beside ${expected} expected with ${d.action.name}. Not subtracted: a change after a decision is not its effect.`
          : `Review ${clock(aimed)}: what is measured then is set beside what was expected with ${d.action.name}.`,
        6,
      ),
    });
  }
  if (a.peak && a.picked && on(a.picked.readyAt, a.peak.at + a.peak.stepMs)) {
    picked.push({
      text: a.picked.name,
      bar: bar(
        `pick:${a.picked.key}`,
        "picked",
        a.picked.readyAt,
        Math.max(a.picked.readyAt, a.peak.at),
        a.picked.name,
        `${a.picked.name}: picked, not recorded. Ready ${clock(a.picked.readyAt)}, before the peak ${clock(a.peak.at)}.`,
        3,
      ),
    });
  }

  const listed = a.peak ? a.others.filter((o) => o.readyAt < end) : [];
  const bare = (t: number) => clock(t).replace(/^at /, "");
  /** "decide by 09:20", or that it is now. */
  const by = (o: PlanItem): string => (o.decideBy === undefined ? `ready ${clock(o.readyAt)}` : decideSaid(o.decideBy, now, a.past === true, a.timeZone));
  // The mark is left out where it would stand on the words: they say the hour already.
  const mark = (o: PlanItem, b: LaneBar) => {
    if (o.decideBy === undefined || o.decideBy - now < 60_000 || o.decideBy >= end) return {};
    const at = x(o.decideBy);
    return at > b.x - 5 && at < b.x + 16 + b.label.length * CHAR ? {} : { decideX: at };
  };
  const marked = (o: PlanItem, b: LaneBar): LaneBar => ({ ...b, ...mark(o, b) });
  const scenario = a.scenario ?? null;
  const others = listed
    .slice(0, scenario ? PLAN_ROWS : OTHER_ROWS)
    .map((o) =>
      scenario
        ? {
            ...marked(o, bar(`scenario:${o.key}`, "scenario", o.readyAt, Math.min(end, o.until ?? a.last ?? end), `${o.name} · ${by(o)}`, `${o.name}: in scenario ${scenario}, not decided. In place from ${bare(o.readyAt)}${o.until ? ` to ${bare(o.until)}` : ""}: ${by(o)}.`, 28)),
            at: { from: o.readyAt, until: o.until ?? null, leadMs: o.leadMs ?? Math.max(0, o.readyAt - now) },
            ...(o.short ? { short: true } : {}),
          }
        : marked(o, bar(`other:${o.key}`, "other", o.readyAt, end, `${o.name} · ${by(o)}`, `${o.name}: not picked. Ready ${clock(o.readyAt)} if it were decided now; ${by(o)} to be in place at the peak.`, 3)),
    );

  if (picked.length === 0 && others.length === 0) return null;
  const peakX = a.peak && a.peak.at > start && a.peak.at < end ? x(a.peak.at) : null;
  return { picked: onOneLane(picked), others, more: Math.max(0, listed.length - (scenario ? PLAN_ROWS : OTHER_ROWS)), peakX, scenario: scenario && others.length > 0 ? scenario : null };
}

/**
 * The actions that can be ready and are not drawn, because the lane holds only
 * so many rows: a limit of the drawing, said on screen. Null when all are drawn.
 */
export function moreText(lanes: Pick<DecisionLanes, "more">): string | null {
  if (lanes.more <= 0) return null;
  return `${lanes.more} more action${lanes.more === 1 ? " that can be ready is" : "s that can be ready are"} not drawn.`;
}

/** The sentence that says what the two lanes hold: behind the fold under the timeline. */
export function lanesText(lanes: DecisionLanes): string {
  const decided = lanes.picked.some((b) => b.kind === "decided");
  const pick = lanes.picked.some((b) => b.kind === "picked");
  const parts: string[] = [];
  if (pick) parts.push("the action picked runs from when it would be ready to the peak");
  if (decided) parts.push("a recorded decision runs from when its action is ready to the instant it was taken for, then its review sets what is measured beside what was expected");
  if (lanes.scenario) {
    parts.push(`the actions of scenario ${lanes.scenario} run from when each is in place, and a block can be dragged to another hour or stretched by its end${lanes.more > 0 ? ` (${lanes.more} more not drawn)` : ""}; none of them is decided`);
  } else if (lanes.others.length > 0) {
    // "Other" than what was retained: with nothing picked or decided, they are simply the actions.
    const which = pick || decided ? "the other actions" : "the actions";
    parts.push(`${which} that can be ready in time are in grey, from when each would be ready${lanes.more > 0 ? ` (${lanes.more} more not drawn)` : ""}`);
    if (!pick && !decided) parts.push("none is picked");
  }
  const said = parts.join("; ");
  return ` Under the forecast: ${said}. A person decides: nothing is triggered in the establishment's systems.`;
}
