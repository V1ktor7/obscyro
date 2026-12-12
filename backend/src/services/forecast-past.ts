import type { DbClient } from "../lib/db.js";
import { BadRequest } from "../lib/errors.js";
import { STEP_MS, type Cell, type ForecastStep } from "./forecast-contract.js";
import { floorTo, gridFor, unitOf, type ForecastModel } from "./forecast-models.js";
import { TWIN_PREFIX } from "./series.js";
import { compareOp, type TwinAlertOp } from "./twin.js";

// ---------------------------------------------------------------------------
// A past forecast held against what was measured: the lookback.
//
// The record of a model is three mean errors. A person who has to trust its
// range wants to see it: the curve the model drew for the last days, and over
// it the curve the twin then measured, with the gap between the two.
//
// A model on trial runs several times a day, and every run forecasts the same
// hour again, from closer. "What the model said for that hour" has no single
// answer until a lead is named. So there is one rule, the same for every step:
//
//   for each step (hour) of the last N days at one unit, keep the LATEST
//   forecast the model froze AT LEAST `lead` before that step, and hold its
//   low, likely and high for that step against what the twin measured for it.
//
// With a model that runs every 6 h and a lead of 24 h, the forecast kept for
// an hour was made 24 to 29 h before it. A lead is counted from a forecast's
// origin: the end of the history the model was shown to make it.
//
// Three things are deliberate:
//
//   nothing is filled in     a step no forecast reaches from that far, a step
//                            whose forecast has a hole, a step with no reading
//                            in force: each is a gap and stays one. An older
//                            forecast is never put in the place of a newer one
//                            that is incomplete.
//   a reading holds          as in the score, a reading is in force until the
//                            next one, and for as long as the model says at
//                            most (`holdHours`; with none, until the next one).
//                            A step measured that way is counted, and the
//                            answer says how long a reading was let hold.
//   the same readings        what was measured is read the way the model's
//                            score reads it: the kept series of the measure,
//                            on the model's grid, a value holding as long as
//                            the model says. The drawing and the record cannot
//                            disagree on what happened.
//   the display rule first   a model the rule does not let through gives
//                            nothing here, the way it gives nothing ahead.
//
// Nothing is written: frozen forecasts and readings are read, and that is all.
// Nothing here is about a person: aggregate values of a unit.
// ---------------------------------------------------------------------------

/** The default window, in days. */
export const PAST_DAYS = 7;
/**
 * The widest window: a month, as far back as the timeline of the network page looks. By the hour that is 720
 * steps, well inside what one grid read returns (GRID_MAX). It is wider than the display rule's own fortnight
 * (DISPLAY_WINDOW_DAYS) on purpose: the rule decides whether the model is shown, and what a shown model froze
 * before that fortnight is still what it said.
 */
export const PAST_DAYS_MAX = 30;

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

interface Project {
  id: string;
  organizationId: string;
}

export interface PastSummary {
  /** Steps where the forecast kept (its three values) and the measure both have a value. */
  n: number;
  /** Among them: measured within [low, high], above high, below low. inside + above + below === n. */
  inside: number;
  above: number;
  below: number;
  /** inside / n: the share of the measured steps that fell inside the range. Null when n is 0. */
  insideShare: number | null;
  /** Mean of |likely - measured| over those steps, in the measure's unit. Null when n is 0. */
  meanGap: number | null;
  /** Mean of what was measured over the same steps. Null when n is 0. */
  meanMeasured: number | null;
  /** meanGap / meanMeasured. Null when meanMeasured is not above zero. */
  gapShare: number | null;
  /** Mean of (likely - measured): positive when the model forecast too high. Null when n is 0. */
  bias: number | null;
  /** The step where |likely - measured| was largest (the earliest on a tie). gap is signed (likely - measured); share = |gap| / measured, null when measured <= 0. */
  widest: { at: string; measured: number; likely: number; gap: number; share: number | null } | null;
}

export interface ForecastPast {
  model: { key: string; label: string };
  metric: string;
  /** The measure's unit (unitOf). */
  unit: string | null;
  step: ForecastStep;
  /** The lead asked for, in steps of the model. */
  leadSteps: number;
  /** How often the model runs on trial, in hours. */
  everyHours: number;
  /** Start of the first step, and end of the last one (= start of the step running now). ISO strings. */
  from: string;
  to: string;
  /**
   * How long a reading is let hold with no newer one, in hours, the way the model's score reads it; null when it
   * holds until the next reading. A step `measured` has a value for may be a reading carried forward this long.
   */
  holdHours: number | null;
  /** One value per step from `from`, oldest first. All the arrays have the same length. */
  measured: (number | null)[];
  low: (number | null)[];
  likely: (number | null)[];
  high: (number | null)[];
  /** For each step, how many steps before it the forecast kept was made (step start minus origin, in steps; >= leadSteps). Null when no forecast is kept for the step. */
  madeBefore: (number | null)[];
  /** likely - measured where both have a value, else null. */
  gap: (number | null)[];
  /** gap / measured (signed) where measured > 0, else null. */
  gapShare: (number | null)[];
  /** Distinct origins the kept forecasts come from. */
  origins: number;
  summary: PastSummary;
}

/** One frozen forecast of the model at the unit: its origin, and one value per step after it. */
export interface PastRow {
  origin: Date;
  low: readonly Cell[];
  likely: readonly Cell[];
  high: readonly Cell[];
}

/** What `pastOf` works out: the forecast kept for each step, its gap with the measure, and the figures over the window. */
export type PastSeries = Pick<ForecastPast, "low" | "likely" | "high" | "madeBefore" | "gap" | "gapShare" | "origins" | "summary">;

// Three decimals like the scores of the contract, four for a share. Adding zero turns a negative zero into zero.
const round = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const roundShare = (v: number): number => Math.round(v * 10_000) / 10_000 + 0;
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * The forecast kept for each step of a window, held against what was measured. Pure.
 *
 * `rows` are the frozen forecasts of ONE model at ONE unit, `measured` one
 * value per step from `fromMs`. For a step, the forecast kept is the latest
 * one frozen at least `leadSteps` before it whose horizon reaches it. When
 * that forecast has no finite low, likely and high for the step, the step has
 * no forecast: it is never filled in from an older one, which would pass a
 * staler forecast off as the model's word at that lead.
 *
 * A step counts in the summary only when the forecast kept and the measure
 * both have a value.
 */
export function pastOf(rows: readonly PastRow[], measured: readonly Cell[], fromMs: number, stepMs: number, leadSteps: number): PastSeries {
  // Latest first, and only the forecasts whose origin sits on the grid of the window.
  const frozen = rows
    .map((row) => ({ row, at: row.origin.getTime() }))
    .filter((f) => Number.isInteger((f.at - fromMs) / stepMs))
    .sort((a, b) => b.at - a.at);
  const longest = frozen.reduce((most, f) => Math.max(most, f.row.likely.length), 0);

  const out: Omit<PastSeries, "origins" | "summary"> = { low: [], likely: [], high: [], madeBefore: [], gap: [], gapShare: [] };
  const origins = new Set<number>();
  let [n, inside, above, below] = [0, 0, 0, 0];
  let [sumAbs, sumGap, sumMeasured] = [0, 0, 0];
  let widest: { step: number; measured: number; likely: number; gap: number } | null = null;

  for (let i = 0; i < measured.length; i++) {
    const t = fromMs + i * stepMs;
    let kept: { low: number; likely: number; high: number; before: number; at: number } | null = null;
    for (const f of frozen) {
      const h = Math.round((t - f.at) / stepMs);
      // Made less than the lead before the step: it knew more than a forecast of that lead could.
      if (h < leadSteps) continue;
      // Every forecast left is older still, and none reaches this far.
      if (h >= longest) break;
      if (h >= f.row.likely.length) continue;
      const [low, likely, high] = [f.row.low[h], f.row.likely[h], f.row.high[h]];
      // This is the forecast kept, whole or not: a hole in it is a gap, not a reason to look further back.
      if (isNumber(low) && isNumber(likely) && isNumber(high)) kept = { low, likely, high, before: h, at: f.at };
      break;
    }
    out.low.push(kept ? round(kept.low) : null);
    out.likely.push(kept ? round(kept.likely) : null);
    out.high.push(kept ? round(kept.high) : null);
    out.madeBefore.push(kept ? kept.before : null);
    if (kept) origins.add(kept.at);

    const reading = measured[i];
    if (!kept || !isNumber(reading)) {
      out.gap.push(null);
      out.gapShare.push(null);
      continue;
    }
    // Likely minus measured: above zero, the model forecast too high.
    const gap = kept.likely - reading;
    out.gap.push(round(gap));
    out.gapShare.push(reading > 0 ? roundShare(gap / reading) : null);
    n += 1;
    sumAbs += Math.abs(gap);
    sumGap += gap;
    sumMeasured += reading;
    if (reading > kept.high) above += 1;
    else if (reading < kept.low) below += 1;
    else inside += 1;
    // Strictly wider: on a tie the earliest step stays.
    if (!widest || Math.abs(gap) > Math.abs(widest.gap)) widest = { step: i, measured: reading, likely: kept.likely, gap };
  }

  const summary: PastSummary = {
    n,
    inside,
    above,
    below,
    insideShare: n ? roundShare(inside / n) : null,
    meanGap: n ? round(sumAbs / n) : null,
    meanMeasured: n ? round(sumMeasured / n) : null,
    // The mean gap over the mean measured: the two means are over the same steps, so the count cancels.
    gapShare: n && sumMeasured > 0 ? roundShare(sumAbs / sumMeasured) : null,
    bias: n ? round(sumGap / n) : null,
    widest: widest
      ? {
          at: new Date(fromMs + widest.step * stepMs).toISOString(),
          measured: round(widest.measured),
          likely: round(widest.likely),
          gap: round(widest.gap),
          share: widest.measured > 0 ? roundShare(Math.abs(widest.gap) / widest.measured) : null,
        }
      : null,
  };
  return { ...out, origins: origins.size, summary };
}

const refused = (message: string) => BadRequest("PAST_REFUSED", message);
const stepsOf = (n: number, step: ForecastStep): string => `${n} ${step}${n === 1 ? "" : "s"}`;
// Arrays as the database gives them: an empty cell stays empty, anything else is read as a number.
const numbers = (a: unknown): Cell[] => (Array.isArray(a) ? a.map((v) => (v === null || v === undefined ? null : Number(v))) : []);

/**
 * How often a model on trial freezes a forecast, in hours. A model that
 * forecasts by the day owes one a day whatever rhythm is kept on it: that is
 * how its trial counts its slots (`dueOrigin`).
 */
const rhythmOf = (model: Pick<ForecastModel, "step" | "trialEveryHours">): number => (model.step === "day" ? 24 : Math.max(1, model.trialEveryHours));

/**
 * What a shown model forecast for one unit over the last days, held against
 * what the twin measured since.
 *
 * The display rule is applied first, read from the standing that was last
 * computed, the way `shownForecasts` reads it: a model that is not on trial,
 * that the rule does not show, or that is the reference gives null. A screen
 * is given nothing of a model that has not earned its place.
 *
 * The window ends at the start of the step running now, which has not been
 * measured whole, and goes back `days` days. Nothing is written.
 */
/**
 * The lead asked for, in steps of the model. Refused when it is not a whole
 * number of steps, or when no forecast of the model was made that far ahead.
 */
function leadStepsOf(model: ForecastModel, leadHours: number): number {
  const stepMs = STEP_MS[model.step];
  if (!Number.isInteger(leadHours) || leadHours < 1) {
    throw refused("A lead is a whole number of hours, 1 at least: how long before a step the forecast held against it was made.");
  }
  if ((leadHours * HOUR_MS) % stepMs !== 0) {
    throw refused("This model forecasts by the day: a lead is a whole number of days, given in hours (24, 48, 72).");
  }
  const leadSteps = (leadHours * HOUR_MS) / stepMs;
  if (leadSteps >= model.horizonSteps) {
    const most = model.horizonSteps - 1;
    throw refused(
      `This model forecasts ${stepsOf(model.horizonSteps, model.step)} ahead: none of its forecasts was made ${stepsOf(leadSteps, model.step)} before the ${model.step} it is about. ` +
        (most >= 1
          ? `Ask for a lead of ${stepsOf(most, model.step)} at most${model.step === "day" ? ` (${most * 24} hours)` : ""}.`
          : `It has no forecast made a whole ${model.step} ahead to look back on.`),
    );
  }
  return leadSteps;
}

export async function forecastPast(
  db: DbClient,
  project: Project,
  model: ForecastModel,
  unit: string,
  opts: { leadHours: number; days?: number; now?: Date },
): Promise<ForecastPast | null> {
  // One spelling for both reads: the readings are keyed by the identifier as the database writes it, in lower case.
  const unitId = unit.toLowerCase();
  const standing = model.standing as { shown?: unknown } | null;
  if (model.state !== "on_trial" || !standing || standing.shown !== true || model.source === "reference") return null;

  const stepMs = STEP_MS[model.step];
  const leadSteps = leadStepsOf(model, opts.leadHours);

  const asked = opts.days;
  const days = Math.min(PAST_DAYS_MAX, Math.max(1, Math.round(asked !== undefined && Number.isFinite(asked) ? asked : PAST_DAYS)));
  // The step running now is left out: it has not been measured whole.
  const to = floorTo(opts.now ?? new Date(), model.step);
  const from = new Date(to.getTime() - days * DAY_MS);
  const steps = Math.round((to.getTime() - from.getTime()) / stepMs);

  const [measureUnit, grid, frozen] = await Promise.all([
    unitOf(db, project, model.metric),
    // The read the model's score is computed from: same series, same grid, same hold.
    gridFor(db, project, `${TWIN_PREFIX}${model.metric}`, [unitId], from, to, model.step, null, model.holdHours),
    // A forecast older than the horizon before the window reaches none of its steps; one newer than the lead before its end was made too close.
    db.query<{ origin: Date; low: unknown; likely: unknown; high: unknown }>(
      `SELECT origin, low, likely, high
         FROM app.forecast_issued
        WHERE model_id = $1 AND unit_instance_id = $2 AND origin > $3 AND origin <= $4
        ORDER BY origin ASC`,
      [model.id, unitId, new Date(from.getTime() - model.horizonSteps * stepMs).toISOString(), new Date(to.getTime() - leadSteps * stepMs).toISOString()],
    ),
  ]);

  // Exactly one value per step, whatever the read gave: a unit with no series is a line of gaps.
  const line = grid.find((s) => s.entity === unitId)?.values ?? [];
  const measured = Array.from({ length: steps }, (_, i): Cell => {
    const v = line[i];
    return isNumber(v) ? v : null;
  });
  const rows: PastRow[] = frozen.rows.map((r) => ({ origin: new Date(r.origin), low: numbers(r.low), likely: numbers(r.likely), high: numbers(r.high) }));

  return {
    model: { key: model.key, label: model.label },
    metric: model.metric,
    unit: measureUnit,
    step: model.step,
    leadSteps,
    everyHours: rhythmOf(model),
    from: from.toISOString(),
    to: to.toISOString(),
    holdHours: model.holdHours ?? null,
    measured,
    ...pastOf(rows, measured, from.getTime(), stepMs, leadSteps),
  };
}

/** A threshold, as an alert rule holds one. */
export interface ReplayRule {
  op: TwinAlertOp;
  threshold: number;
}

export interface ReplayTally {
  /** Steps read past the threshold right after a step read on the other side of it. */
  crossings: number;
  /** Among them, those the forecast kept had past the threshold for that very step. */
  announced: number;
  /** Among them, those no forecast was kept for: they are not judged. */
  unforecast: number;
  /** Steps where the forecast kept passed the threshold, and the reading did not. */
  notHappened: number;
  /** Steps with a reading. */
  read: number;
  /** Every step read was past the threshold: there was no crossing to see coming. */
  alwaysPast: boolean;
}

/**
 * What a threshold would have said of a past, step by step.
 *
 * A crossing needs both sides read: a hole before it could hide when it began.
 * The forecast's own false alarm is counted the same way on its side: it passed
 * the threshold right after a step where it had not, and the reading did not.
 */
export function replayTally(measured: readonly Cell[], likely: readonly Cell[], rule: ReplayRule): ReplayTally {
  const fires = (v: Cell | undefined): boolean | null => (isNumber(v) ? compareOp(rule.op, v, rule.threshold) : null);
  const t: ReplayTally = { crossings: 0, announced: 0, unforecast: 0, notHappened: 0, read: 0, alwaysPast: false };
  let pastAll = true;
  for (let i = 0; i < measured.length; i += 1) {
    const now = fires(measured[i]);
    const said = fires(likely[i]);
    if (now !== null) {
      t.read += 1;
      if (!now) pastAll = false;
    }
    if (i === 0) continue;
    if (now === true && fires(measured[i - 1]) === false) {
      t.crossings += 1;
      if (said === null) t.unforecast += 1;
      else if (said) t.announced += 1;
    }
    if (said === true && fires(likely[i - 1]) === false && now === false) t.notHappened += 1;
  }
  t.alwaysPast = t.read > 0 && pastAll;
  return t;
}

/** How many units one tally reads at most. Past it the tally says it is capped, rather than read for minutes. */
export const REPLAY_UNITS_MAX = 400;

export interface NetworkReplay {
  model: { key: string; label: string };
  metric: string;
  step: ForecastStep;
  leadSteps: number;
  from: string;
  to: string;
  rule: ReplayRule;
  /** The units the model froze a forecast for, that the window can draw on: the ones the tally read. */
  units: number;
  /** Among them, the units with at least one step read. */
  unitsRead: number;
  /** Among them, the units that passed the threshold at least once. */
  unitsCrossed: number;
  /** Among them, the units past the threshold at every step read. */
  unitsAlwaysPast: number;
  crossings: number;
  announced: number;
  unforecast: number;
  notHappened: number;
  /** More units had forecasts than one tally reads: these figures cover the first `units` only. */
  capped: boolean;
}

/**
 * The replay of a threshold over every unit a shown model forecasts.
 *
 * Each unit is read by `forecastPast`, the read behind a site's own figures,
 * so the network's tally is the sum of what each site's card says, and no
 * other rule. A unit the model froze no forecast for is not in it: nothing
 * could have been announced there. Null when the display rule does not let the
 * model through.
 */
export async function networkReplay(
  db: DbClient,
  project: Project,
  model: ForecastModel,
  rule: ReplayRule,
  opts: { leadHours: number; days?: number; now?: Date },
): Promise<NetworkReplay | null> {
  const standing = model.standing as { shown?: unknown } | null;
  if (model.state !== "on_trial" || !standing || standing.shown !== true || model.source === "reference") return null;
  const stepMs = STEP_MS[model.step];
  const leadSteps = leadStepsOf(model, opts.leadHours);
  const now = opts.now ?? new Date();
  const days = Math.min(PAST_DAYS_MAX, Math.max(1, Math.round(opts.days !== undefined && Number.isFinite(opts.days) ? opts.days : PAST_DAYS)));
  const to = floorTo(now, model.step);
  const from = new Date(to.getTime() - days * DAY_MS);
  const { rows } = await db.query<{ unit: string }>(
    `SELECT DISTINCT unit_instance_id AS unit
       FROM app.forecast_issued
      WHERE model_id = $1 AND origin > $2 AND origin <= $3
      ORDER BY 1
      LIMIT $4`,
    [model.id, new Date(from.getTime() - model.horizonSteps * stepMs).toISOString(), new Date(to.getTime() - leadSteps * stepMs).toISOString(), REPLAY_UNITS_MAX + 1],
  );
  const units = rows.slice(0, REPLAY_UNITS_MAX).map((r) => String(r.unit).toLowerCase());
  const out: NetworkReplay = {
    model: { key: model.key, label: model.label },
    metric: model.metric,
    step: model.step,
    leadSteps,
    from: from.toISOString(),
    to: to.toISOString(),
    rule,
    units: units.length,
    unitsRead: 0,
    unitsCrossed: 0,
    unitsAlwaysPast: 0,
    crossings: 0,
    announced: 0,
    unforecast: 0,
    notHappened: 0,
    capped: rows.length > REPLAY_UNITS_MAX,
  };
  // A few units at a time: the read of one unit is three statements, and the network is a hundred units.
  for (let i = 0; i < units.length; i += 8) {
    const pasts = await Promise.all(units.slice(i, i + 8).map((u) => forecastPast(db, project, model, u, { leadHours: opts.leadHours, days, now })));
    for (const past of pasts) {
      if (!past) continue;
      const t = replayTally(past.measured, past.likely, rule);
      if (t.read > 0) out.unitsRead += 1;
      if (t.crossings > 0) out.unitsCrossed += 1;
      if (t.alwaysPast) out.unitsAlwaysPast += 1;
      out.crossings += t.crossings;
      out.announced += t.announced;
      out.unforecast += t.unforecast;
      out.notHappened += t.notHappened;
    }
  }
  return out;
}
