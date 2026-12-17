// ---------------------------------------------------------------------------
// What will be missing: what is needed, held against what there is.
//
// A formula of the project says what is needed at each hour of a forecast: so
// many nurses, so many gowns a shift (A15). An establishment says what it has:
// so many nurses on each shift, so many gowns counted on Tuesday morning. This
// file sets one against the other.
//
//   staff   are there at the same time. A shift needs the most its hours need,
//           in whole people. Short: that, less the people planned on it.
//   stock   is used up. Every hour takes its share of what the formula gives.
//           It runs out at the hour the count reaches zero, and an order has to
//           leave a delivery's delay before that.
//
// Every need has a range, because a forecast has one. The high end of what is
// needed is the early end of what runs out.
//
// What this does not do:
//   no guess        an hour with no value is not filled in: it is counted, and
//                   said;
//   no forecast past the forecast
//                   beyond its last hour, only a PACE is given ("6 days at this
//                   pace"), under that name;
//   no person       numbers of people on a shift, never who they are.
//
// This file is pure: no database, no model, no clock of its own.
// ---------------------------------------------------------------------------

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export interface Figure {
  value: number;
  low: number;
  high: number;
}

/** The three shifts of a day, eight hours each, on the clock of the place. */
export const SHIFTS = [
  { key: "night", from: 0 },
  { key: "day", from: 8 },
  { key: "evening", from: 16 },
] as const;
export type ShiftKey = (typeof SHIFTS)[number]["key"];
export type StaffLevel = Record<ShiftKey, number | null>;

/** What is needed over one hour. Null: nothing could be computed for it. */
export interface NeedHour {
  at: number;
  need: Figure | null;
}

export interface ShiftRead {
  shift: ShiftKey;
  /** The first hour read of it, and the end of the last one: the shift running now has already begun, and the forecast may end inside the last. */
  from: string;
  to: string;
  /** The most its hours need, in whole people. */
  need: Figure;
  /** The people planned on it. Null: nobody said. */
  have: number | null;
  /** Null when nobody said how many are planned. Never under zero. */
  short: Figure | null;
}

const people = (v: number): number => Math.max(0, Math.ceil(v - 1e-9));

/** The local day and hour of an instant. One formatter for a whole read: building one costs more than using it. */
export function localClock(zone: string): (at: number) => { day: string; hour: number } {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
  return (at) => {
    const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
    return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
  };
}

/** The shifts a forecast covers, each with what it needs and what it has. A shift with no hour that could be computed is left out. */
export function shiftsOf(hours: readonly NeedHour[], level: StaffLevel | null, zone: string): ShiftRead[] {
  const clock = localClock(zone);
  const groups: { id: string; shift: ShiftKey; from: number; to: number; needs: Figure[] }[] = [];
  for (const h of hours) {
    const { day, hour } = clock(h.at);
    const shift = [...SHIFTS].reverse().find((s) => hour >= s.from)!.key;
    const id = `${day}|${shift}`;
    let g = groups[groups.length - 1];
    if (!g || g.id !== id) groups.push((g = { id, shift, from: h.at, to: h.at, needs: [] }));
    g.to = h.at + HOUR_MS;
    if (h.need) g.needs.push(h.need);
  }
  return groups.flatMap((g): ShiftRead[] => {
    if (g.needs.length === 0) return [];
    const most = (part: (f: Figure) => number) => people(Math.max(...g.needs.map(part)));
    const need = { value: most((f) => f.value), low: most((f) => f.low), high: most((f) => f.high) };
    const have = level ? level[g.shift] : null;
    const less = (n: number) => Math.max(0, n - have!);
    return [
      {
        shift: g.shift,
        from: new Date(g.from).toISOString(),
        to: new Date(g.to).toISOString(),
        need,
        have,
        short: have === null ? null : { value: less(need.value), low: less(need.low), high: less(need.high) },
      },
    ];
  });
}

/** The shift furthest short, the first of equals. Null when none is, or when nobody said what is planned. */
export function worstShift(shifts: readonly ShiftRead[]): ShiftRead | null {
  return shifts.reduce<ShiftRead | null>((worst, s) => (s.short && s.short.value > (worst?.short?.value ?? 0) ? s : worst), null);
}

export interface StockAhead {
  /** What was counted, and when. */
  counted: number;
  countedAt: string;
  /** What was used since, computed on what was measured, and what is left now. */
  usedSince: number;
  left: number;
  /** Hours since the count with no reading: what they used is not taken off. */
  gaps: number;
  /** What the forecast uses, from now to its last hour. */
  uses: Figure;
  until: string;
  /** What is left at the end of each hour ahead. `low` is the least that could be left. */
  points: { at: string; left: number; low: number; high: number }[];
  /** When it reaches zero: likely, and at the two ends of the forecast's range. Null: not within the forecast. */
  runsOut: { at: string | null; earliest: string | null; latest: string | null } | null;
  /** How many days what is left would last if every day used what the forecast's days use. Null when nothing is used. */
  paceDays: number | null;
  /** The last moment an order can leave and still arrive in time. `on` says what it rests on. Null with no delay declared, or nothing used. */
  orderBy: { at: string; on: "forecast" | "pace" } | null;
}

const tenth = (v: number): number => Math.round(v * 10) / 10 + 0;

/**
 * A stock over the hours since it was counted and the hours ahead.
 *
 * `hours` run from the count to the end of the forecast; those before `now`
 * rest on what was measured. `perHours` is how many hours the formula's amount
 * covers: gowns a shift are 8.
 */
export function stockOf(a: { hours: readonly NeedHour[]; counted: number; countedAt: number; perHours: number; deliveryHours: number | null; now: number }): StockAhead {
  const { now } = a;
  const share = 1 / a.perHours;
  let [usedSince, gaps] = [0, 0];
  const ahead: NeedHour[] = [];
  for (const h of a.hours) {
    // The hour running now belongs to what is ahead.
    if (h.at + HOUR_MS > now) ahead.push(h);
    else if (h.need) usedSince += Math.max(0, h.need.value) * share;
    else gaps += 1;
  }
  const left = a.counted - usedSince;
  const uses: Figure = { value: 0, low: 0, high: 0 };
  const points: StockAhead["points"] = [];
  let hoursRead = 0;
  const zero: { at: string | null; earliest: string | null; latest: string | null } = { at: null, earliest: null, latest: null };
  if (left <= 0) zero.at = zero.earliest = zero.latest = new Date(now).toISOString();
  for (const h of ahead) {
    if (!h.need) continue;
    hoursRead += 1;
    uses.value += Math.max(0, h.need.value) * share;
    uses.low += Math.max(0, h.need.low) * share;
    uses.high += Math.max(0, h.need.high) * share;
    const at = new Date(h.at + HOUR_MS).toISOString();
    points.push({ at, left: tenth(Math.max(0, left - uses.value)), low: tenth(Math.max(0, left - uses.high)), high: tenth(Math.max(0, left - uses.low)) });
    if (!zero.at && left - uses.value <= 0) zero.at = at;
    if (!zero.earliest && left - uses.high <= 0) zero.earliest = at;
    if (!zero.latest && left - uses.low <= 0) zero.latest = at;
  }
  const perDay = hoursRead > 0 ? (uses.value * 24) / hoursRead : 0;
  const paceDays = perDay > 0 ? Math.max(0, left) / perDay : null;
  const out = zero.at ? Date.parse(zero.at) : null;
  const back = a.deliveryHours === null ? null : a.deliveryHours * HOUR_MS;
  const orderBy: StockAhead["orderBy"] =
    back === null ? null : out !== null ? { at: new Date(out - back).toISOString(), on: "forecast" } : paceDays !== null ? { at: new Date(now + paceDays * DAY_MS - back).toISOString(), on: "pace" } : null;
  return {
    counted: a.counted,
    countedAt: new Date(a.countedAt).toISOString(),
    usedSince: tenth(usedSince),
    left: tenth(Math.max(0, left)),
    gaps,
    uses: { value: tenth(uses.value), low: tenth(uses.low), high: tenth(uses.high) },
    until: new Date(a.hours.length ? a.hours[a.hours.length - 1]!.at + HOUR_MS : now).toISOString(),
    points,
    runsOut: zero.at || zero.earliest ? zero : null,
    paceDays: paceDays === null ? null : tenth(paceDays),
    orderBy,
  };
}
