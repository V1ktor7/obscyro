/**
 * Imported forecasting models: plugged in, checked, replayed on the past, put on trial.
 *
 * A model already trained somewhere else is shown the history the platform
 * keeps and gives back a forecast. Nothing here trains anything, and no key is
 * ever typed, sent or shown: an address that needs one names an environment
 * variable an administrator set on the API.
 */

import { apiFetch } from "@/lib/auth";

import type { PastUses } from "./past-actions-api";
import { myZone, type SupplyRead } from "./supplies-api";
import type { StaffUse, Stated } from "./analyst-api";

export type ModelSource = "reference" | "service" | "endpoint";
export type ModelState = "imported" | "verified" | "tried" | "on_trial";
export type ForecastStep = "hour" | "day";
export type Cell = number | null;

export interface Companion {
  name: string;
  kind: "past" | "known";
  /** `twin:<measure>`, the key of a declared series, or `calendar:hour` / `calendar:weekday`. */
  series: string;
  entity: string | null;
}

export interface ModelDraft {
  label: string;
  source: ModelSource;
  serviceModel: string | null;
  endpointUrl: string | null;
  /** The NAME of the environment variable that holds the key. Never the key. */
  endpointKeyEnv: string | null;
  metric: string;
  units: string[] | null;
  step: ForecastStep;
  historySteps: number;
  horizonSteps: number;
  holdHours: number | null;
  minHistoryDays: number;
  companions: Companion[];
  timeZone: string | null;
}

/** The three errors over the same steps, and how many steps that is. */
export interface Score {
  n: number;
  model: number | null;
  /** "The same hour a week before." */
  reference: number | null;
  /** "The last value holds." */
  held: number | null;
  /** The share of measures that fell inside the model's range, 0 to 1. */
  inside: number | null;
}

export interface Backtest {
  ranAt: string;
  days: number;
  step: ForecastStep;
  horizon: number;
  origins: { origin: string; series: number; leftOut: number; score: Score }[];
  overall: Score;
  byHorizon: Score[];
  verdict: { beats: boolean | null; why: string };
  partial: boolean;
  stopped: string | null;
  said: { name?: string; version?: string } | null;
  unit: string | null;
}

export interface Standing {
  computedAt: string;
  windowDays: number;
  forecasts: number;
  origins: number;
  overall: Score;
  byHorizon: Score[];
  shown: boolean;
  why: string;
  unit: string | null;
}

export interface ForecastModel extends ModelDraft {
  id: string;
  key: string;
  state: ModelState;
  verifiedAt: string | null;
  triedAt: string | null;
  backtest: Backtest | null;
  lastError: string | null;
  trialEveryHours: number;
  trialStartedAt: string | null;
  lastRunAt: string | null;
  standing: Standing | null;
  createdAt: string;
  updatedAt: string;
}

/** One open model the model service serves, as the service describes it. */
export interface ServedModel {
  /** The name an imported model gives as `serviceModel`. */
  name: string;
  label: string;
  /** Where its weights come from, and which revision of them. */
  source: string | null;
  revision: string | null;
  licence: string | null;
  /** What its low and its high value mean. */
  range: string | null;
  state: "ready" | "loading" | "failed";
  why: string | null;
}

export interface ModelOffer {
  measures: { key: string; label: string; unit: string | null; units: number; since: string | null }[];
  series: { key: string; label: string; entities: string[] }[];
  calendar: string[];
  /** Whether an open model can be called, and which ones the model service serves. */
  service: { configured: boolean; reachable: boolean; says: string; models: ServedModel[] };
  keyPrefix: string;
  contract: number;
  limits: { horizonMax: number; historyMax: number; seriesMax: number; sampleUnits: number; backtestDays: number };
}

export interface Verification {
  ok: boolean;
  why: string | null;
  sent: { to: string; series: number; history: number; horizon: number; step: ForecastStep; companions: string[]; bytes: number };
  leftOut: { unitId: string; name: string; why: string }[];
  sample: { unit: string; origin: string; low: Cell[]; likely: Cell[]; high: Cell[] } | null;
  said: { name?: string; version?: string } | null;
  ms: number | null;
}

export interface TrialRun {
  origin: string;
  frozen: number;
  why: string | null;
  missed: boolean;
}

/** A forecast a screen may show for a unit: only from a model the display rule lets through. */
export interface ShownForecast {
  model: { key: string; label: string; source: ModelSource; said: { name?: string; version?: string } | null };
  metric: string;
  unit: string | null;
  step: ForecastStep;
  origin: string;
  issuedAt: string;
  low: Cell[];
  likely: Cell[];
  high: Cell[];
  record: { overall: Score; why: string; windowDays: number };
  /** What the model was shown to make it: how much history of the measure, and which companion series. */
  shown: { historySteps: number; companions: { name: string; kind: "past" | "known" }[] };
}

const enc = (s: string): string => encodeURIComponent(s);
const base = (env: string): string => `/v1/ontology/${enc(env)}/forecast-models`;

export async function fetchForecastModels(env: string): Promise<{ models: ForecastModel[]; offer: ModelOffer }> {
  return apiFetch(base(env));
}
export async function importForecastModel(env: string, draft: ModelDraft): Promise<{ model: ForecastModel }> {
  return apiFetch(base(env), { method: "POST", body: draft });
}
export async function removeForecastModel(env: string, key: string): Promise<void> {
  await apiFetch(`${base(env)}/${enc(key)}`, { method: "DELETE" });
}
/** Sends the model a sample and checks what comes back against the contract. */
export async function verifyForecastModel(env: string, key: string): Promise<{ model: ForecastModel; verification: Verification }> {
  return apiFetch(`${base(env)}/${enc(key)}/verify`, { method: "POST", body: {} });
}
/** Replays the model on the last days, each time with only what was known then. */
export async function backtestForecastModel(env: string, key: string, days?: number): Promise<{ model: ForecastModel; backtest: Backtest }> {
  return apiFetch(`${base(env)}/${enc(key)}/backtest`, { method: "POST", body: days ? { days } : {} });
}
export async function setForecastTrial(
  env: string,
  key: string,
  on: boolean,
  everyHours?: number,
): Promise<{ model: ForecastModel; run: TrialRun | null; standing: Standing; nextRunAt: string | null }> {
  return apiFetch(`${base(env)}/${enc(key)}/trial`, { method: "POST", body: { on, ...(everyHours ? { everyHours } : {}) } });
}
/** One unit's forecast as a map reads it: the values and which model made them. */
export interface UnitForecast {
  unit: string;
  model: { key: string; label: string };
  step: ForecastStep;
  origin: string;
  issuedAt: string;
  low: Cell[];
  likely: Cell[];
  high: Cell[];
  /** For a formula held against what a hospital has: that the figure rests on an example. */
  note?: string;
}

/** A measure or a formula at every unit. `values` and `assumes` are a formula's: what it gives now when it reads no forecast, and what it takes for granted. */
export interface UnitFigures {
  forecasts: UnitForecast[];
  values: { unit: string; value: number }[];
  assumes: string[];
}

/**
 * What a screen may show for a measure, every unit at once: what paints a map
 * at an hour ahead. A unit that is absent has no forecast to show. A formula is
 * asked for by the key an alert rule watches it with.
 */
export async function fetchForecastsByUnit(env: string, metric: string): Promise<{ metric: string } & Pick<UnitFigures, "forecasts"> & Partial<UnitFigures>> {
  return apiFetch(`/v1/ontology/${enc(env)}/forecasts/by-unit?metric=${enc(metric)}`);
}

/** What one name of a formula stood for when it was run. */
export interface FollowRestsOn {
  name: string;
  /** Read by the twin, forecast by a model, declared as assumed, or counted over the twin's objects. */
  is: "measured" | "forecast" | "assumed" | "read";
  value: number;
  measure?: string;
  says?: string;
}

/**
 * One thing that follows from a forecast: a formula the project declared, run
 * at a unit for an instant. Computed, never forecast by a model of its own.
 */
export interface ForecastFollow {
  key: string;
  label: string;
  /** With the likely value of the forecast. Null when the formula could not be run. */
  value: number | null;
  /** With the two ends of the range the model gave. */
  low: number | null;
  high: number | null;
  restsOn: FollowRestsOn[];
  /** What was assumed, in the institution's words. Empty: nothing was. */
  assumed: string[];
  formula: string;
  /** Why there is no figure, when there is none. */
  problem: string | null;
}

/**
 * What follows from the forecast of a measure at a unit, for an instant: every
 * active formula of the project that reads that measure ahead, run there. An
 * empty list means the project declared none.
 */
export async function fetchForecastFollows(env: string, unitId: string, metric: string, at: string): Promise<{ follows: ForecastFollow[] }> {
  return apiFetch(`/v1/ontology/${enc(env)}/forecasts/follows?unit=${enc(unitId)}&metric=${enc(metric)}&at=${enc(at)}`);
}

/** A value with the two ends of the forecast's range. */
export interface CountedFigure {
  value: number;
  low: number;
  high: number;
}

/** A formula that follows the forecast, as it comes out with or without an option's change. */
export interface CountedFollow {
  key: string;
  label: string;
  value: number | null;
  low: number | null;
  high: number | null;
  /** Why there is no figure, when there is none. */
  problem: string | null;
}

/**
 * One action type of the project counted on a forecast: its size added to, or
 * taken from, the measure of the site it names. A count at one instant, not a
 * run, and never said by a language model.
 */
export interface ForecastOption {
  key: string;
  name: string;
  effect: "capacity" | "measure" | "transfer" | "response" | "release" | "supply" | "unmodelled";
  leadHours: number | null;
  /** Whether it would be ready at the instant if it were decided now. Null: it declares no delay. */
  inTime: boolean | null;
  approver: string;
  /** Its size here, and what it is counted in ("units", "patients"). Null when it has none. */
  size: number | null;
  sizeUnit: string | null;
  /** The function of the project that gave the size. Null: the most its bounds declare, which is assumed. */
  sizedBy: { key: string; label: string } | null;
  /** The measure the size is counted in, and by how much it moves. */
  changes: { measure: string; label: string; by: number } | null;
  /**
   * For a transfer with a figure: the unit it is counted to, the nearest around
   * with room at the instant, and the room counted there (on its forecast, or
   * on its last reading). Null for anything else; absent from a decision
   * recorded before transfers had one.
   */
  to?: { id: string; name: string; km: number | null; room: number; roomOn: "forecast" | "measured" } | null;
  /** The forecast measure at the instant with the change counted on it. */
  after: CountedFigure | null;
  /** Each formula that follows the forecast, run again with the change. */
  follows: CountedFollow[];
  /** What the figures assume, in words. */
  assumed: string[];
  /** The staff it keeps busy while it is in place, and where its figures come from, as its type says. */
  uses?: StaffUse[];
  stated?: Stated | null;
  /** Why there is no figure, when there is none. */
  problem: string | null;
  /** Staff or supplies it adds: counted against what will be missing. The measure stays as forecast. */
  adds?: { supply: string; label: string; kind: "staff" | "stock"; by: number; every: boolean } | null;
  /** What its past uses gave on this measure, estimated: beside the count, never in it. Absent when none is. */
  past?: PastUses;
}

/** One step of the forecast ahead: as the model gave it, and with the actions of a scenario that are ready by then. */
export interface ScenarioStep {
  /** When the step starts. */
  at: string;
  before: CountedFigure;
  after: CountedFigure;
  /** The actions counted at that step, by their keys. */
  ready: string[];
}

/**
 * A scenario: actions a person chose, counted at once on a forecast. The same
 * count as an option alone, with each action counted from the step it would be
 * ready at. Not a run, not ranked, and not kept by the server.
 */
/** An action of a scenario as the server placed it in time. */
export interface PlacedAction {
  key: string;
  name: string;
  from: string;
  /** Null: to the end of the forecast. */
  until: string | null;
  /** The last moment it can be decided to be in place at `from`. */
  decideBy: string;
  atInstant: boolean;
  stated: Stated | null;
  uses: StaffUse[];
}

export interface CountedScenario {
  /** The actions counted at the instant: each has a figure and is in place then. */
  of: string[];
  /** Every action counted at some hour, where it stands in time. Absent from an API that does not place them yet. */
  placed?: PlacedAction[];
  /** The actions asked for and left out, each with why. */
  left: { key: string; name: string | null; why: string }[];
  /** The forecast measure at the instant with them. Null when none is counted: the scenario is then the forecast itself. */
  after: CountedFigure | null;
  follows: CountedFollow[];
  assumed: string[];
  steps: ScenarioStep[];
  /** Why nothing is counted, when the forecast or a read refuses. */
  problem: string | null;
  /** What will be missing with them: staff by shift, and stocks. Absent when nothing is held against what there is. */
  supplies?: SupplyRead[];
}

export interface ForecastOptions {
  /** The forecast at the instant as the model gave it, with what follows from it. Null: no forecast a screen may show there. */
  before: (CountedFigure & { follows: CountedFollow[] }) | null;
  options: ForecastOption[];
  /** Every option that has a figure and would be ready in time, counted at once. Null when fewer than two are. */
  together: { of: string[]; after: CountedFigure; follows: CountedFollow[]; assumed: string[] } | null;
  /** The scenarios asked for, in the order they were named. Empty when none was. */
  scenarios?: CountedScenario[];
  /** What will be missing with nothing done. Only where scenarios were asked for. */
  supplies?: SupplyRead[];
  /** Why nothing is counted, when nothing is. */
  problem: string | null;
}

/**
 * What each action type of the project would change on the forecast of a
 * measure at a unit, for an instant. `siteId` is the site a map shows for that
 * unit, when it is another object: a type bounded to it applies too. `sets`
 * are scenarios: each a set of action keys, counted at once and answered in
 * the same order.
 */
export async function fetchForecastOptions(
  env: string,
  unitId: string,
  metric: string,
  at: string,
  siteId?: string,
  sets?: readonly (readonly string[])[],
  /** The action types to list and no other: those the rule of an alert names. Left out or empty: every type that applies. */
  only?: readonly string[] | null,
  /** A moment behind now: the actions are counted as if they were decided then, on what was measured after it. */
  asOf?: string | null,
  /** Events set on the forecast first (`events-ahead.ts`): the actions are counted on what they leave. */
  events?: string | null,
): Promise<ForecastOptions> {
  // The route takes an identifier of the twin and refuses anything else: a site named otherwise is left out, not sent to fail.
  const site = siteId && siteId !== unitId && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(siteId) ? `&site=${enc(siteId)}` : "";
  // With scenarios, what will be missing is counted too: a shift is read on the clock of the person looking.
  const asked = sets ? `&sets=${enc(sets.map((s) => s.join(",")).join("|"))}&zone=${enc(myZone())}` : "";
  const listed = only && only.length > 0 ? `&only=${enc(only.join(","))}` : "";
  return apiFetch(`/v1/ontology/${enc(env)}/forecasts/options?unit=${enc(unitId)}&metric=${enc(metric)}&at=${enc(at)}${site}${asked}${listed}${asOf ? `&asOf=${enc(asOf)}` : ""}${events ? `&events=${enc(events)}` : ""}`);
}

/**
 * A unit around a forecast (A19): the measure as the twin reads it now, what a
 * shown model forecasts for the instant, and the room that leaves, in whole
 * units before what the measure is counted over is full.
 */
export interface AroundUnit {
  id: string;
  name: string;
  /** Kilometres in a straight line from the unit asked about. Null for that unit itself. */
  km: number | null;
  now: { value: number; ageSeconds: number | null } | null;
  ahead: { value: number; low: number; high: number; model: string; issuedAt: string } | null;
  over: { label: string | null; value: number } | null;
  room: number | null;
  /** What `room` was counted on: the forecast for the instant, or the last reading when nothing forecasts it. */
  roomOn: "forecast" | "measured" | null;
  /** Why there is no figure for room, when there is none. */
  why: string | null;
}

export interface ForecastAround {
  unit: { id: string; name: string };
  metric: string;
  /** The instant asked about. Null: now, and then room is counted on the readings. */
  at: string | null;
  here: AroundUnit;
  /** False when the unit has no place on the map: its neighbours cannot be named. */
  placed: boolean;
  /** The nearest units that report the measure, nearest first: a reading order, not a ranking. */
  units: AroundUnit[];
  withRoom: number;
}

/** Where there is room around a unit at an instant: counted on the server, from readings and frozen forecasts. */
export async function fetchForecastAround(env: string, unitId: string, metric: string, at: string | null): Promise<ForecastAround> {
  return apiFetch(`/v1/ontology/${enc(env)}/forecasts/around?unit=${enc(unitId)}&metric=${enc(metric)}${at ? `&at=${enc(at)}` : ""}`);
}

/**
 * A decision taken on a forecast: the action a person retained for a unit
 * before a forecast instant, with what the server counted when it was
 * recorded, and later what the twin held when that instant came.
 */
export interface ForecastDecision {
  id: string;
  unit: { id: string; name: string };
  metric: { key: string; label: string; unit: string };
  /** The start of the forecast step the decision was taken for, and how long that step is. */
  aimedAt: string;
  stepSeconds: number;
  /** The forecast the count was made on. */
  model: string;
  issuedAt: string;
  action: { key: string; name: string; approver: string; leadHours: number };
  /** What the server counted: the forecast as it was, and the action with its figures. */
  counted: { before: CountedFigure & { follows: CountedFollow[] }; option: ForecastOption };
  note: string | null;
  /** Who recorded it, by name; null when the account is gone. */
  decidedBy: string | null;
  decidedAt: string;
  /** When the action would be ready: the decision plus its delay. */
  readyAt: string;
  /** Where it was placed in time. Null: as soon as it was ready, and to the end of the forecast. */
  startsAt?: string | null;
  endsAt?: string | null;
  /** The reading in force when the instant came. Null until it has come, and when nothing was kept. */
  measured: { value: number | null; recordedAt: string } | null;
  /** When a person closed it: it stays listed and is no longer followed. */
  closedAt?: string | null;
}

/** The decisions taken on the forecasts of a unit, most recent first. */
export async function fetchForecastDecisions(env: string, unitId: string): Promise<ForecastDecision[]> {
  const out = await apiFetch<{ decisions: ForecastDecision[] }>(`/v1/ontology/${enc(env)}/forecasts/decisions?unit=${enc(unitId)}`);
  return out.decisions;
}

/**
 * Records the action a person retained. No figure is sent: the server counts
 * again, and refuses when the model has forecast again since `issuedAt`, the
 * forecast that was on screen.
 */
export async function recordForecastDecision(
  env: string,
  /** `from` and `until`: where a person placed the action in time. Left out: as soon as it is ready, to the end of the forecast. */
  body: { unit: string; metric: string; at: string; action: string; issuedAt: string; site?: string; note?: string | null; from?: string | null; until?: string | null },
): Promise<ForecastDecision> {
  // The route takes an identifier of the twin and refuses anything else: a site named otherwise is left out.
  const site = body.site && body.site !== body.unit && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.site) ? body.site : undefined;
  return apiFetch(`/v1/ontology/${enc(env)}/forecasts/decisions`, { method: "POST", body: { ...body, site } });
}

/** Closes a decision: what was measured was read, and it is no longer followed. Nothing it recorded changes. */
export async function closeForecastDecision(env: string, id: string): Promise<ForecastDecision> {
  return apiFetch(`/v1/ontology/${enc(env)}/forecasts/decisions/${enc(id)}/close`, { method: "POST", body: {} });
}

/** What a screen may show for a unit. An empty list means no model has earned its place. */
export async function fetchShownForecasts(env: string, unitId: string): Promise<{ forecasts: ShownForecast[] }> {
  return apiFetch(`/v1/ontology/${enc(env)}/forecasts?unit=${enc(unitId)}`);
}

/** What a comparison of past forecasts with what was measured adds up to, as the server counted it. */
export interface PastSummary {
  /** Steps where the forecast kept (its three values) and the measure both have a value. */
  n: number;
  /** Among them: measured within [low, high], above high, below low. inside + above + below === n. */
  inside: number;
  above: number;
  below: number;
  /** inside / n: the share of the measured steps that fell inside the range. Null when n is 0. */
  insideShare: number | null;
  /** Mean of |likely - measured| over those steps, in the measure's unit. Null when n is 0. */
  meanGap: number | null;
  /** Mean of what was measured over the same steps. Null when n is 0. */
  meanMeasured: number | null;
  /** meanGap / meanMeasured. Null when meanMeasured is not above zero. */
  gapShare: number | null;
  /** Mean of (likely - measured): positive when the model forecast too high. Null when n is 0. */
  bias: number | null;
  /** The step where |likely - measured| was largest. gap is signed (likely - measured); share = |gap| / measured, null when measured <= 0. */
  widest: { at: string; measured: number; likely: number; gap: number; share: number | null } | null;
}

/**
 * What a shown model forecast for a unit, held against what was measured
 * since. For each step of the window, the latest forecast the model froze at
 * least the lead before that step, beside the reading in force at that step.
 * A step with no forecast, or with no reading in force, holds null: it is
 * never filled in.
 */
export interface ForecastPast {
  model: { key: string; label: string };
  metric: string;
  /** The measure's unit. */
  unit: string | null;
  step: ForecastStep;
  /** The lead asked for, in steps of the model. */
  leadSteps: number;
  /** How often the model runs on trial, in hours. */
  everyHours: number;
  /** Start of the first step, and end of the last one (the start of the step running now). */
  from: string;
  to: string;
  /**
   * How long a reading is let hold with no newer one, in hours, the way the model's score reads it; null when it
   * holds until the next reading. A step `measured` has a value for may be a reading carried forward this long.
   */
  holdHours: number | null;
  /** One value per step from `from`, oldest first. All the arrays have the same length. */
  measured: Cell[];
  low: Cell[];
  likely: Cell[];
  high: Cell[];
  /** For each step, how many steps before it the forecast kept was made. Null when no forecast is kept for the step. */
  madeBefore: Cell[];
  /** likely - measured where both have a value, else null. */
  gap: Cell[];
  /** gap / measured (signed) where measured > 0, else null. */
  gapShare: Cell[];
  /** Distinct origins the kept forecasts come from. */
  origins: number;
  summary: PastSummary;
}

/**
 * What a model forecast for a unit over the last days, each step with the
 * forecast frozen at least `leadHours` before it, held against what was
 * measured. `past` is null when the display rule does not let the model
 * through: such a model gives nothing to a screen. Counted on the server.
 */
/**
 * The replay of a threshold over every unit a shown model forecasts: what a
 * site's card counts for one unit, summed by the server. A unit the model froze
 * no forecast for is not in it.
 */
export interface NetworkReplay {
  model: { key: string; label: string };
  metric: string;
  step: ForecastStep;
  leadSteps: number;
  from: string;
  to: string;
  rule: { op: string; threshold: number };
  /** The units the tally read: those with a forecast the window can draw on. */
  units: number;
  unitsRead: number;
  /** The units that passed the threshold at least once. */
  unitsCrossed: number;
  /** The units past the threshold at every step read: no crossing to see coming. */
  unitsAlwaysPast: number;
  crossings: number;
  announced: number;
  /** Crossings no forecast was kept for: they are not judged. */
  unforecast: number;
  notHappened: number;
  /** More units had forecasts than one tally reads. */
  capped: boolean;
}

export async function fetchNetworkReplay(env: string, metric: string, leadHours: number, rule: { op: string; threshold: number }, days?: number): Promise<{ replay: NetworkReplay | null }> {
  return apiFetch(
    `/v1/ontology/${enc(env)}/forecasts/replay?metric=${enc(metric)}&lead=${enc(String(leadHours))}&op=${enc(rule.op)}&threshold=${enc(String(rule.threshold))}${days ? `&days=${enc(String(days))}` : ""}`,
  );
}

export async function fetchForecastPast(env: string, unitId: string, model: string, leadHours: number, days?: number): Promise<{ past: ForecastPast | null }> {
  return apiFetch(`/v1/ontology/${enc(env)}/forecasts/past?unit=${enc(unitId)}&model=${enc(model)}&lead=${enc(String(leadHours))}${days ? `&days=${enc(String(days))}` : ""}`);
}

/**
 * A scenario kept on the server: the actions a person chose in Scenario mode,
 * with the name each had that day. It carries no figure: opening it has it
 * counted again on the forecast of the moment.
 */
export interface KeptScenario {
  id: string;
  unit: { id: string; name: string };
  metric: { key: string; label: string };
  /** In the order the person added them. */
  actions: { key: string; name: string }[];
  keptBy: string | null;
  keptAt: string;
}

/** The scenarios kept for a unit on a measure, most recent first. */
export async function fetchKeptScenarios(env: string, unitId: string, metric: string): Promise<KeptScenario[]> {
  const out = await apiFetch<{ scenarios: KeptScenario[] }>(`/v1/ontology/${enc(env)}/forecasts/scenarios?unit=${enc(unitId)}&metric=${enc(metric)}`);
  return out.scenarios;
}

/** Keeps the actions of a scenario, by their key. The same actions kept again give back the scenario already kept. */
export async function keepScenario(env: string, body: { unit: string; metric: string; actions: readonly string[] }): Promise<KeptScenario> {
  return apiFetch(`/v1/ontology/${enc(env)}/forecasts/scenarios`, { method: "POST", body });
}

/** Removes a kept scenario. The decisions recorded by applying it stay. */
export async function removeKeptScenario(env: string, id: string): Promise<void> {
  await apiFetch(`/v1/ontology/${enc(env)}/forecasts/scenarios/${enc(id)}`, { method: "DELETE" });
}
