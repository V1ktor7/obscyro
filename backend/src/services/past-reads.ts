import type { DbClient } from "../lib/db.js";
import { BadRequest } from "../lib/errors.js";
import type { ForecastRead, FunctionReads } from "./function-types.js";
import { EVERY_UNIT_HOURS_MAX, readEveryUnit } from "./twin-history.js";

// ---------------------------------------------------------------------------
// The twin as it stood at a moment behind now, for a plan to be counted on.
//
// A scenario is counted on a forecast: what the hours ahead are likely to be,
// and what a few actions would change of them. At a moment behind now the hours
// that followed are known. They were measured. The same count can be made on
// them, and it answers "what would have come of it if we had done this then?".
//
// So the count is not written twice: it is given other reads. A measure is the
// reading in force at that moment, and the place of the forecast is taken by
// what was measured after it, hour by hour, with no range: a reading has none.
//
// What this cannot say, and the screen does:
//   it did not happen   what was measured is real, and the plan is not. The
//                       difference is an estimate, never a result;
//   already in it       what was really done then is in what was measured;
//   only what is kept   a measure the twin keeps is read as of then. Objects
//                       and datasets are not kept over time: what a formula
//                       reads of them is as it stands today.
// ---------------------------------------------------------------------------

const HOUR = 3_600_000;

/** How far after the moment a plan is counted: as far as a forecast would have gone. */
export const PAST_PLAN_HOURS = 72;

/** Where the hours that followed stop: three days later, or the last whole hour before now. */
export const pastEnd = (asOf: Date, now: Date): Date => new Date(Math.min(asOf.getTime() + PAST_PLAN_HOURS * HOUR, Math.floor(now.getTime() / HOUR) * HOUR));

/** A moment behind now a request may ask about, refused when it is not one. */
export function momentBehind(text: string | undefined, now = Date.now()): Date | undefined {
  if (!text) return undefined;
  const at = new Date(text);
  if (at.getTime() >= now || at.getTime() < now - EVERY_UNIT_HOURS_MAX * 3_600_000) {
    throw BadRequest("MOMENT_OUT_OF_REACH", `A plan is counted from a moment behind now, ${EVERY_UNIT_HOURS_MAX / 24} days at most.`);
  }
  return at;
}

/** What stands in the place of a model's name on figures that were measured. */
export const MEASURED = "measured";

/** The reads of the twin as of a moment, with what was measured from then to `end` in the place of a forecast. */
export function pastReads(db: DbClient, projectId: string, reads: FunctionReads, asOf: Date, end: Date): FunctionReads {
  const held = new Map<string, Promise<{ from: number; t: number[]; v: (number | null)[] } | null>>();
  // An hour more than asked, so that the reading in force at the moment is inside, whenever it was made.
  const hours = Math.max(1, Math.ceil((end.getTime() - asOf.getTime()) / HOUR) + 1);
  const readings = (unitId: string, metric: string) => {
    const key = `${unitId}|${metric}`;
    let p = held.get(key);
    if (!p) {
      p = readEveryUnit(db, projectId, [unitId], metric, hours, end).then((h) => (h.units[0] ? { from: Date.parse(h.from), t: h.units[0].t, v: h.units[0].v } : null));
      held.set(key, p);
    }
    return p;
  };
  /** The reading in force at an instant. Null before the first one, or when the measure had none. */
  const inForce = (r: { from: number; t: number[]; v: (number | null)[] }, at: number): { value: number; at: number } | null => {
    let last = -1;
    while (last + 1 < r.t.length && r.from + r.t[last + 1]! * 60_000 <= at) last += 1;
    const value = last < 0 ? null : r.v[last]!;
    return value === null ? null : { value, at: r.from + r.t[last]! * 60_000 };
  };
  return {
    ...reads,
    async measureNow(unitId, metric) {
      const r = await readings(unitId, metric);
      const read = r ? inForce(r, asOf.getTime()) : null;
      return read ? { value: read.value, ageSeconds: Math.max(0, Math.round((asOf.getTime() - read.at) / 1000)) } : null;
    },
    async forecast(unitId, metric): Promise<ForecastRead | null> {
      const r = await readings(unitId, metric);
      if (!r) return null;
      const origin = Math.floor(asOf.getTime() / HOUR) * HOUR;
      // An hour is what was read of it by its end.
      const values = Array.from({ length: Math.max(0, Math.round((end.getTime() - origin) / HOUR)) }, (_, h) => inForce(r, origin + (h + 1) * HOUR - 1)?.value ?? null);
      if (values.every((v) => v === null)) return null;
      return { model: MEASURED, step: "hour", origin: new Date(origin).toISOString(), issuedAt: asOf.toISOString(), low: values, likely: values, high: values };
    },
  };
}
