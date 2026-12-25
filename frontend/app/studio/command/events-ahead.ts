import type { EventObject, EventType } from "../events-api";
import { formatMetricValue } from "../twin-ui";
import type { Place } from "./forecast-scenario";
import { clockText } from "./site-levers";
import { wouldFire, type BandRule } from "./site-metric";

// ---------------------------------------------------------------------------
// Events on the timeline.
//
// What was written down is an object of the ontology, with a start and an end:
// it is drawn where it stood, and what was measured while it lasted is set
// beside what was measured just before. Close in time, and nothing more.
//
// What a person tries is a copy: "and if it came on Monday?". It hits every
// scenario alike, so that the ways to answer it are compared on the same blow.
// It is held by the page and written nowhere. The server counts it.
// ---------------------------------------------------------------------------

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const QUARTER = 15 * MINUTE;
const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** As many as the server counts at once. */
export const EVENTS_MOST = 8;

/** An event set on a forecast by hand, to see what it would take. */
export interface TriedEvent extends Place {
  id: string;
  /** The object type, by its identifier. */
  type: string;
  name: string;
  /** How much it changes. Null: nobody said yet, and it is not counted. */
  amount: number | null;
  /** The event written down it was copied from, when it was. */
  like?: string;
  /** The units it hits, each with an amount of its own, or null for that of the event. */
  at?: Readonly<Record<string, number | null>>;
}

/** What holds events set on a forecast. */
export interface Hits {
  events?: TriedEvent[];
}

/** A moment as it was written, on the clock of whoever looks. A day with no clock starts at midnight, and ends at the next. */
export function momentOfText(text: string, asEnd = false): number | null {
  const t = text.trim();
  const at = DAY_ONLY.test(t) ? new Date(`${t}T00:00:00`) : new Date(t);
  if (Number.isNaN(at.getTime())) return null;
  if (asEnd && DAY_ONLY.test(t)) at.setDate(at.getDate() + 1);
  return at.getTime();
}

/** From when to when an event stood. Null when its dates cannot be read. An end that cannot be read is said to be none. */
export function spanOf(e: Pick<EventObject, "start" | "end">): Place | null {
  const from = momentOfText(e.start);
  if (from === null) return null;
  const until = e.end === null ? null : momentOfText(e.end, true);
  return { from, until: until !== null && until > from ? until : null };
}

const snap = (t: number): number => Math.round(t / QUARTER) * QUARTER;
const eventsOf = (w: Hits): readonly TriedEvent[] => w.events ?? [];

/** Sets an event on the forecast at an hour, never before now. `lasts`: as long as the one it is copied from. `unit`: where it hits first. */
export function addEvent<T extends Hits>(w: T, e: { type: string; name: string; amount: number | null; lasts: number | null; like?: string; unit?: string }, at: number, now: number): T {
  const events = eventsOf(w);
  if (events.length >= EVENTS_MOST) return w;
  const id = `e${Math.max(0, ...events.map((x) => Number(x.id.slice(1)) || 0)) + 1}`;
  const from = Math.max(now, snap(at));
  return { ...w, events: [...events, { id, type: e.type, name: e.name, amount: e.amount, from, until: e.lasts === null ? null : from + Math.max(HOUR, e.lasts), ...(e.like ? { like: e.like } : {}), ...(e.unit ? { at: { [e.unit]: null } } : {}) }] };
}

const changed = <T extends Hits>(w: T, id: string, to: (e: TriedEvent) => TriedEvent): T => ({ ...w, events: eventsOf(w).map((e) => (e.id === id ? to(e) : e)) });
export const moveEvent = <T extends Hits>(w: T, id: string, place: Place): T => changed(w, id, (e) => ({ ...e, ...place }));
/** How much it changes, everywhere it hits: a site that had an amount of its own takes this one. */
export const sizeEvent = <T extends Hits>(w: T, id: string, amount: number | null): T => changed(w, id, (e) => ({ ...e, amount: amount !== null && amount > 0 ? amount : null, ...(e.at ? { at: Object.fromEntries(Object.keys(e.at).map((u) => [u, null])) } : {}) }));
export const dropEvent = <T extends Hits>(w: T, id: string): T => ({ ...w, events: eventsOf(w).filter((e) => e.id !== id) });

/** Does an event hit a unit? */
export const touches = (e: Pick<TriedEvent, "at">, unit: string): boolean => !!e.at && unit in e.at;
/** Where it hits, and nowhere else. A unit that was there keeps an amount of its own. */
export const spreadTo = <T extends Hits>(w: T, id: string, units: readonly string[]): T => changed(w, id, (e) => ({ ...e, at: Object.fromEntries(units.map((u) => [u, e.at?.[u] ?? null])) }));
/** Adds a unit to those it hits, or takes it out. */
export const toggleAt = <T extends Hits>(w: T, id: string, unit: string): T => changed(w, id, (e) => ({ ...e, at: touches(e, unit) ? Object.fromEntries(Object.entries(e.at!).filter(([u]) => u !== unit)) : { ...e.at, [unit]: null } }));
/** How much it changes at one unit. The amount of the event itself is not one of its own. */
export const sizeAt = <T extends Hits>(w: T, id: string, unit: string, amount: number): T => changed(w, id, (e) => (touches(e, unit) ? { ...e, at: { ...e.at, [unit]: amount === e.amount ? null : amount } } : e));
export const amountAt = (e: Pick<TriedEvent, "at" | "amount">, unit: string): number | null => e.at?.[unit] ?? e.amount;
/** The events that hit a unit, each with its amount there. */
export const eventsAt = (w: Hits, unit: string): TriedEvent[] => eventsOf(w).filter((e) => touches(e, unit)).map((e) => ({ ...e, amount: e.amount === null ? null : amountAt(e, unit) }));
/** No event hits this unit any more. One that hit nothing else is gone. */
export const spare = (w: Hits, unit: string): Hits => ({ ...w, events: eventsOf(w).flatMap((e) => (!touches(e, unit) ? [e] : Object.keys(e.at!).length === 1 ? [] : [{ ...e, at: Object.fromEntries(Object.entries(e.at!).filter(([u]) => u !== unit)) }])) });

/** The events that can be counted: those whose amount was said. */
export const counted = (w: Hits): TriedEvent[] => eventsOf(w).filter((e) => e.amount !== null);

/** What the server is asked to count: `type:amount@from~until`, in whole minutes. */
export const eventsText = (w: Hits): string =>
  counted(w)
    .map((e) => `${e.type}:${Math.round(e.amount! * 100) / 100}@${Math.floor(e.from / MINUTE)}${e.until === null ? "" : `~${Math.round(e.until / MINUTE)}`}`)
    .join(",");

/** "10 fewer “Places”", "20% more “Patients”", "fewer “Places”" while nobody said how many. */
export function changeSaid(t: Pick<EventType, "changes"> | undefined, amount: number | null): string | null {
  if (!t?.changes) return null;
  const { way, in: unit, label } = t.changes;
  const much = amount === null ? "" : unit === "percent" ? `${amount}% ` : `${amount} `;
  return `${much}${way === "adds" ? "more" : "fewer"} “${label}”`;
}

/** "Mon 08:00 to Wed 20:00", "since Mon 08:00", "from Fri 08:00". */
export function spanSaid(p: Place, now: number, timeZone?: string): string {
  const bare = (t: number) => clockText(t, now, timeZone).replace(/^at /, "");
  return p.until !== null ? `${bare(p.from)} to ${bare(p.until)}` : p.from <= now ? `since ${bare(p.from)}` : `from ${bare(p.from)}`;
}

/** "3 d", "18 h": how long an event lasts. Null when it has no end. */
export function lastsSaid(p: Place): string | null {
  if (p.until === null) return null;
  const hours = Math.max(1, Math.round((p.until - p.from) / HOUR));
  return hours >= 48 ? `${Math.round(hours / 24)} d` : `${hours} h`;
}

type Unit = Parameters<typeof formatMetricValue>[1];
interface Reading {
  observedAt: string | null;
  recordedAt: string;
  value: number | null;
}

/** What was measured over a stretch of time: on average, by how long each value stood, and at its worst. */
export function measuredOver(readings: readonly Reading[], from: number, to: number, lowIsBad = false): { mean: number; worst: number } | null {
  let [sum, long] = [0, 0];
  let worst: number | null = null;
  readings.forEach((r, i) => {
    if (r.value === null) return;
    const at = Math.max(from, Date.parse(r.observedAt ?? r.recordedAt));
    const next = readings[i + 1];
    const end = Math.min(to, next ? Date.parse(next.observedAt ?? next.recordedAt) : to);
    if (end <= at) return;
    sum += r.value * (end - at);
    long += end - at;
    worst = worst === null ? r.value : lowIsBad ? Math.min(worst, r.value) : Math.max(worst, r.value);
  });
  return long > 0 && worst !== null ? { mean: sum / long, worst } : null;
}

/**
 * What the measure did while an event lasted, beside the same time just before
 * it. Null when nothing of it was measured yet. The stretch before is given
 * only when the readings reach it whole.
 */
export function eventFigures(a: { readings: readonly Reading[]; place: Place; now: number; unit: Unit; rule?: BandRule | null }): string | null {
  const { readings, place, now } = a;
  const to = Math.min(now, place.until ?? now);
  const lowIsBad = a.rule?.op === "<" || a.rule?.op === "<=";
  const during = measuredOver(readings, place.from, to, lowIsBad);
  if (!during) return null;
  const fmt = (v: number) => formatMetricValue(v, a.unit);
  const first = readings.find((r) => r.value !== null);
  const reaches = first !== undefined && Date.parse(first.observedAt ?? first.recordedAt) <= place.from - (to - place.from);
  const before = reaches ? measuredOver(readings, place.from - (to - place.from), place.from, lowIsBad) : null;
  return `${fmt(during.mean)} on average${place.until === null || place.until > now ? " so far" : ""}, ${fmt(during.worst)} at ${lowIsBad ? "the lowest" : "the highest"}${a.rule && wouldFire(during.worst, a.rule) ? ", past the threshold" : ""}.${before ? ` As long just before: ${fmt(before.mean)} on average.` : ""}`;
}

/** The rows events stand on: each on the first that is free, so that two at once are both read. */
export function rowsOf<T extends Place>(events: readonly T[], end: number): { event: T; row: number }[] {
  const busy: number[] = [];
  return [...events]
    .sort((a, b) => a.from - b.from)
    .map((event) => {
      let row = busy.findIndex((until) => until <= event.from);
      if (row < 0) row = busy.length;
      busy[row] = event.until ?? end;
      return { event, row };
    });
}
