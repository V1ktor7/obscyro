/**
 * Events: objects of the ontology with a start and an end. A type says which
 * of its properties are which, and what its events change; the server counts
 * them on a forecast. The browser only says which event, how much and when.
 */

import { apiFetch } from "@/lib/auth";

import type { UnitForecast } from "./forecast-models-api";

const enc = encodeURIComponent;

/** Which properties of a type make its objects events, and what they change. */
export interface EventCapability {
  title: string | null;
  about: string | null;
  start: string;
  end: string | null;
  where: string | null;
  changes: { measure: string; way: "adds" | "takes"; in: "units" | "percent"; amount: string | null } | null;
  stated: "example" | "establishment" | null;
}

export interface EventType {
  id: string;
  name: string;
  description: string | null;
  changes: { measure: string; label: string; way: "adds" | "takes"; in: "units" | "percent" } | null;
  stated: EventCapability["stated"];
  /** Why an event of this type cannot be set on the measure. Null when it can. */
  problem: string | null;
}

/** An event somebody wrote down. A date with no clock is read on the clock of whoever looks. */
export interface EventObject {
  id: string;
  type: string;
  title: string;
  about: string | null;
  start: string;
  end: string | null;
  where: string | null;
  amount: number | null;
}

export interface EventsRead {
  types: EventType[];
  events: EventObject[];
  capped: boolean;
}

export interface WithEvents {
  forecast: (Pick<UnitForecast, "step" | "origin" | "issuedAt" | "low" | "likely" | "high"> & { model: string }) | null;
  events: { type: string; name: string | null; problem: string | null }[];
}

/** Units that share a value of one of their properties: `by` a region, an establishment. */
export interface UnitGroups {
  by: string;
  groups: { name: string; units: string[] }[];
}

/** The groups made by the units a measure is forecast at, from what is written on them. */
export async function fetchUnitGroups(env: string, metric: string): Promise<UnitGroups[]> {
  return (await apiFetch<{ groups: UnitGroups[] }>(`/v1/ontology/${enc(env)}/forecasts/groups?${new URLSearchParams({ metric })}`)).groups;
}

/** A unit and what hits it: `events` as the server reads them. */
export interface UnitsAsked {
  unit: string;
  events: string;
}

export interface StruckUnitRead {
  unit: string;
  name: string;
  origin: string | null;
  step: "hour" | "day" | null;
  /** The likely values, step by step: as forecast, then with the events. */
  before: (number | null)[];
  after: (number | null)[];
  /** What is usual there at each step, from its own past. Null when too little of it was kept. */
  usual: { low: (number | null)[]; high: (number | null)[] } | null;
  problem: string | null;
}

export interface StruckUnits {
  units: StruckUnitRead[];
  /** How sure "unusual" is, in percent, and over how many days. Null when it could not be said. */
  usual: { confidence: number; days: number } | null;
}

export async function setTypeEvent(env: string, type: string, event: EventCapability | null): Promise<{ name: string; event: EventCapability | null }> {
  return apiFetch(`/v1/ontology/${enc(env)}/types/${enc(type)}/event`, { method: "PUT", body: { event } });
}

export async function fetchEvents(env: string, unitId: string, metric: string, site?: string): Promise<EventsRead> {
  return apiFetch(`/v1/ontology/${enc(env)}/events?unit=${enc(unitId)}&metric=${enc(metric)}${site ? `&site=${enc(site)}` : ""}`);
}

/** The forecast with events set on it: `events` as the server reads them (`type:amount@from~until`, in minutes). */
export async function fetchWithEvents(env: string, unitId: string, metric: string, events: string, asOf?: string | null): Promise<WithEvents> {
  return apiFetch(`/v1/ontology/${enc(env)}/forecasts/with-events?unit=${enc(unitId)}&metric=${enc(metric)}&events=${enc(events)}${asOf ? `&asOf=${enc(asOf)}` : ""}`);
}

/** The same at every unit events hit, each held against its own past. */
export async function fetchStruckUnits(env: string, metric: string, units: readonly UnitsAsked[], asOf?: string | null): Promise<StruckUnits> {
  return apiFetch(`/v1/ontology/${enc(env)}/forecasts/with-events/units`, { method: "POST", body: { metric, units, ...(asOf ? { asOf } : {}) } });
}
