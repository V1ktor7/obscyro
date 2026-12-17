/**
 * Staff and supplies: what a hospital has, and what will be missing over the
 * hours a model forecasts. Every figure is computed by the server; a person
 * only says what there is, and whether that figure is real or an example.
 */

import { apiFetch } from "@/lib/auth";

const enc = encodeURIComponent;

export interface Figure {
  value: number;
  low: number;
  high: number;
}

export type ShiftKey = "night" | "day" | "evening";
export type StaffLevel = Record<ShiftKey, number | null>;

/** One shift ahead: the most its hours need, the people planned, and how many are short. */
export interface ShiftRead {
  shift: ShiftKey;
  from: string;
  to: string;
  need: Figure;
  have: number | null;
  /** The people an action adds to it. */
  added: number;
  short: Figure | null;
}

export interface StockAhead {
  counted: number;
  countedAt: string;
  usedSince: number;
  left: number;
  /** Hours since the count with no reading: what they used is not taken off. */
  gaps: number;
  uses: Figure;
  until: string;
  /** Empty where only the summary is given: in a scenario and on a plan. */
  points: { at: string; left: number; low: number; high: number }[];
  /** What actions bring within the forecast. */
  brought: number;
  /** `backAt`: when a delivery brings it back. */
  runsOut: { at: string | null; earliest: string | null; latest: string | null; backAt: string | null } | null;
  paceDays: number | null;
  orderBy: { at: string; on: "forecast" | "pace" } | null;
}

export interface SupplyRead {
  /** The formula that says what is needed. */
  key: string;
  label: string;
  kind: "staff" | "stock";
  assumed: string[];
  has: {
    /** Read by the twin, reported by a person, or an example typed to try the screen. */
    basis: "measured" | "reported" | "example";
    staff: StaffLevel | null;
    quantity: number | null;
    at: string;
    note: string | null;
    by: string | null;
  } | null;
  shifts: ShiftRead[];
  worst: ShiftRead | null;
  stock: StockAhead | null;
  perHours: number | null;
  deliveryHours: number | null;
  until: string | null;
  problem: string | null;
  /** The declared actions that add to it, each counted alone. Not ranked. */
  fills?: SupplyFill[];
}

export interface SupplyFill {
  key: string;
  name: string;
  approver: string;
  leadHours: number | null;
  by: number | null;
  every: boolean;
  assumed: string[];
  /** What would still be missing with it alone. Null when it could not be counted: `problem` says why. */
  with: SupplyRead | null;
  problem: string | null;
}

/** The clock of the person looking: shifts are read on it. */
export const myZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

export async function fetchSupplies(env: string, unitId: string, metric: string): Promise<SupplyRead[]> {
  const out = await apiFetch<{ supplies: SupplyRead[] }>(`/v1/ontology/${enc(env)}/supplies?unit=${enc(unitId)}&metric=${enc(metric)}&zone=${enc(myZone())}`);
  return out.supplies;
}

export interface LevelDraft {
  unit: string;
  function: string;
  /** Null: it is not known any more. */
  level: StaffLevel | { quantity: number } | null;
  basis: "reported" | "example";
  countedAt: string | null;
  note: string | null;
}

export async function setLevel(env: string, body: LevelDraft): Promise<void> {
  await apiFetch(`/v1/ontology/${enc(env)}/supplies/levels`, { method: "POST", body: { ...body, zone: myZone() } });
}
