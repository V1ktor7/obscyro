import type { CountedFollow, CountedScenario, ForecastOption, ForecastOptions, PlacedAction } from "../forecast-models-api";
import type { SupplyRead } from "../supplies-api";
import { formatMetricValue } from "../twin-ui";
import type { TriedEvent } from "./events-ahead";
import { clockText } from "./site-levers";
import { wouldFire, type BandRule } from "./site-metric";

// ---------------------------------------------------------------------------
// The Scenario mode of the Network page: what a person builds, and how the
// page says what the server counted.
//
// The live page shows the network as it stands and what a model forecasts.
// Scenario mode is the same map and the same forecast, with a few declared
// actions set on it: "and if we did these?". A scenario is a list of action
// keys a person chose. The server counts it (A18); nothing here computes a
// figure of the network.
//
// A scenario is held by the page: it is gone when the page is left. What a
// person retains is a decision, recorded action by action (A17).
// ---------------------------------------------------------------------------

type Unit = Parameters<typeof formatMetricValue>[1];

/** A scenario a person is building: the actions they chose, in the order they added them. */
export interface ScenarioDraft {
  id: string;
  actions: string[];
  /** Where the person placed an action in time. One that is not here starts as soon as it can be ready, and stays. */
  placed?: Record<string, Place>;
}

/** When an action is in place, in milliseconds. `until` null: to the end of the forecast. */
export interface Place {
  from: number;
  until: number | null;
}

/** The scenarios built at one unit on one measure, and the one on screen. */
export interface WhatIf {
  drafts: ScenarioDraft[];
  shown: string;
  /** What hits: the same for every scenario, so that each is an answer to the same thing. */
  events?: TriedEvent[];
}

/** As many as the server counts in one request. */
export const SCENARIOS_MOST = 6;

/** A scenario is named by its place: A, B, C. */
export const letterOf = (index: number): string => String.fromCharCode(65 + index);

const nextId = (w: WhatIf): string => `s${Math.max(0, ...w.drafts.map((d) => Number(d.id.slice(1)) || 0)) + 1}`;

/** One empty scenario: where a what-if starts. */
export const startWhatIf = (): WhatIf => ({ drafts: [{ id: "s1", actions: [] }], shown: "s1" });

export const shownDraft = (w: WhatIf): ScenarioDraft => w.drafts.find((d) => d.id === w.shown) ?? w.drafts[0]!;

const without = (placed: Record<string, Place> | undefined, key: string): Record<string, Place> => Object.fromEntries(Object.entries(placed ?? {}).filter(([k]) => k !== key));

/** Adds an action to the scenario on screen, or takes it out. */
export function toggleAction(w: WhatIf, key: string): WhatIf {
  const shown = shownDraft(w);
  const actions = shown.actions.includes(key) ? shown.actions.filter((k) => k !== key) : [...shown.actions, key];
  // Taken out, it leaves its hours: put back, it starts as soon as it can.
  const placed = without(shown.placed, key);
  return { ...w, drafts: w.drafts.map((d) => (d === shown ? { ...d, actions, ...(d.placed ? { placed } : {}) } : d)) };
}

/** Places an action of the scenario on screen in time. Null: back to as soon as it can be ready. */
export function placeAction(w: WhatIf, key: string, place: Place | null): WhatIf {
  const shown = shownDraft(w);
  if (!shown.actions.includes(key)) return w;
  const others = without(shown.placed, key);
  return { ...w, drafts: w.drafts.map((d) => (d === shown ? { ...d, placed: place ? { ...others, [key]: place } : others } : d)) };
}

/**
 * An action let go over an hour of the timeline: added if it is not there, and
 * started at that hour, never before it can be ready. One that was already
 * placed keeps its end when it still comes after.
 */
export function dropIn(w: WhatIf, key: string, at: number, options: readonly Pick<ForecastOption, "key" | "leadHours">[], now: number): WhatIf {
  const was = shownDraft(w);
  const next = was.actions.includes(key) ? w : toggleAction(w, key);
  const earliest = now + (options.find((o) => o.key === key)?.leadHours ?? 0) * 3_600_000;
  const from = Math.max(earliest, Math.round(at / (15 * MINUTE)) * 15 * MINUTE);
  const until = was.placed?.[key]?.until ?? null;
  return placeAction(next, key, { from, until: until !== null && until > from ? until : null });
}

/** A new scenario that starts from the one on screen: "the same, and one more thing" is how two are compared. */
export function addScenario(w: WhatIf): WhatIf {
  if (w.drafts.length >= SCENARIOS_MOST) return w;
  const id = nextId(w);
  return { ...w, drafts: [...w.drafts, { ...shownDraft(w), id, actions: [...shownDraft(w).actions] }], shown: id };
}

/** Drops a scenario. The last one left is emptied instead: the mode always has one to build. */
export function discardScenario(w: WhatIf, id: string): WhatIf {
  if (w.drafts.length <= 1) return { ...startWhatIf(), ...(w.events ? { events: w.events } : {}) };
  const at = w.drafts.findIndex((d) => d.id === id);
  if (at < 0) return w;
  const drafts = w.drafts.filter((d) => d.id !== id);
  return { ...w, drafts, shown: w.shown === id ? drafts[Math.max(0, at - 1)]!.id : w.shown };
}

export const showScenario = (w: WhatIf, id: string): WhatIf => (w.drafts.some((d) => d.id === id) ? { ...w, shown: id } : w);

const MINUTE = 60_000;

/** What the server is asked to count: one set per scenario, each action by its key and, when it was placed, its hours in whole minutes. */
export const setsOf = (w: WhatIf): string[][] =>
  w.drafts.map((d) =>
    d.actions.map((key) => {
      const p = d.placed?.[key];
      return p ? `${key}@${Math.round(p.from / MINUTE)}${p.until === null ? "" : `~${Math.round(p.until / MINUTE)}`}` : key;
    }),
  );

/** "A · Divert ambulances and Open overflow stretchers", "B · Divert ambulances and 2 more", "C · no action yet". */
export function scenarioTitle(index: number, draft: ScenarioDraft, options: readonly Pick<ForecastOption, "key" | "name">[]): string {
  const names = draft.actions.map((k) => options.find((o) => o.key === k)?.name ?? k);
  const said = names.length === 0 ? "no action yet" : names.length <= 2 ? names.join(" and ") : `${names[0]} and ${names.length - 1} more`;
  return `${letterOf(index)} · ${said}`;
}

const plural = (n: number, unit: string): string => `${n} ${Math.abs(n) === 1 ? unit.replace(/s$/, "") : unit}`;

/** What an action changes, in words: units added to a measure, patients taken from one, people on a shift, a delivery. Null when it changes nothing counted here. */
export function changeSaid(o: Pick<ForecastOption, "changes" | "adds" | "sizeUnit">): string | null {
  if (o.adds) {
    const { by, kind, every, label } = o.adds;
    return kind === "stock" ? `${by} brought to “${label}”` : `${by} ${by === 1 ? "person" : "people"} for “${label}”, ${every ? "on every shift from then" : "on the shift furthest short"}`;
  }
  if (!o.changes) return null;
  return `${plural(Math.abs(o.changes.by), o.sizeUnit ?? "units")} ${o.changes.by > 0 ? "added to" : "taken from"} “${o.changes.label}”`;
}

/** Where the size of an action comes from, as a chip says it. Computed by a function of the project, or assumed. */
export interface Basis {
  kind: "computed" | "assumed";
  text: string;
}

export function basisOf(o: Pick<ForecastOption, "sizedBy" | "assumed">): Basis[] {
  const assumed = o.assumed.map((text): Basis => ({ kind: "assumed", text: `Assumed · ${text}` }));
  return o.sizedBy ? [{ kind: "computed", text: `Computed · function “${o.sizedBy.label}”` }, ...assumed] : assumed;
}

/** An action in the scenario on screen. */
export interface ScenarioAction {
  key: string;
  name: string;
  /** "Ready now", "Ready at 12:15", or the hours it was placed at: "From 14:00 to 18:00". Null when it is left out. */
  ready: string | null;
  /** "Decide by 11:00": the last moment for those hours. Null when it must be decided now, or when it is left out. */
  decideBy: string | null;
  /** True when the person placed it in time. */
  placed: boolean;
  /** Where its figures come from: said when they are an example. */
  example: boolean;
  /** The staff it keeps busy, held against what is planned. */
  staff: StaffSaid[];
  /** True when it is ready at once. */
  atOnce: boolean;
  /** "5 patients taken from “Stretchers occupied”". Null when it is left out. */
  says: string | null;
  basis: Basis[];
  /** Why it is not counted, when the server left it out. */
  left: string | null;
}

/**
 * The actions of a scenario as the panel lists them, each with what the server
 * found for it. An action the server left out stays listed, with why: taking it
 * out is the person's to do.
 */
export function scenarioActions(draft: ScenarioDraft, options: readonly ForecastOption[], counted: CountedScenario | null, now: number, timeZone?: string): ScenarioAction[] {
  return draft.actions.map((key) => {
    const o = options.find((x) => x.key === key);
    const left = counted?.left.find((l) => l.key === key)?.why ?? (o ? null : "It is no longer in this project's list, or it does not apply at this site.");
    const name = o?.name ?? counted?.left.find((l) => l.key === key)?.name ?? key;
    if (!o || left !== null || (!o.changes && !o.adds) || o.leadHours === null) return { key, name, ready: null, decideBy: null, placed: false, example: false, staff: [], atOnce: false, says: null, basis: [], left: left ?? o?.problem ?? "It has no figure here." };
    const put = draft.placed?.[key];
    const at = counted?.placed?.find((p) => p.key === key) ?? null;
    const clock = (t: number) => clockText(t, now, timeZone).replace(/^at /, "");
    const from = Math.max(put?.from ?? 0, now + o.leadHours * 3_600_000);
    const by = from - o.leadHours * 3_600_000;
    return {
      key,
      name,
      ready: put ? `From ${clock(from)}${put.until === null ? "" : ` to ${clock(put.until)}`}` : o.leadHours === 0 ? "Ready now" : `Ready ${clockText(from, now, timeZone)}`,
      decideBy: by - now < MINUTE ? null : `Decide by ${clock(by)}`,
      placed: !!put,
      example: o.stated === "example",
      staff: at ? staffSaid(at, counted?.supplies, now, timeZone) : [],
      atOnce: !put && o.leadHours === 0,
      says: changeSaid(o),
      basis: basisOf(o),
      left: null,
    };
  });
}

/** The staff an action keeps busy, held against what the hospital plans. */
export interface StaffSaid {
  state: "covered" | "short" | "unchecked";
  text: string;
}

/**
 * Whether there is somebody to carry an action out. With the staff planned, the
 * shifts it touches are read with the plan in place. Without, nothing is
 * checked, and that is said: an action that has nobody is not one that has enough.
 */
export function staffSaid(p: Pick<PlacedAction, "from" | "until" | "uses">, supplies: readonly SupplyRead[] | undefined, now: number, timeZone?: string): StaffSaid[] {
  return p.uses.map((u): StaffSaid => {
    const s = supplies?.find((x) => x.key === u.supply);
    const takes = `Takes ${u.amount} of “${s?.label ?? u.supply}”`;
    if (!s || !s.has || s.problem) return { state: "unchecked", text: `${takes}. Not checked: ${s?.problem ?? "nobody said how many are planned."}` };
    const [from, until] = [Date.parse(p.from), p.until === null ? Infinity : Date.parse(p.until)];
    const touched = s.shifts.filter((x) => Date.parse(x.to) > from && Date.parse(x.from) < until);
    const missing = touched.filter((x) => x.short && x.short.value > 0).sort((a, b) => b.short!.value - a.short!.value)[0];
    if (missing) return { state: "short", text: `${takes}. ${missing.short!.value} short on the ${missing.shift} shift from ${clockText(Date.parse(missing.from), now, timeZone).replace(/^at /, "")}, with this plan.` };
    return touched.some((x) => x.short === null) ? { state: "unchecked", text: `${takes}. Not checked on every shift: some have no figure.` } : { state: "covered", text: `${takes}. Enough are planned on every shift it touches.` };
  });
}

/** What a plan does over all the hours ahead, and not at the peak alone. */
export interface PlanSummary {
  /** Hours past the threshold, as forecast and with the plan. Null without a threshold. */
  past: { before: number; after: number } | null;
  /** The worst hour left, as forecast and with the plan. */
  worst: { before: { at: number; value: number }; after: { at: number; value: number } };
}

/** Read on the steps the server counted: hours are counted, and no figure is made. */
export function planSummary(steps: CountedScenario["steps"], rule: BandRule | null): PlanSummary | null {
  if (steps.length === 0) return null;
  const hours = steps.length > 1 ? (Date.parse(steps[1]!.at) - Date.parse(steps[0]!.at)) / 3_600_000 : 1;
  const low = !!rule && rule.op.startsWith("<");
  const worst = (pick: (s: CountedScenario["steps"][number]) => number) =>
    steps.reduce<{ at: number; value: number }>((w, s) => ((low ? pick(s) < w.value : pick(s) > w.value) ? { at: Date.parse(s.at), value: pick(s) } : w), { at: Date.parse(steps[0]!.at), value: pick(steps[0]!) });
  const past = (pick: (s: CountedScenario["steps"][number]) => number) => steps.filter((s) => rule && wouldFire(pick(s), rule)).length * hours;
  return {
    past: rule ? { before: past((s) => s.before.value), after: past((s) => s.after.value) } : null,
    worst: { before: worst((s) => s.before.value), after: worst((s) => s.after.value) },
  };
}

/** The first thing a plan asks for: the action to be decided soonest, and by when. Null when it holds none. */
export function firstToDecide(placed: readonly PlacedAction[] | undefined, now: number, timeZone?: string, past = false): string | null {
  const first = [...(placed ?? [])].sort((a, b) => Date.parse(a.decideBy) - Date.parse(b.decideBy))[0];
  if (!first) return null;
  const by = Date.parse(first.decideBy);
  if (past) return by - now < MINUTE ? `${first.name}: had to be decided at that moment` : `${first.name}: had to be decided by ${clockText(by, now, timeZone).replace(/^at /, "")}`;
  return by - now < MINUTE ? `${first.name}: to be decided now` : `${first.name}: decide by ${clockText(by, now, timeZone).replace(/^at /, "")}`;
}

/**
 * Whether an action can be put in a scenario: it has a figure, and it can be ready by the peak or, with the hours the
 * forecast still covers (`end`), before they are over. Too slow for this peak, it can answer the next one.
 */
const canServe = (o: ForecastOption, now: number, end: number | null): boolean => o.problem === null && (o.inTime === true || (end !== null && o.leadHours !== null && now + o.leadHours * 3_600_000 < end));

/** The actions that can still be added to a scenario. */
export const offered = (draft: ScenarioDraft, options: readonly ForecastOption[], now = 0, end: number | null = null): ForecastOption[] => options.filter((o) => canServe(o, now, end) && !draft.actions.includes(o.key));

/** Adds an action, or takes it out. One too slow for the peak is placed at the first hour it can be ready: left unplaced, it would answer nothing. */
export function toggleIn(w: WhatIf, key: string, options: readonly Pick<ForecastOption, "key" | "inTime" | "leadHours">[], now: number): WhatIf {
  const next = toggleAction(w, key);
  const o = options.find((x) => x.key === key);
  return o && o.inTime === false && o.leadHours !== null && shownDraft(next).actions.includes(key) ? placeAction(next, key, { from: now + o.leadHours * 3_600_000, until: null }) : next;
}

/** The actions of the list that cannot be added, each with why: too late for the peak, no delay declared, or no figure. */
export function notOffered(draft: ScenarioDraft, options: readonly ForecastOption[], now: number, timeZone?: string, end: number | null = null): { key: string; name: string; why: string }[] {
  return options
    .filter((o) => !draft.actions.includes(o.key) && !canServe(o, now, end))
    .map((o) => ({
      key: o.key,
      name: o.name,
      why:
        o.problem !== null
          ? o.problem
          : o.leadHours === null
            ? "It declares no delay, so it cannot be set against the peak."
            : `Ready ${clockText(now + o.leadHours * 3_600_000, now, timeZone)}, too late for this peak.`,
    }));
}

/** One line of the comparison: the forecast as it is, or a scenario. */
export interface CompareRow {
  /** The scenario's id. Null for the forecast with nothing done. */
  id: string | null;
  /** The forecast once events hit it, and nothing is done. */
  hit?: true;
  label: string;
  /** The forecast measure at the instant. */
  value: string;
  /** The same, as a number: what the bar of the line is drawn from. Null when the scenario has no figure. */
  amount: number | null;
  /** Each formula that follows the forecast, with its figure. */
  follows: { label: string; value: string }[];
  /** Said when the scenario has no figure of its own. */
  note: string | null;
}

const followsSaid = (follows: readonly CountedFollow[]): { label: string; value: string }[] =>
  follows.filter((f) => f.value !== null).map((f) => ({ label: f.label, value: String(f.value) }));

/**
 * The forecast with nothing done, then each scenario, in the order they were
 * built. Nothing is ranked: which is better is the person's to say.
 */
export function compareRows(w: WhatIf, counted: ForecastOptions, unit: Unit, past = false, calm?: number | null): CompareRow[] {
  // With events on it, what every scenario is held against is the forecast they hit. The forecast itself is given first.
  const hit = calm !== undefined;
  const is = hit ? "what the event leaves" : past ? "what happened" : "the forecast";
  if (!counted.before) return [];
  const before: CompareRow = { id: null, ...(hit ? { hit: true as const } : {}), label: hit ? "With the event, nothing done" : past ? "What happened" : "Nothing done", value: formatMetricValue(counted.before.value, unit), amount: counted.before.value, follows: followsSaid(counted.before.follows), note: null };
  return [
    ...(typeof calm === "number" ? [{ id: null, label: past ? "What happened" : "The forecast, without it", value: formatMetricValue(calm, unit), amount: calm, follows: [], note: null }] : []),
    before,
    ...w.drafts.map((d, i): CompareRow => {
      const s = counted.scenarios?.[i] ?? null;
      const label = scenarioTitle(i, d, counted.options);
      if (!s) return { id: d.id, label, value: "", amount: null, follows: [], note: "Being counted." };
      if (s.problem) return { id: d.id, label, value: "", amount: null, follows: [], note: s.problem };
      // With nothing counted, the scenario is the forecast itself.
      if (!s.after) return { id: d.id, label, value: before.value, amount: before.amount, follows: before.follows, note: d.actions.length === 0 ? `No action yet: it is ${is}.` : `None of its actions is counted: it is ${is}.` };
      return { id: d.id, label, value: formatMetricValue(s.after.value, unit), amount: s.after.value, follows: followsSaid(s.follows), note: s.left.length > 0 ? `${s.left.length} of its actions ${s.left.length === 1 ? "is" : "are"} not counted.` : null };
    }),
  ];
}

/** The chart of a scenario against the forecast: both lines over the steps ahead, on one scale. */
export interface ScenarioChart {
  width: number;
  height: number;
  /** "x,y x,y": the forecast as the model gave it, and with the scenario. */
  before: string;
  after: string;
  /** Where the threshold stands, when it is within the scale. */
  thresholdY: number | null;
  /** The instant aimed at: where the two values are read. */
  aim: { x: number; beforeY: number; afterY: number } | null;
  /** Where each action starts to count: "12:15". */
  starts: { x: number; label: string }[];
}

/**
 * Where the lines of the chart go. The scale holds the forecast's range, the
 * scenario and the threshold, so that "under its threshold" can be seen.
 */
export function scenarioChart(a: { steps: CountedScenario["steps"]; at: string; threshold: number | null; now: number; width?: number; height?: number; timeZone?: string }): ScenarioChart | null {
  const { steps } = a;
  if (steps.length < 2) return null;
  const [width, height] = [a.width ?? 316, a.height ?? 130];
  const pad = { left: 8, right: 8, top: 14, bottom: 18 };
  const times = steps.map((s) => Date.parse(s.at));
  const values = steps.flatMap((s) => [s.before.value, s.after.value]);
  if (a.threshold !== null) values.push(a.threshold);
  const [min, max] = [Math.min(...values), Math.max(...values)];
  const room = max - min || 1;
  const x = (t: number) => pad.left + ((width - pad.left - pad.right) * (t - times[0]!)) / (times[times.length - 1]! - times[0]! || 1);
  const y = (v: number) => pad.top + (height - pad.top - pad.bottom) * (1 - (v - min) / room);
  const line = (pick: (s: CountedScenario["steps"][number]) => number) => steps.map((s, i) => `${x(times[i]!).toFixed(1)},${y(pick(s)).toFixed(1)}`).join(" ");
  const aimed = steps.find((s) => s.at === a.at) ?? null;
  // An action starts to count at the first step it is ready at, when that is after the first step drawn.
  const starts: ScenarioChart["starts"] = [];
  const seen = new Set<string>(steps[0]!.ready);
  steps.forEach((s, i) => {
    const fresh = s.ready.filter((k) => !seen.has(k));
    if (fresh.length === 0) return;
    fresh.forEach((k) => seen.add(k));
    starts.push({ x: x(times[i]!), label: clockText(times[i]!, a.now, a.timeZone).replace(/^at /, "") });
  });
  return {
    width,
    height,
    before: line((s) => s.before.value),
    after: line((s) => s.after.value),
    thresholdY: a.threshold === null ? null : y(a.threshold),
    aim: aimed ? { x: x(Date.parse(aimed.at)), beforeY: y(aimed.before.value), afterY: y(aimed.after.value) } : null,
    starts,
  };
}

/** One action a scenario counts, with where its size comes from. */
export interface RestsOn {
  key: string;
  text: string;
  basis: Basis[];
}

/** What the figures of a scenario rest on: each action counted, its size, and where that size comes from. */
export function restsOn(counted: CountedScenario, options: readonly ForecastOption[]): RestsOn[] {
  return counted.of.flatMap((key) => {
    const o = options.find((x) => x.key === key);
    const said = o ? changeSaid(o) : null;
    return o && said ? [{ key, text: `${o.name}: ${said}`, basis: basisOf(o) }] : [];
  });
}

/** What no scenario counts, said every time: the limits of a count on a forecast. */
export const NOT_COUNTED = "The staff an action takes when its type names none, the supplies it uses, and ward beds: nothing here says them. Nothing is routed and no stay ends sooner: it is a count hour by hour, not a run of the engine.";

/** What applying a scenario did: the actions recorded as decisions, and those refused with the server's words. */
export interface Applied {
  recorded: string[];
  refused: { key: string; says: string }[];
  /** True when the model has forecast since: the figures on screen are no longer those the server keeps. */
  again: boolean;
}

/**
 * Records each counted action of a scenario as a decision, one after the
 * other. It stops when the model has forecast since: what follows would be
 * recorded on figures the person has not seen.
 */
export async function applyScenario(keys: readonly string[], record: (key: string) => Promise<unknown>, refusal: (err: unknown) => { says: string; again: boolean }): Promise<Applied> {
  const out: Applied = { recorded: [], refused: [], again: false };
  for (const key of keys) {
    try {
      await record(key);
      out.recorded.push(key);
    } catch (err) {
      const said = refusal(err);
      out.refused.push({ key, says: said.says });
      if (said.again) {
        out.again = true;
        break;
      }
    }
  }
  return out;
}

/** What was not recorded when a scenario was applied, one line each, with the server's words. Empty when everything was. */
export function refusedText(a: Applied, nameOf: (key: string) => string): string[] {
  const lines = a.refused.map((r) => `Not recorded, ${nameOf(r.key)}: ${r.says}`);
  return a.again ? [...lines, "The model has forecast since: the rest was not recorded. Read the new figures, then decide."] : lines;
}

// --- kept scenarios ----------------------------------------------------------------------------

/** What the page reads of a scenario kept on the server. */
type Kept = { id: string; actions: { key: string; name: string }[]; keptBy: string | null; keptAt: string };

/**
 * Opens a kept scenario: in the scenario on screen when it is still empty, in a
 * new one otherwise, so that what the person was building is not lost. When the
 * page already holds as many as the server counts, the one on screen takes it.
 */
export function openKept(w: WhatIf, keys: readonly string[]): WhatIf {
  const shown = shownDraft(w);
  if (shown.actions.length === 0 || w.drafts.length >= SCENARIOS_MOST) return { ...w, drafts: w.drafts.map((d) => (d === shown ? { ...d, actions: [...keys] } : d)) };
  const id = nextId(w);
  return { ...w, drafts: [...w.drafts, { id, actions: [...keys] }], shown: id };
}

/**
 * Puts the action picked in the panel of a site in a scenario of its own, to be
 * worked on. A scenario that already holds it alone is shown again. Null opens
 * the scenarios as they were left.
 */
export function testAction(w: WhatIf, key: string | null): WhatIf {
  if (key === null) return w;
  const same = w.drafts.find((d) => d.actions.length === 1 && d.actions[0] === key);
  if (same) return showScenario(w, same.id);
  const empty = w.drafts.find((d) => d.actions.length === 0);
  return openKept(empty ? showScenario(w, empty.id) : w, [key]);
}

/** The kept scenario that holds exactly the actions of a scenario, in their order. Null when none does. */
export function keptAs<K extends Pick<Kept, "actions">>(draft: ScenarioDraft, kept: readonly K[]): K | null {
  return kept.find((k) => k.actions.length === draft.actions.length && k.actions.every((a, i) => a.key === draft.actions[i])) ?? null;
}

export interface KeptRow {
  id: string;
  /** Its actions, by the name each had when it was kept. */
  title: string;
  /** "Kept at 09:15 by A person". */
  when: string;
  /** True when the scenario on screen holds exactly these actions. */
  shown: boolean;
}

/** The kept scenarios as the panel lists them. None carries a figure: a kept scenario is a list of actions. */
export function keptRows(kept: readonly Kept[], draft: ScenarioDraft, now: number, timeZone?: string): KeptRow[] {
  const on = keptAs(draft, kept);
  return kept.map((k) => ({
    id: k.id,
    title: k.actions.map((a) => a.name).join(" + "),
    when: `Kept ${clockText(Date.parse(k.keptAt), now, timeZone)}${k.keptBy ? ` by ${k.keptBy}` : ""}`,
    shown: k === on,
  }));
}
