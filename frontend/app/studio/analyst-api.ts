/**
 * What the Studio reads and writes about decisions, functions and action types.
 * Nothing here asks a question to a model: no screen does.
 */

import { apiFetch } from "@/lib/auth";

const enc = encodeURIComponent;

// ---------------------------------------------------------------------------
// What a tested option is made of, as a decision taken on one carries it.
// ---------------------------------------------------------------------------

/** How sure anyone can be of something a run rests on. Assigned by the server, never by the model. */
export type Evidence = "measured" | "published" | "assumption";

export interface Basis {
  element: string;
  evidence: Evidence;
  /** Where it comes from: the twin, the scenario, the option, or a rule of the engine. */
  from: "twin" | "scenario" | "option" | "engine";
}

/** One column of the comparison: a run's figures, as the engine counted them. */
export interface OptionFigures {
  /** Highest occupancy across every site, as a share; null when the run reports none. */
  peakOccupancy: number | null;
  peakDay: number | null;
  sitesWithQueue: number;
  sitesWithActivity: number;
  firstQueueDay: number | null;
  waitingDays: number;
  peakWaiting: number;
  peakWaitingDay: number;
  strandedWaitingDays: number | null;
}

/** A stamp as this page writes it: what "Add to scenario" creates. */
export interface OptionStamp {
  body: Record<string, unknown> & { kind: string };
  start: number;
  days: number;
}

/** A choice of the scenario an option takes out: replaced by one of its stamps, or removed. */
export interface RetiredChoice {
  /** The stamp's id in the scenario when the option was tested. */
  id: string;
  stamp: OptionStamp;
  /** The choice as a line, written by the server from the stamp. */
  text: string;
  /** Position, in the option's stamps, of what takes its place; null when it is removed. */
  replacedBy: number | null;
}

/** One thing an option does to the scenario, in the server's own words. */
export interface OptionChange {
  does: "adds" | "replaces" | "removes";
  /** What is in the scenario once it is applied; null for a removal. */
  now: string | null;
  /** The scenario's choice it takes out; null for an addition. */
  was: string | null;
  /** The action type it falls under, when the project declared one: its name and who can approve it. */
  action?: { key: string; name: string; approver: string };
}

/**
 * What a run cost, as far as anything says. The engine counts the cost a rule
 * of a recorded response declares for its action, each time the action fires.
 * Capacity an option opens is priced by the twin's price list when it declares
 * one (`priced`). Measures carry no price, and whatever nothing prices is
 * unpriced, not free.
 */
export interface OptionCost {
  /** What the run cost, in dollars: the engine's count and the price list's total; null when nothing gives a cost. */
  counted: number | null;
  /** True when that figure is the whole cost of what the option changes: only then can two options be weighed. */
  complete: boolean;
  /** The same, as a sentence written by the server. */
  says: string;
  /**
   * True when an amount behind the count has no source: a price row that names
   * none, or the amount a rule of a recorded response declares. Absent when
   * nothing is counted, and from records kept before the server said it.
   */
  demo?: boolean;
  /** What the twin's price list gives for the capacity the option opens, line by line. Absent when the twin declares no price. */
  priced?: CostLedger;
}

/** An amount in whole cents, with its low and high ends. Without a declared range the three are the same. */
export interface PriceAmount {
  cents: number;
  low: number;
  high: number;
}

/** One line of an option's cost: a change of the option, the price row it used, and the arithmetic written out. */
export interface LedgerLine {
  /** The change of the option that caused it, by its position among the option's stamps. */
  stamp: number;
  siteId: string;
  site: string;
  activity: string;
  category: "opening" | "running" | "formula";
  fromDay: number;
  toDay: number;
  units: number;
  days: number;
  price: {
    id: string;
    type: string;
    mode: string;
    /** True when the row is the site's own price, which comes before the network's. */
    ofSite: boolean;
    unit: PriceAmount | null;
    formula: string | null;
    values: Record<string, number> | null;
    /** Where the price comes from; null for a demo price. */
    source: string | null;
    demo: boolean;
  };
  cents: number;
  lowCents: number;
  highCents: number;
  /** The arithmetic, written out by the server. */
  says: string;
}

export interface CostLedger {
  lines: LedgerLine[];
  totalCents: number;
  lowCents: number;
  highCents: number;
  /** True when at least one price used is a range: the three totals then differ. */
  ranged: boolean;
  byCategory: Record<LedgerLine["category"], number>;
  /** True when at least one line rests on a price with no source. */
  demo: boolean;
  /** What the price list does not price, each with the reason. */
  unpriced: { stamp: number; why: string }[];
  /** For each priced change: the mode it uses and the day its units are open. */
  availability: { stamp: number; site: string; activity: string; mode: string; leadDays: number; fromDay: number }[];
}

/** Where somebody waits at one site, over a run. */
interface SiteBreak {
  firstDay: number | null;
  days: number;
  peakWaiting: number;
  peakDay: number;
  waitingDays: number;
  peakOccupancy: number;
}

export interface ProposedOption {
  /** The step that tested it: what a decision is recorded against. */
  step: string;
  label: string;
  /** The stamps it writes: what it adds, and what it puts in place of a choice. */
  stamps: OptionStamp[];
  /** The scenario's choices it takes out. Absent from an exchange journalled before an option could. */
  retires?: RetiredChoice[];
  /** What it adds, replaces and removes, in the order asked. */
  changes?: OptionChange[];
  figures: OptionFigures;
  /** What its run cost. Absent from an exchange journalled before an option could contain a recorded response. */
  cost?: OptionCost;
  sites: { id: string; name: string; capacity: number; asItIs: SiteBreak; withOption: SiteBreak }[];
  basis: Basis[];
  arrivals: Record<string, number[]>;
  notes: string[];
  mechanism: string;
  notTested: string[];
}

// ---------------------------------------------------------------------------
// Decisions: a tested option a person retained, and what they expected of it.
// ---------------------------------------------------------------------------

export interface DecisionExpected {
  horizon: number;
  activity: string;
  asItIs: OptionFigures;
  withOption: OptionFigures;
  sites: ProposedOption["sites"];
  arrivals: Record<string, number[]>;
  basis: Basis[];
  /** What the option did to the scenario, and the choices it took out. Absent from older decisions, which only added. */
  changes?: OptionChange[];
  retires?: RetiredChoice[];
  mechanism: string;
  notTested: string[];
  notes: string[];
  /** What the engine counted as the cost of the tested run. Absent from older decisions. */
  cost?: OptionCost;
  /**
   * The same two runs made again on the network as it was when the signal
   * opened: what the situation card showed when a prepared response was
   * engaged. Absent when no such test had given figures.
   */
  retested?: { testedAt: string; current: boolean; asItIs: OptionFigures; withOption: OptionFigures };
}

export interface Decision {
  id: string;
  scenarioId: string | null;
  scenarioName: string;
  exchangeId: string | null;
  optionStep: string;
  objective: string;
  optionLabel: string;
  optionStamps: OptionStamp[];
  expected: DecisionExpected;
  sourceSteps: { id: string; tool: string; input: Record<string, unknown>; output: unknown }[];
  note: string | null;
  decidedBy: string | null;
  decidedAt: string;
  /** The signal it was taken on, when a prepared response was engaged. Absent or null for one recorded from the Options tab. */
  signal?: { id: string; title: string } | null;
  preparedResponseId?: string | null;
}

export interface FollowUpFit {
  n: number;
  meanAbsoluteError: number | null;
  peakSimulated: { step: number; value: number } | null;
  peakObserved: { step: number; value: number } | null;
  peakOffset: number | null;
  correlation: number | null;
}

export type FollowUp =
  | { linked: false; reason: string }
  | {
      linked: true;
      dataset: { id: string; name: string };
      acuity: string;
      origin: string;
      horizon: number;
      reported: number;
      expected: number[] | null;
      observed: (number | null)[];
      fit: FollowUpFit | null;
      totals: { days: number; expected: number; observed: number; gap: number } | null;
    };

// ---------------------------------------------------------------------------
// Function types: how a figure is computed, declared by a project.
// ---------------------------------------------------------------------------

export type FunctionBlock = "objects" | "aggregate" | "formula" | "history" | "dataset";
/** A value written in the declaration, or taken from one of the tool's inputs. */
export type FunctionSlot = { value: string } | { input: string };
export type FunctionAgg = "count" | "sum" | "mean" | "min" | "max";
/** Where an object stands in the twin: the unit it is attached to, or the site of that unit. */
export type FunctionStanding = { of: "unit" | "site" };

export interface FunctionInput {
  name: string;
  kind: "text" | "number" | "date" | "choice";
  required: boolean;
  /** What it is for: read by the model, and by a person. */
  says: string;
  min: number | null;
  max: number | null;
  choices: string[];
}

export interface FunctionFilter {
  property: string;
  equals: FunctionSlot;
}
export interface ObjectsConfig {
  type: string;
  where: FunctionFilter[];
  fields: { property: string; as: string }[];
  limit: number;
}
export interface AggregateConfig {
  type: string;
  where: FunctionFilter[];
  agg: FunctionAgg;
  property: string | null;
  /** A property, written or taken from a choice input; the unit or the site each object stands at; null: one value. */
  groupBy: FunctionSlot | FunctionStanding | null;
  as: string;
}
/**
 * What a name of a formula stands for. Three things, kept apart to the screen:
 * a count or a total over the twin's objects; a measure of the site the formula
 * is run at (its latest reading, or what a shown model forecasts for the hour
 * aimed at); a number nobody measured, declared with what it stands for.
 */
export type FormulaValue =
  | { name: string; type: string; where: FunctionFilter[]; agg: FunctionAgg; property: string | null }
  | { name: string; measure: string; at: "latest" | "ahead" }
  | { name: string; assumed: number; says: string };
export interface FormulaConfig {
  values: FormulaValue[];
  expression: string;
  as: string;
  /** The site whose measures are read: written, or taken from an input. Null when no name reads a measure. */
  unit: FunctionSlot | null;
  /** How far ahead of now a forecast is read, in hours. Null when no name reads a forecast. */
  hoursAhead: number | { input: string } | null;
  /** What the formula is held against: what each hospital has of it. Absent: nothing. */
  held?: HeldConfig | null;
}
/** Staff are there at the same time; a stock is used up, so much over `perHours`. `measure` reads what there is; null, a person types it. */
export interface HeldConfig {
  kind: "staff" | "stock";
  perHours: number | null;
  deliveryHours: number | null;
  measure: string | null;
}
export interface HistoryConfig {
  metric: string;
  unit: FunctionSlot;
  hours: number | { input: string };
}
export interface DatasetConfig {
  dataset: string;
  columns: string[];
  where: { column: string; equals: FunctionSlot }[];
  limit: number;
}

interface FunctionTypeCommon {
  /** The tool's name, as the model calls it. */
  key: string;
  /** What a trace shows, in the institution's words. */
  label: string;
  description: string;
  inputs: FunctionInput[];
  active: boolean;
  /** Why it cannot run on this project; null when it can. */
  missing: string | null;
}
export type FunctionType =
  | (FunctionTypeCommon & { block: "objects"; config: ObjectsConfig })
  | (FunctionTypeCommon & { block: "aggregate"; config: AggregateConfig })
  | (FunctionTypeCommon & { block: "formula"; config: FormulaConfig })
  | (FunctionTypeCommon & { block: "history"; config: HistoryConfig })
  | (FunctionTypeCommon & { block: "dataset"; config: DatasetConfig });

/** What the project holds that a function type can point at. */
export interface FunctionOffer {
  objectTypes: { name: string; properties: string[] }[];
  metrics: { key: string; label: string }[];
  datasets: { id: string; name: string; slug: string; columns: string[] }[];
}

export interface FunctionTypeDraft {
  label: string;
  description: string;
  inputs: FunctionInput[];
  block: FunctionBlock;
  config: Record<string, unknown>;
  active: boolean;
}

export interface FunctionTypeList {
  types: FunctionType[];
  /** Stored types that can no longer be read: they are not offered to the analyst. */
  unreadable: string[];
  offer: FunctionOffer;
}

export async function fetchFunctionTypes(env: string): Promise<FunctionTypeList> {
  return apiFetch(`/v1/ontology/${enc(env)}/function-types`);
}
export async function createFunctionType(env: string, draft: FunctionTypeDraft): Promise<FunctionType> {
  return apiFetch(`/v1/ontology/${enc(env)}/function-types`, { method: "POST", body: draft });
}
export async function saveFunctionType(env: string, key: string, draft: FunctionTypeDraft): Promise<FunctionType> {
  return apiFetch(`/v1/ontology/${enc(env)}/function-types/${enc(key)}`, { method: "PUT", body: draft });
}
export async function removeFunctionType(env: string, key: string): Promise<void> {
  await apiFetch(`/v1/ontology/${enc(env)}/function-types/${enc(key)}`, { method: "DELETE" });
}

/** What a declared tool returned when it was tried, or the sentence the analyst would have read. */
export interface FunctionTrial {
  ok: boolean;
  result?: unknown;
  refused?: string;
  ms: number;
}
/** Run a declared tool once, without the analyst. No model is called. */
export async function tryFunctionType(env: string, key: string, input: Record<string, unknown>): Promise<FunctionTrial> {
  return apiFetch(`/v1/ontology/${enc(env)}/function-types/${enc(key)}/try`, { method: "POST", body: { input } });
}

// ---------------------------------------------------------------------------
// Action types: what can be done in a project, what the analyst may propose
// of it, and the tools a project switched off. Set from the ontology manager.
// ---------------------------------------------------------------------------

/**
 * What an action type changes. The first four are what a run can be made to
 * change: the analyst tests them. The last three are listed and never run:
 * patients who leave their place sooner, staff or supplies added, and something
 * the twin does not hold.
 */
export type ActionEffect = "capacity" | "measure" | "transfer" | "response" | "release" | "supply" | "unmodelled";

export interface CapacityBounds {
  /** The one activity it changes; null: any a site provides. */
  activity: string | null;
  /** Units, signed: negative closes. Null: no bound on that side. */
  minUnits: number | null;
  maxUnits: number | null;
  /** Site ids; null: any site that provides the activity. */
  sites: string[] | null;
  /** The mode of the price list it opens units in; null: any. */
  mode: string | null;
  /** The measure of a site its units are added to when it is counted on a forecast; null: not counted on one. */
  measure: string | null;
}
export interface MeasureBounds {
  layers: { layer: string; minFactor: number; maxFactor: number }[] | null;
  maxDays: number | null;
  catchments: string[] | null;
}
export interface TransferBounds {
  maxPerDay: number | null;
  from: string[] | null;
  to: string[] | null;
  /** The measure of a site its patients are taken from when it is counted on a forecast; null: not counted on one. */
  measure: string | null;
}
export interface ResponseBounds {
  responses: string[] | null;
}
/** Patients who leave their place sooner: a discharge brought forward, a move up to a ward. */
export interface ReleaseBounds {
  activity: string | null;
  maxPatients: number | null;
  sites: string[] | null;
  /** The measure of a site its patients are taken from when it is counted on a forecast; null: not counted on one. */
  measure: string | null;
}
/** People added to a shift, or a quantity to a stock: counted against what will be missing. */
export interface SupplyBounds {
  /** The formula that says what is needed of it, by key. */
  supply: string | null;
  maxAmount: number | null;
  /** Staff: on every shift that starts once it is ready, or on the one furthest short. */
  every: boolean;
  sites: string[] | null;
}
/** Something the twin does not hold. */
export interface UnmodelledBounds {
  /** What the twin lacks to count it, in words. */
  lacks: string;
}

/** The staff an action keeps busy while it is in place: a formula held against what a hospital plans, and how many people. */
export interface StaffUse {
  supply: string;
  amount: number;
}

/** Where the delay, the size and the staff of a type come from. */
export type Stated = "example" | "establishment";

interface ActionTypeCommon {
  /** What the analyst names in a test. */
  key: string;
  name: string;
  description: string;
  /** Hours before it can apply, counted from the decision. 0: at once. Null: none declared. */
  leadHours: number | null;
  /** The same delay as a run counts it: in whole days, rounded up. Three hours is day 1. */
  firstRunDay: number | null;
  /** The function type of the project that gives its size, by key; null: none, the size is the one declared. */
  sizedBy: string | null;
  /** Whether a run can apply it. False: listed with its delay, never tested, never part of an option. */
  runs: boolean;
  approver: string;
  /** Absent from an API that does not know it yet. */
  uses?: StaffUse[];
  stated?: Stated | null;
  active: boolean;
  /** One of the four every project starts with. */
  builtIn: boolean;
  /** Written by the project: its own, or a built-in it changed. */
  declared: boolean;
  /** Why it cannot be tested on this twin; null when it can, or when the twin could not be read. */
  missing: string | null;
}
export type ActionType =
  | (ActionTypeCommon & { effect: "capacity"; bounds: CapacityBounds })
  | (ActionTypeCommon & { effect: "measure"; bounds: MeasureBounds })
  | (ActionTypeCommon & { effect: "transfer"; bounds: TransferBounds })
  | (ActionTypeCommon & { effect: "response"; bounds: ResponseBounds })
  | (ActionTypeCommon & { effect: "release"; bounds: ReleaseBounds })
  | (ActionTypeCommon & { effect: "supply"; bounds: SupplyBounds })
  | (ActionTypeCommon & { effect: "unmodelled"; bounds: UnmodelledBounds });

/** What the twin declares that an action type can point at. */
export interface TwinOffer {
  activities: string[];
  layers: string[];
  sites: { id: string; name: string; activities: string[] }[];
  catchments: { id: string; name: string }[];
  routes: { source: string; target: string }[];
  responses: { id: string; name: string }[];
  modes: Record<string, { mode: string; leadDays: number }[]>;
  /** The project's function types, with whether each returns a number an action can be sized by. */
  functions: { key: string; label: string; active: boolean; givesSize: boolean; /** What it is held against at each hospital: an action can add to it. */ held?: "staff" | "stock" | null }[];
  /**
   * The measures of the twin, with whether a size can be counted in each: a
   * count can take units or patients, a ratio cannot.
   */
  measures: { key: string; label: string; counts: boolean }[];
}

export interface ActionTypeDraft {
  name: string;
  description: string;
  effect: ActionEffect;
  bounds: Record<string, unknown>;
  leadHours: number | null;
  sizedBy: string | null;
  approver: string;
  uses: StaffUse[];
  stated: Stated | null;
  active: boolean;
}

export interface ActionTypeList {
  types: ActionType[];
  offer: TwinOffer | null;
  offerProblem: string | null;
}

export async function fetchActionTypes(env: string): Promise<ActionTypeList> {
  return apiFetch(`/v1/ontology/${enc(env)}/action-types`);
}
/**
 * The types as the project declared them, without reading the twin: no
 * `offer`, and `missing` says nothing. For a screen that only sets the types
 * against a delay, such as the network page.
 */
export async function fetchDeclaredActionTypes(env: string): Promise<ActionType[]> {
  const list: ActionTypeList = await apiFetch(`/v1/ontology/${enc(env)}/action-types?offer=none`);
  return list.types;
}
export async function createActionType(env: string, draft: ActionTypeDraft): Promise<ActionType> {
  return apiFetch(`/v1/ontology/${enc(env)}/action-types`, { method: "POST", body: draft });
}
export async function saveActionType(env: string, key: string, draft: ActionTypeDraft): Promise<ActionType> {
  return apiFetch(`/v1/ontology/${enc(env)}/action-types/${enc(key)}`, { method: "PUT", body: draft });
}
/** Removes a type of the project's own, or resets a built-in one to what every project starts with. */
export async function removeActionType(env: string, key: string): Promise<void> {
  await apiFetch(`/v1/ontology/${enc(env)}/action-types/${enc(key)}`, { method: "DELETE" });
}

/** The site a link points to, without its "www.". */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
