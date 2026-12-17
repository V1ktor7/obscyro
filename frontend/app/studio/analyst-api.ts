/**
 * The analyst: a question about the twin, answered from what read-only tools
 * returned, with every tool call shown beside the answer.
 *
 * The server streams the reading as it happens, one JSON object per line, so
 * the panel can show each step when it lands rather than a spinner for a
 * minute. The last line is the answer.
 */

import { API_BASE, ApiError, apiFetch, getStoredKey } from "@/lib/auth";

import type { SupplyRead } from "./supplies-api";

const enc = encodeURIComponent;

export interface AnalystStep {
  /** "s1", "s2", …: what a paragraph cites. */
  id: string;
  tool: string;
  input: Record<string, unknown>;
  ok: boolean;
  /** What the tool returned, or `{ error }` when it refused. */
  output: unknown;
  ms: number;
  /** What a tool declared in the project is called, in that project's words. */
  label?: string;
  /** What the tool kept beside its result, whole: read by the screen, never by the model. */
  record?: unknown;
}

export interface AnalystAnswer {
  paragraphs: { text: string; sources: string[] }[];
  assumptions: string[];
  limits: string[];
  followUps: string[];
  focusSites: string[];
}

export interface AnalystFinding {
  where: "paragraph" | "assumption" | "limit";
  index: number;
  figures: string[];
  /** Set when the figures exist but were written beside the wrong name. */
  misattributed?: { figure: string; saidOf: string; belongsTo: string[] }[];
}

export interface AnalystResult {
  status: "answered" | "declined" | "incomplete";
  answer: AnalystAnswer | null;
  /** True when no figure had to be taken out of the answer. */
  verified: boolean;
  struck: AnalystFinding[];
  steps: AnalystStep[];
  message: string | null;
  model: string;
  usage: Usage;
}

/** What an exchange cost. `webSearches` is there only when the exchange could search the web. */
export interface Usage {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  webSearches?: number;
}

/** What a stream sends, whatever the exchange ends with. `exchangeId` names it in the journal. */
export type StreamEvent<R> =
  | { type: "status"; message: string }
  | { type: "step"; step: AnalystStep }
  | { type: "done"; result: R; exchangeId?: string }
  | { type: "failed"; message: string }
  | { type: "ping" };

export type AnalystEvent = StreamEvent<AnalystResult>;

/** The run on screen, summarised for the analyst. Mirrors the server's schema. */
export interface RunDigestSiteBreak {
  firstDay: number | null;
  days: number;
  peakWaiting: number;
  peakDay: number;
  waitingDays: number;
  peakOccupancy: number;
}

export interface RunDigestVariant {
  island: (number | null)[];
  sitesWithQueue: number;
  sitesWithActivity: number;
  firstQueueDay: number | null;
  waitingDays: number;
  peakWaiting: number;
  peakWaitingDay: number;
  strandedWaitingDays: number | null;
  arrivals: Record<string, number[]>;
  notes: string[];
}

export interface RunDigest {
  ranAt: string;
  stale: boolean;
  horizon: number;
  activity: string;
  events: RunDigestVariant;
  full: RunDigestVariant;
  sites: {
    id: string;
    name: string;
    capacity: number;
    events: RunDigestSiteBreak;
    full: RunDigestSiteBreak;
    daily: {
      occupancyEvents: (number | null)[];
      occupancyFull: (number | null)[];
      waitingEvents: (number | null)[];
      waitingFull: (number | null)[];
    } | null;
  }[];
  stranded: { names: string[]; residents: number } | null;
}

/** Whole lines out of what has arrived so far; the rest waits for more. */
export function parseLines<E = AnalystEvent>(buffer: string): { events: E[]; remainder: string } {
  const lines = buffer.split("\n");
  const remainder = lines.pop() ?? "";
  const events: E[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line) as E);
    } catch {
      // A line that is not JSON is not ours; the answer does not depend on it.
    }
  }
  return { events, remainder };
}

/**
 * Ask, and hear each step as it happens.
 *
 * Resolves when the stream ends. Rejects with an `ApiError` when the server
 * refuses the question before starting (not signed in, analyst not switched
 * on); a failure after that arrives as a `failed` event.
 */
/**
 * What the person has in front of them when they ask from another page than
 * the scenario map. Ids only: the server looks the names up itself.
 */
export interface AskFocus {
  /** The Studio page, as its address names it ("live", "response", "situation"). */
  page?: string;
  unitId?: string;
  signalId?: string;
}

export async function askAnalyst(
  env: string,
  body: { question: string; scenarioId: string | null; looking: "reality" | "scenario"; run: RunDigest | null; focus?: AskFocus | null },
  onEvent: (e: AnalystEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  // The hours of a forecast are said on the clock of the person who asks.
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  return streamExchange<AnalystResult>(`/v1/ontology/${enc(env)}/analyst/ask`, { ...body, zone }, onEvent, signal);
}

/** One exchange with the analyst, heard line by line. */
async function streamExchange<R>(path: string, body: unknown, onEvent: (e: StreamEvent<R>) => void, signal?: AbortSignal): Promise<void> {
  const token = getStoredKey();
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: {
      Accept: "application/x-ndjson",
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
    throw new ApiError(res.status, data?.error?.code ?? `HTTP_${res.status}`, data?.error?.message ?? res.statusText);
  }
  if (!res.body) throw new ApiError(502, "NO_STREAM", "The analyst sent nothing back.");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const { events, remainder } = parseLines<StreamEvent<R>>(buffer);
    buffer = remainder;
    for (const e of events) if (e.type !== "ping") onEvent(e);
  }
  // A last line without its newline is still a line.
  for (const e of parseLines<StreamEvent<R>>(`${buffer}\n`).events) if (e.type !== "ping") onEvent(e);
}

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
  sites: { id: string; name: string; capacity: number; asItIs: RunDigestSiteBreak; withOption: RunDigestSiteBreak }[];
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
  sourceSteps: Pick<AnalystStep, "id" | "tool" | "input" | "output">[];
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
// Events: what a search of the allowed sources proposes, the calendar of those
// a person accepted, and the sources themselves.
// ---------------------------------------------------------------------------

/** How an event reaches a health network. */
export type Door = "demand" | "capacity" | "access" | "care";

export const DOOR_LABEL: Record<Door, { label: string; title: string }> = {
  demand: { label: "Demand", title: "More people need care." },
  capacity: { label: "Capacity", title: "Less to care with." },
  access: { label: "Access", title: "People cannot reach care, or are kept from moving." },
  care: { label: "Care", title: "Each patient needs more, or for longer." },
};

/** A passage of a page, as the search returned it under a cited sentence. */
export interface CandidatePassage {
  step: string;
  url: string;
  title: string;
  text: string;
}

export interface EventCandidate {
  /** "c1", "c2", …: what an acceptance names. */
  id: string;
  title: string;
  /** Null when no passage states the day: the person enters it from the source. */
  startDate: string | null;
  endDate: string | null;
  /** Dates the model gave that no passage states, taken out by the server. */
  datesRemoved: ("start" | "end")[];
  place: string;
  door: Door;
  url: string;
  sourceTitle: string;
  /** Fewer than fifteen words, found word for word in a passage. */
  quote: string;
  /** True when the model's quotation was in no passage and the passage's opening words stand in for it. */
  quoteReplaced: boolean;
  passages: CandidatePassage[];
  evidence: Evidence;
}

export interface EventsProposal {
  request: string;
  /** The domains the search was restricted to. */
  sources: string[];
  searches: number;
  candidates: EventCandidate[];
  notFound: string[];
  limits: string[];
}

export interface EventsFinding {
  where: "title" | "place" | "quote" | "start_date" | "end_date" | "dates" | "source" | "not_found" | "limit";
  candidate: number | null;
  index: number;
  figures: string[];
}

// ---------------------------------------------------------------------------
// Function types: reading tools of the analyst that a project declares.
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

/** One of the analyst's tools, as a person reads it. */
export interface AnalystToolLine {
  name: string;
  reads: string;
  /** What the model is told of it, word for word. */
  told: string;
  /** The heading it is listed under. */
  group: string;
  does: "reads" | "computes" | "runs" | "searches";
  /** Written in the code, or declared in the project from the Studio. */
  origin: "code" | "project";
  /** What it is given when it is called. */
  inputs: { name: string; kind: string; required: boolean; says: string }[];
  where: ("ask" | "options" | "events" | "investigate")[];
  switchable: boolean;
  why: string | null;
  on: boolean;
}

/** The tabs of the analyst a person can open. The server also serves exchanges no screen asks for. */
const TABS: Record<string, string> = { ask: "Ask", investigate: "Investigate" };

/** The tabs a tool is offered in, in the words of the screen. Empty for a tool no tab offers. */
export const tabsOf = (t: Pick<AnalystToolLine, "where">): string[] => t.where.flatMap((w) => TABS[w] ?? []);

/** Where a tool is used, in a sentence. Every tool is listed, the ones no screen uses too: what exists is shown, and said. */
export const offeredText = (t: Pick<AnalystToolLine, "where">): string => (tabsOf(t).length > 0 ? `Used in ${tabsOf(t).join(" and ")}.` : "No screen uses it today.");
export async function fetchAnalystTools(env: string): Promise<{ tools: AnalystToolLine[] }> {
  return apiFetch(`/v1/ontology/${enc(env)}/analyst/tools`);
}
export async function switchAnalystTool(env: string, name: string, on: boolean): Promise<{ name: string; on: boolean }> {
  return apiFetch(`/v1/ontology/${enc(env)}/analyst/tools/${enc(name)}`, { method: "PUT", body: { on } });
}

// ---------------------------------------------------------------------------
// An investigation: the series of one measure at one unit, the events a search
// found over its span, and each event set beside the series by the program.
// ---------------------------------------------------------------------------

/** The alert threshold an episode is counted against. */
export interface AlertLine {
  ruleId: string;
  op: string;
  threshold: number;
  severity: "info" | "warn" | "critical";
}

/** A stretch of the series beyond its alert threshold. */
export interface SeriesEpisode {
  /** "e1", "e2", …, oldest first. */
  id: string;
  startsAt: string;
  /** Null when the measure is still beyond the threshold where the span ends. */
  endsAt: string | null;
  startDay: string;
  endDay: string;
  peak: number;
  peakAt: string;
  readings: number;
  /** Neighbouring units that were in an episode of their own over the same days. */
  sharedWith: string[];
}

export interface NeighbourReading {
  id: string;
  name: string;
  km: number;
  readings: number;
  episodes: Pick<SeriesEpisode, "startsAt" | "endsAt" | "startDay" | "endDay" | "peak">[];
}

/** The mean of the days on one side of an event, and how many days it is made of. */
export interface Around {
  mean: number | null;
  days: number;
}

/** A reason, found by the program, not to read too much into a pairing. */
export type Doubt =
  | { kind: "no_date" }
  | { kind: "outside_span"; side: "before" | "after" }
  | { kind: "nothing_before" }
  | { kind: "nothing_after" }
  | { kind: "starts_after"; days: number }
  | { kind: "shared"; with: string[] };

/** One event beside the series. */
export interface Comparison {
  /** A candidate of the search ("c1"), or a validated event of the calendar ("h:<id>"). */
  ref: string;
  from: "candidate" | "calendar";
  title: string;
  startsOn: string | null;
  endsOn: string | null;
  /** The episode it goes with, when there is one. */
  episode: string | null;
  /** The episode's first day minus the event's: positive when the event starts first. */
  leadDays: number | null;
  before: Around | null;
  after: Around | null;
  delta: number | null;
  doubts: Doubt[];
}

export interface Investigated {
  unit: { id: string; name: string };
  metric: string;
  from: string;
  to: string;
  /** The clock days are counted on. */
  zone: string;
  series: { readings: number; valued: number; low: number | null; high: number | null; firstDay: string | null; since: string | null; cut: boolean };
  /** Null when no alert rule covers the measure: there are then no episodes. */
  line: AlertLine | null;
  episodes: SeriesEpisode[];
  neighbours: NeighbourReading[];
  calendar: { id: string; title: string; startsOn: string; endsOn: string | null; url: string }[];
  compared: Comparison[];
  /** What the comparison cannot establish, written by the program. */
  limits: string[];
}

/** The search's candidates, and what the program measured beside them. */
export interface Investigation extends EventsProposal {
  investigation: Investigated;
}

export interface InvestigationResult {
  status: "answered" | "declined" | "incomplete" | "failed";
  answer: Investigation | null;
  verified: boolean;
  struck: EventsFinding[];
  steps: AnalystStep[];
  message: string | null;
  model: string;
  usage: Usage;
}

export type InvestigationEvent = StreamEvent<InvestigationResult>;

/**
 * Investigate a span of a unit's series, and hear each piece of work as it ends.
 *
 * `request` is the only thing the search is given. The unit, the measure and
 * the span tell the server what to read itself; none of it goes to the web.
 */
export async function investigate(
  env: string,
  body: { unitId: string; metric: string; from: string; to: string; request: string; zone: string | null },
  onEvent: (e: InvestigationEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  return streamExchange<InvestigationResult>(`/v1/ontology/${enc(env)}/analyst/investigate`, body, onEvent, signal);
}

/** One line of the list of past investigations. */
export interface InvestigationLine {
  id: string;
  askedAt: string;
  request: string;
  status: string;
  message: string | null;
  unit: { id: string; name: string } | null;
  metric: string | null;
  from: string | null;
  to: string | null;
  candidates: number;
  episodes: number;
}

export async function listInvestigations(env: string, unitId?: string | null): Promise<{ investigations: InvestigationLine[] }> {
  const qs = unitId ? `?unitId=${enc(unitId)}` : "";
  return apiFetch(`/v1/ontology/${enc(env)}/analyst/investigations${qs}`);
}

/** One investigation as the journal kept it: what the person saw, not what the series says today. */
export async function readInvestigation(env: string, id: string): Promise<{ exchangeId: string; askedAt: string; request: string; result: InvestigationResult }> {
  return apiFetch(`/v1/ontology/${enc(env)}/analyst/investigations/${enc(id)}`);
}

/** An event of the calendar: a candidate a person accepted. */
export interface HealthEvent {
  id: string;
  title: string;
  place: string;
  door: Door;
  /** The dates the person validated, YYYY-MM-DD. */
  startsOn: string;
  endsOn: string | null;
  /** What the analyst had proposed. */
  proposedStartsOn: string | null;
  proposedEndsOn: string | null;
  sourceUrl: string;
  sourceTitle: string | null;
  passage: string;
  sources: CandidatePassage[];
  proposedByAnalyst: boolean;
  exchangeId: string | null;
  candidate: string | null;
  validatedBy: string | null;
  validatedAt: string;
}

/**
 * Accept a candidate into the calendar.
 *
 * Only the search, the candidate and the validated dates are sent: the server
 * copies the title, the link and the passage from its own journal. There is no
 * call to reject a candidate — rejecting records nothing.
 */
export async function acceptEvent(env: string, body: { exchangeId: string; candidate: string; startsOn: string; endsOn: string | null }): Promise<HealthEvent> {
  return apiFetch(`/v1/ontology/${enc(env)}/health-events`, { method: "POST", body });
}

/** The whole calendar of the project, earliest first. */
export async function listHealthEvents(env: string): Promise<{ events: HealthEvent[] }> {
  return apiFetch(`/v1/ontology/${enc(env)}/health-events`);
}

export async function removeHealthEvent(env: string, id: string): Promise<void> {
  await apiFetch(`/v1/ontology/${enc(env)}/health-events/${enc(id)}`, { method: "DELETE" });
}

export interface WebSources {
  domains: string[];
  /** True when the project never set a list and the starting one applies. */
  isDefault: boolean;
  defaults: string[];
  max: number;
}

export async function fetchWebSources(env: string): Promise<WebSources> {
  return apiFetch(`/v1/ontology/${enc(env)}/web-sources`);
}

export async function saveWebSources(env: string, domains: string[]): Promise<WebSources> {
  return apiFetch(`/v1/ontology/${enc(env)}/web-sources`, { method: "PUT", body: { domains } });
}

/** The site a link points to, without its "www.". */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** An address is shown as a link only when it is a web page: nothing else is ever given an href. */
export function isWebLink(url: string): boolean {
  try {
    const p = new URL(url).protocol;
    return p === "https:" || p === "http:";
  } catch {
    return false;
  }
}

/** The validated events a `list_events` step returned, with their links: what a WEB chip is made from. */
export interface ListedEvent {
  id: string;
  title: string;
  startsOn: string;
  endsOn: string | null;
  place: string;
  door: Door;
  url: string;
  sourceTitle: string | null;
  passage: string;
}

export function listedEvents(step: Pick<AnalystStep, "tool" | "ok" | "record"> | undefined): ListedEvent[] {
  if (!step || step.tool !== "list_events" || !step.ok) return [];
  const events = (step.record as { events?: unknown } | undefined)?.events;
  return Array.isArray(events) ? (events as ListedEvent[]).filter((e) => typeof e?.url === "string" && typeof e?.title === "string") : [];
}

/** One plan the program counted on a forecast. Every figure is the server's. */
export interface PlanCard {
  name: string;
  actions: { key: string; name: string; readyAt: string; approver: string }[];
  after: { value: number; low: number; high: number } | null;
  underThreshold: boolean;
  follows: { label: string; before: number | null; after: number | null }[];
  assumed: string[];
  caution: string | null;
  left: { name: string; why: string }[];
  /** What will be missing with the plan. */
  supplies?: SupplyRead[];
}

export interface CountedPlans {
  unit: { id: string; name: string };
  metric: { key: string; label: string; unit: string };
  at: string;
  issuedAt: string;
  threshold: number | null;
  before: { value: number; low: number; high: number };
  supplies?: SupplyRead[];
  plans: PlanCard[];
}

/** The plans counted last in an exchange, or null. A step that was refused counted nothing. */
export function countedPlans(steps: readonly Pick<AnalystStep, "tool" | "ok" | "record">[]): CountedPlans | null {
  const last = [...steps].reverse().find((s) => s.tool === "count_plans" && s.ok);
  const record = last?.record as CountedPlans | undefined;
  return record && Array.isArray(record.plans) && record.unit && record.metric ? record : null;
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** A step, in the words a planner would use for it. */
export function stepLabel(step: Pick<AnalystStep, "tool" | "input" | "output" | "ok" | "label">): string {
  const i = step.input ?? {};
  const world = i.world === "scenario" ? "with the scenario" : "as it stands";
  switch (step.tool) {
    case "forecast_ahead":
      return `What is forecast at ${str(i.unit) || "a unit"}`;
    case "count_plans":
      return `Plans counted at ${str(i.unit) || "a unit"}`;
    case "describe_twin":
      return `Overview of the twin, ${world}`;
    case "find_sites": {
      const by = [str(i.name) && `named “${str(i.name)}”`, str(i.activity) && `providing ${str(i.activity)}`, str(i.catchment) && `serving ${str(i.catchment)}`]
        .filter(Boolean)
        .join(", ");
      return `Sites ${by || "of the network"}, ${world}`;
    }
    case "get_site":
      return `One site: ${str(i.site)}, ${world}`;
    case "compare_catchments":
      return `Catchments compared on ${str(i.activity)}, ${world}`;
    case "scenario_recipe":
      return "What the scenario contains";
    case "list_prices": {
      const n = step.ok ? ((step.output as { prices?: unknown[] } | null)?.prices?.length ?? 0) : 0;
      return `The twin’s price list, ${world}${step.ok ? `: ${n} price${n === 1 ? "" : "s"}` : ""}`;
    }
    case "read_run":
      return i.part === "site"
        ? `The run, day by day at ${str(i.site)}`
        : i.part === "sites"
          ? "The run: where somebody waits"
          : i.part === "daily"
            ? "The run, day by day across the network"
            : "The run: summary of both runs";
    case "list_datasets":
      return "Datasets in the project";
    case "preview_dataset":
      return `First rows of ${str(i.dataset)}`;
    case "read_series":
      return `Series ${str(i.value_column)} of ${str(i.dataset)}`;
    case "test_option":
      return `Option tested in the engine: ${str(i.label)}`;
    case "list_events": {
      const n = step.ok ? ((step.output as { events?: unknown[] } | null)?.events?.length ?? 0) : 0;
      const period =
        i.from_day !== undefined || i.to_day !== undefined
          ? `, days ${i.from_day ?? "…"} to ${i.to_day ?? "…"} of the run`
          : str(i.from_date) || str(i.to_date)
            ? `, ${str(i.from_date) || "…"} to ${str(i.to_date) || "…"}`
            : "";
      return `Validated events from official sources${period}${step.ok ? `: ${n}` : ""}`;
    }
    case "web_search": {
      const n = step.ok ? ((step.output as { results?: unknown[] } | null)?.results?.length ?? 0) : 0;
      return `Web search: “${str(i.query)}”${step.ok ? ` · ${n} page${n === 1 ? "" : "s"}` : ""}`;
    }
    case "web_passage":
      return `Passage cited from ${hostOf(str(i.url))}`;
    case "list_actions": {
      const o = (step.output ?? {}) as { action_types?: unknown[]; switched_off_in_this_project?: unknown[] };
      const n = o.action_types?.length ?? 0;
      const off = o.switched_off_in_this_project?.length ?? 0;
      return `What this project lets it propose${step.ok ? `: ${n} action type${n === 1 ? "" : "s"}${off ? `, ${off} switched off` : ""}` : ""}`;
    }
    // The program's own steps in an investigation (p1, p2, …).
    case "twin_series": {
      const o = (step.output ?? {}) as { valued?: number; episodes?: unknown[]; alert_threshold?: unknown };
      const n = o.valued ?? 0;
      const e = o.episodes?.length ?? 0;
      const episodes = o.alert_threshold ? ` · ${e} episode${e === 1 ? "" : "s"} beyond the alert threshold` : " · no alert threshold on this measure";
      return `Series kept by the twin: ${str(i.measure)} at ${str(i.unit)}${step.ok ? ` · ${n} reading${n === 1 ? "" : "s"}${episodes}` : ""}`;
    }
    case "calendar_events": {
      const n = step.ok ? ((step.output as { events?: number } | null)?.events ?? 0) : 0;
      return `Calendar of validated events, ${str(i.from)} to ${str(i.to)}${step.ok ? `: ${n}` : ""}`;
    }
    case "nearest_units": {
      const o = (step.output ?? {}) as { neighbours?: { name: string }[]; why?: string; placed?: boolean };
      if (!step.ok) return "Nearest units reporting the same measure";
      if (o.why) return `Nearest units: not read. ${o.why}`;
      if (o.placed === false) return "Nearest units: this unit has no place on the map";
      const names = (o.neighbours ?? []).map((n) => n.name);
      return names.length ? `Nearest units reporting the same measure: ${names.join(", ")}` : "Nearest units: none reports this measure";
    }
    case "search_brief": {
      const sent = (step.output as { sent?: { sources?: unknown[]; searches_allowed?: number } } | null)?.sent;
      const n = sent?.sources?.length ?? 0;
      return `What goes to the web: your sentence, to ${n} allowed source${n === 1 ? "" : "s"}, in at most ${sent?.searches_allowed ?? 0} searches. The series stays here`;
    }
    case "events_beside_series": {
      const compared = step.ok ? ((step.output as { compared?: { episode: string | null }[] } | null)?.compared ?? []) : [];
      const paired = compared.filter((c) => c.episode !== null).length;
      return `Each event set beside the series${step.ok ? `: ${compared.length} event${compared.length === 1 ? "" : "s"}, ${paired} with an episode` : ""}`;
    }
    case "search_check": {
      const o = (step.output ?? {}) as { candidates?: number; struck?: number };
      const n = o.candidates ?? 0;
      const s = o.struck ?? 0;
      return `Check of what the search delivered: ${n} candidate${n === 1 ? "" : "s"}, ${s === 0 ? "nothing taken out" : `${s} thing${s === 1 ? "" : "s"} taken out`}`;
    }
    case "calculate": {
      const result = step.ok ? (step.output as { result?: number } | null)?.result : undefined;
      return `${str(i.label) || "Calculation"}: ${str(i.expression)}${result !== undefined ? ` = ${result}` : ""}`;
    }
    default:
      // A tool declared in the project carries its own label; one this screen does not know shows its name.
      return step.label ? `${step.label} (declared in this project)` : step.tool;
  }
}
