import assert from "node:assert/strict";
import test from "node:test";

import { countPlans, forecastAhead, peakOf, ruleOn, type CountedPlans, type PlanReads } from "./analyst-plan.js";
import { Recorded, ToolError, type AnalystContext } from "./analyst-tools.js";
import { checkAnswer } from "./analyst-verify.js";
import { Ledger } from "./analyst-verify.js";
import type { ForecastOption, ForecastOptions } from "./forecast-options.js";
import type { SupplyRead } from "./supplies.js";
import type { CountedScenario } from "./forecast-scenario.js";
import type { ShownForecast } from "./forecast-trial.js";

const HOUR = 3_600_000;
// The running hour, so that the shape of the forecast is always ahead.
const ORIGIN = Math.floor(Date.now() / HOUR) * HOUR;
const LIKELY = [110, 120, 142, 130, 90];
const forecast = (over: Partial<ShownForecast> = {}): ShownForecast =>
  ({
    model: { key: "chronos_2", label: "Chronos-2", source: "service", said: null },
    metric: "occupancy", unit: "percent", step: "hour",
    origin: new Date(ORIGIN).toISOString(), issuedAt: new Date(ORIGIN - HOUR).toISOString(),
    low: LIKELY.map((v) => v - 30), likely: LIKELY, high: LIKELY.map((v) => v + 30),
    ...over,
  }) as ShownForecast;
const option = (key: string, name: string, leadHours: number | null, after: number | null, over: Partial<ForecastOption> = {}): ForecastOption =>
  ({ key, name, effect: "capacity", leadHours, inTime: leadHours === null ? null : leadHours <= 2, approver: "", size: 10, sizeUnit: "units", sizedBy: null, changes: null, to: null, after: after === null ? null : { value: after, low: after - 20, high: after + 20 }, follows: [], assumed: [], problem: after === null ? "It has no size here." : null, ...over }) as ForecastOption;
const OPTIONS: ForecastOptions = {
  before: { value: 142, low: 112, high: 172, follows: [{ key: "beyond", label: "Patients beyond", value: 5, low: 1, high: 9, problem: null }] } as unknown as ForecastOptions["before"],
  options: [option("overflow", "Open overflow stretchers", 1, 77), option("move-up", "Move patients up", 2, 0), option("covid", "covid", 1, 167), option("staff", "Call in staff", 12, null)],
  together: null,
  problem: null,
};
const scenario = (of: string[]): CountedScenario => {
  const gone = of.includes("move-up");
  return { of: of.filter((k) => k !== "staff"), left: of.includes("staff") ? [{ key: "staff", name: "Call in staff", why: "It takes 12 h: too late." }] : [], placed: [], after: { value: gone ? 0 : 77.4, low: gone ? 0 : 51, high: gone ? 0 : 98 }, follows: [{ key: "beyond", label: "Patients beyond", value: 0, low: 0, high: 2, problem: null }] as unknown as CountedScenario["follows"], assumed: ["10 units, the most this type declares"], steps: [], problem: null };
};
const ctx = (over: Partial<PlanReads> = {}, asked: unknown[] = []): AnalystContext =>
  ({
    live: async () => ({ units: [{ id: "u1", name: "Hôpital Notre-Dame" }, { id: "u2", name: "CHUM" }], measures: [{ key: "occupancy", label: "Stretcher occupancy", unit: "percent" }] }),
    plan: {
      zone: "America/Toronto",
      forecasts: async (id: string) => (id === "u1" ? [forecast()] : []),
      rules: async () => [{ metric: "occupancy", op: ">", threshold: 100 }, { metric: "occupancy", op: ">", threshold: 120 }],
      count: async (a: { sets: string[][] }) => (asked.push(a), { options: OPTIONS, scenarios: a.sets.map(scenario) }),
      ...over,
    },
  }) as unknown as AnalystContext;
const SHIFT = { shift: "evening" as const, from: "2026-12-17T21:00:00.000Z", to: "2026-12-18T05:00:00.000Z", need: { value: 10, low: 8, high: 12 }, have: 7, added: 0, short: { value: 3, low: 1, high: 5 } };
const SHORT: SupplyRead = { key: "nurses", label: "Nurses needed", kind: "staff", assumed: [], has: { basis: "example", staff: { night: 7, day: 12, evening: 7 }, quantity: null, at: "2026-12-17T12:00:00.000Z", note: null, by: null }, shifts: [SHIFT], worst: SHIFT, stock: null, perHours: null, deliveryHours: null, until: null, problem: null };
const refuses = (re: RegExp) => (e: Error) => e instanceof ToolError && re.test(e.message);

test("the peak is the worst step still ahead, on the bad side of the rule that fires first", () => {
  const rule = ruleOn([{ metric: "occupancy", op: ">", threshold: 120 }, { metric: "occupancy", op: ">", threshold: 100 }], "occupancy")!;
  assert.equal(rule.threshold, 100);
  const peak = peakOf(forecast(), rule, new Date(ORIGIN + 60_000))!;
  assert.deepEqual([peak.at.getTime(), peak.likely, peak.passes], [ORIGIN + 2 * HOUR, 142, true]);
  // Past the worst hour, the next worst; past the end, nothing.
  assert.equal(peakOf(forecast(), rule, new Date(ORIGIN + 3 * HOUR + 1))!.likely, 130);
  assert.equal(peakOf(forecast(), rule, new Date(ORIGIN + 9 * HOUR)), null);
  // Low is bad for some measures: the worst is then the lowest.
  assert.equal(peakOf(forecast(), { metric: "occupancy", op: "<", threshold: 100 }, new Date(ORIGIN))!.likely, 90);
});

test("forecast_ahead gives the peak with its range, how far the forecast goes, and each action with what it would change", async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out = (await forecastAhead.run(ctx(), { unit: "notre-dame" })) as any;
  assert.deepEqual([out.unit, out.measure, out.peak.likely, out.peak.between, out.peak.passes_the_threshold, out.alert_threshold.value], ["Hôpital Notre-Dame", "Stretcher occupancy", 142, [112, 172], true, 100]);
  assert.equal(out.forecast.by, "Chronos-2");
  assert.ok(out.forecast.hours_ahead <= 5);
  const by = new Map(out.actions.map((a: { key: string }) => [a.key, a]));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [overflow, covid, staff] = ["overflow", "covid", "staff"].map((k) => by.get(k) as any);
  assert.deepEqual([overflow.takes_hours, overflow.ready_before_the_peak, overflow.peak_with_it, overflow.warning], [1, true, 77, undefined]);
  // An event declared as an action type raises the figure: it is said not to belong in a plan.
  assert.match(covid.warning, /makes the peak worse/);
  assert.deepEqual([staff.peak_with_it, staff.not_counted], [null, "It has no size here."]);
});

test("forecast_ahead says why there is nothing to act on", async () => {
  await assert.rejects(Promise.resolve(forecastAhead.run(ctx(), { unit: "CHUM" })), refuses(/No model that may be shown forecasts anything at CHUM/));
  const calm = ctx({ rules: async () => [{ metric: "occupancy", op: ">", threshold: 150 }], count: async () => ({ options: OPTIONS, scenarios: [], supplies: [SHORT] }) });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out = (await forecastAhead.run(calm, { unit: "Hôpital Notre-Dame" })) as any;
  assert.deepEqual([out.peak.passes_the_threshold, out.actions], [false, []]);
  // A shift can be short with no peak past the threshold: what will be missing is given all the same, and an example is said to be one.
  const [nurses] = out.staff_and_supplies;
  assert.deepEqual([nurses.worst_shift.needed, nurses.worst_shift.planned, nurses.worst_shift.short, nurses.shifts_short], [10, 7, 3, 1]);
  assert.match(nurses.what_there_is_comes_from, /EXAMPLE/);
  // With nothing short either, there is nothing to plan for.
  const still = ctx({ rules: async () => [{ metric: "occupancy", op: ">", threshold: 150 }] });
  await assert.rejects(Promise.resolve(countPlans.run(still, { unit: "Hôpital Notre-Dame", plans: [{ name: "Start now", actions: ["overflow"] }] })), refuses(/nothing to plan for/));
});

test("a shift that will be short can be planned for with no peak past the threshold, by what adds to it and nothing else", async () => {
  const call = { ...option("call-in", "Call in 3 nurses", 4, 142), inTime: true, adds: { supply: "nurses", label: "Nurses needed", kind: "staff" as const, by: 3, every: false } };
  const filled: SupplyRead = { ...SHORT, worst: null, shifts: [{ ...SHIFT, added: 3, short: { value: 0, low: 0, high: 2 } }] };
  const calm = ctx({
    rules: async () => [{ metric: "occupancy", op: ">", threshold: 150 }],
    count: async (a) => ({ options: { ...OPTIONS, options: [...OPTIONS.options, call] }, supplies: [SHORT], scenarios: a.sets.map((of) => ({ ...scenario([]), of, after: { value: 142, low: 120, high: 160 }, supplies: [filled] })) }),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ahead = (await forecastAhead.run(calm, { unit: "Hôpital Notre-Dame" })) as any;
  assert.deepEqual(ahead.actions.map((a: { key: string }) => a.key), ["call-in"]);
  assert.deepEqual([ahead.actions[0].adds.to, ahead.actions[0].adds.by, ahead.actions[0].peak_with_it], ["Nurses needed", 3, undefined]);
  const out = (await countPlans.run(calm, { unit: "Hôpital Notre-Dame", plans: [{ name: "Call people in", actions: ["call-in"] }] })) as Recorded;
  const card = (out.record as CountedPlans).plans[0]!;
  assert.deepEqual([card.supplies![0]!.worst, card.supplies![0]!.shifts[0]!.added], [null, 3]);
});

test("count_plans counts each set once, at the peak, and keeps for the screen what the program counted", async () => {
  const asked: { at: Date; sets: string[][] }[] = [];
  const out = (await countPlans.run(ctx({}, asked), { unit: "Hôpital Notre-Dame", plans: [{ name: "Soonest", actions: ["overflow", "overflow"] }, { name: "Fuller", actions: ["overflow", "move-up", "staff"] }] })) as Recorded;
  assert.equal(asked.length, 1);
  assert.deepEqual(asked[0]!.sets, [["overflow"], ["overflow", "move-up", "staff"]]);
  assert.equal(asked[0]!.at.getTime(), ORIGIN + 2 * HOUR);
  const card = out.record as CountedPlans;
  assert.deepEqual([card.unit.id, card.metric.key, card.before.value, card.threshold], ["u1", "occupancy", 142, 100]);
  const [soonest, fuller] = card.plans;
  assert.deepEqual([soonest!.after!.value, soonest!.underThreshold, soonest!.caution, soonest!.actions.map((a) => a.key)], [77.4, true, null, ["overflow"]]);
  assert.deepEqual(soonest!.follows, [{ label: "Patients beyond", before: 5, after: 0 }]);
  // A declared size larger than the unit empties it: said, not shown as a success. What came too late is left out with why.
  assert.match(fuller!.caution!, /larger than this unit/);
  assert.deepEqual(fuller!.left, [{ name: "Call in staff", why: "It takes 12 h: too late." }]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const said = out.result as any;
  assert.deepEqual(said.plans[0].peak_becomes, { likely: 77, between: [51, 98] });
  assert.equal(said.plans[0].all_in_place.in_hours, 1);
});

test("count_plans refuses an action the project does not have, and one that makes the peak worse", async () => {
  const run = (actions: string[]) => Promise.resolve(countPlans.run(ctx(), { unit: "Hôpital Notre-Dame", plans: [{ name: "Start now", actions }] }));
  await assert.rejects(run(["divert"]), refuses(/Not an action of this project at Hôpital Notre-Dame: divert\. Its actions are: overflow, move-up, covid, staff\./));
  await assert.rejects(run(["overflow", "covid"]), refuses(/makes the peak worse, so it is not part of a plan: covid/));
  // A figure belongs to the program: none is let in through the name of a plan.
  assert.equal(countPlans.parse.safeParse({ unit: "x", plans: [{ name: "Down to 77", actions: ["a"] }] }).success, false);
  assert.equal(countPlans.parse.safeParse({ unit: "x", plans: Array(4).fill({ name: "Start now", actions: ["a"] }) }).success, false);
});

test("the hours and figures of a plan pass the checker when the answer cites its step", async () => {
  const out = (await countPlans.run(ctx(), { unit: "Hôpital Notre-Dame", plans: [{ name: "Soonest", actions: ["overflow"] }] })) as Recorded;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const said = out.result as any;
  const ledger = new Ledger();
  ledger.addJson(out.result);
  const text = `Chronos-2 forecasts a peak of 142 % on ${said.peak.at}, between 112 and 172 %. Opening overflow stretchers would bring it to 77 %, in place by ${said.plans[0].all_in_place.at}.`;
  const checked = checkAnswer({ paragraphs: [{ text, sources: ["s1"] }], assumptions: [], limits: [] }, new Map([["s1", ledger]]), new Ledger());
  assert.deepEqual(checked.findings, []);
});
