import type { GridAgg, GridAnswer, GridStep } from "../series-api";
import type { BandRule } from "../command/site-metric";
import { wouldFire } from "../command/site-metric";

// ---------------------------------------------------------------------------
// The Analysis page: one kept series, a few sites, a period, and four ways to
// look at it. Over time, against the period before, by hour of the day, and
// every site in order.
//
// The server reads the series on a regular grid (POST /series/read): every
// value here was measured. What is worked out in the page is arithmetic on
// them: an average, a highest, the time past a threshold. An hour with no
// reading is left out of it, and is counted, so that an average says what it
// was made of.
//
// A view kept on a board is this question, never its answer: it is asked again
// each time the board is opened.
// ---------------------------------------------------------------------------

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export type View = "time" | "before" | "profile" | "ranking";
export type Rank = "mean" | "max" | "over";
export type Shift = "before" | "week";
export type Period = { days: number } | { from: string; to: string };

/** A site drawn, with the colour it keeps while others come and go. */
export interface Chosen {
  id: string;
  slot: number;
}

export interface Question {
  step: GridStep;
  agg: GridAgg;
  period: Period;
  sites: Chosen[];
  /** The one compared with its own past. Null: the first. */
  focus: string | null;
  shift: Shift;
  rank: Rank;
}

/** As many sites as there are colours that can be told apart on this ground. */
export const SITES_MOST = 6;
/**
 * The colours of the sites, in the order they are given out. They mean
 * nothing but "this one": checked for their contrast on the dark ground and for
 * eyes that do not tell red from green, each beside the next.
 */
export const TINTS = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23"] as const;

export const PERIODS = [
  { days: 1, label: "24 h" },
  { days: 7, label: "7 d" },
  { days: 30, label: "30 d" },
  { days: 90, label: "90 d" },
] as const;

export const START: Question = { step: "hour", agg: "mean", period: { days: 7 }, sites: [], focus: null, shift: "before", rank: "mean" };

/** The step a period is first read at: hours while they can be told apart, then days. */
export const stepFor = (days: number): GridStep => (days > 45 ? "day" : "hour");


const midnight = (t: number): number => new Date(t).setHours(0, 0, 0, 0);
/** The same clock, some days away: a day is not always 24 hours. */
const daysFrom = (t: number, days: number): number => {
  const d = new Date(t);
  d.setDate(d.getDate() + days);
  return d.getTime();
};

/** From when to when a period runs: whole steps that are over, so that nothing is compared on an hour half read. */
export function windowOf(q: Pick<Question, "period" | "step">, now: number): { from: number; to: number } {
  if ("from" in q.period) return { from: Date.parse(q.period.from), to: Date.parse(q.period.to) };
  const to = q.step === "day" ? midnight(now) : Math.floor(now / HOUR) * HOUR;
  return { from: q.step === "day" ? daysFrom(to, -q.period.days) : to - q.period.days * DAY, to };
}

/** The stretch a period is held against: as long just before it, or the same days a week sooner. */
export function shiftedOf(w: { from: number; to: number }, shift: Shift): { from: number; to: number } {
  if (shift === "week") return { from: daysFrom(w.from, -7), to: daysFrom(w.to, -7) };
  return { from: w.from - (w.to - w.from), to: w.from };
}

/** Whether "a week sooner" is another stretch than "just before": under a week, and never over it. */
export const weekOffered = (w: { from: number; to: number }): boolean => w.to - w.from < 7 * DAY - HOUR;

export interface Stats {
  /** Null when nothing was read. */
  mean: number | null;
  max: number | null;
  min: number | null;
  /** Hours past the threshold. Null without one. */
  over: number | null;
  /** Steps with a value, of how many. */
  read: number;
  of: number;
}

const isNumber = (v: number | null): v is number => v !== null && Number.isFinite(v);

export function statsOf(values: readonly (number | null)[], step: GridStep, rule: BandRule | null): Stats {
  const read = values.filter(isNumber);
  if (read.length === 0) return { mean: null, max: null, min: null, over: rule ? 0 : null, read: 0, of: values.length };
  return {
    mean: read.reduce((s, v) => s + v, 0) / read.length,
    max: Math.max(...read),
    min: Math.min(...read),
    over: rule ? read.filter((v) => wouldFire(v, rule)).length * (step === "day" ? 24 : 1) : null,
    read: read.length,
    of: values.length,
  };
}

export interface ProfileBin {
  label: string;
  mean: number | null;
  /** How many values it is made of. */
  of: number;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** The average by hour of the day, or by day of the week when the series is read by the day. On the clock of whoever looks. */
export function profileOf(grid: readonly string[], values: readonly (number | null)[], step: GridStep): ProfileBin[] {
  const labels = step === "day" ? WEEKDAYS : Array.from({ length: 24 }, (_, h) => String(h).padStart(2, "0"));
  const sums = labels.map(() => ({ sum: 0, of: 0 }));
  values.forEach((v, i) => {
    if (!isNumber(v)) return;
    const at = new Date(grid[i]!);
    const bin = sums[step === "day" ? (at.getDay() + 6) % 7 : at.getHours()]!;
    bin.sum += v;
    bin.of += 1;
  });
  return sums.map((b, i) => ({ label: labels[i]!, mean: b.of ? b.sum / b.of : null, of: b.of }));
}

export interface Ranked {
  id: string;
  label: string;
  value: number;
}

/** Every site by one figure, the worst first: the highest, or the lowest when low is what is watched for. One with nothing read is not ranked. */
export function rankingOf(answer: Pick<GridAnswer, "series" | "step">, rank: Rank, rule: BandRule | null): Ranked[] {
  const lowIsBad = rank !== "over" && (rule?.op === "<" || rule?.op === "<=");
  return answer.series
    .flatMap((s): Ranked[] => {
      const st = statsOf(s.values, answer.step, rule);
      const value = rank === "over" ? st.over : rank === "max" ? (lowIsBad ? st.min : st.max) : st.mean;
      return st.read > 0 && value !== null ? [{ id: s.entity, label: s.label, value }] : [];
    })
    .sort((a, b) => (lowIsBad ? a.value - b.value : b.value - a.value) || a.label.localeCompare(b.label));
}

/** Adds a site, on the first colour that is free: the others keep theirs. */
export function addSite(q: Question, id: string): Question {
  if (q.sites.some((s) => s.id === id) || q.sites.length >= SITES_MOST) return q;
  const slot = TINTS.findIndex((_, i) => !q.sites.some((s) => s.slot === i));
  return { ...q, sites: [...q.sites, { id, slot }] };
}
export const dropSite = (q: Question, id: string): Question => ({ ...q, sites: q.sites.filter((s) => s.id !== id), focus: q.focus === id ? null : q.focus });
export const focusOf = (q: Question): string | null => (q.focus && q.sites.some((s) => s.id === q.focus) ? q.focus : (q.sites[0]?.id ?? null));

// --- a question in an address, and on a board ------------------------------

const VIEWS: readonly View[] = ["time", "before", "profile", "ranking"];
const one = <T extends string>(v: unknown, of: readonly T[], or: T): T => (of.includes(v as T) ? (v as T) : or);

/** A question read from an address or from a card: what cannot be read is as a new page has it. */
export function readQuestion(raw: unknown): Question {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const p = (o.period && typeof o.period === "object" ? o.period : {}) as Record<string, unknown>;
  const [from, to] = [Date.parse(String(p.from)), Date.parse(String(p.to))];
  const days = Number(p.days);
  const period: Period = from < to ? { from: new Date(from).toISOString(), to: new Date(to).toISOString() } : Number.isInteger(days) && days > 0 && days <= 400 ? { days } : START.period;
  const sites: Chosen[] = [];
  for (const s of Array.isArray(o.sites) ? (o.sites as Record<string, unknown>[]) : []) {
    const slot = Number(s?.slot);
    if (typeof s?.id === "string" && s.id && Number.isInteger(slot) && slot >= 0 && slot < SITES_MOST && !sites.some((x) => x.id === s.id || x.slot === slot)) sites.push({ id: s.id, slot });
  }
  return {
    step: one(o.step, ["hour", "day"] as const, "hour"),
    agg: one(o.agg, ["mean", "max", "last"] as const, "mean"),
    period,
    sites,
    focus: typeof o.focus === "string" ? o.focus : null,
    shift: one(o.shift, ["before", "week"] as const, "before"),
    rank: one(o.rank, ["mean", "max", "over"] as const, "mean"),
  };
}
export const readView = (v: unknown): View => one(v, VIEWS, "time");

/** The address of an analysis: the series, and the question as it stands. */
export const hrefOf = (series: string, q: Question): string => `/studio/analysis?series=${encodeURIComponent(series)}&q=${encodeURIComponent(JSON.stringify(q))}`;

export function questionFrom(params: { get(name: string): string | null }): { series: string | null; q: Question } {
  let raw: unknown = null;
  try {
    raw = JSON.parse(params.get("q") ?? "null");
  } catch {
    // An address cut in two opens a new page rather than an error.
  }
  let q = readQuestion(raw);
  const site = params.get("site");
  if (site) q = addSite(q, site);
  return { series: params.get("series"), q };
}

export interface Tick {
  i: number;
  label: string;
}

/** Every so many of them, so that `room` at most are left. */
const thinned = (ticks: Tick[], room: number): Tick[] => ticks.filter((_, i) => i % Math.max(1, Math.ceil(ticks.length / Math.max(1, room))) === 0);

/** What stands under an axis of time: a day where it starts, or the hours of a short stretch. Never one day twice. */
export function ticksOf(grid: readonly string[], step: GridStep, room: number): Tick[] {
  if (step === "day") return thinned(grid.map((g, i) => ({ i, label: whenSaid(g, "day") })), room);
  const at = grid.map((g, i) => ({ i, d: new Date(g) }));
  if (grid.length <= 48) return thinned(at.filter(({ d }) => d.getHours() % 3 === 0).map(({ i, d }) => ({ i, label: d.getHours() === 0 ? whenSaid(d.getTime(), "day") : `${two(d.getHours())}:00` })), room);
  return thinned(at.filter(({ d }) => d.getHours() === 0).map(({ i, d }) => ({ i, label: whenSaid(d.getTime(), "day") })), room);
}

// --- words ------------------------------------------------------------------

const two = (n: number) => String(n).padStart(2, "0");
/** "Dec 17, 14:00", or "Dec 17" for a day. */
export function whenSaid(iso: string | number, step: GridStep): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString("en-CA", { month: "short", day: "numeric" });
  return step === "day" ? day : `${day}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}
export function periodSaid(w: { from: number; to: number }, step: GridStep): string {
  return step === "day" ? `${whenSaid(w.from, "day")} to ${whenSaid(daysFrom(w.to, -1), "day")}` : `${whenSaid(w.from, "hour")} to ${whenSaid(w.to, "hour")}`;
}
export const AGG_SAID: Record<GridAgg, string> = { mean: "average", max: "highest", last: "last value" };
export const RANK_SAID: Record<Rank, string> = { mean: "Average", max: "Worst value", over: "Time past the threshold" };
