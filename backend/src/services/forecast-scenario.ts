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
// definitions. What is added here is time: an action changes nothing before it
// can be ready, so the forecast is given step by step, with each action counted
// from the first step it would be ready at if it were decided now.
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

export interface CountedScenario {
  /** The actions counted: each has a figure and would be ready by the instant if it were decided now. */
  of: string[];
  /** The actions asked for and left out, each with why. */
  left: { key: string; name: string | null; why: string }[];
  /** The forecast measure at the instant with every counted action. Null when none is counted. */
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

/** The sets of action keys a request names: "a,b|c" is two scenarios. An empty set is a scenario with no action yet. */
export function readSets(text: string | undefined): string[][] {
  if (text === undefined) return [];
  return text.split("|").map((set) => [
    ...new Set(
      set
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean),
    ),
  ]);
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
  asked: readonly string[];
  functions: readonly FunctionType[];
  defs: readonly Def[];
  unit: { id: string; name: string };
  metric: string;
  at: Date;
  reads: FunctionReads;
  now?: Date;
}): Promise<CountedScenario> {
  const { options, functions, defs, unit, metric, at, reads } = a;
  const now = (a.now ?? new Date()).getTime();
  const none = (problem: string | null, left: CountedScenario["left"] = []): CountedScenario => ({ of: [], left, after: null, follows: [], assumed: [], steps: [], problem });
  if (!options.before) return none(options.problem);

  const kept: { key: string; leadMs: number; /** Null for what adds staff or supplies: the measure stays as it is. */ change: MeasureChange | null; assumed: string[] }[] = [];
  const left: CountedScenario["left"] = [];
  for (const key of new Set(a.asked)) {
    const o = options.options.find((x) => x.key === key);
    if (!o) left.push({ key, name: null, why: "It is not in this project's list, or it does not apply at this site." });
    else if (o.problem !== null || (!o.changes && !o.adds)) left.push({ key, name: o.name, why: o.problem ?? "It has no figure here." });
    else if (o.leadHours === null) left.push({ key, name: o.name, why: "It declares no delay, so it cannot be said to be ready by then." });
    else if (o.inTime !== true) left.push({ key, name: o.name, why: `It needs ${o.leadHours} h once it is decided: too late for that instant.` });
    else kept.push({ key, leadMs: o.leadHours * 3_600_000, change: o.changes ? { measure: o.changes.measure, by: o.changes.by } : null, assumed: o.assumed });
  }
  // A scenario with nothing counted is the forecast itself: there is no figure of its own to give.
  if (kept.length === 0) return none(null, left);

  const through = (keys: readonly string[]) =>
    changedReads(
      reads,
      defs,
      unit,
      kept.flatMap((k) => (keys.includes(k.key) && k.change ? [k.change] : [])),
    );
  try {
    const all = through(kept.map((k) => k.key));
    const [base, changed] = await Promise.all([reads.forecast(unit.id, metric), all.forecast(unit.id, metric)]);
    const aimed = changed ? stepAt(changed, at.getTime()) : null;
    if (!base || !aimed) return none("The forecast gives no value for that instant.", left);
    const follows = await followsOf(functions, unit, metric, at, all, new Date(now));

    // Step by step: an action changes nothing before it can be ready.
    const stepMs = base.step === "day" ? 86_400_000 : 3_600_000;
    const origin = Date.parse(base.origin);
    const forecasts = new Map<string, ForecastRead | null>();
    const steps: ScenarioStep[] = [];
    for (let h = 0; h < base.likely.length; h += 1) {
      const start = origin + h * stepMs;
      // A step that is over is not ahead.
      if (start + stepMs <= now) continue;
      const before = stepAt(base, start);
      // A step the model left without a value is not filled in.
      if (!before) continue;
      const ready = kept.filter((k) => k.leadMs <= Math.max(0, start - now)).map((k) => k.key);
      let after: ReturnType<typeof stepAt> = before;
      if (ready.length > 0) {
        const id = ready.join(",");
        if (!forecasts.has(id)) forecasts.set(id, await through(ready).forecast(unit.id, metric));
        const f = forecasts.get(id);
        after = f ? stepAt(f, start) : null;
        if (!after) continue;
      }
      steps.push({ at: new Date(start).toISOString(), before: figure(before), after: figure(after), ready });
    }

    return {
      of: kept.map((k) => k.key),
      left,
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
