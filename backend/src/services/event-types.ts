import { z } from "zod";

import type { DbClient } from "../lib/db.js";
import { BadRequest } from "../lib/errors.js";
import { STATED, type Stated } from "./action-types.js";
import { changedReads, partOf, type Def, type MeasureChange } from "./forecast-options.js";
import { inPlace } from "./forecast-scenario.js";
import type { ForecastRead, FunctionReads } from "./function-types.js";
import { isCountMeasure } from "./twin-metrics.js";

// ---------------------------------------------------------------------------
// Events: what hits a network, as objects of its ontology.
//
// A wave of flu, a breakdown, a closure has a start and an end, and the
// establishment knows it by its name. A type of object can say that its
// objects are events: which property is the start, which is the end, where it
// strikes. They are then drawn on the timeline under the series, as what they
// are: facts somebody wrote down.
//
// A type may also say what its events change: a measure of the twin that is a
// count, more or fewer, by so many or by so much per cent. An event of that
// type can then be set on a forecast, at an hour a person picks: "and if it
// came on Monday?". It is the count of an action (forecast-options.ts) and
// nothing else: the change reaches the forecast measure through the twin's own
// definitions, while the event lasts. The actions of a scenario are then
// counted on what is left.
//
// What this does not do:
//   no guess        a type that names no measure is drawn and never counted;
//                   an amount comes from an object or from the person, and the
//                   screen says which;
//   no run          no patient is routed and no wave spreads: while it lasts,
//                   the change is there whole, and after it, it is gone;
//   no writing      an event tried in a scenario is kept nowhere.
// ---------------------------------------------------------------------------

const key = z.string().trim().min(1).max(120);

export const eventCapability = z
  .object({
    title: key.nullable().default(null),
    about: key.nullable().default(null),
    start: key,
    end: key.nullable().default(null),
    where: key.nullable().default(null),
    changes: z
      .object({ measure: z.string().trim().min(1).max(200), way: z.enum(["adds", "takes"]), in: z.enum(["units", "percent"]), amount: key.nullable().default(null) })
      .strict()
      .nullable()
      .default(null),
    stated: z.enum(STATED).nullable().default(null),
  })
  .strict();

export interface EventCapability {
  title: string | null;
  about: string | null;
  start: string;
  end: string | null;
  where: string | null;
  changes: { measure: string; way: "adds" | "takes"; in: "units" | "percent"; amount: string | null } | null;
  stated: Stated | null;
}

/** What a row holds, when it can still be read. A capability written by an older version that no longer reads is none. */
export const capabilityOf = (raw: unknown): EventCapability | null => eventCapability.safeParse(raw).data ?? null;

/** Refuses what the type cannot hold: a property it does not have, an amount that is not a number, a measure nothing can be added to. */
export function checkCapability(c: EventCapability, schema: readonly { key: string; type: string; label?: string | null }[], defs: readonly Def[]): void {
  const named: [string, string | null][] = [["name", c.title], ["description", c.about], ["start", c.start], ["end", c.end], ["place", c.where], ["amount", c.changes?.amount ?? null]];
  for (const [what, k] of named) {
    if (k !== null && !schema.some((p) => p.key === k)) throw BadRequest("EVENT_PROPERTY_UNKNOWN", `The ${what} of these events names "${k}", which is not a property of this type.`);
  }
  if (c.end === c.start) throw BadRequest("EVENT_END_IS_START", "The start and the end are the same property: an event would last no time.");
  if (!c.changes) return;
  const { measure, amount } = c.changes;
  const def = defs.find((d) => d.key === measure);
  if (!def) throw BadRequest("EVENT_MEASURE_UNKNOWN", `"${measure}" is not a measure of this organisation.`);
  if (!isCountMeasure(def)) throw BadRequest("EVENT_MEASURE_NOT_A_COUNT", `“${def.label}” is not a count or a total: nothing can be added to it or taken from it.`);
  if (amount !== null && schema.find((p) => p.key === amount)?.type !== "number") throw BadRequest("EVENT_AMOUNT_NOT_A_NUMBER", `"${amount}" does not hold a number, so it cannot say how much these events change.`);
}

export interface EventType {
  id: string;
  name: string;
  description: string | null;
  /** What its events change, with the measure in the institution's words. Null: they are drawn, and not counted. */
  changes: { measure: string; label: string; way: "adds" | "takes"; in: "units" | "percent" } | null;
  stated: Stated | null;
  /** Why an event of this type cannot be set on the measure asked about. Null when it can. */
  problem: string | null;
}

/** An event somebody wrote down. Its dates are given as they were written: the screen reads them on its own clock. */
export interface EventObject {
  id: string;
  type: string;
  title: string;
  about: string | null;
  start: string;
  end: string | null;
  /** Where it strikes, as it was written. Null: the whole network. */
  where: string | null;
  amount: number | null;
}

/** The most events listed at once. */
export const EVENTS_LISTED = 300;

const words = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);
const plain = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

/** Where an event strikes, held against the units a question is about: by identifier or by name. No place: everywhere. */
export const strikesAt = (where: string | null, around: readonly { id: string; name: string }[]): boolean => where === null || around.some((u) => u.id === where || plain(u.name) === plain(where));

/** Why an event of a type cannot be counted on a measure. */
function whyNot(c: EventCapability, defs: readonly Def[], metric: string): string | null {
  const of = defs.find((d) => d.key === metric)?.label ?? metric;
  if (!c.changes) return "Its type does not say what it changes: it is drawn, and not counted.";
  const def = defs.find((d) => d.key === c.changes!.measure);
  if (!def) return "The measure its type names is no longer in this organisation.";
  return partOf(defs, def.key, metric) === null ? `It changes “${def.label}”, which “${of}” is not counted from.` : null;
}

interface TypeRow {
  id: string;
  name: string;
  description: string | null;
  event: unknown;
}

/** The types of a project whose objects are events, with their capability. */
export async function listEventTypes(db: DbClient, projectId: string): Promise<(Omit<TypeRow, "event"> & { event: EventCapability })[]> {
  const { rows } = await db.query<TypeRow>(
    `SELECT id, name, description, event FROM app.ontology_object_types
      WHERE organization_id = (SELECT organization_id FROM app.project WHERE id = $1) AND event IS NOT NULL
      ORDER BY name`,
    [projectId],
  );
  return rows.flatMap((r) => {
    const event = capabilityOf(r.event);
    return event ? [{ id: r.id, name: r.name, description: r.description, event }] : [];
  });
}

/** The name an object carries, as a place may be written on an event. Its identifier when it has none. */
export async function objectName(db: DbClient, projectId: string, id: string): Promise<string> {
  const { rows } = await db.query<{ name: string | null }>(
    `SELECT oi.properties ->> 'name' AS name FROM app.ontology_object_instances oi
       JOIN app.ontology_object_types t ON t.id = oi.object_type_id
      WHERE oi.id = $2 AND t.organization_id = (SELECT organization_id FROM app.project WHERE id = $1)`,
    [projectId, id],
  );
  return rows[0]?.name ?? id;
}

/** The types of events of a project, and the events written down that strike the units asked about. */
export async function readEvents(a: { db: DbClient; types: Awaited<ReturnType<typeof listEventTypes>>; defs: readonly Def[]; metric: string; around: readonly { id: string; name: string }[] }): Promise<{ types: EventType[]; events: EventObject[]; capped: boolean }> {
  const { types } = a;
  const out: EventType[] = types.map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description,
    changes: t.event.changes ? { measure: t.event.changes.measure, label: a.defs.find((d) => d.key === t.event.changes!.measure)?.label ?? t.event.changes.measure, way: t.event.changes.way, in: t.event.changes.in } : null,
    stated: t.event.stated,
    problem: whyNot(t.event, a.defs, a.metric),
  }));
  if (types.length === 0) return { types: out, events: [], capped: false };
  const { rows } = await a.db.query<{ id: string; type: string; properties: Record<string, unknown> }>(
    `SELECT id, object_type_id AS type, properties FROM app.ontology_object_instances
      WHERE object_type_id = ANY($1::uuid[]) ORDER BY created_at DESC LIMIT $2`,
    [types.map((t) => t.id), EVENTS_LISTED + 1],
  );
  const events = rows.slice(0, EVENTS_LISTED).flatMap((r): EventObject[] => {
    const t = types.find((x) => x.id === r.type)!;
    const read = (k: string | null) => (k === null ? null : words(r.properties[k]));
    const start = read(t.event.start);
    const where = read(t.event.where);
    // An event with no start stands nowhere on an axis.
    if (start === null || !strikesAt(where, a.around)) return [];
    const amount = t.event.changes?.amount ? Number(r.properties[t.event.changes.amount]) : NaN;
    return [{ id: r.id, type: t.id, title: read(t.event.title) ?? t.name, about: read(t.event.about), start, end: read(t.event.end), where, amount: Number.isFinite(amount) && amount > 0 ? amount : null }];
  });
  return { types: out, events, capped: rows.length > EVENTS_LISTED };
}

// --- an event set on a forecast --------------------------------------------

/** An event a person set on a forecast: its type, how much it changes, and when. Instants in milliseconds. */
export interface Struck {
  type: string;
  amount: number;
  from: number;
  /** Null: to the end of the forecast. */
  until: number | null;
}

/** The most events set on one forecast. */
export const EVENTS_MOST = 8;
const ONE = /^[0-9a-f-]{36}:\d{1,6}(?:\.\d{1,2})?@\d{1,9}(?:~\d{1,9})?$/;
/** Whether every event of a text is written as it should be: `type:amount@from~until`, in whole minutes since 1970, separated by commas. */
export const struckReadable = (text: string): boolean => text === "" || (text.split(",").length <= EVENTS_MOST && text.split(",").every((one) => ONE.test(one)));

export function readStruck(text: string | undefined): Struck[] {
  if (!text) return [];
  return text.split(",").map((one) => {
    const [type = "", rest = ""] = one.split(":");
    const [amount = "", when = ""] = rest.split("@");
    const [from = "", until] = when.split("~");
    return { type, amount: Number(amount), from: Number(from) * 60_000, until: until === undefined ? null : Number(until) * 60_000 };
  });
}

/** An event as it is counted, or why it is not. */
export interface CountedEvent {
  type: string;
  name: string | null;
  problem: string | null;
}

type Placed = { from: number; until: number | null; change: MeasureChange };

/** What each event changes, in the order they were given. One whose type cannot be counted on the measure is said, and changes nothing. */
export function struckOf(events: readonly Struck[], types: readonly { id: string; name: string; event: EventCapability }[], defs: readonly Def[], metric: string): { said: CountedEvent[]; placed: Placed[] } {
  const said: CountedEvent[] = [];
  const placed: Placed[] = [];
  for (const e of events) {
    const t = types.find((x) => x.id === e.type);
    const problem = !t ? "Its type is not in this project, or its objects are no longer events." : e.until !== null && e.until <= e.from ? "It would end before it starts." : whyNot(t.event, defs, metric);
    said.push({ type: e.type, name: t?.name ?? null, problem });
    if (problem || !t?.event.changes) continue;
    const { measure, way, in: unit } = t.event.changes;
    const sign = way === "adds" ? 1 : -1;
    placed.push({ from: e.from, until: e.until, change: unit === "percent" ? { measure, by: 0, times: Math.max(0, 1 + (sign * e.amount) / 100) } : { measure, by: sign * e.amount } });
  }
  return { said, placed };
}

/**
 * The reads of a forecast an event strikes, at an instant.
 *
 * The forecast is changed step by step, by the events that are there at each
 * step. A measure read "now" is changed by those there at the instant: it is
 * what a ratio is counted over, and an action counted after this has to be
 * counted on the stretchers that are left then, not on those of today.
 */
export function struckReads(a: { reads: FunctionReads; defs: readonly Def[]; unit: { id: string; name: string }; placed: readonly Placed[]; now: Date }): (at: number) => FunctionReads {
  const { reads, defs, unit, placed } = a;
  if (placed.length === 0) return () => reads;
  const now = a.now.getTime();
  const there = (at: number): number[] => placed.flatMap((p, i) => (inPlace({ key: "", from: p.from, until: p.until }, at, now) ? [i] : []));
  const through = new Map<string, FunctionReads>();
  const readsOf = (ids: readonly number[]): FunctionReads => {
    const k = ids.join(",");
    let r = through.get(k);
    if (!r) through.set(k, (r = changedReads(reads, defs, unit, ids.map((i) => placed[i]!.change))));
    return r;
  };
  const forecasts = new Map<string, Promise<ForecastRead | null>>();
  const forecast = (unitId: string, metric: string): Promise<ForecastRead | null> => {
    const k = `${unitId}|${metric}`;
    let p = forecasts.get(k);
    if (!p) {
      p = (async () => {
        const base = await reads.forecast(unitId, metric);
        if (!base || unitId !== unit.id) return base;
        const stepMs = base.step === "day" ? 86_400_000 : 3_600_000;
        const origin = Date.parse(base.origin);
        const at = base.likely.map((_, h) => there(origin + h * stepMs));
        const kinds = new Map<string, ForecastRead | null>();
        for (const ids of at) if (ids.length > 0 && !kinds.has(ids.join(","))) kinds.set(ids.join(","), await readsOf(ids).forecast(unitId, metric));
        if (kinds.size === 0) return base;
        const each = (which: "low" | "likely" | "high") => base[which].map((v, h) => (at[h]!.length === 0 ? v : (kinds.get(at[h]!.join(","))?.[which][h] ?? null)));
        return { ...base, low: each("low"), likely: each("likely"), high: each("high"), changed: true };
      })();
      forecasts.set(k, p);
    }
    return p;
  };
  // One object for the same events, so that what is counted through it can be kept.
  const held = new Map<string, FunctionReads>();
  return (at) => {
    const ids = there(at);
    const k = ids.join(",");
    let r = held.get(k);
    if (!r) held.set(k, (r = { ...reads, measureNow: (u, m) => readsOf(ids).measureNow(u, m), forecast }));
    return r;
  };
}
