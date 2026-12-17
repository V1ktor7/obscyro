import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_ACTION_TYPES,
  EFFECTS,
  LEAD_HOURS_MAX,
  OutOfBounds,
  RUN_EFFECTS,
  actionFor,
  actionTypeDraft,
  actionTypesOf,
  delayText,
  firstRunDay,
  fitCapacity,
  fitMeasure,
  fitResponse,
  fitSize,
  fitTransfer,
  isConfigured,
  keyFrom,
  missingFor,
  readDraft,
  runs,
  saidOf,
  sizingOffer,
  type ActionType,
  type Sizing,
  type TwinOffer,
} from "./action-types.js";
import { ToolError } from "./analyst-tools.js";
import type { FunctionType } from "./function-types.js";

const row = (over: Record<string, unknown> = {}) => ({
  key: "overflow-beds",
  name: "Open overflow beds",
  description: "",
  effect: "capacity" as const,
  bounds: { activity: "lit", minUnits: 10, maxUnits: 60, sites: ["site:lake"], mode: null },
  lead_hours: 48,
  sized_by: null,
  approver: "Director of nursing",
  active: true,
  ...over,
});
const type = (over: Record<string, unknown> = {}): ActionType => actionTypesOf([row(over)]).find((t) => t.key === (over.key ?? "overflow-beds"))!;
const capacity = (over: Record<string, unknown> = {}) => type(over) as ActionType & { effect: "capacity" };

const PLACES = {
  facilities: [
    { id: "site:lake", name: "Lakeshore" },
    { id: "site:north", name: "Nord" },
  ],
  populations: [
    { id: "pop:west", name: "Ouest-de-l'Île" },
    { id: "pop:centre", name: "Centre" },
  ],
};
const refused = (re: RegExp) => (err: unknown) => err instanceof OutOfBounds && err instanceof ToolError && re.test(err.message);

// --- what every project starts with -----------------------------------------------

test("a project that declared nothing has four action types, one per kind of change, unbounded and on", () => {
  const types = actionTypesOf([]);
  assert.deepEqual(types, [...DEFAULT_ACTION_TYPES]);
  // One per thing a run applies. The three effects that are only listed have no built-in type: a project writes its own.
  assert.deepEqual(types.map((t) => t.effect), [...RUN_EFFECTS]);
  assert.deepEqual(EFFECTS.filter((e) => !runs(e)), ["release", "supply", "unmodelled"]);
  assert.ok(types.every((t) => t.active && t.builtIn && !t.declared && t.leadHours === null && t.sizedBy === null && t.approver === ""));
  for (const t of types) assert.ok(Object.values(t.bounds).every((v) => v === null), `${t.key} is bounded`);
  // Nothing was declared: the analyst is told nothing new.
  assert.equal(isConfigured(types), false);
});

test("a project's own types come after the built-in ones, by name, and a built-in it changed keeps its place", () => {
  const types = actionTypesOf([
    row({ key: "recall-staff", name: "Zone transfers", effect: "transfer", bounds: { maxPerDay: 5 } }),
    row(),
    row({ key: "capacity", name: "Beds, within reason", bounds: { maxUnits: 40 }, lead_hours: null, approver: "" }),
  ]);
  assert.deepEqual(types.map((t) => t.key), ["capacity", "measure", "transfer", "response", "overflow-beds", "recall-staff"]);
  assert.deepEqual(
    types.map((t) => [t.builtIn, t.declared]),
    [[true, true], [true, false], [true, false], [true, false], [false, true], [false, true]],
  );
  const changed = types[0]! as ActionType & { effect: "capacity" };
  assert.equal(changed.name, "Beds, within reason");
  // A bound left out is no bound, not a zero.
  assert.deepEqual(changed.bounds, { activity: null, minUnits: null, maxUnits: 40, sites: null, mode: null, measure: null });
  assert.equal(isConfigured(types), true);
});

test("a row that cannot be read any more keeps its type on the list, without the bound", () => {
  const t = capacity({ bounds: { minUnits: "ten", sites: "everywhere" } });
  assert.equal(t.name, "Open overflow beds");
  assert.deepEqual(t.bounds, { activity: null, minUnits: null, maxUnits: null, sites: null, mode: null, measure: null });
});

test("a built-in type keeps what it changes, whatever a row under its key says", () => {
  const types = actionTypesOf([row({ key: "capacity", effect: "transfer", bounds: {} })]);
  assert.deepEqual(types[0], DEFAULT_ACTION_TYPES[0]);
});

// --- what a person may write ------------------------------------------------------

const draft = (over: Record<string, unknown> = {}) => actionTypeDraft.parse({ name: "Open overflow beds", effect: "capacity", bounds: { minUnits: 10, maxUnits: 60 }, ...over });

test("a draft is read with its bounds, and what it leaves out is no bound", () => {
  const read = readDraft(draft({ leadHours: 48, approver: " Director of nursing " }));
  assert.deepEqual(read, {
    name: "Open overflow beds",
    description: "",
    effect: "capacity",
    bounds: { activity: null, minUnits: 10, maxUnits: 60, sites: null, mode: null, measure: null },
    leadHours: 48,
    sizedBy: null,
    approver: "Director of nursing",
    uses: [],
    stated: null,
    active: true,
  });
});

test("a type says the staff it keeps busy, and where its figures come from; nothing is said in its place", () => {
  const formula = (key: string, kind: "staff" | "stock") => ({ key, label: key.toUpperCase(), block: "formula", active: true, inputs: [], config: { held: { kind } } }) as unknown as FunctionType;
  const functions = [formula("nurses", "staff"), formula("gowns", "stock")];
  const read = readDraft(draft({ uses: [{ supply: "nurses", amount: 2 }], stated: "establishment" }), functions);
  assert.deepEqual([read.uses, read.stated], [[{ supply: "nurses", amount: 2 }], "establishment"]);
  assert.throws(() => readDraft(draft({ uses: [{ supply: "gowns", amount: 2 }] }), functions), /not held against the staff a hospital plans/);
  assert.throws(() => readDraft(draft({ uses: [{ supply: "nurses", amount: 2 }, { supply: "nurses", amount: 1 }] }), functions), /named twice/);
  assert.throws(() => draft({ uses: [{ supply: "nurses", amount: 0 }] }));
  assert.throws(() => draft({ stated: "guessed" }));
});

test("bounds out of order, or beyond what a run can do, are refused with what to correct", () => {
  assert.throws(() => readDraft(draft({ bounds: { minUnits: 60, maxUnits: 10 } })), /The fewest units \(60\) is above the most \(10\)/);
  assert.throws(
    () => readDraft(draft({ effect: "measure", bounds: { layers: [{ layer: "ecole", minFactor: 0.8, maxFactor: 0.2 }] } })),
    /On the layer "ecole", the lowest factor \(0\.8\) is above the highest \(0\.2\)/,
  );
  // A route carries twenty patients a day in a run: a bound above it would promise what no test can give.
  assert.throws(() => readDraft(draft({ effect: "transfer", bounds: { maxPerDay: 500 } })), /The bounds cannot be read: maxPerDay/);
  assert.throws(() => readDraft(draft({ bounds: { sites: "Lakeshore" } })), /The bounds cannot be read: sites/);
  assert.throws(() => actionTypeDraft.parse({ name: "", effect: "capacity" }));
  assert.throws(() => actionTypeDraft.parse({ name: "Recall staff", effect: "staff" }));
});

test("a key is made from the name, and never taken twice", () => {
  assert.equal(keyFrom("Ouvrir des lits de débordement", new Set()), "ouvrir-des-lits-de-debordement");
  assert.equal(keyFrom("Open overflow beds", new Set(["open-overflow-beds", "open-overflow-beds-2"])), "open-overflow-beds-3");
  assert.equal(keyFrom("???", new Set()), "action");
  assert.equal(keyFrom("Capacity", new Set(DEFAULT_ACTION_TYPES.map((t) => t.key))), "capacity-2");
});

// --- the action type a change falls under -------------------------------------------

test("a change that names no action type falls under the one type of its kind", () => {
  assert.equal(actionFor(actionTypesOf([]), "capacity", undefined).key, "capacity");
  assert.equal(actionFor(actionTypesOf([]), "transfer", undefined).key, "transfer");
});

test("with several action types of one kind, a change has to say which", () => {
  const types = actionTypesOf([row()]);
  assert.throws(() => actionFor(types, "capacity", undefined), refused(/several action types for capacity: capacity \(Add or close capacity\); overflow-beds \(Open overflow beds\)\. Say which one/));
  assert.equal(actionFor(types, "capacity", "overflow-beds").name, "Open overflow beds");
  assert.equal(actionFor(types, "capacity", " Overflow-Beds ").key, "overflow-beds");
});

test("a kind of change no active action type covers is not to be proposed, and the refusal says where it goes", () => {
  const types = actionTypesOf([row({ key: "measure", name: "Measures", effect: "measure", bounds: {}, active: false })]);
  assert.throws(() => actionFor(types, "measure", undefined), refused(/No action type of this project lets an option contain a measure\..*say in limits that no action type covers it/));
  assert.throws(() => actionFor(types, "measure", "measure"), refused(/"Measures" is switched off in this project/));
});

test("an action type that is unknown, or changes something else, is refused with the ones that fit", () => {
  const types = actionTypesOf([row()]);
  assert.throws(() => actionFor(types, "capacity", "recall-staff"), refused(/no action type called "recall-staff"\. For capacity, it has: capacity \(Add or close capacity\); overflow-beds/));
  assert.throws(() => actionFor(types, "transfer", "overflow-beds"), refused(/"Open overflow beds" changes capacity, and this change is a transfer of patients\. For a transfer of patients, use: transfer/));
});

// --- one change against its bounds ---------------------------------------------------

const beds = (over: Record<string, unknown> = {}) => ({ facility: "site:lake", activity: "lit", amount: 20, start: 5, mode: undefined as string | undefined, ...over });

test("capacity inside its bounds passes, and outside is refused with the bound", () => {
  const t = capacity();
  assert.equal(fitCapacity(t, beds(), PLACES), undefined);
  assert.throws(() => fitCapacity(t, beds({ amount: 80 }), PLACES), refused(/"Open overflow beds" allows from 10 to 60 units: 80 is outside that\./));
  assert.throws(() => fitCapacity(t, beds({ amount: 6 }), PLACES), refused(/allows from 10 to 60 units: 6 is outside that/));
  assert.throws(() => fitCapacity(t, beds({ activity: "civiere" }), PLACES), refused(/changes lit and nothing else: this change is on civiere/));
  assert.throws(() => fitCapacity(t, beds({ facility: "site:north" }), PLACES), refused(/is not allowed at Nord\. It is allowed at: Lakeshore\./));
  assert.throws(() => fitCapacity(t, beds({ start: 1 }), PLACES), refused(/takes 2 days before it can apply\. The decision is taken on day 0 of the run, so it cannot start on day 1: ask for day 2 or later/));
});

test("a bound on one side only is said as such", () => {
  assert.throws(() => fitCapacity(capacity({ bounds: { maxUnits: 40 } }), beds({ amount: 41 }), PLACES), refused(/allows 40 units or fewer: 41 is outside that/));
  assert.throws(() => fitCapacity(capacity({ bounds: { minUnits: -20, maxUnits: -1 } }), beds({ amount: 5 }), PLACES), refused(/allows from -20 to -1 units: 5 is outside that/));
  assert.throws(() => fitCapacity(capacity({ bounds: { minUnits: 10 } }), beds({ amount: 5 }), PLACES), refused(/allows 10 units or more/));
});

test("an action type that opens units in one mode gives that mode, and refuses another", () => {
  const t = capacity({ bounds: { mode: "rush" } });
  assert.equal(fitCapacity(t, beds(), PLACES), "rush");
  assert.equal(fitCapacity(t, beds({ mode: "Rush" }), PLACES), "rush");
  assert.throws(() => fitCapacity(t, beds({ mode: "standard" }), PLACES), refused(/opens units in mode "rush" only/));
  // Closing units has no mode.
  assert.equal(fitCapacity(t, beds({ amount: -3 }), PLACES), undefined);
  // Without a mode of its own, the change keeps the one it asked for.
  assert.equal(fitCapacity(capacity({ bounds: {} }), beds({ mode: "standard" }), PLACES), "standard");
});

test("a measure stays on its layers, inside its factors, its days and its catchments", () => {
  const t = type({ key: "close-schools", name: "Close schools", effect: "measure", bounds: { layers: [{ layer: "ecole", minFactor: 0, maxFactor: 0.5 }], maxDays: 14, catchments: ["pop:west"] }, lead_hours: null }) as ActionType & { effect: "measure" };
  const measure = (over: Record<string, unknown> = {}) => ({ layers: [{ layer: "ecole", factor: 0.2 }], populations: ["pop:west"] as string[] | null, start: 0, days: 10, ...over });
  assert.doesNotThrow(() => fitMeasure(t, measure(), PLACES));
  assert.throws(() => fitMeasure(t, measure({ layers: [{ layer: "menage", factor: 0.2 }] }), PLACES), refused(/does not act on the layer "menage"\. It acts on: ecole\./));
  assert.throws(() => fitMeasure(t, measure({ layers: [{ layer: "ecole", factor: 0.9 }] }), PLACES), refused(/allows a factor from 0 to 0\.5 on "ecole": 0\.9 is outside that/));
  assert.throws(() => fitMeasure(t, measure({ days: 30 }), PLACES), refused(/lasts 14 days at most: 30 is more than that/));
  assert.throws(() => fitMeasure(t, measure({ populations: null }), PLACES), refused(/does not cover every catchment\. Name the catchments, among: Ouest-de-l'Île\./));
  assert.throws(() => fitMeasure(t, measure({ populations: ["pop:west", "pop:centre"] }), PLACES), refused(/is not allowed in Centre\. It is allowed in: Ouest-de-l'Île\./));
});

test("a transfer stays under its patients a day and between its sites", () => {
  const t = type({ key: "divert", name: "Divert to Nord", effect: "transfer", bounds: { maxPerDay: 5, from: ["site:lake"], to: ["site:north"] }, lead_hours: 24 }) as ActionType & { effect: "transfer" };
  const sent = (over: Record<string, unknown> = {}) => ({ source: "site:lake", target: "site:north", perDay: 5, start: 1, ...over });
  assert.doesNotThrow(() => fitTransfer(t, sent(), PLACES));
  assert.throws(() => fitTransfer(t, sent({ perDay: 6 }), PLACES), refused(/sends 5 patients a day at most: 6 is more than that/));
  assert.throws(() => fitTransfer(t, sent({ source: "site:north" }), PLACES), refused(/does not send patients from Nord\. It sends them from: Lakeshore\./));
  assert.throws(() => fitTransfer(t, sent({ target: "site:lake" }), PLACES), refused(/does not send patients to Lakeshore\. It sends them to: Nord\./));
  assert.throws(() => fitTransfer(t, sent({ start: 0 }), PLACES), refused(/takes 1 day before it can apply/));
});

test("a recorded response has to be one the action type includes", () => {
  const known = [
    { id: "load-balance", name: "Transfer when full" },
    { id: "r-1", name: "Winter plan" },
  ];
  const t = type({ key: "plans", name: "Approved plans", effect: "response", bounds: { responses: ["r-1"] }, lead_hours: null }) as ActionType & { effect: "response" };
  assert.doesNotThrow(() => fitResponse(t, { ref: "r-1", name: "Winter plan", start: 0 }, known));
  assert.throws(() => fitResponse(t, { ref: "load-balance", name: "Transfer when full", start: 0 }, known), refused(/does not include the response “Transfer when full”\. It includes: Winter plan\./));
});

test("an option names its action type only when the project declared it", () => {
  assert.equal(saidOf(DEFAULT_ACTION_TYPES[0]!), null);
  assert.deepEqual(saidOf(type()), { key: "overflow-beds", name: "Open overflow beds", approver: "Director of nursing" });
});

// --- can it be tested on this twin? ---------------------------------------------------

const OFFER: TwinOffer = {
  activities: ["civiere", "lit"],
  layers: ["ecole", "menage"],
  sites: [
    { id: "site:lake", name: "Lakeshore", activities: ["lit"] },
    { id: "site:clinic", name: "Clinique Pointe", activities: ["civiere"] },
  ],
  catchments: [{ id: "pop:west", name: "Ouest-de-l'Île" }],
  routes: [{ source: "site:lake", target: "site:north" }],
  responses: [{ id: "load-balance", name: "Transfer when full" }],
  modes: { lit: [{ mode: "standard", leadDays: 14 }, { mode: "rush", leadDays: 3 }] },
  functions: [],
  measures: [],
};

test("an action type that points at what the twin declares can be tested", () => {
  for (const t of DEFAULT_ACTION_TYPES) assert.equal(missingFor(t, OFFER), null, t.key);
  assert.equal(missingFor(capacity({ bounds: { activity: "lit", sites: ["site:lake"], mode: "rush" } }), OFFER), null);
});

test("an action type that points at something the twin does not hold says what is missing", () => {
  assert.match(missingFor(capacity({ bounds: { activity: "soins_intensifs" } }), OFFER)!, /No site provides "soins_intensifs"\. The activities of the twin are: civiere, lit\./);
  assert.match(missingFor(capacity({ bounds: { sites: ["site:gone"] } }), OFFER)!, /None of its sites is on the map/);
  assert.match(missingFor(capacity({ bounds: { activity: "lit", sites: ["site:clinic"] } }), OFFER)!, /None of its sites provides "lit"/);
  assert.match(missingFor(capacity({ bounds: { activity: "lit", mode: "overnight" } }), OFFER)!, /price list holds no mode "overnight" for lit/);
  assert.match(missingFor(capacity(), { ...OFFER, activities: [] })!, /No site of the twin provides an activity/);

  const measure = (bounds: Record<string, unknown>) => type({ key: "m", effect: "measure", bounds });
  assert.match(missingFor(measure({}), { ...OFFER, layers: [] })!, /declares no contact layer/);
  assert.match(missingFor(measure({ layers: [{ layer: "travail", minFactor: 0, maxFactor: 1 }] }), OFFER)!, /no contact layer called "travail"\. It declares: ecole, menage\./);
  assert.match(missingFor(measure({ catchments: ["pop:gone"] }), OFFER)!, /None of its catchments is in the twin/);

  const transfer = (bounds: Record<string, unknown>) => type({ key: "t", effect: "transfer", bounds });
  assert.match(missingFor(transfer({}), { ...OFFER, routes: [] })!, /holds no transfer route between two sites/);
  assert.match(missingFor(transfer({ from: ["site:north"] }), OFFER)!, /no transfer route from one of its sites to one of its destinations/);

  assert.match(missingFor(type({ key: "r", effect: "response", bounds: { responses: ["r-gone"] } }), OFFER)!, /None of the recorded responses it names is in the library/);
});

// --- the delay, in hours ------------------------------------------------------------------

test("a delay is declared in hours, and a run counts it in whole days, rounded up", () => {
  assert.deepEqual([null, 0, 3, 24, 25, 48].map(firstRunDay), [null, 0, 1, 1, 2, 2]);
  assert.deepEqual([0, 1, 3, 24, 36, 48].map(delayText), ["0 hours", "1 hour", "3 hours", "1 day", "36 hours", "2 days"]);
});

test("a type that takes three hours cannot start on the day of the decision, and the refusal says a run counts in days", () => {
  const t = capacity({ lead_hours: 3 });
  assert.throws(
    () => fitCapacity(t, beds({ start: 0 }), PLACES),
    refused(/takes 3 hours before it can apply\. A run counts in whole days\. The decision is taken on day 0 of the run, so it cannot start on day 0: ask for day 1 or later/),
  );
  assert.equal(fitCapacity(t, beds({ start: 1 }), PLACES), undefined);
  // Ready at once is a delay of its own: zero hours, day 0.
  assert.equal(fitCapacity(capacity({ lead_hours: 0 }), beds({ start: 0 }), PLACES), undefined);
});

test("a delay is a whole number of hours, a year at most, and the former field in days is refused rather than dropped", () => {
  assert.equal(draft({ leadHours: 0 }).leadHours, 0);
  assert.equal(draft().leadHours, null);
  assert.throws(() => draft({ leadHours: -1 }));
  assert.throws(() => draft({ leadHours: 1.5 }));
  assert.throws(() => draft({ leadHours: LEAD_HOURS_MAX + 1 }));
  // A page loaded before the change still sends days: its draft would erase the delay without a word.
  assert.throws(() => draft({ leadDays: 2 }), /Unrecognized key/);
});

// --- what is listed and never run -----------------------------------------------------------

test("a release and something the twin does not hold are written with their own bounds", () => {
  const release = readDraft(draft({ name: "Bring discharges forward", effect: "release", bounds: { activity: "lit", maxPatients: 12 }, leadHours: 2 }));
  assert.deepEqual(release.bounds, { activity: "lit", maxPatients: 12, sites: null, measure: null });
  // The measure of a site its size is counted in: what lets it be counted on a forecast.
  const counted = readDraft(draft({ name: "Bring discharges forward", effect: "release", bounds: { maxPatients: 12, measure: " occupied_stretchers " }, leadHours: 2 }));
  assert.equal((counted.bounds as { measure: string | null }).measure, "occupied_stretchers");
  assert.throws(() => readDraft(draft({ effect: "release", bounds: { measure: "" } })), /The bounds cannot be read: measure/);
  assert.equal(release.leadHours, 2);
  const staff = readDraft(draft({ name: "Recall staff", effect: "unmodelled", bounds: { lacks: " It holds no roster by shift. " }, leadHours: 6, approver: "Staffing office" }));
  assert.deepEqual(staff.bounds, { lacks: "It holds no roster by shift." });
  assert.deepEqual(readDraft(draft({ name: "Recall staff", effect: "unmodelled", bounds: {} })).bounds, { lacks: "" });
  assert.throws(() => readDraft(draft({ effect: "release", bounds: { maxPatients: 0 } })), /The bounds cannot be read: maxPatients/);
});

test("no option can contain a type a run cannot apply, and the refusal says what to do with it", () => {
  const types = actionTypesOf([
    row({ key: "early-discharge", name: "Bring discharges forward", effect: "release", bounds: {} }),
    row({ key: "recall-staff", name: "Recall staff", effect: "unmodelled", bounds: {} }),
  ]);
  // They come after the built-in ones, like any type of the project, and a change of a kind a run applies never falls under one.
  assert.deepEqual(types.map((t) => t.key), ["capacity", "measure", "transfer", "response", "early-discharge", "recall-staff"]);
  assert.equal(actionFor(types, "capacity", undefined).key, "capacity");
  assert.throws(
    () => actionFor(types, "capacity", "early-discharge"),
    refused(/"Bring discharges forward" cannot be part of an option\. A run cannot release patients: the engine frees a place only when a stay ends\. Name it in limits as something the establishment can do, with its delay, and give no figure of its effect\./),
  );
  assert.throws(() => actionFor(types, "transfer", "recall-staff"), refused(/"Recall staff" cannot be part of an option\. The twin does not hold what it acts on/));
});

test("a listed type is missing nothing unless it points at what the twin does not hold", () => {
  assert.equal(missingFor(type({ key: "staff", effect: "unmodelled", bounds: { lacks: "No roster by shift." } }), { ...OFFER, activities: [], sites: [] }), null);
  const release = (bounds: Record<string, unknown>) => type({ key: "rel", effect: "release", bounds });
  assert.equal(missingFor(release({ activity: "lit", sites: ["site:lake"] }), OFFER), null);
  assert.match(missingFor(release({ activity: "soins_intensifs" }), OFFER)!, /No site provides "soins_intensifs"/);
  assert.match(missingFor(release({ activity: "lit", sites: ["site:clinic"] }), OFFER)!, /None of its sites provides "lit"/);
  assert.match(missingFor(release({ sites: ["site:gone"] }), OFFER)!, /None of its sites is on the map/);
});

// --- the function that gives a size ------------------------------------------------------------

const fn = (over: Record<string, unknown>): FunctionType =>
  ({ key: "beds_to_open", label: "Beds that can be opened", description: "Closed beds that staff on duty can open.", inputs: [], active: true, ...over }) as unknown as FunctionType;
const FORMULA = fn({ block: "formula", config: { values: [{ name: "closed", type: "Bed", where: [], agg: "count", property: null }], expression: "closed", as: "beds" } });
const BY_SITE = fn({ key: "free_beds_by_site", label: "Free beds by site", block: "aggregate", config: { type: "Bed", where: [], agg: "count", property: null, groupBy: { of: "site" }, as: "free_beds" } });
const ONE_VALUE = fn({ key: "free_beds", label: "Free beds", block: "aggregate", config: { type: "Bed", where: [], agg: "count", property: null, groupBy: null, as: "free_beds" } });
const BY_UNIT = fn({ key: "free_beds_by_unit", label: "Free beds by unit", block: "aggregate", config: { type: "Bed", where: [], agg: "count", property: null, groupBy: { of: "unit" }, as: "free_beds" } });
const LISTING = fn({ key: "closed_beds", label: "Closed beds", block: "objects", config: { type: "Bed", where: [], fields: [{ property: "name", as: "name" }], limit: 20 } });
const FUNCTIONS = [FORMULA, BY_SITE, ONE_VALUE, BY_UNIT, LISTING];

test("a function gives a size when it returns one value, or one value per site", () => {
  assert.deepEqual(
    sizingOffer([...FUNCTIONS, { ...FORMULA, key: "off", active: false }]).map((f) => [f.key, f.givesSize, f.active]),
    [["beds_to_open", true, true], ["free_beds_by_site", true, true], ["free_beds", true, true], ["free_beds_by_unit", false, true], ["closed_beds", false, true], ["off", true, false]],
  );
});

test("a type is sized by a function of the project that returns a size, and only where a size means something", () => {
  assert.equal(readDraft(draft({ sizedBy: "beds_to_open" }), FUNCTIONS).sizedBy, "beds_to_open");
  assert.equal(readDraft(draft({ effect: "transfer", bounds: {}, sizedBy: "free_beds_by_site" }), FUNCTIONS).sizedBy, "free_beds_by_site");
  assert.equal(readDraft(draft({ effect: "release", bounds: {}, sizedBy: "free_beds" }), FUNCTIONS).sizedBy, "free_beds");
  assert.throws(() => readDraft(draft({ sizedBy: "beds_gone" }), FUNCTIONS), /This project has no function called "beds_gone"\. Pick one of its functions, or none\./);
  assert.throws(() => readDraft(draft({ sizedBy: "free_beds_by_unit" }), FUNCTIONS), /“Free beds by unit” does not return a size: an action is sized by a formula, or by an aggregate that returns one value or one value per site\./);
  assert.throws(() => readDraft(draft({ sizedBy: "closed_beds" }), FUNCTIONS), /“Closed beds” does not return a size/);
  // A measure, a recorded response and what the twin does not hold have no size a function could give.
  for (const effect of ["measure", "response", "unmodelled"]) {
    assert.throws(() => readDraft(draft({ effect, bounds: {}, sizedBy: "beds_to_open" }), FUNCTIONS), /Only capacity, a transfer, a release or an addition of staff or supplies has a size a function can give/, effect);
  }
  assert.throws(() => draft({ sizedBy: "Beds To Open" }));
});

test("a type whose function is gone, switched off or no longer a size says so where it is written", () => {
  const offer = (functions: FunctionType[]) => ({ ...OFFER, functions: sizingOffer(functions) });
  const t = capacity({ sized_by: "beds_to_open" });
  assert.equal(missingFor(t, offer(FUNCTIONS)), null);
  assert.match(missingFor(t, offer([]))!, /The function it is sized by \("beds_to_open"\) is not in this project any more, so its size cannot be read\./);
  assert.match(missingFor(t, offer([{ ...FORMULA, active: false }]))!, /The function it is sized by, “Beds that can be opened”, is switched off/);
  assert.match(missingFor(t, offer([{ ...LISTING, key: "beds_to_open" }]))!, /“Closed beds”, no longer returns one value or one value per site/);
  // What the twin lacks is said first: it is what has to be put right first.
  assert.match(missingFor(capacity({ sized_by: "beds_to_open", bounds: { activity: "soins_intensifs" } }), offer([]))!, /No site provides "soins_intensifs"/);
});

const sizing = (returned: Record<string, unknown[]>, functions: readonly FunctionType[] = FUNCTIONS): Sizing => ({ functions, returned: (tool) => returned[tool] ?? [] });
const sized = (key: string, over: Record<string, unknown> = {}) => capacity({ sized_by: key, bounds: { activity: "lit" }, lead_hours: null, ...over });

test("a type with no function is not sized by anything: its bounds are its size", () => {
  assert.doesNotThrow(() => fitSize(capacity(), 400, "units", null, undefined));
  assert.equal(fitCapacity(capacity({ bounds: {} }), beds({ amount: 400 }), PLACES, sizing({})), undefined);
});

test("a type sized by a function is refused until that function was called in the exchange", () => {
  assert.throws(
    () => fitCapacity(sized("beds_to_open"), beds(), PLACES, sizing({})),
    refused(/"Open overflow beds" is sized by beds_to_open \(“Beds that can be opened”\)\. Call it first, then ask for a size it returned: a size it did not return is refused\./),
  );
  // Without the exchange's reads the function cannot be found: refused, never let through.
  assert.throws(() => fitCapacity(sized("beds_to_open"), beds(), PLACES), refused(/is sized by a function of this project \("beds_to_open"\) that is no longer there/));
});

test("a change cannot ask for more than its function returned, and the latest call stands", () => {
  const read = sizing({ beds_to_open: [{ beds: 30 }, { beds: 12, computed_from: {}, formula: "closed" }] });
  assert.equal(fitCapacity(sized("beds_to_open"), beds({ amount: 12 }), PLACES, read), undefined);
  assert.throws(
    () => fitCapacity(sized("beds_to_open"), beds({ amount: 13 }), PLACES, read),
    refused(/is sized by beds_to_open \(“Beds that can be opened”\), which returned 12: 13 units is more than that\. Ask for 12 or fewer\./),
  );
  // Closing units is sized the same way: by how many, not by the sign.
  assert.throws(() => fitCapacity(sized("beds_to_open"), beds({ amount: -13 }), PLACES, read), refused(/13 units is more than that/));
  // What is left of a unit does not open a place.
  assert.throws(() => fitCapacity(sized("beds_to_open"), beds({ amount: 8 }), PLACES, sizing({ beds_to_open: [{ beds: 7.6 }] })), refused(/which returned 7\.6: 8 units is more than that\. Ask for 7 or fewer\./));
  // Nothing to open, or less than nothing: the type is not to be proposed.
  for (const beds_ of [0, -4]) {
    assert.throws(
      () => fitCapacity(sized("beds_to_open"), beds({ amount: 1 }), PLACES, sizing({ beds_to_open: [{ beds: beds_ }] })),
      refused(/There is nothing to size it on: do not propose it\./),
    );
  }
  // The bounds still hold beside the function: the smaller of the two wins.
  assert.throws(() => fitCapacity(sized("beds_to_open", { bounds: { activity: "lit", maxUnits: 10 } }), beds({ amount: 12 }), PLACES, read), refused(/allows 10 units or fewer/));
});

test("a function that returns one value per site sizes a change at its own site", () => {
  const read = sizing({ free_beds_by_site: [{ by: "site", groups: [{ site: "Lakeshore", free_beds: 8 }, { site: "Est", free_beds: 2 }], groups_returned: 2 }] });
  const t = sized("free_beds_by_site");
  assert.equal(fitCapacity(t, beds({ amount: 8 }), PLACES, read), undefined);
  assert.throws(() => fitCapacity(t, beds({ amount: 9 }), PLACES, read), refused(/which returned 8 for Lakeshore: 9 units is more than that\. Ask for 8 or fewer\./));
  assert.throws(
    () => fitCapacity(t, beds({ facility: "site:north", amount: 1 }), PLACES, read),
    refused(/is sized by free_beds_by_site \(“Free beds by site”\), and its last result holds no size for Nord\. It cannot be sized there: do not propose it at that site\./),
  );
  // Two sites under one name: the smaller size stands, so neither is promised what only the other has.
  const twins = sizing({ free_beds_by_site: [{ by: "site", groups: [{ site: "Lakeshore", free_beds: 8 }, { site: "lakeshore ", free_beds: 3 }] }] });
  assert.throws(() => fitCapacity(t, beds({ amount: 4 }), PLACES, twins), refused(/which returned 3 for Lakeshore/));
});

test("a transfer is sized where the patients arrive", () => {
  const t = type({ key: "divert", name: "Divert to Nord", effect: "transfer", bounds: {}, lead_hours: null, sized_by: "free_beds_by_site" }) as ActionType & { effect: "transfer" };
  const read = sizing({ free_beds_by_site: [{ by: "site", groups: [{ site: "Lakeshore", free_beds: 0 }, { site: "Nord", free_beds: 3 }] }] });
  const sent = (perDay: number) => ({ source: "site:lake", target: "site:north", perDay, start: 0 });
  assert.doesNotThrow(() => fitTransfer(t, sent(3), PLACES, read));
  assert.throws(() => fitTransfer(t, sent(5), PLACES, read), refused(/which returned 3 for Nord: 5 patients a day is more than that\. Ask for 3 or fewer\./));
});

test("a size cannot be read from a function that is gone, switched off, or that no longer returns one", () => {
  const read = { beds_to_open: [{ beds: 12 }] };
  assert.throws(() => fitCapacity(sized("beds_to_open"), beds(), PLACES, sizing(read, [])), refused(/that is no longer there, so its size cannot be read\. Do not propose it: say so in limits\./));
  assert.throws(() => fitCapacity(sized("beds_to_open"), beds(), PLACES, sizing(read, [{ ...FORMULA, active: false }])), refused(/that is switched off/));
  assert.throws(() => fitCapacity(sized("beds_to_open"), beds(), PLACES, sizing(read, [{ ...LISTING, key: "beds_to_open" }])), refused(/that no longer returns a size/));
  // A result that carries no number is no size: a refusal of the tool, a value under another name.
  assert.throws(() => fitCapacity(sized("beds_to_open"), beds(), PLACES, sizing({ beds_to_open: [{ error: "no value here" }] })), refused(/its last result holds no size\. It cannot be sized: do not propose it\./));
});
