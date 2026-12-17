import type { ShiftKey, ShiftRead, StockAhead, SupplyFill, SupplyRead } from "../supplies-api";
import { whenText } from "./site-forecast";

// ---------------------------------------------------------------------------
// Staff and supplies, in words and in shapes. No screen here, and no figure
// made up: every number is the server's.
// ---------------------------------------------------------------------------

export const SHIFT_HOURS: Record<ShiftKey, string> = { night: "0 to 8 h", day: "8 to 16 h", evening: "16 to 24 h" };

const weekday = (iso: string, timeZone?: string): string => new Date(iso).toLocaleDateString("en-CA", { weekday: "short", timeZone }).replace(".", "");

/** "Thu evening". A night starts at midnight: it is said by the two days it joins, "Thu-Fri night", so that nobody staffs the wrong one. */
export const shiftSaid = (s: Pick<ShiftRead, "shift" | "from">, timeZone?: string): string =>
  s.shift === "night" ? `${weekday(new Date(Date.parse(s.from) - 12 * 3_600_000).toISOString(), timeZone)}-${weekday(s.from, timeZone)} night` : `${weekday(s.from, timeZone)} ${s.shift}`;

const round = (v: number): string => v.toLocaleString("en-CA", { maximumFractionDigits: 0 });

export interface Headline {
  text: string;
  /** Something will be missing at the likely value of the forecast. */
  short: boolean;
}

/** What matters of a supply, in a few words. */
export function headlineOf(s: SupplyRead, timeZone?: string): Headline {
  if (s.problem) return { text: "No figure", short: false };
  if (!s.has) return { text: "Nobody said what there is", short: false };
  if (s.kind === "staff") {
    if (s.worst) return { text: `${s.worst.short!.value} short ${shiftSaid(s.worst, timeZone)}`, short: true };
    const read = s.shifts.filter((x) => x.short);
    if (read.length === 0) return { text: "Nobody said what there is", short: false };
    const high = Math.max(...read.map((x) => x.short!.high));
    return { text: high > 0 ? `Enough, up to ${high} short if the forecast runs high` : "Enough on every shift", short: false };
  }
  const out = s.stock?.runsOut ?? null;
  if (out?.at) return { text: s.stock!.left <= 0 ? "Used up, by the count" : `Runs out ${whenText(out.at, "hour", timeZone)}${out.backAt ? `, back ${whenText(out.backAt, "hour", timeZone)}` : ""}`, short: true };
  if (out?.earliest) return { text: `Enough, but out by ${whenText(out.earliest, "hour", timeZone)} if the forecast runs high`, short: false };
  return { text: "Lasts past the forecast", short: false };
}

/** The line under the headline: how much, and what is left to do about it. */
export function detailOf(s: SupplyRead, now: number, timeZone?: string): string | null {
  if (s.problem) return s.problem;
  if (s.kind === "staff") {
    const most = s.shifts.reduce<ShiftRead | null>((m, x) => (x.need.value > (m?.need.value ?? -1) ? x : m), null);
    const others = s.shifts.filter((x) => x.short && x.short.value > 0).length - 1;
    if (s.worst) return `${s.worst.need.value} needed, ${s.worst.have} planned${s.worst.added > 0 ? `, ${s.worst.added} added` : ""}. Between ${s.worst.short!.low} and ${s.worst.short!.high} short over the forecast's range.${others > 0 ? ` ${others} other shift${others === 1 ? " is" : "s are"} short too.` : ""}`;
    return most ? `At most ${most.need.value} needed, ${shiftSaid(most, timeZone)}.` : null;
  }
  if (!s.stock) return null;
  const { left, paceDays } = s.stock;
  return `${round(left)} left now${paceDays !== null ? `, about ${paceDays} day${paceDays === 1 ? "" : "s"} at this pace` : ""}.`;
}

/** Whether something may be missing: at the likely value of the forecast, or only if it runs high. What can be done about it is listed then. */
export function mayLack(s: SupplyRead): boolean {
  if (!s.has || s.problem) return false;
  return s.kind === "staff" ? s.shifts.some((x) => x.short !== null && x.short.high > 0) : !!(s.stock?.runsOut?.at || s.stock?.runsOut?.earliest);
}

/** The hour a decision about a supply is taken for: the start of the shift furthest short, or the hour the stock reaches zero. Null when nothing is short. */
export function lackAt(s: SupplyRead, now: number): string | null {
  if (s.worst) return s.worst.from;
  const out = s.stock?.runsOut?.at;
  // The hour it runs out is said by its end: the step that holds it starts an hour before.
  return out ? new Date(Math.max(now, Date.parse(out) - 3_600_000)).toISOString() : null;
}

/**
 * What an action changes where it goes: "Thu-Fri night: 6 short → 3 short". An
 * action on several shifts says on how many. Null for a stock, whose headline
 * says it all, and when the action found no shift to cover.
 */
export function fillChange(s: SupplyRead, f: SupplyFill, timeZone?: string): string | null {
  const on = (f.with?.shifts ?? []).filter((x) => x.added > 0);
  if (s.kind !== "staff" || on.length === 0) return null;
  if (on.length > 1) return `On ${on.length} shifts`;
  const to = on[0]!;
  const was = s.shifts.find((x) => x.from === to.from)?.short?.value ?? 0;
  return `${shiftSaid(to, timeZone)}: ${was} short → ${to.short?.value ? `${to.short.value} short` : "covered"}`;
}

/** What one action adds, and when it would be ready: "3 people, ready in 4 h". */
export function fillSaid(f: SupplyFill, kind: SupplyRead["kind"]): string {
  const what = f.by === null ? null : kind === "staff" ? `${f.by} ${f.by === 1 ? "person" : "people"}${f.every ? " on every shift from then" : ""}` : `${round(f.by)} brought`;
  const when = f.leadHours === null ? null : f.leadHours === 0 ? "at once" : `ready in ${f.leadHours} h`;
  return [what, when].filter(Boolean).join(", ");
}

/** When an order has to leave. Null when nothing says it. */
export function orderSaid(s: SupplyRead, now: number, timeZone?: string): { text: string; late: boolean } | null {
  const by = s.stock?.orderBy ?? null;
  if (!by || s.deliveryHours === null) return null;
  const takes = `A delivery takes ${s.deliveryHours} h.`;
  if (Date.parse(by.at) <= now) return { text: `Too late for an order to arrive in time. ${takes}`, late: true };
  return { text: `Order before ${whenText(by.at, by.on === "pace" ? "day" : "hour", timeZone)}${by.on === "pace" ? ", at this pace" : ""}. ${takes}`, late: false };
}

/** Where what there is comes from, for the chip. An example is never mistaken for a figure. */
export function basisSaid(has: NonNullable<SupplyRead["has"]>, timeZone?: string): { text: string; example: boolean } {
  if (has.basis === "example") return { text: "Example figure, not real", example: true };
  const when = whenText(has.at, "hour", timeZone);
  return { text: has.basis === "measured" ? `Read by the twin ${when}` : `${has.by ?? "A person"} reported it ${when}`, example: false };
}

/** One supply in a comparison: the short form, for a scenario or a plan. */
export const supplyLine = (s: SupplyRead, timeZone?: string): string => headlineOf(s, timeZone).text;

/** The supplies a scenario changes or leaves short, with what they were as forecast. Those nobody gave a figure for are left out. */
export function suppliesCompared(before: readonly SupplyRead[] | undefined, after: readonly SupplyRead[] | undefined, timeZone?: string): { key: string; label: string; was: string; is: string; short: boolean; example: boolean }[] {
  return (before ?? []).flatMap((b) => {
    if (!b.has || b.problem) return [];
    const a = (after ?? before)!.find((x) => x.key === b.key) ?? b;
    const is = headlineOf(a, timeZone);
    return [{ key: b.key, label: b.label, was: supplyLine(b, timeZone), is: is.text, short: is.short, example: b.has.basis === "example" }];
  });
}

// --- the drawings ---------------------------------------------------------------------------------

export const SUPPLY = { width: 300, height: 92, left: 4, right: 4, top: 16, bottom: 26 };

export interface StaffBar {
  x: number;
  width: number;
  /** What is covered, and what is short, from the base up. */
  coveredY: number;
  coveredHeight: number;
  shortY: number;
  shortHeight: number;
  haveY: number | null;
  /** "−3" over a shift that is short; the need otherwise. */
  top: string;
  topY: number;
  isShort: boolean;
  /** N, D, E. */
  letter: string;
  /** The day, under its first shift. */
  day: string | null;
  title: string;
}

/** One bar a shift: what it needs, with the part nobody covers on top. */
export function staffBars(shifts: readonly ShiftRead[], timeZone?: string): StaffBar[] {
  if (shifts.length === 0) return [];
  /** The people there will be: those planned, and those an action adds. */
  const there = (s: ShiftRead) => (s.have === null ? null : s.have + s.added);
  const most = Math.max(1, ...shifts.map((s) => Math.max(s.need.value, there(s) ?? 0)));
  const base = SUPPLY.height - SUPPLY.bottom;
  const tall = base - SUPPLY.top;
  const step = (SUPPLY.width - SUPPLY.left - SUPPLY.right) / shifts.length;
  const high = (n: number) => (tall * n) / most;
  let last = "";
  return shifts.map((s, i) => {
    const short = s.short?.value ?? 0;
    const covered = s.need.value - short;
    const day = weekday(s.from, timeZone);
    const first = day !== last;
    last = day;
    return {
      x: SUPPLY.left + i * step + 2,
      width: Math.max(4, step - 4),
      coveredY: base - high(covered),
      coveredHeight: high(covered),
      shortY: base - high(s.need.value),
      shortHeight: high(short),
      haveY: there(s) === null ? null : base - high(there(s)!),
      top: short > 0 ? `−${short}` : String(s.need.value),
      // Above the bar and above the mark of what is planned: neither crosses the figure.
      topY: base - high(Math.max(s.need.value, there(s) ?? 0)) - 4,
      isShort: short > 0,
      letter: s.shift[0]!.toUpperCase(),
      day: first ? day : null,
      title: `${shiftSaid(s, timeZone)}, ${SHIFT_HOURS[s.shift]}: ${s.need.value} needed (${s.need.low} to ${s.need.high})${s.have === null ? ", nobody said how many are planned" : `, ${s.have} planned${s.added > 0 ? `, ${s.added} added` : ""}${short > 0 ? `, ${short} short` : ""}`}`,
    };
  });
}

export interface StockLine {
  /** What is left, hour by hour, and the range around it. */
  left: string;
  range: string;
  outX: number | null;
  orderX: number | null;
  top: number;
}

/** What is left from now to the end of the forecast. Null with nothing ahead. */
export function stockLine(s: StockAhead, now: number): StockLine | null {
  if (s.points.length === 0) return null;
  const end = Date.parse(s.until);
  const base = SUPPLY.height - SUPPLY.bottom;
  const top = Math.max(1, s.left);
  const x = (t: number) => SUPPLY.left + ((SUPPLY.width - SUPPLY.left - SUPPLY.right) * Math.min(1, Math.max(0, (t - now) / Math.max(1, end - now))));
  const y = (v: number) => base - ((base - SUPPLY.top) * v) / top;
  const p = (t: number, v: number) => `${x(t).toFixed(1)},${y(v).toFixed(1)}`;
  const at = s.points.map((q) => ({ ...q, t: Date.parse(q.at) }));
  const start = { t: now, left: s.left, low: s.left, high: s.left };
  const all = [start, ...at];
  const inside = (iso: string | null | undefined) => (iso && Date.parse(iso) <= end ? x(Date.parse(iso)) : null);
  return {
    left: all.map((q) => p(q.t, q.left)).join(" "),
    range: [...all.map((q) => p(q.t, q.high)), ...[...all].reverse().map((q) => p(q.t, q.low))].join(" "),
    outX: inside(s.runsOut?.at),
    orderX: s.orderBy && Date.parse(s.orderBy.at) > now ? inside(s.orderBy.at) : null,
    top: s.left,
  };
}
