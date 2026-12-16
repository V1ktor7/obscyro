/**
 * Past actions: what an establishment really did, noted by a person, and what
 * each did to a measure, estimated by the server. No figure is ever sent.
 */

import { apiFetch } from "@/lib/auth";

const enc = encodeURIComponent;

export type MeasureUnit = "percent" | "ratio" | "count" | "number" | "hours";

export interface Ranged {
  value: number;
  low: number;
  high: number;
}

/** The effect of one past action on one measure, as the server estimated it. */
export interface PastEstimate {
  metric: string;
  unit: MeasureUnit | null;
  model: { key: string; label: string };
  origin: string;
  from: string;
  to: string;
  steps: number;
  measured: number;
  forecast: number;
  /** What similar hospitals moved by against their own forecast over the same hours. */
  moved: number;
  alike: number;
  effect: number;
  low: number;
  high: number;
  /** False when similar hospitals, doing nothing, moved as much. */
  beyond: boolean;
  count: (Ranged & { label: string }) | null;
  line: { from: string; stepSeconds: number; measured: (number | null)[]; expected: (number | null)[] };
  estimatedAt: string;
}

export interface PastAction {
  id: string;
  unit: { id: string; name: string };
  action: { key: string; name: string };
  startedAt: string;
  endedAt: string | null;
  note: string | null;
  recordedBy: string | null;
  recordedAt: string;
  estimates: Record<string, PastEstimate>;
  /** The other actions noted there over the same hours, by name. */
  alongside: string[];
}

/** What the past uses of one action type add up to on one measure. */
export interface PastUses {
  key: string;
  name: string;
  noted: number;
  estimated: number;
  metric: string | null;
  label: string | null;
  unit: MeasureUnit | null;
  effect: Ranged | null;
  beyond: boolean;
  count: (Ranged & { label: string }) | null;
}

export type EstimateAnswer = { estimate: PastEstimate; why: null; ready: null } | { estimate: null; why: string; ready: string | null };

export async function fetchPastActions(env: string, unitId: string): Promise<PastAction[]> {
  const out = await apiFetch<{ actions: PastAction[] }>(`/v1/ontology/${enc(env)}/past-actions?unit=${enc(unitId)}`);
  return out.actions;
}

export async function fetchPastUses(env: string): Promise<PastUses[]> {
  const out = await apiFetch<{ uses: PastUses[] }>(`/v1/ontology/${enc(env)}/past-actions/uses`);
  return out.uses;
}

export async function notePastAction(env: string, body: { unit: string; action: string; startedAt: string; endedAt: string | null; note: string | null }): Promise<PastAction> {
  return apiFetch(`/v1/ontology/${enc(env)}/past-actions`, { method: "POST", body });
}

/** Asks for the effect on a measure. The model is asked again for every hospital: it can take a minute. */
export async function estimatePastAction(env: string, id: string, metric: string): Promise<EstimateAnswer> {
  return apiFetch(`/v1/ontology/${enc(env)}/past-actions/${enc(id)}/estimate`, { method: "POST", body: { metric } });
}

export async function removePastAction(env: string, id: string): Promise<void> {
  await apiFetch(`/v1/ontology/${enc(env)}/past-actions/${enc(id)}`, { method: "DELETE" });
}
