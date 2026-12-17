import { z } from "zod";

import type { CountedFollow, ForecastOption, ForecastOptions } from "./forecast-options.js";
import { SCENARIO_ACTIONS_MOST, type CountedScenario } from "./forecast-scenario.js";
import type { ShownForecast } from "./forecast-trial.js";
import { Recorded, ToolError, obj, pick, type AnalystContext, type AnalystTool } from "./analyst-tools.js";
import type { LiveMeasure, LiveUnit } from "./live-reading.js";
import { isShort, type SupplyRead } from "./supplies.js";
import { compareOp, type TwinAlertOp } from "./twin.js";

// ---------------------------------------------------------------------------
// Plans: what a person may do about a peak that is forecast, counted by the
// program and set out by the analyst.
//
// The analyst could read the network as it stands and nothing of what comes.
// Asked for a plan, it had nothing to build one on. Two tools give it that:
//
//   forecast_ahead  the peak a shown model forecasts at a unit, the threshold
//                   it passes, and each action the project declared with what it
//                   would change there and whether it can be ready in time;
//   count_plans     up to three sets of those actions, each counted at once.
//
// Every figure is the one the Network page counts (`optionsOf`, `scenarioOf`).
// The model chooses which actions go together and explains; it computes
// nothing, it ranks nothing, and a person decides.
// ---------------------------------------------------------------------------

type Rule = { metric: string; op: TwinAlertOp; threshold: number };

/** What the plan tools read of the project. Absent where an exchange makes no plan. */
export interface PlanReads {
  /** The zone of the person who asks: an hour is said on their clock. */
  zone: string;
  forecasts(unitId: string): Promise<ShownForecast[]>;
  rules(): Promise<readonly Rule[]>;
  /** The count the Network page shows, at a unit and an instant, with each set counted at once. */
  count(a: { unitId: string; metric: string; at: Date; sets: string[][] }): Promise<{ options: ForecastOptions; scenarios: CountedScenario[]; supplies?: SupplyRead[] }>;
}

export const PLANS_MOST = 3;
const STEP_MS = { hour: 3_600_000, day: 86_400_000 } as const;

export interface PeakAhead {
  at: Date;
  low: number;
  likely: number;
  high: number;
  inHours: number;
  /** Whether the likely value passes the threshold. False when no rule watches the measure. */
  passes: boolean;
}

/** The rule that fires first on a measure, as the map colours by it. */
export function ruleOn(rules: readonly Rule[], metric: string): Rule | null {
  const own = rules.filter((r) => r.metric === metric);
  if (own.length === 0) return null;
  const highIsBad = own[0]!.op.startsWith(">");
  return own.reduce((best, r) => ((highIsBad ? r.threshold < best.threshold : r.threshold > best.threshold) ? r : best));
}

/** The worst step still ahead: the one furthest on the bad side, the first of equals. Null when nothing is ahead. */
export function peakOf(f: Pick<ShownForecast, "origin" | "step" | "low" | "likely" | "high">, rule: Rule | null, now: Date): PeakAhead | null {
  const step = STEP_MS[f.step];
  const lowIsBad = rule?.op.startsWith("<") ?? false;
  let worst: PeakAhead | null = null;
  for (let h = 0; h < f.likely.length; h++) {
    const at = Date.parse(f.origin) + h * step;
    const [low, likely, high] = [f.low[h], f.likely[h], f.high[h]];
    if (!(at + step > now.getTime()) || typeof low !== "number" || typeof likely !== "number" || typeof high !== "number") continue;
    if (worst && (lowIsBad ? likely >= worst.likely : likely <= worst.likely)) continue;
    worst = { at: new Date(at), low, likely, high, inHours: Math.max(0, at - now.getTime()) / 3_600_000, passes: rule ? compareOp(rule.op, likely, rule.threshold) : false };
  }
  return worst;
}

const clock = (at: Date, zone: string): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: zone, weekday: "long", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);

/** A figure as the screen writes it: whole percents, one decimal at most otherwise. */
const rounded = (v: number, unit: string): number => (unit === "percent" || unit === "count" ? Math.round(v) : Math.round(v * 10) / 10);

interface Aimed {
  unit: LiveUnit;
  measure: LiveMeasure;
  forecast: ShownForecast;
  rule: Rule | null;
  peak: PeakAhead;
  plan: PlanReads;
}

/** The unit, the measure and the peak a call is about, or why there is none. */
async function aim(ctx: AnalystContext, input: { unit: string; measure?: string }, now: Date): Promise<Aimed> {
  const plan = ctx.plan;
  if (!plan) throw new ToolError("No forecast can be read in this exchange.");
  const live = await ctx.live();
  if (live.units.length === 0) throw new ToolError("This twin has no unit.");
  const unit = pick(live.units, input.unit, "unit");
  const forecasts = await plan.forecasts(unit.id);
  if (forecasts.length === 0) throw new ToolError(`No model that may be shown forecasts anything at ${unit.name}: nothing can be said of the hours ahead there, and no plan can be counted. unit_now reads what is measured.`);
  const named = forecasts.map((f) => live.measures.find((m) => m.key === f.metric)).filter((m): m is LiveMeasure => !!m);
  if (named.length === 0) throw new ToolError(`What is forecast at ${unit.name} is not a measure this twin defines any more.`);
  if (!input.measure && named.length > 1) throw new ToolError(`Several measures are forecast at ${unit.name}. Say which: ${named.map((m) => m.label).join(", ")}.`);
  const key = input.measure ? pick(named.map((m) => ({ id: m.key, name: m.label })), input.measure, "forecast measure").id : named[0]!.key;
  const forecast = forecasts.find((f) => f.metric === key)!;
  const rule = ruleOn(await plan.rules(), key);
  const peak = peakOf(forecast, rule, now);
  if (!peak) throw new ToolError(`The last forecast at ${unit.name} is over: nothing is forecast from now.`);
  return { unit, measure: named.find((m) => m.key === key)!, forecast, rule, peak, plan };
}

/** True when an action moves the figure the wrong way: an event declared as an action type, or a closure. */
const worsens = (o: Pick<ForecastOption, "after">, before: { value: number }, rule: Rule | null): boolean =>
  !!o.after && (rule?.op.startsWith("<") ? o.after.value < before.value : o.after.value > before.value);

const followsOf = (follows: readonly CountedFollow[]) => follows.filter((f) => f.value !== null).map((f) => ({ what: f.label, value: Math.round(f.value! * 10) / 10 }));

function heading(a: Aimed, now: Date) {
  const last = new Date(Date.parse(a.forecast.origin) + a.forecast.likely.length * STEP_MS[a.forecast.step]);
  return {
    unit: a.unit.name,
    measure: a.measure.label,
    measured_in: a.measure.unit,
    asked_at: clock(now, a.plan.zone),
    forecast: { by: a.forecast.model.label, made: clock(new Date(a.forecast.issuedAt), a.plan.zone), covers_until: clock(last, a.plan.zone), hours_ahead: Math.round((last.getTime() - now.getTime()) / 3_600_000) },
    alert_threshold: a.rule ? { when: a.rule.op, value: a.rule.threshold } : null,
    peak: {
      at: clock(a.peak.at, a.plan.zone),
      in_hours: Math.round(a.peak.inHours),
      likely: rounded(a.peak.likely, a.measure.unit),
      between: [rounded(a.peak.low, a.measure.unit), rounded(a.peak.high, a.measure.unit)],
      passes_the_threshold: a.peak.passes,
    },
  };
}

/** What will be missing, for the model: what is needed, what there is, where that figure comes from, and the worst of it. */
export const suppliesSaid = (list: readonly SupplyRead[] | undefined, zone: string) =>
  (list ?? []).map((s) => ({
    what: s.label,
    ...(s.has ? { what_there_is_comes_from: s.has.basis === "example" ? "an EXAMPLE typed to try the screen, not a real figure" : s.has.basis === "measured" ? "the twin's reading" : "a person who reported it" } : { what_there_is: "nobody said" }),
    ...(s.kind === "staff" && s.has
      ? s.worst
        ? { worst_shift: { shift: s.worst.shift, starts: clock(new Date(s.worst.from), zone), needed: s.worst.need.value, planned: s.worst.have, ...(s.worst.added ? { added: s.worst.added } : {}), short: s.worst.short!.value, short_between: [s.worst.short!.low, s.worst.short!.high] }, shifts_short: s.shifts.filter((x) => x.short && x.short.value > 0).length, shifts_read: s.shifts.length }
        : { short: "no shift, at the likely value of the forecast" }
      : {}),
    ...(s.stock
      ? {
          left_now: s.stock.left,
          runs_out: s.stock.runsOut?.at ? clock(new Date(s.stock.runsOut.at), zone) : "not within the forecast",
          ...(s.stock.runsOut?.backAt ? { back_with_the_delivery: clock(new Date(s.stock.runsOut.backAt), zone) } : {}),
          ...(s.stock.brought ? { brought: s.stock.brought } : {}),
          ...(s.stock.paceDays !== null ? { days_at_this_pace: s.stock.paceDays } : {}),
          ...(s.stock.orderBy ? { order_before: clock(new Date(s.stock.orderBy.at), zone), order_rests_on: s.stock.orderBy.on } : {}),
        }
      : {}),
    ...(s.assumed.length ? { need_assumes: s.assumed } : {}),
    ...(s.problem ? { no_figure: s.problem } : {}),
  }));

const unitInput = { type: "string", description: "The unit's name or its id." };
const measureInput = { type: "string", description: "The forecast measure, by name. Leave out when the unit has one." };

export const forecastAhead: AnalystTool = {
  name: "forecast_ahead",
  description:
    "What a shown model forecasts at one unit over the hours ahead: its peak with the model's range, when it comes, whether it passes the alert threshold, until when the forecast goes, and what follows from it. When the peak passes the threshold, also each action this project declared: how many hours it takes, whether it can be in place before the peak if decided now, and what the peak would become with it alone. A forecast, not a measurement; a count on a forecast, not a run. Call it first for any question about what is coming at a unit or about what to do there.",
  input_schema: obj({ unit: unitInput, measure: measureInput }, ["unit"]),
  parse: z.object({ unit: z.string().trim().min(1).max(300), measure: z.string().trim().min(1).max(300).optional() }),
  async run(ctx, input: { unit: string; measure?: string }) {
    const now = new Date();
    const a = await aim(ctx, input, now);
    const head = heading(a, now);
    const { options, supplies } = await a.plan.count({ unitId: a.unit.id, metric: a.measure.key, at: a.peak.at, sets: [] });
    const short = (supplies ?? []).some(isShort);
    const missing = supplies?.length ? { staff_and_supplies: suppliesSaid(supplies, a.plan.zone) } : {};
    // Something short is worth acting on with no peak past the threshold: what adds to it is then listed, and nothing else.
    if (!a.peak.passes && !short) return { ...head, ...missing, actions: [], note: a.rule ? "The forecast does not pass the alert threshold: there is no peak to act on." : "No alert rule watches this measure, so nothing says what a shortage is." };
    if (!options.before) return { ...head, ...missing, actions: [], note: options.problem ?? "Nothing could be counted on this forecast." };
    return {
      ...head,
      what_follows: followsOf(options.before.follows),
      ...missing,
      ...(a.peak.passes ? {} : { note: "The forecast does not pass the alert threshold: only what adds staff or supplies is listed." }),
      actions: options.options.filter((o) => a.peak.passes || o.adds).map((o) => ({
        key: o.key,
        name: o.name,
        takes_hours: o.leadHours,
        ready_before_the_peak: o.inTime,
        ...(o.adds
          ? { adds: { to: o.adds.label, by: o.adds.by, where: o.adds.kind === "stock" ? "to the stock, when it arrives" : o.adds.every ? "to every shift that starts once it is ready" : "to the one shift furthest short that starts once it is ready" }, peak: "left as it is" }
          : { peak_with_it: o.after ? rounded(o.after.value, a.measure.unit) : null }),
        ...(o.to ? { counted_to: o.to.name } : {}),
        // Where its delay and its size come from, as whoever declared it said.
        ...(o.stated === "example" ? { figures: "an example, not given by the establishment" } : {}),
        ...(o.past?.effect
          ? {
              past_uses: {
                times_estimated: o.past.estimated,
                mean_change: rounded(o.past.effect.value, a.measure.unit),
                from: rounded(o.past.effect.low, a.measure.unit),
                to: rounded(o.past.effect.high, a.measure.unit),
                clear: o.past.beyond,
              },
            }
          : {}),
        ...(o.problem ? { not_counted: o.problem } : {}),
        ...(worsens(o, options.before!, a.rule) ? { warning: "It makes the peak worse: not something to put in a plan." } : {}),
      })),
    };
  },
};

/** One plan, as the screen draws it: every figure here is the program's. */
export interface PlanCard {
  name: string;
  actions: { key: string; name: string; readyAt: string; approver: string }[];
  after: { value: number; low: number; high: number } | null;
  underThreshold: boolean;
  follows: { label: string; before: number | null; after: number | null }[];
  assumed: string[];
  /** What to know before believing the figure: a declared size larger than the site. Null when nothing. */
  caution: string | null;
  left: { name: string; why: string }[];
  /** What will be missing with the plan: staff by shift, and stocks. */
  supplies?: SupplyRead[];
}

/** What a `count_plans` step carries for the screen. */
export interface CountedPlans {
  unit: { id: string; name: string };
  metric: { key: string; label: string; unit: string };
  at: string;
  issuedAt: string;
  threshold: number | null;
  before: { value: number; low: number; high: number };
  /** What will be missing with nothing done. */
  supplies?: SupplyRead[];
  plans: PlanCard[];
}

export const countPlans: AnalystTool = {
  name: "count_plans",
  description:
    `Counts up to ${PLANS_MOST} plans at the peak forecast_ahead gave, all in one call. A plan is a short name and the keys of declared actions taken together. For each: what the peak becomes with the model's range, whether it falls under the alert threshold, what follows from it, when its last action would be in place, what the figures assume, and the actions left out with why. The screen draws each plan as a card. Not ranked, not a run, nothing is decided or sent.`,
  input_schema: obj(
    {
      unit: unitInput,
      measure: measureInput,
      plans: {
        type: "array",
        description: `One to ${PLANS_MOST} different plans.`,
        items: {
          type: "object",
          properties: {
            name: { type: "string", description: "A few words a manager would use, with no figure: \"Start now\", \"Fewest actions\"." },
            actions: { type: "array", items: { type: "string" }, description: "The keys of its actions, as forecast_ahead gave them." },
          },
          required: ["name", "actions"],
          additionalProperties: false,
        },
      },
    },
    ["unit", "plans"],
  ),
  parse: z.object({
    unit: z.string().trim().min(1).max(300),
    measure: z.string().trim().min(1).max(300).optional(),
    plans: z
      .array(z.object({ name: z.string().trim().min(2).max(60).regex(/^[^0-9]*$/, "a plan's name carries no figure"), actions: z.array(z.string().trim().min(1)).min(1).max(SCENARIO_ACTIONS_MOST) }))
      .min(1)
      .max(PLANS_MOST),
  }),
  busy: "Counting the plans on the forecast",
  async run(ctx, input: { unit: string; measure?: string; plans: { name: string; actions: string[] }[] }) {
    const now = new Date();
    const a = await aim(ctx, input, now);
    const sets = input.plans.map((p) => [...new Set(p.actions)]);
    const { options, scenarios, supplies } = await a.plan.count({ unitId: a.unit.id, metric: a.measure.key, at: a.peak.at, sets });
    if (!a.peak.passes && !(supplies ?? []).some(isShort)) throw new ToolError("The forecast does not pass the alert threshold there, and nothing is said to be short: there is nothing to plan for. Say so.");
    const before = options.before;
    if (!before) throw new ToolError(options.problem ?? "Nothing could be counted on this forecast.");
    const by = new Map(options.options.map((o) => [o.key, o]));
    const unknown = sets.flat().filter((k) => !by.has(k));
    if (unknown.length > 0) throw new ToolError(`Not an action of this project at ${a.unit.name}: ${[...new Set(unknown)].join(", ")}. Its actions are: ${[...by.keys()].join(", ")}.`);
    const wrong = [...new Set(sets.flat())].filter((k) => worsens(by.get(k)!, before, a.rule));
    if (wrong.length > 0) throw new ToolError(`It makes the peak worse, so it is not part of a plan: ${wrong.map((k) => by.get(k)!.name).join(", ")}. Count the plans without it.`);
    const unit = a.measure.unit;
    const plans = input.plans.map((p, i): PlanCard => {
      const s = scenarios[i]!;
      const taken = s.of.map((k) => by.get(k)!);
      return {
        name: p.name,
        actions: taken.map((o) => ({ key: o.key, name: o.name, readyAt: new Date(now.getTime() + (o.leadHours ?? 0) * 3_600_000).toISOString(), approver: o.approver })),
        after: s.after ? { value: s.after.value, low: s.after.low, high: s.after.high } : null,
        underThreshold: !!s.after && !!a.rule && !compareOp(a.rule.op, s.after.value, a.rule.threshold),
        follows: s.follows.map((f) => ({ label: f.label, before: before.follows.find((b) => b.key === f.key)?.value ?? null, after: f.value })),
        assumed: s.assumed,
        caution: s.after && s.after.value <= 0 && before.value > 0 ? "The sizes declared take away everyone counted there: they are larger than this unit, so the figure is not to be believed as it is." : null,
        left: s.left.map((l) => ({ name: l.name ?? l.key, why: l.why })),
        ...(s.supplies?.length ? { supplies: s.supplies } : {}),
      };
    });
    const result = {
      ...heading(a, now),
      ...(supplies?.length ? { staff_and_supplies_with_no_plan: suppliesSaid(supplies, a.plan.zone) } : {}),
      plans: plans.map((p) => {
        const last = p.actions.reduce((t, x) => Math.max(t, Date.parse(x.readyAt)), now.getTime());
        return {
          name: p.name,
          actions: p.actions.map((x) => x.name),
          all_in_place: p.actions.length === 0 ? null : { at: clock(new Date(last), a.plan.zone), in_hours: Math.round((last - now.getTime()) / 3_600_000) },
          peak_becomes: p.after ? { likely: rounded(p.after.value, unit), between: [rounded(p.after.low, unit), rounded(p.after.high, unit)] } : null,
          under_the_alert_threshold: p.underThreshold,
          what_follows: p.follows.filter((f) => f.after !== null).map((f) => ({ what: f.label, value: Math.round(f.after! * 10) / 10 })),
          ...(p.supplies ? { staff_and_supplies: suppliesSaid(p.supplies, a.plan.zone) } : {}),
          assumes: p.assumed,
          ...(p.caution ? { caution: p.caution } : {}),
          ...(p.left.length ? { left_out: p.left } : {}),
        };
      }),
    };
    const record: CountedPlans = {
      unit: { id: a.unit.id, name: a.unit.name },
      metric: { key: a.measure.key, label: a.measure.label, unit },
      at: a.peak.at.toISOString(),
      issuedAt: a.forecast.issuedAt,
      threshold: a.rule?.threshold ?? null,
      before: { value: before.value, low: before.low, high: before.high },
      ...(supplies?.length ? { supplies } : {}),
      plans,
    };
    return new Recorded(result, record);
  },
};

/** The tools Ask has and an exchange about options does not: there, an option is tested by the engine. */
export const PLAN_TOOLS: AnalystTool[] = [forecastAhead, countPlans];

export const PLAN_PROMPT = `

# What is coming, and plans

forecast_ahead reads what a model forecasts at a unit. A forecast is not a measurement: give it with its range and with who made it, and never past covers_until. Asked about a longer period, answer for the hours the forecast covers and say plainly that nothing is known beyond them.

When the person asks for a plan, for a way to bring a figure down, or what to do about a unit, do not stop at describing the situation and do not answer that planning is outside your role. Set out plans the program counted:

1. Call forecast_ahead for the unit they name, or the one selected on their screen.
2. If the peak passes the threshold, call count_plans once, with two or three plans that really differ: for example what can be in place soonest, the fewest actions that bring the peak under the threshold, and a fuller one. Use only actions that can be ready before the peak and have a figure. Never use one that carries a warning.
3. Answer in two or three short paragraphs: the peak and when it comes; what sets the plans apart (how soon, how far down, what each leans on most); and what the twin does not know. The screen draws every plan as a card with its figures, its hours and a button that opens it in Scenario mode: do not list them all again.

You do not rank the plans and you do not choose one: a person does, with the button on the card. When a plan carries a caution, say it in the same sentence as its figure. When an action has past_uses, say what it gave then beside what is assumed of it: an estimate from that many uses, with its range, and no proof when clear is false. staff_and_supplies, when it is given, is what the project's formulas say will be needed held against what the hospital has: name the shift that is short and by how many, or when a stock runs out, and say it plainly when the figure is an example or nobody gave one. An action with adds puts people on a shift or brings a delivery: it leaves the peak as it is and fills what is short. When something is short, put one in a plan if there is one, alone or with what brings the peak down. A plan that brings the peak down while a shift stays short is not enough: say so. When it is not given, say that nobody checked whether there are people and supplies to carry a plan out. If the peak does not pass the threshold and nothing is short, or no action can be ready in time, say so and propose no plan.`;
