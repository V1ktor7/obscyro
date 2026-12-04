import { ToolError } from "./analyst-tools.js";
import { countedOver, partsOf, type Def } from "./forecast-options.js";
import { stepAt, type FunctionReads } from "./function-types.js";
import { nearestTo, type PlacedUnit } from "./investigation.js";

// ---------------------------------------------------------------------------
// Around a site, at the hour of a forecast.
//
// A forecast says one emergency room will be far past its stretchers at 15:00.
// The next question is where there is room at that hour. This reads, for the
// unit asked about and for the units nearest to it that report the same
// measure, the measure as the twin reads it now, what a shown model forecasts
// for the instant, and the room that leaves: whole units before what the
// measure is counted over is full.
//
// It is a count on what the twin reads and on forecasts already frozen. No
// language model takes part, and nothing is simulated.
//
// What this does not do:
//   no ranking      the units come nearest first: a reading order, not a
//                   recommendation of where to send anyone;
//   no route        a distance is a straight line between two places on the
//                   map, not a travel time, and no transfer is planned;
//   no forecast of  what a measure is counted over (stretchers in service) is
//   capacity        read as it stands now: nothing forecasts it.
// ---------------------------------------------------------------------------

/** How many of the nearest units are read. */
export const AROUND_MOST = 5;

export interface AroundUnit {
  id: string;
  name: string;
  /** Kilometres from the unit asked about, in a straight line. Null for that unit itself. */
  km: number | null;
  /** The measure as the twin reads it now. Null: the unit has no value for it. */
  now: { value: number; ageSeconds: number | null } | null;
  /** The measure at the instant, by a shown model. Null: none forecasts it there, or not for that instant. */
  ahead: { value: number; low: number; high: number; model: string; issuedAt: string } | null;
  /** What the measure is counted over, as read now, and the measure that reads it when the twin defines one. */
  over: { label: string | null; value: number } | null;
  /** Whole units left before what the measure is counted over is full. Never under zero. */
  room: number | null;
  /** What `room` was counted on: the forecast for the instant, or the last reading when nothing forecasts it. */
  roomOn: "forecast" | "measured" | null;
  /** Why there is no figure for room, when there is none. */
  why: string | null;
}

export interface Around {
  here: AroundUnit;
  /** False when the unit asked about has no place on the map: its neighbours cannot be named. */
  placed: boolean;
  /** The nearest units that report the measure, nearest first. */
  units: AroundUnit[];
  /** How many of them have room for at least one. */
  withRoom: number;
}

// A product that should be whole and comes out a hair under it (6 as 5.999…) is still whole.
const HAIR = 1e-9;

export async function aroundOf(a: {
  unit: { id: string; name: string };
  metric: string;
  /** The instant asked about. Null: now, and then nothing forecast is read: a reading says what stands now. */
  at: Date | null;
  defs: readonly Def[];
  /** The units as the network map places them, each saying whether it reports the measure. */
  placed: readonly PlacedUnit[];
  reads: Pick<FunctionReads, "measureNow" | "forecast">;
}): Promise<Around> {
  const def = a.defs.find((d) => d.key === a.metric) ?? null;

  const figuresOf = async (unit: { id: string; name: string }, km: number | null): Promise<AroundUnit> => {
    const [now, forecast] = await Promise.all([a.reads.measureNow(unit.id, a.metric), a.at ? a.reads.forecast(unit.id, a.metric) : null]);
    const step = forecast && a.at ? stepAt(forecast, a.at.getTime()) : null;
    const ahead = forecast && step ? { value: step.likely, low: step.low, high: step.high, model: forecast.model, issuedAt: forecast.issuedAt } : null;
    const read = { id: unit.id, name: unit.name, km, now: now ? { value: now.value, ageSeconds: now.ageSeconds } : null, ahead };
    const none = (why: string): AroundUnit => ({ ...read, over: null, room: null, roomOn: null, why });

    if (!def) return none("The twin does not define this measure, so no room can be counted from it.");
    // Room is what is left of something: a count alone says how many, not out of how many.
    if (!def.denominator) return none(`“${def.label}” is one count, not a share of anything: no room can be counted from it.`);
    const on = ahead ? ahead.value : now ? now.value : null;
    if (on === null) return none(a.at ? `${unit.name} has neither a forecast nor a reading of “${def.label}”.` : `${unit.name} has no reading of “${def.label}”.`);
    let over: number;
    try {
      over = await countedOver(a.reads, a.defs, unit, def);
    } catch (err) {
      if (!(err instanceof ToolError)) throw err;
      return none(`${unit.name} has no reading of what “${def.label}” is counted over, so no room can be counted.`);
    }
    const scale = def.unit === "percent" ? 100 : 1;
    return {
      ...read,
      over: { label: partsOf(a.defs, def).over?.label ?? null, value: over },
      // Whole units: part of a stretcher is not room. Past full, there is none, and not less than none.
      room: Math.max(0, Math.floor(over * (1 - on / scale) + HAIR)),
      roomOn: ahead ? "forecast" : "measured",
      why: null,
    };
  };

  const near = nearestTo(a.unit.id, a.placed, AROUND_MOST);
  const [here, units] = await Promise.all([figuresOf(a.unit, null), Promise.all(near.units.map((n) => figuresOf({ id: n.id, name: n.name }, n.km)))]);
  return { here, placed: near.placed, units, withRoom: units.filter((u) => (u.room ?? 0) >= 1).length };
}
