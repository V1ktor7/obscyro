import type { DbClient } from "../lib/db.js";
import { BadRequest } from "../lib/errors.js";
import { quietOf, spokenOf, withQuiet, type Heard, type KeptPoint } from "./series.js";
import { compareOp, type TwinAlertOp } from "./twin.js";

// ---------------------------------------------------------------------------
// Is this reading unusual, here, at this hour?
//
// A fixed threshold says the same thing to every site. An emergency room that
// lives at 200 % is past it every day of the year; one that goes from 75 % to
// 225 % overnight is lost in the same list. A rule can ask the other question.
//
// It is a hypothesis test. A site is its own reference:
//
//   mean, spread   of the same site at the same hour, one hour either side,
//                  over the 28 days before the reading;
//   z              (reading - mean) / spread: how far it is, in spreads;
//   limits         read from the z of every reading of every site the rule
//                  covers, not from a normal table: real readings go far more
//                  often than a bell curve says. At 99 %, half a percent of
//                  them lie past each limit.
//
// Four things are deliberate:
//
//   the past only     a reading is held against what came before it, never
//                     against itself: an anomaly does not hide in its own mean.
//   real readings     an hour counts when the source spoke in it. A figure
//                     repeated while the source is silent is not a second one.
//   a least spread    a site that barely moves would cry out over one patient:
//                     its spread is never less than its own smallest step.
//   steady limits     they are worked out once a day: an hour more of readings
//                     changes next to nothing to them.
//
// What it does not see: a slow drift. A site that fills a little more each week
// takes its habit with it, which is why a fixed number stays possible.
// ---------------------------------------------------------------------------

const HOUR_MS = 3_600_000;
const DAY_HOURS = 24;

/** The days a habit is made of, and the days a rule is tried on. */
export const USUAL_DAYS = 28;
const SPAN_HOURS = USUAL_DAYS * DAY_HOURS;
/** The fewest readings a mean and a spread are worked out from. */
export const USUAL_LEAST = 20;
/** An alert closes once the site is this close to its mean, in spreads. */
export const BACK_WITHIN = 1;
/** The fewest readings left past each limit: under that, a limit would rest on a few odd cases. */
export const TAIL_LEAST = 20;

export const CONFIDENCE = { min: 90, max: 99.9 } as const;
export const READINGS = { min: 1, max: 6 } as const;
export const USUAL_SIDES = ["high", "low", "both"] as const;
export type UsualSide = (typeof USUAL_SIDES)[number];

/** What a rule asks when it compares with the habit of each site. */
export interface UsualRule {
  /** In percent: 99 leaves half a percent of the readings past each limit. */
  confidence: number;
  side: UsualSide;
  /** How many readings in a row, past a limit to open the alert, back near the mean to close it. */
  readings: number;
}

/** One reading held against the habit of its site. */
export interface Judged {
  value: number;
  mean: number;
  spread: number;
  z: number;
}

const middle = (sorted: readonly number[], p: number): number => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;

/** The smallest step a site's values usually move by: one stretcher, said in the measure's own unit. Null when they never moved. */
export function stepOf(values: readonly (number | null)[]): number | null {
  const moves: number[] = [];
  let last: number | null = null;
  for (const v of values) {
    if (v === null) continue;
    if (last !== null && v !== last) moves.push(Math.abs(v - last));
    last = v;
  }
  // Not the very smallest: a capacity that changes along with the count leaves a few steps close to nothing.
  return moves.length === 0 ? null : middle(moves.sort((a, b) => a - b), 0.1);
}

/**
 * A reading held against its site's habit: the same hour of the day and the
 * one either side, over the days before. Null when the hour has no reading,
 * when too few came before, or when the site never moved.
 *
 * `values` is hour by hour. The hours of a day are counted back from the
 * reading, so no clock is needed; a change of clock is absorbed by the hour
 * taken on each side.
 */
export function judge(values: readonly (number | null)[], i: number, step: number | null): Judged | null {
  const value = values[i] ?? null;
  const own = value === null ? null : habitAt(values, i, step);
  return value === null || !own ? null : { value, ...own, z: (value - own.mean) / own.spread };
}

/** The mean and the spread a site has at an hour, from the days before it. The hour may still be ahead. `upto`: the last hour that is known. */
export function habitAt(values: readonly (number | null)[], i: number, step: number | null, upto = Infinity): { mean: number; spread: number } | null {
  if (step === null) return null;
  let n = 0;
  let sum = 0;
  let squares = 0;
  for (let back = DAY_HOURS; back <= SPAN_HOURS; back += DAY_HOURS) {
    for (let j = i - back - 1; j <= i - back + 1; j++) {
      const v = j < 0 || j > upto || i - j > SPAN_HOURS ? null : (values[j] ?? null);
      if (v === null) continue;
      n += 1;
      sum += v;
      squares += v * v;
    }
  }
  if (n < USUAL_LEAST) return null;
  const mean = sum / n;
  return { mean, spread: Math.max(Math.sqrt(Math.max(0, squares - n * mean * mean) / (n - 1)), step) };
}

/** The highest confidence that still leaves `TAIL_LEAST` readings past each limit; null when not even the lowest does. */
export function mostConfidence(readings: number): number | null {
  if (readings <= 0) return null;
  const most = Math.min(CONFIDENCE.max, Math.floor((100 - (200 * TAIL_LEAST) / readings) * 10) / 10);
  return most >= CONFIDENCE.min ? most : null;
}

export interface Limits {
  low: number;
  high: number;
}

/** The two limits at a confidence: what is left out is cut in two, half on each side. `sorted` are the z observed, lowest first. */
export function limitsAt(sorted: readonly number[], confidence: number): Limits | null {
  const most = mostConfidence(sorted.length);
  if (most === null) return null;
  const out = (100 - Math.min(confidence, most)) / 100;
  return { low: middle(sorted, out / 2), high: middle(sorted, 1 - out / 2) };
}

type Line = { op: TwinAlertOp; threshold: number };
type Side = "high" | "low";

/** The side a rule is worried about, from its comparison: over a number, highs; under it, lows. */
export const worriesAbout = (op: TwinAlertOp): Side | null => (op === ">" || op === ">=" ? "high" : op === "<" || op === "<=" ? "low" : null);

/** Is an alert on this side the calm one: the opposite of what the rule worries about? */
export const isCalm = (op: TwinAlertOp, side: Side): boolean => {
  const worry = worriesAbout(op);
  return worry !== null && worry !== side;
};

/** What a stretch of readings makes of a rule. */
export interface Walked {
  /** The side an alert stands on when the readings end, with the last one judged; null when none stands. */
  standing: { side: Side; last: Judged } | null;
  opened: Record<Side, number>;
  /** How many of the readings an alert stood at. */
  stood: number;
  /** How many readings could be held against a habit. */
  judged: number;
}

/**
 * Walk the readings of a site, oldest first. An alert opens after `readings`
 * in a row past a limit, and closes after as many back near the mean. Between
 * the two it stands, so that a value sitting on a limit does not flicker.
 *
 * On the side the rule worries about, a reading counts only past the rule's own
 * line: 60 % at a site that lives at 20 % is unusual, and is no overflow.
 */
export function walk(readings: readonly (Judged | null)[], rule: UsualRule & Line, limits: Limits): Walked {
  const worry = worriesAbout(rule.op);
  const lineAllows = (side: Side, j: Judged): boolean => worry !== side || compareOp(rule.op, j.value, rule.threshold);
  const past = (side: Side, j: Judged): boolean => (side === "high" ? j.z >= limits.high : j.z <= limits.low) && lineAllows(side, j);
  const watched: Side[] = rule.side === "both" ? ["high", "low"] : [rule.side];
  const run: Record<Side, number> = { high: 0, low: 0 };
  const out: Walked = { standing: null, opened: { high: 0, low: 0 }, stood: 0, judged: 0 };
  let side: Side | null = null;
  let back = 0;
  for (const j of readings) {
    if (!j) continue;
    out.judged += 1;
    if (side === null) {
      for (const s of watched) {
        run[s] = past(s, j) ? run[s] + 1 : 0;
        if (run[s] < rule.readings) continue;
        side = s;
        back = 0;
        out.opened[s] += 1;
        break;
      }
    } else {
      const near = (side === "high" ? j.z : -j.z) < BACK_WITHIN;
      back = near || !lineAllows(side, j) ? back + 1 : 0;
      if (back >= rule.readings) {
        side = null;
        run.high = run.low = 0;
      }
    }
    if (side !== null) out.stood += 1;
    out.standing = side === null ? null : { side, last: j };
  }
  return out;
}

// --- the readings, hour by hour --------------------------------------------------

export interface PointOfUnit extends KeptPoint {
  unit: string;
  /** The source said when the value was true. */
  dated: boolean;
}

/** The hours a source was read in, over all the units: how many were read, and how many had moved. */
export function heardIn(points: readonly PointOfUnit[]): Heard[] {
  const hours = new Map<number, { at: number; read: Set<string>; moved: Set<string> }>();
  let before: PointOfUnit | null = null;
  for (const p of points) {
    const at = p.at.getTime();
    const hour = Math.floor(at / HOUR_MS);
    const h = hours.get(hour) ?? { at, read: new Set<string>(), moved: new Set<string>() };
    h.at = Math.max(h.at, at);
    h.read.add(p.unit);
    if (before && before.unit === p.unit && before.value !== p.value) h.moved.add(p.unit);
    hours.set(hour, h);
    before = p;
  }
  return [...hours.values()].sort((a, b) => a.at - b.at).map((h) => ({ at: h.at, read: h.read.size, moved: h.moved.size }));
}

/**
 * The points of every unit as one value an hour, from `from`: the last one read
 * in the hour, null when there was none.
 *
 * A measure whose source gives no time is written down only when it changes:
 * its value holds in between, for the hours that are over.
 *
 * `points` are sorted by unit, then by time.
 */
export function hourly(points: readonly PointOfUnit[], from: number, now: number): Map<string, (number | null)[]> {
  const hours = Math.floor((now - from) / HOUR_MS) + 1;
  const quiet = quietOf(spokenOf(heardIn(points)), now);
  const byUnit = new Map<string, PointOfUnit[]>();
  for (const p of points) {
    const list = byUnit.get(p.unit);
    if (list) list.push(p);
    else byUnit.set(p.unit, [p]);
  }
  const out = new Map<string, (number | null)[]>();
  for (const [unit, list] of byUnit) {
    const values: (number | null)[] = Array.from({ length: hours }, () => null);
    const read: boolean[] = Array.from({ length: hours }, () => false);
    const dated = list.some((p) => p.dated);
    for (const p of dated ? withQuiet(list, quiet) : list) {
      const i = Math.floor((p.at.getTime() - from) / HOUR_MS);
      if (i < 0 || i >= hours) continue;
      values[i] = p.value;
      read[i] = true;
    }
    if (!dated) for (let i = 1; i < hours - 1; i++) if (!read[i]) values[i] = values[i - 1]!;
    out.set(unit, values);
  }
  return out;
}

// --- what is known of a measure's habit, kept between two evaluations ---------------

export interface Habit {
  /** The first hour of the values. */
  from: number;
  /** When the whole was last read, and when what is new was. */
  wholeAt: number;
  freshAt: number;
  values: Map<string, (number | null)[]>;
  steps: Map<string, number | null>;
  /** For each unit, its readings of the last `USUAL_DAYS` held against its habit, oldest first. */
  judged: Map<string, (Judged | null)[]>;
  /** Every z of those readings when the whole was read, lowest first: what the limits are read from. */
  sorted: number[];
  /** How a value is written: " %" for a percentage, nothing otherwise. */
  suffix: string;
}

/** The whole is read again once a day; what is new, every five minutes, over the last days. */
const WHOLE_EVERY_MS = DAY_HOURS * HOUR_MS;
const FRESH_EVERY_MS = 5 * 60_000;
const FRESH_HOURS = 4 * DAY_HOURS;

async function pointsOf(db: DbClient, projectId: string, metric: string, units: readonly string[], since: Date): Promise<PointOfUnit[]> {
  if (units.length === 0) return [];
  // Unit by unit, on the index a unit's own history is read with: the other measures of the project are not walked through.
  const { rows } = await db.query<{ unit: string; value: number | null; at: Date; recorded_at: Date; dated: boolean }>(
    `SELECT u.id AS unit, r.value, COALESCE(r.observed_at, r.recorded_at) AS at, r.recorded_at, r.observed_at IS NOT NULL AS dated
       FROM unnest($3::uuid[]) AS u(id)
       JOIN app.twin_reading r ON r.unit_instance_id = u.id AND r.metric = $2 AND r.project_id = $1 AND r.recorded_at >= $4
      ORDER BY u.id, 3, r.recorded_at`,
    [projectId, metric, units, since],
  );
  return rows.map((r) => ({ unit: r.unit, value: r.value === null ? null : Number(r.value), at: r.at, seenAt: r.recorded_at, dated: r.dated }));
}

async function suffixOf(db: DbClient, projectId: string, metric: string): Promise<string> {
  const { rows } = await db.query<{ unit: string }>(
    `SELECT unit FROM app.twin_metric WHERE key = $2 AND organization_id = (SELECT organization_id FROM app.project WHERE id = $1) LIMIT 1`,
    [projectId, metric],
  );
  return rows[0]?.unit === "percent" ? " %" : "";
}

/** The last `USUAL_DAYS` of a unit, judged. With `since`, only from that hour on: what came before is taken from `kept`. */
function judgeAll(values: readonly (number | null)[], step: number | null): (Judged | null)[] {
  const start = Math.max(0, values.length - SPAN_HOURS);
  return Array.from({ length: values.length - start }, (_, k) => judge(values, start + k, step));
}

/** A habit from the hourly values of its units. */
export function habitOf(values: Map<string, (number | null)[]>, from: number, now: number, suffix = ""): Habit {
  const steps = new Map([...values].map(([u, v]) => [u, stepOf(v)]));
  const judged = new Map([...values].map(([u, v]) => [u, judgeAll(v, steps.get(u) ?? null)]));
  const sorted = [...judged.values()].flatMap((js) => js.flatMap((j) => (j ? [j.z] : []))).sort((a, b) => a - b);
  return { from, wholeAt: now, freshAt: now, values, steps, judged, sorted, suffix };
}

/** The same habit with its last hours read again: the values and their z move, the limits stay those of the day. */
export function refreshed(habit: Habit, tail: Map<string, (number | null)[]>, tailFrom: number, now: number): Habit {
  const start = Math.round((tailFrom - habit.from) / HOUR_MS);
  const hours = Math.floor((now - habit.from) / HOUR_MS) + 1;
  const values = new Map<string, (number | null)[]>();
  for (const unit of new Set([...habit.values.keys(), ...tail.keys()])) {
    const old = habit.values.get(unit) ?? [];
    const recent = tail.get(unit) ?? [];
    values.set(unit, Array.from({ length: hours }, (_, i) => (i < start ? (old[i] ?? null) : (recent[i - start] ?? null))));
  }
  const steps = new Map([...values].map(([u, v]) => [u, habit.steps.get(u) ?? stepOf(v)]));
  return { ...habit, freshAt: now, values, steps, judged: new Map([...values].map(([u, v]) => [u, judgeAll(v, steps.get(u) ?? null)])) };
}

const kept = new Map<string, Promise<Habit>>();
/** Past this many habits held, the oldest goes: a rule being written may try many. */
const KEPT_MOST = 24;

async function read(db: DbClient, projectId: string, metric: string, units: readonly string[], now: number, before: Habit | null): Promise<Habit> {
  const hour = Math.floor(now / HOUR_MS) * HOUR_MS;
  if (before && now - before.wholeAt < WHOLE_EVERY_MS) {
    if (now - before.freshAt < FRESH_EVERY_MS) return before;
    const from = Math.max(before.from, hour - FRESH_HOURS * HOUR_MS);
    return refreshed(before, hourly(await pointsOf(db, projectId, metric, units, new Date(from)), from, now), from, now);
  }
  const from = hour - 2 * SPAN_HOURS * HOUR_MS;
  const [points, suffix] = await Promise.all([pointsOf(db, projectId, metric, units, new Date(from)), suffixOf(db, projectId, metric)]);
  return habitOf(hourly(points, from, now), from, now, suffix);
}

/** The habit of a measure over these units, read once and kept: every evaluation, and every rule being tried, share it. */
export function habitFor(db: DbClient, projectId: string, metric: string, unitKind: string | null, units: readonly string[], now: Date = new Date()): Promise<Habit> {
  const key = `${projectId}|${metric}|${unitKind ?? ""}`;
  const held = kept.get(key);
  const next = (held ?? Promise.resolve(null)).catch(() => null).then((before) => read(db, projectId, metric, units, now.getTime(), before));
  kept.delete(key);
  kept.set(key, next);
  // A failed read is not a habit: the next asker reads again, from the last one that worked.
  next.catch(() => {
    if (kept.get(key) !== next) return;
    if (held) kept.set(key, held);
    else kept.delete(key);
  });
  while (kept.size > KEPT_MOST) kept.delete(kept.keys().next().value!);
  return next;
}

/**
 * What is usual at a unit over hours to come: the two values past which a
 * reading would be unusual there, hour by hour from `from`. An hour too little
 * is known of has none; null when no hour has any.
 *
 * What an event can reach is a count, or a ratio of two: nothing usual is under zero.
 */
export function usualAhead(habit: Habit, limits: Limits, unit: string, from: number, hours: number, upto: number): { low: (number | null)[]; high: (number | null)[] } | null {
  const values = habit.values.get(unit);
  if (!values) return null;
  const hourOf = (t: number) => Math.floor((t - habit.from) / HOUR_MS);
  const own = Array.from({ length: hours }, (_, h) => habitAt(values, hourOf(from) + h, habit.steps.get(unit) ?? null, hourOf(upto)));
  if (own.every((o) => o === null)) return null;
  return { low: own.map((o) => (o ? Math.max(0, o.mean + limits.low * o.spread) : null)), high: own.map((o) => (o ? Math.max(0, o.mean + limits.high * o.spread) : null)) };
}

// --- what it makes of a rule --------------------------------------------------------

/**
 * Where a unit stands for a rule: past its limits, as usual, or not known, when
 * too little of its past was kept to say.
 */
export type Standing = { state: "out"; side: Side; calm: boolean; usual: number; z: number } | { state: "usual" } | { state: "unknown" };

/** For each rule that compares with the habit, where each unit stands. A rule missing here could not be read. */
export type Standings = ReadonlyMap<string, ReadonlyMap<string, Standing>>;

export function standingsOf(habit: Habit, rule: UsualRule & Line): Map<string, Standing> {
  const limits = limitsAt(habit.sorted, rule.confidence);
  const out = new Map<string, Standing>();
  for (const [unit, judged] of habit.judged) {
    const w = limits ? walk(judged, rule, limits) : null;
    if (!w || w.judged === 0) out.set(unit, { state: "unknown" });
    else if (!w.standing) out.set(unit, { state: "usual" });
    else out.set(unit, { state: "out", side: w.standing.side, calm: isCalm(rule.op, w.standing.side), usual: w.standing.last.mean, z: w.standing.last.z });
  }
  return out;
}

/** The sentence of a calm alert. The rule's own message was written for the other side. */
export function calmMessage(unit: string, value: number, usual: number, side: Side, suffix: string): string {
  return `${unit} — ${roughly(value)}${suffix}, ${side === "low" ? "lower" : "higher"} than usual (${roughly(usual)}${suffix})`;
}

/** A level as a person says it: "207", "6.4". */
export const roughly = (v: number): string => String(Math.abs(v) >= 10 ? Math.round(v) : Math.round(v * 10) / 10);

// --- a rule tried on the days that were -----------------------------------------------

export interface Trial {
  /** False when too little of the past was kept to try the rule: nothing below then says anything. */
  enough: boolean;
  /** The days tried, the units read over them, and the readings that could be judged. */
  days: number;
  units: number;
  readings: number;
  newPerDay: number;
  openAtOnce: number;
  /** What would be open now, by side. */
  openNow: Record<Side, number>;
  /** For a rule that compares with the habit. */
  usual: {
    limits: Limits;
    /** The highest confidence the readings allow. */
    most: number;
    /** How many readings fell in each band of z: from -5 to 5, a fifth of a spread each. */
    spread: number[];
  } | null;
}

export const BANDS = { from: -5, width: 0.2, count: 50 } as const;

export function bandsOf(sorted: readonly number[]): number[] {
  const out: number[] = Array.from({ length: BANDS.count }, () => 0);
  for (const z of sorted) {
    const b = Math.floor((z - BANDS.from) / BANDS.width);
    if (b >= 0 && b < BANDS.count) out[b]! += 1;
  }
  return out;
}

const NOTHING: Trial = { enough: false, days: 0, units: 0, readings: 0, newPerDay: 0, openAtOnce: 0, openNow: { high: 0, low: 0 }, usual: null };

/** What a rule would have raised over the days kept: the same walk as the one that raises alerts. */
export function trialOf(habit: Habit, rule: Line & { usual: UsualRule | null }): Trial {
  const limits = rule.usual ? limitsAt(habit.sorted, rule.usual.confidence) : null;
  if (rule.usual && !limits) return NOTHING;
  // A fixed number asks one thing of a reading, and one reading is enough either way.
  const side: Side = worriesAbout(rule.op) ?? "high";
  const heard = new Set<number>();
  const total = { opened: 0, stood: 0, units: 0, readings: 0 };
  const openNow: Record<Side, number> = { high: 0, low: 0 };
  for (const [unit, judged] of habit.judged) {
    const w = rule.usual && limits ? walk(judged, { ...rule.usual, op: rule.op, threshold: rule.threshold }, limits) : null;
    if (w) {
      judged.forEach((j, i) => j && heard.add(i));
      if (w.judged === 0) continue;
      total.units += 1;
      total.readings += w.judged;
      total.opened += w.opened.high + w.opened.low;
      total.stood += w.stood;
      if (w.standing) openNow[w.standing.side] += 1;
      continue;
    }
    const values = habit.values.get(unit)!.slice(-judged.length);
    let on = false;
    let read = 0;
    values.forEach((v, i) => {
      if (v === null) return;
      heard.add(i);
      read += 1;
      const fires = compareOp(rule.op, v, rule.threshold);
      if (fires && !on) total.opened += 1;
      on = fires;
      if (on) total.stood += 1;
    });
    if (read === 0) continue;
    total.units += 1;
    total.readings += read;
    if (on) openNow[side] += 1;
  }
  if (heard.size === 0) return NOTHING;
  const hours = [...heard];
  const days = Math.max(1, Math.round((Math.max(...hours) - Math.min(...hours) + 1) / DAY_HOURS));
  return {
    enough: true,
    days,
    units: total.units,
    readings: total.readings,
    newPerDay: total.opened / days,
    openAtOnce: total.stood / heard.size,
    openNow,
    usual: limits ? { limits, most: mostConfidence(habit.sorted.length)!, spread: bandsOf(habit.sorted) } : null,
  };
}

/** Refuses what a rule on the habit cannot do. `rule` is what the rule becomes, not the part sent. */
export function checkUsualRule(rule: { metric: string; asMeasured: boolean; aheadHours: number | null; usual: UsualRule | null }): void {
  if (!rule.usual) return;
  if (/^(fn|short|left|mean):/.test(rule.metric)) throw BadRequest("USUAL_NEEDS_A_MEASURE", "Only a measure of the project has a past to compare with. Give this rule a fixed number.");
  if (!rule.asMeasured || rule.aheadHours !== null) throw BadRequest("USUAL_AS_MEASURED", "A rule that compares with what is usual looks at the measure, and not ahead. To look ahead, give it a fixed number.");
}
