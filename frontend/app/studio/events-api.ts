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
