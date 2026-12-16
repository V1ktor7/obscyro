import type { Cell, ForecastStep } from "./forecast-contract.js";

// ---------------------------------------------------------------------------
// What a past action did, estimated.
//
// An establishment opened its overflow stretchers on Tuesday at 14:00, and the
// occupancy went down. It might have gone down anyway. What the action did is
// the difference with what would have happened without it, and nobody measured
// that. Two things the platform holds come close:
//
//   the forecast    the model is asked again, from the hour before the action,
//                   with what was measured until then and nothing after. It
//                   knows the hour, the day and the level; it does not know
//                   the action. What was measured less that forecast is the
//                   GAP of the unit.
//   the others      a forecast is wrong for reasons that have nothing to do
//                   with the action: a storm, a wave of flu, a holiday. Units
//                   that looked alike just before, and noted no action, met
//                   the same hours. Their median gap is what moved everyone.
//
//   effect = the gap of the unit - the median gap of the units alike
//
// And the margin comes from the same units: they did nothing, yet each strayed
// from the median by something. Eight in ten strayed within a range; an effect
// is given with that range around it. When the range holds zero, a unit that
// did nothing could have moved as much, and the answer says so.
//
// What this does not do:
//   no proof        one use is one use. The estimate of an action gets better
//                   with the number of its uses, and the screen gives it;
//   no sharing out  two actions at once at one unit have one effect between
//                   them: it is given to neither;
//   no person       aggregate values of units.
//
// This file is pure: no database, no model, no clock.
// ---------------------------------------------------------------------------

/** Units alike an effect is held against, at most, and at least. Under it, nothing says what would have moved anyway. */
export const ALIKE_MOST = 20;
export const ALIKE_LEAST = 8;
/** The share of the units alike the margin covers: from the 10th to the 90th percentile of what they strayed by. */
export const MARGIN = { low: 0.1, high: 0.9 } as const;

/** How long after its start an action is read over, by the step of the model: a whole day, so that the hour of the day weighs nothing. */
export const READ_STEPS: Record<ForecastStep, number> = { hour: 24, day: 3 };
/** The shortest stretch read when the action ended sooner. */
export const READ_STEPS_LEAST: Record<ForecastStep, number> = { hour: 6, day: 1 };
/** What units are compared on: the week before the action. */
export const BEFORE_STEPS: Record<ForecastStep, number> = { hour: 168, day: 28 };
/** "Just before": the last readings before the action. */
const JUST_BEFORE = 6;

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const round = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const mean = (a: readonly number[]): number => a.reduce((s, v) => s + v, 0) / a.length;

/** A quantile by linear interpolation between the sorted values. */
export function quantile(values: readonly number[], q: number): number {
  const s = [...values].sort((a, b) => a - b);
  const at = (s.length - 1) * q;
  const i = Math.floor(at);
  return s[i]! + (s[Math.min(i + 1, s.length - 1)]! - s[i]!) * (at - i);
}

/** One unit around the hour of an action: its week before, and, over the stretch read, what was forecast and what was measured. */
export interface UnitAround {
  id: string;
  before: readonly Cell[];
  likely: readonly Cell[];
  measured: readonly Cell[];
}

export interface Effect {
  /** Steps of the stretch where the unit has both a forecast and a reading. */
  steps: number;
  /** Means over those steps, in the measure's unit. */
  measured: number;
  forecast: number;
  /** What the units alike moved by against their own forecast, with no action noted: their median gap. */
  moved: number;
  /** How many units alike. */
  alike: number;
  /** The gap of the unit less `moved`, with its margin. */
  effect: number;
  low: number;
  high: number;
  /** True when the margin does not hold zero. */
  beyond: boolean;
}

/** The mean of measured less forecast over the steps that have both. Null when fewer than half of them do. */
function gapOf(u: UnitAround): { gap: number; measured: number; forecast: number; steps: number } | null {
  const both: { m: number; f: number }[] = [];
  for (let i = 0; i < u.likely.length; i += 1) {
    const [m, f] = [u.measured[i], u.likely[i]];
    if (isNumber(m) && isNumber(f)) both.push({ m, f });
  }
  if (both.length === 0 || both.length * 2 < u.likely.length) return null;
  const measured = mean(both.map((b) => b.m));
  const forecast = mean(both.map((b) => b.f));
  return { gap: measured - forecast, measured, forecast, steps: both.length };
}

/** What two units are compared on: how full over the week, how much it swings, and how full just before. Null with too little to say it. */
function looksOf(u: UnitAround): [number, number, number] | null {
  const read = u.before.filter(isNumber);
  if (read.length < JUST_BEFORE) return null;
  const level = mean(read);
  const swing = Math.sqrt(mean(read.map((v) => (v - level) ** 2)));
  return [level, swing, mean(read.slice(-JUST_BEFORE))];
}

/**
 * The effect of what one unit did, held against the units that look most like
 * it. `others` are units with a forecast from the same hour and no action
 * noted: who noted one is for the caller to leave out.
 */
export function effectOf(unit: UnitAround, others: readonly UnitAround[]): Effect | { why: string } {
  const own = gapOf(unit);
  if (!own) return { why: "Too few readings were kept over the hours after the action to say what it did." };
  const looks = looksOf(unit);
  if (!looks) return { why: "Too few readings were kept before the action to find hospitals that looked alike." };

  const candidates = others.flatMap((o) => {
    const g = gapOf(o);
    const l = looksOf(o);
    return g && l ? [{ gap: g.gap, looks: l }] : [];
  });
  if (candidates.length < ALIKE_LEAST) {
    return { why: `Only ${candidates.length} other hospital${candidates.length === 1 ? " has" : "s have"} readings for those hours: ${ALIKE_LEAST} are needed to tell the action from what moved every hospital.` };
  }
  // Each trait weighs the same, whatever its scale: it is counted in spreads of the trait over the candidates.
  const spread = [0, 1, 2].map((i) => {
    const all = candidates.map((c) => c.looks[i]!);
    const m = mean(all);
    return Math.sqrt(mean(all.map((v) => (v - m) ** 2))) || 1;
  });
  const far = (l: readonly number[]): number => l.reduce((s, v, i) => s + ((v - looks[i]!) / spread[i]!) ** 2, 0);
  const alike = candidates
    .map((c) => ({ gap: c.gap, far: far(c.looks) }))
    .sort((a, b) => a.far - b.far)
    .slice(0, ALIKE_MOST)
    .map((c) => c.gap);

  const moved = quantile(alike, 0.5);
  const effect = own.gap - moved;
  const strayed = alike.map((g) => g - moved);
  const low = effect - quantile(strayed, MARGIN.high);
  const high = effect - quantile(strayed, MARGIN.low);
  return {
    steps: own.steps,
    measured: round(own.measured),
    forecast: round(own.forecast),
    moved: round(moved),
    alike: alike.length,
    effect: round(effect),
    low: round(low),
    high: round(high),
    beyond: low > 0 || high < 0,
  };
}

/** A value with its margin. */
export interface Ranged {
  value: number;
  low: number;
  high: number;
}

/**
 * Several estimates as one: their mean, and the margin of a mean. Each margin
 * is independent of the next one, so it narrows as uses add up.
 */
export function pooled(list: readonly Ranged[]): Ranged | null {
  if (list.length === 0) return null;
  const value = mean(list.map((e) => e.value));
  const off = (part: (e: Ranged) => number): number => Math.sqrt(list.reduce((s, e) => s + part(e) ** 2, 0)) / list.length;
  return { value: round(value), low: round(value - off((e) => e.value - e.low)), high: round(value + off((e) => e.high - e.value)) };
}
