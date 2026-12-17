import type { StaffUse, Stated } from "./action-types.js";
import { ToolError } from "./analyst-tools.js";
import { followsOf } from "./forecast-follows.js";
import { changedReads, type CountedFollow, type Figure, type ForecastOptions, type MeasureChange } from "./forecast-options.js";
import { stepAt, type ForecastRead, type FunctionReads, type FunctionType } from "./function-types.js";
import type { SupplyRead } from "./supplies.js";
import type { MetricDef } from "./twin-metrics.js";

// ---------------------------------------------------------------------------
// A scenario counted on a forecast: several declared actions, taken together.
//
// `optionsOf` (A16) counts each action type alone on the forecast of a measure,
// at one instant. A person comparing ways to answer a forecast peak wants to
// set a few of them side by side: "divert the ambulances and open the overflow
// stretchers" against "those two, and move patients up". That is a scenario: a
// set of actions a person chose, counted at once.
//
// It is the same count. Each action keeps the size `optionsOf` found for it,
// and the change reaches the forecast measure through the twin's own
// definitions. What is added here is time: a person places each action, from an
// hour to another, and the forecast is given step by step with each counted
// while it is in place. It is never in place before its delay allows: placed
// sooner, it starts when it can be ready. Not placed, it starts then and stays.
//
// What this does not do:
//   no run          nothing is simulated: no patient is routed, no stay ends
//                   sooner, and an action is not counted on another's effect;
//   no ranking      scenarios come in the order they were asked for;
//   no memory       a scenario is not kept here. What a person retains is a
//                   decision, recorded action by action (forecast-decisions.ts).
// ---------------------------------------------------------------------------

type Def = Pick<MetricDef, "key" | "label" | "unit" | "numerator" | "denominator">;

/** The most scenarios one request may ask for, and the most actions in one. */
export const SCENARIO_SETS_MOST = 6;
export const SCENARIO_ACTIONS_MOST = 12;

/** One step of the forecast ahead: as the model gave it, and with the actions ready by then. */
export interface ScenarioStep {
  /** When the step starts. */
  at: string;
  before: Figure;
  after: Figure;
  /** The actions counted at that step, by their keys. */
  ready: string[];
}

/** An action a person put in a scenario, and where in time. Instants in milliseconds. */
export interface Asked {
  key: string;
  /** When it should be in place. Absent: as soon as it can be ready. */
  from?: number;
  /** When it stops. Absent: it stays to the end of the forecast. */
  until?: number;
}

/** An action as it is counted: from when it is in place, and to when. */
export interface Placed {
  key: string;
  from: number;
  until: number | null;
}

/** Whether an action is in place at a step. The running step counts what is ready at once. */
export const inPlace = (p: Placed, at: number, now: number): boolean => p.from - now <= Math.max(0, at - now) && (p.until === null || at < p.until);

export interface PlacedAction {
  key: string;
  name: string;
  from: string;
  /** Null: to the end of the forecast. */
  until: string | null;
  /** The last moment it can be decided to be in place at `from`: its delay taken off. */
  decideBy: string;
  /** Whether it is in place at the instant the scenario is counted at. */
  atInstant: boolean;
  stated: Stated | null;
  uses: StaffUse[];
}

export interface CountedScenario {
  /** The actions counted at the instant: each has a figure and is in place then. */
  of: string[];
  /** The actions asked for and left out, each with why. */
  left: { key: string; name: string | null; why: string }[];
  /** Every action that is counted at some step, where it stands in time, in the order it was added. */
  placed: PlacedAction[];
  /** The forecast measure at the instant with the actions in place then. Null when the scenario holds none that is counted. */
  after: Figure | null;
  /** Each formula that follows the forecast, run again with them. */
  follows: CountedFollow[];
  /** What the figures assume, in words. */
  assumed: string[];
  /** The forecast ahead, step by step, each action counted from the step it would be ready at. */
  steps: ScenarioStep[];
  /** Why nothing is counted, when the forecast or a read refuses. */
  problem: string | null;
  /** What will be missing with them (supplies.ts), without its hours. Absent when it was not asked for. */
  supplies?: SupplyRead[];
}

/** How one action of a set is written: its key, then where it is placed, in whole minutes since 1970: "divert@29433000~29433360". */
export const SETS_TEXT = /^[a-z0-9,|@~-]*$/;
const ONE = /^[a-z0-9-]+(?:@\d{1,9}(?:~\d{1,9})?)?$/;
/** Whether every action of a text is written that way. Read one by one: a single pattern over the whole text could be made to run for ever. */
export const setsReadable = (text: string): boolean => text.split(/[,|]/).every((one) => one === "" || ONE.test(one));

/** The sets of actions a request names: "a,b@29433000|c" is two scenarios, the second action of the first placed in time. An empty set is a scenario with no action yet. */
export function readSets(text: string | undefined): Asked[][] {
  if (text === undefined) return [];
  return text.split("|").map((set) => {
    const byKey = new Map<string, Asked>();
    for (const one of set.split(",")) {
      const [key = "", when] = one.trim().split("@");
      if (!key || byKey.has(key)) continue;
      const [from, until] = (when ?? "").split("~").map((m) => (m ? Number(m) * 60_000 : undefined));
      byKey.set(key, { key, ...(from === undefined ? {} : { from }), ...(until === undefined ? {} : { until }) });
    }
    return [...byKey.values()];
  });
}

const figure = (s: { low: number; likely: number; high: number }): Figure => ({ value: s.likely, low: s.low, high: s.high });

/**
 * The actions `asked` for, counted together on the forecast `options` was
 * counted on: the same unit, measure and instant.
 *
 * An action is counted when `optionsOf` gave it a figure and it would be ready
 * by the instant. Any other is left out and said, never counted at a guess.
 */
export async function scenarioOf(a: {
  options: ForecastOptions;
  /** The actions, by key alone when they are not placed. */
  asked: readonly (string | Asked)[];
  functions: readonly FunctionType[];
  defs: readonly Def[];
  unit: { id: string; name: string };
  metric: string;
  at: Date;
  reads: FunctionReads;
  /** The reads that hold at an hour, when events strike the forecast (event-types.ts): the actions are counted on what they leave. */
  readsAt?: (at: number) => FunctionReads;
  now?: Date;
}): Promise<CountedScenario> {
  const { options, functions, defs, unit, metric, at } = a;
  const readsAt = a.readsAt ?? (() => a.reads);
  const now = (a.now ?? new Date()).getTime();
  const none = (problem: string | null, left: CountedScenario["left"] = []): CountedScenario => ({ of: [], left, placed: [], after: null, follows: [], assumed: [], steps: [], problem });
  if (!options.before) return none(options.problem);

  const kept: (Placed & { name: string; leadMs: number; /** Null for what adds staff or supplies: the measure stays as it is. */ change: MeasureChange | null; assumed: string[]; stated: Stated | null; uses: StaffUse[] })[] = [];
  const left: CountedScenario["left"] = [];
  const seen = new Set<string>();
  for (const one of a.asked) {
    const { key, from, until } = typeof one === "string" ? { key: one, from: undefined, until: undefined } : one;
    if (seen.has(key)) continue;
    seen.add(key);
    const o = options.options.find((x) => x.key === key);
    if (!o) left.push({ key, name: null, why: "It is not in this project's list, or it does not apply at this site." });
    else if (o.problem !== null || (!o.changes && !o.adds)) left.push({ key, name: o.name, why: o.problem ?? "It has no figure here." });
    else if (o.leadHours === null) left.push({ key, name: o.name, why: "It declares no delay, so it cannot be said to be ready by then." });
    // Placed by a person, it may start after the instant and count on the hours that follow. Not placed, it is there to answer that instant.
    else if (o.inTime !== true && from === undefined) left.push({ key, name: o.name, why: `It needs ${o.leadHours} h once it is decided: too late for that instant.` });
    else {
      const leadMs = o.leadHours * 3_600_000;
      // Never in place before it can be ready: placed sooner, it starts then.
      const start = Math.max(now + leadMs, from ?? 0);
      if (until !== undefined && until <= start) left.push({ key, name: o.name, why: "It would end before it can be in place." });
      else kept.push({ key, name: o.name, from: start, until: until ?? null, leadMs, change: o.changes ? { measure: o.changes.measure, by: o.changes.by } : null, assumed: o.assumed, stated: o.stated ?? null, uses: o.uses ?? [] });
    }
  }
  // A scenario with nothing counted is the forecast itself: there is no figure of its own to give.
  if (kept.length === 0) return none(null, left);

  const through = (keys: readonly string[], hour: number) =>
    changedReads(
      readsAt(hour),
      defs,
      unit,
      kept.flatMap((k) => (keys.includes(k.key) && k.change ? [k.change] : [])),
    );
  try {
    // What adds staff or supplies answers the hours ahead and not the instant alone: it is counted wherever it stands.
    const there = kept.filter((k) => k.change === null || inPlace(k, at.getTime(), now));
    const all = through(there.map((k) => k.key), at.getTime());
    const [base, changed] = await Promise.all([readsAt(at.getTime()).forecast(unit.id, metric), all.forecast(unit.id, metric)]);
    const aimed = changed ? stepAt(changed, at.getTime()) : null;
    if (!base || !aimed) return none("The forecast gives no value for that instant.", left);
    const follows = await followsOf(functions, unit, metric, at, all, new Date(now));

    // Step by step: an action changes nothing while it is not in place.
    const stepMs = base.step === "day" ? 86_400_000 : 3_600_000;
    const origin = Date.parse(base.origin);
    // By the reads of the hour, then by the actions there: with no event, the reads are the same at every hour.
    const forecasts = new Map<FunctionReads, Map<string, ForecastRead | null>>();
    const steps: ScenarioStep[] = [];
    for (let h = 0; h < base.likely.length; h += 1) {
      const start = origin + h * stepMs;
      // A step that is over is not ahead.
      if (start + stepMs <= now) continue;
      const before = stepAt(base, start);
      // A step the model left without a value is not filled in.
      if (!before) continue;
      const ready = kept.filter((k) => inPlace(k, start, now)).map((k) => k.key);
      let after: ReturnType<typeof stepAt> = before;
      if (ready.length > 0) {
        const id = ready.join(",");
        const hour = readsAt(start);
        const held = forecasts.get(hour) ?? new Map<string, ForecastRead | null>();
        forecasts.set(hour, held);
        if (!held.has(id)) held.set(id, await through(ready, start).forecast(unit.id, metric));
        const f = held.get(id);
        after = f ? stepAt(f, start) : null;
        if (!after) continue;
      }
      steps.push({ at: new Date(start).toISOString(), before: figure(before), after: figure(after), ready });
    }

    return {
      of: there.map((k) => k.key),
      left,
      placed: kept.map((k) => ({
        key: k.key,
        name: k.name,
        from: new Date(k.from).toISOString(),
        until: k.until === null ? null : new Date(k.until).toISOString(),
        decideBy: new Date(k.from - k.leadMs).toISOString(),
        atInstant: there.includes(k),
        stated: k.stated,
        uses: k.uses,
      })),
      after: figure(aimed),
      follows: follows.map((f) => ({ key: f.key, label: f.label, value: f.value, low: f.low, high: f.high, problem: f.problem })),
      assumed: [...new Set(kept.flatMap((k) => k.assumed))],
      steps,
      problem: null,
    };
  } catch (err) {
    // A refusal is something the screen says. A failure of ours is not dressed up as one.
    if (!(err instanceof ToolError)) throw err;
    return none(err.message, left);
  }
}
