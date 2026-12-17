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
  /** The people an action adds to it. */
  added: number;
  /** The people the actions in place during it keep busy: they are not there for what the formula needs. */
  busy?: number;
  /** Null when nobody said how many are planned. Never under zero. */
  short: Figure | null;
}

/** People an action adds, from the hour it is ready. `every`: to each shift that starts from then; false: to one, the furthest short. */
export interface StaffAdd {
  by: number;
  readyAt: number;
  every: boolean;
}

/** People an action keeps busy while it is in place: on every shift it touches. */
export interface StaffBusy {
  by: number;
  from: number;
  /** Null: to the end of the forecast. */
  until: number | null;
}

/** A quantity an action brings, at the hour it is ready. */
export interface StockAdd {
  by: number;
  at: number;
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

/**
 * The shifts a forecast covers, each with what it needs and what it has. A
 * shift with no hour that could be computed is left out.
 *
 * People added work a whole shift: one that has begun when they are ready is
 * not covered by them. With no shift short there is none to add one to.
 */
export function shiftsOf(hours: readonly NeedHour[], level: StaffLevel | null, zone: string, adds: readonly StaffAdd[] = [], busy: readonly StaffBusy[] = []): ShiftRead[] {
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
  const read = groups.flatMap((g): ShiftRead[] => {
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
        added: 0,
        short: have === null ? null : { value: less(need.value), low: less(need.low), high: less(need.high) },
      },
    ];
  });
  const put = (s: ShiftRead, by: number) => {
    if (s.have === null) return;
    s.added += by;
    const less = (n: number) => Math.max(0, n - s.have! - s.added + (s.busy ?? 0));
    s.short = { value: less(s.need.value), low: less(s.need.low), high: less(s.need.high) };
  };
  // Before anyone is added: a person called in goes where it is short with the actions in place.
  for (const b of busy) {
    for (const s of read) {
      if (Date.parse(s.to) <= b.from || (b.until !== null && Date.parse(s.from) >= b.until)) continue;
      s.busy = (s.busy ?? 0) + b.by;
      put(s, 0);
    }
  }
  for (const a of adds) {
    const open = read.filter((s) => Date.parse(s.from) >= a.readyAt && clock(Date.parse(s.from)).hour === SHIFTS.find((x) => x.key === s.shift)!.from);
    if (a.every) for (const s of open) put(s, a.by);
    else {
      // The one furthest short at the likely value; with none, at the high end of the forecast.
      const most = (part: (f: Figure) => number) => open.reduce<ShiftRead | null>((w, s) => (s.short && part(s.short) > (w?.short ? part(w.short) : 0) ? s : w), null);
      const to = most((f) => f.value) ?? most((f) => f.high);
      if (to) put(to, a.by);
    }
  }
  return read;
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
  /** What actions bring within the forecast. */
  brought: number;
  /** When it reaches zero: likely, and at the two ends of the forecast's range; and when a delivery brings it back. Null: not within the forecast. */
  runsOut: { at: string | null; earliest: string | null; latest: string | null; backAt: string | null } | null;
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
export function stockOf(a: { hours: readonly NeedHour[]; counted: number; countedAt: number; perHours: number; deliveryHours: number | null; now: number; adds?: readonly StockAdd[] }): StockAhead {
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
  const zero: NonNullable<StockAhead["runsOut"]> = { at: null, earliest: null, latest: null, backAt: null };
  if (left <= 0) zero.at = zero.earliest = zero.latest = new Date(now).toISOString();
  // What is left at the likely value, then at the two ends. Nothing goes under zero: what is missing is not owed to the next delivery.
  const still: Figure = { value: Math.max(0, left), low: Math.max(0, left), high: Math.max(0, left) };
  const toCome = [...(a.adds ?? [])];
  let brought = 0;
  for (const h of ahead) {
    for (let i = toCome.length - 1; i >= 0; i -= 1) {
      // A delivery counts from the first whole hour after it arrives.
      if (toCome[i]!.at > h.at) continue;
      const { by } = toCome.splice(i, 1)[0]!;
      brought += by;
      still.value += by;
      still.low += by;
      still.high += by;
      if (zero.at && !zero.backAt) zero.backAt = new Date(h.at).toISOString();
    }
    if (!h.need) continue;
    hoursRead += 1;
    const used = { value: Math.max(0, h.need.value) * share, low: Math.max(0, h.need.low) * share, high: Math.max(0, h.need.high) * share };
    uses.value += used.value;
    uses.low += used.low;
    uses.high += used.high;
    // The high end of what is needed is the low end of what is left.
    const gone = (v: number) => (v < 1e-9 ? 0 : v);
    still.value = gone(still.value - used.value);
    still.low = gone(still.low - used.high);
    still.high = gone(still.high - used.low);
    const at = new Date(h.at + HOUR_MS).toISOString();
    points.push({ at, left: tenth(still.value), low: tenth(still.low), high: tenth(still.high) });
    if (!zero.at && still.value === 0) zero.at = at;
    if (!zero.earliest && still.low === 0) zero.earliest = at;
    if (!zero.latest && still.high === 0) zero.latest = at;
  }
  const perDay = hoursRead > 0 ? (uses.value * 24) / hoursRead : 0;
  const paceDays = perDay > 0 ? (Math.max(0, left) + brought) / perDay : null;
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
    brought: tenth(brought),
    runsOut: zero.at || zero.earliest ? zero : null,
    paceDays: paceDays === null ? null : tenth(paceDays),
    orderBy,
  };
}
