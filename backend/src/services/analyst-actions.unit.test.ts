import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { DEFAULT_ACTION_TYPES, OutOfBounds, actionTypesOf, type ActionType } from "./action-types.js";
import { describeAction, listActions, twinOffer } from "./analyst-actions.js";
import { ACTIONS_PROMPT, OPTIONS_PROMPT, OPTION_TOOLS, benchFor, optionsClosing, testOption, type TestedOption } from "./analyst-options.js";
import type { StoredResponse } from "./analyst-responses.js";
import type { FunctionType } from "./function-types.js";
import { Recorded, type AnalystContext } from "./analyst-tools.js";
import { Ledger } from "./analyst-verify.js";
import type { ScenarioOverride } from "./scenario-overrides.js";
import type { ScenarioEngine } from "./scenario-run.js";
import type { SimExport } from "./twin-export.js";

/**
 * What the analyst may propose is what the project declared.
 *
 * The twin is the one the option tests use: four sites (Lakeshore, Nord, Est,
 * Clinique Pointe), two activities, two contact layers, four transfer routes.
 * The engine answers nothing: what is under test happens before a run, where a
 * change is set against its action type, and after it, where the option says
 * which type it fell under.
 */
const fixture = JSON.parse(readFileSync(new URL("./scenario-run-parity.fixture.json", import.meta.url), "utf8")) as {
  twin: SimExport;
  scenario: { id: string; name: string };
  horizon: number;
  activity: string;
  asItIs: { overrides: ScenarioOverride[] };
  /** The same scenario with a choice in it: six beds at Lakeshore from day 5. */
  withOption: { added: ScenarioOverride[] };
};

const blank: ScenarioEngine = {
  spread: async () => ({ event: { effects: [] } }),
  compare: async () => ({ datasets: [] }),
};

const WINTER: StoredResponse = { id: "11111111-1111-4111-8111-111111111111", name: "Winter plan", description: "", rules: [{ id: "r1", when: {}, action: { kind: "transfer", source: "site:lake", target: "site:north", amount: 2 } }] as never };

function context(types: ActionType[] | null, stored: StoredResponse[] = [], overrides: ScenarioOverride[] = fixture.asItIs.overrides): AnalystContext {
  const scenario = { id: fixture.scenario.id, name: fixture.scenario.name, description: null, overrides };
  const ctx: AnalystContext = {
    environment: "parity",
    scenario,
    run: null,
    known: new Ledger(),
    world: async () => fixture.twin,
    datasets: async () => [],
    rows: async () => [],
    events: async () => [],
    live: () => Promise.reject(new Error("an objective does not read the live twin in these tests")),
    responses: async () => stored,
    ...(types ? { actions: async () => types } : {}),
  };
  ctx.bench = benchFor({ engine: blank, scenario, horizon: fixture.horizon, activity: fixture.activity, world: ctx.world });
  return ctx;
}

const declared = (...rows: Record<string, unknown>[]) =>
  actionTypesOf(rows.map((r) => ({ key: "k", name: "n", description: "", effect: "capacity" as const, bounds: {}, lead_hours: null, sized_by: null, approver: "", active: true, ...r })));

const OVERFLOW = {
  key: "overflow-beds",
  name: "Open overflow beds",
  effect: "capacity",
  bounds: { activity: "lit", minUnits: 3, maxUnits: 10, sites: ["site:lake"] },
  lead_hours: 48,
  approver: "Director of nursing",
};
const CAPACITY_OFF = { key: "capacity", name: "Add or close capacity", effect: "capacity", active: false };

/** Two functions the project declared: one value for the network, and one value per site. */
const BEDS_TO_OPEN = {
  key: "beds_to_open",
  label: "Beds that can be opened",
  description: "Closed beds that staff on duty can open.",
  inputs: [],
  active: true,
  block: "formula",
  config: { values: [{ name: "closed", type: "Bed", where: [], agg: "count", property: null }], expression: "closed", as: "beds" },
} as unknown as FunctionType;
const FREE_BY_SITE = {
  key: "free_beds_by_site",
  label: "Free beds by site",
  description: "Beds nobody occupies, at each site.",
  inputs: [],
  active: true,
  block: "aggregate",
  config: { type: "Bed", where: [], agg: "count", property: null, groupBy: { of: "site" }, as: "free_beds" },
} as unknown as FunctionType;

/** The exchange as a test of an option reads it: the project's functions, and what each returned so far. */
function reading(ctx: AnalystContext, returned: Record<string, unknown[]>, functions: FunctionType[] = [BEDS_TO_OPEN, FREE_BY_SITE]): AnalystContext {
  ctx.functions = async () => functions;
  ctx.returned = (tool) => returned[tool] ?? [];
  return ctx;
}

const test_ = (ctx: AnalystContext, input: unknown) => testOption.run(ctx, testOption.parse.parse(input));
const beds = (over: Record<string, unknown> = {}) => ({ label: "Open beds at Lakeshore", changes: [{ kind: "capacity", site: "Lakeshore", units: 6, from_day: 5, ...over }] });
const refused = (re: RegExp) => (err: unknown) => err instanceof OutOfBounds && re.test(err.message);

// --- what the twin offers ------------------------------------------------------------

test("what an action type can point at is read from the twin", () => {
  const offer = twinOffer(fixture.twin, [WINTER]);
  assert.deepEqual(offer.activities, ["civiere", "lit"]);
  assert.deepEqual(offer.layers, ["ecole", "menage"]);
  assert.deepEqual(offer.sites.map((s) => [s.name, s.activities]), [["Clinique Pointe", ["civiere"]], ["Est", ["lit", "civiere"]], ["Lakeshore", ["lit"]], ["Nord", ["lit"]]]);
  assert.equal(offer.routes.length, 4);
  // A library response is kept by its own id, the engine's by the engine's name: what a stamp keeps.
  assert.deepEqual(offer.responses.map((r) => [r.id, r.name]), [[WINTER.id, "Winter plan"], ["load-balance", "Transfer when full"], ["surge-and-balance", "Surge what is short, then transfer"]]);
  assert.deepEqual(offer.modes, {});
  // No function type was declared: nothing an action type could be sized by.
  assert.deepEqual(offer.functions, []);
});

test("what an action type can be sized by is the project's functions, each with whether it returns a size", () => {
  const offer = twinOffer(fixture.twin, [], [BEDS_TO_OPEN, FREE_BY_SITE, { ...BEDS_TO_OPEN, key: "closed_beds", label: "Closed beds", block: "objects" } as unknown as FunctionType]);
  assert.deepEqual(offer.functions, [
    { key: "beds_to_open", label: "Beds that can be opened", active: true, givesSize: true, held: null },
    { key: "free_beds_by_site", label: "Free beds by site", active: true, givesSize: true, held: null },
    { key: "closed_beds", label: "Closed beds", active: true, givesSize: false, held: null },
  ]);
});

test("a size can be counted in a measure that is a count or a total, and in no other", () => {
  const offer = twinOffer(fixture.twin, [], [], [
    { key: "stretchers", label: "Functional stretchers", numerator: { agg: "sum" } },
    { key: "rooms", label: "Rooms", numerator: { agg: "count" } },
    { key: "occupancy", label: "Stretcher occupancy", numerator: { agg: "sum" }, denominator: { agg: "sum" } },
    // Already an average when it arrives, a highest, a mean: units do not add up in any of them.
    { key: "stay", label: "Average stay", numerator: { agg: "only" } },
    { key: "air", label: "Air quality index", numerator: { agg: "max" } },
    { key: "mean", label: "Mean waiting", numerator: { agg: "mean" } },
  ]);
  assert.deepEqual(
    offer.measures.map((m) => [m.key, m.counts]),
    [["stretchers", true], ["rooms", true], ["occupancy", false], ["stay", false], ["air", false], ["mean", false]],
  );
  // With no measure handed over, none is offered.
  assert.deepEqual(twinOffer(fixture.twin, []).measures, []);
});

// --- list_actions ---------------------------------------------------------------------

test("list_actions gives each active action type with its bounds, its delay and who approves", async () => {
  const out = (await listActions.run(context(declared(OVERFLOW, { key: "measure", name: "Measures", effect: "measure", active: false })), {})) as Record<string, any>;
  assert.deepEqual(out.action_types.map((a: any) => a.ref), ["capacity", "transfer", "response", "overflow-beds"]);
  assert.deepEqual(out.switched_off_in_this_project, ["Measures"]);
  assert.deepEqual(out.action_types[3], {
    ref: "overflow-beds",
    name: "Open overflow beds",
    changes: "capacity: units of an activity added or closed at a site, from a day until the end of the run",
    bounds: { activity: "lit", units_at_least: 3, units_at_most: 10, sites: [{ site: "Lakeshore", site_id: "site:lake" }] },
    hours_before_it_can_apply: 48,
    first_day_of_a_run_it_can_apply: 2,
    approved_by: "Director of nursing",
    can_be_tested: true,
  });
  // An unbounded type says so in words rather than with a number nobody declared.
  assert.deepEqual(out.action_types[0].bounds, { activity: "any activity the site provides", sites: "any site that provides the activity" });
  assert.match(out.how_to_read, /An idea none of them covers is not an option/);
  assert.match(out.how_to_read, /applied only by a person/);
});

test("list_actions says when an action type cannot be tested, and what is missing", async () => {
  const types = declared({ key: "icu", name: "Open intensive care beds", effect: "capacity", bounds: { activity: "soins_intensifs" } });
  const out = (await listActions.run(context(types), {})) as Record<string, any>;
  const icu = out.action_types.find((a: any) => a.ref === "icu");
  assert.equal(icu.can_be_tested, false);
  assert.match(icu.missing, /No site provides "soins_intensifs"/);
});

test("an action type is described with the names the twin gives, not with ids alone", () => {
  const [t] = declared({ key: "divert", name: "Divert", effect: "transfer", bounds: { maxPerDay: 5, from: ["site:lake"], to: ["site:north"] } }).filter((x) => x.key === "divert");
  assert.deepEqual(describeAction(t!, twinOffer(fixture.twin, [])).bounds, {
    patients_per_day_at_most: 5,
    from: [{ site: "Lakeshore", site_id: "site:lake" }],
    to: [{ site: "Nord", site_id: "site:north" }],
  });
});

// --- test_option, in a project that declared nothing --------------------------------------

test("a project that declared no action type tests exactly what it tested before, and says nothing new", async () => {
  // No list at all, and the built-in list: the same thing.
  for (const types of [null, [...DEFAULT_ACTION_TYPES]]) {
    const out = (await test_(context(types), beds())) as Recorded;
    const record = out.record as TestedOption;
    assert.deepEqual(record.changes, [{ does: "adds", now: record.changes[0]!.now, was: null }]);
    assert.deepEqual((out.result as any).changes, [{ does: "adds", what: "capacity", site: "Lakeshore", site_id: "site:lake", activity: "lit", units_added: 6, from_day: 5 }]);
  }
  // Nothing bounds it: what was accepted before still is.
  await assert.doesNotReject(test_(context(null), beds({ units: 400, from_day: 0 })));
});

test("a project that declared no action type is told nothing new and offered no new tool", () => {
  const ctx = context(null);
  assert.equal(optionsClosing(ctx, { objective: "Nobody waits at Lakeshore" }).system, OPTIONS_PROMPT);
  assert.ok(!OPTION_TOOLS.some((t) => t.name === "list_actions"));
  const told = optionsClosing(ctx, { objective: "Nobody waits at Lakeshore" }, { actionTypes: true }).system;
  assert.equal(told, OPTIONS_PROMPT + ACTIONS_PROMPT);
  assert.match(told, /Propose only what an action type covers, inside its bounds/);
  assert.match(told, /say that no action type of this project covers it/);
});

// --- test_option, against a declared action type ---------------------------------------------

test("a change inside its action type is tested, and the option says which type it fell under and who approves", async () => {
  const ctx = context(declared(OVERFLOW, CAPACITY_OFF));
  const out = (await test_(ctx, beds())) as Recorded;
  const record = out.record as TestedOption;
  assert.deepEqual(record.changes[0]!.action, { key: "overflow-beds", name: "Open overflow beds", approver: "Director of nursing" });
  const said = (out.result as any).changes[0];
  assert.equal(said.action_type, "Open overflow beds");
  assert.equal(said.approved_by, "Director of nursing");
  // The stamp is the same stamp: an action type bounds a change, it does not rewrite it.
  assert.deepEqual(record.stamps.map((s) => [s.body.kind, s.start]), [["capacity", 5]]);
});

test("a change outside a bound is refused with the bound, before anything runs, and does not count as a test", async () => {
  let compares = 0;
  const ctx = context(declared(OVERFLOW, CAPACITY_OFF));
  ctx.bench = benchFor({
    engine: { ...blank, compare: async () => ((compares += 1), { datasets: [] }) },
    scenario: ctx.scenario as never,
    horizon: fixture.horizon,
    activity: fixture.activity,
    world: ctx.world,
  });
  await assert.rejects(test_(ctx, beds({ units: 40 })), refused(/"Open overflow beds" allows from 3 to 10 units: 40 is outside that\./));
  await assert.rejects(test_(ctx, beds({ site: "Nord" })), refused(/is not allowed at Nord\. It is allowed at: Lakeshore\./));
  await assert.rejects(test_(ctx, beds({ from_day: 1 })), refused(/takes 2 days before it can apply/));
  assert.equal(compares, 0);
  assert.equal(ctx.bench!.tested.length, 0);
});

test("with two action types for capacity, a change has to name one, and is held to the one it names", async () => {
  const ctx = context(declared(OVERFLOW));
  await assert.rejects(test_(ctx, beds()), refused(/several action types for capacity: capacity \(Add or close capacity\); overflow-beds \(Open overflow beds\)/));
  // Under the built-in type nothing bounds it; under the project's own, its bounds do.
  await assert.doesNotReject(test_(ctx, beds({ action: "capacity", units: 40 })));
  await assert.rejects(test_(ctx, beds({ action: "overflow-beds", units: 40 })), refused(/allows from 3 to 10 units/));
});

test("a kind of change the project switched off is not tested, and the refusal says to put it in limits", async () => {
  const ctx = context(declared(CAPACITY_OFF));
  await assert.rejects(test_(ctx, beds()), refused(/No action type of this project lets an option contain capacity\. It is not something to propose here: say in limits/));
  // The other kinds are untouched.
  await assert.doesNotReject(
    test_(ctx, { label: "Close schools in the west", changes: [{ kind: "measure", name: "Schools closed", layers: [{ layer: "ecole", factor: 0.2 }], catchments: ["Ouest-de-l'Île"], from_day: 3, days: 10 }] }),
  );
});

test("a measure is held to the layers, the factor and the days its action type allows", async () => {
  const ctx = context(declared({ key: "measure", name: "School measures", effect: "measure", bounds: { layers: [{ layer: "ecole", minFactor: 0, maxFactor: 0.5 }], maxDays: 14 } }));
  const measure = (over: Record<string, unknown>) => ({ label: "A measure", changes: [{ kind: "measure", name: "Schools closed", layers: [{ layer: "ecole", factor: 0.2 }], from_day: 3, days: 10, ...over }] });
  await assert.rejects(test_(ctx, measure({ layers: [{ layer: "menage", factor: 0.2 }] })), refused(/does not act on the layer "menage"/));
  await assert.rejects(test_(ctx, measure({ days: 20 })), refused(/lasts 14 days at most: 20 is more than that/));
  const out = (await test_(ctx, measure({}))) as Recorded;
  // A built-in the project changed is a declared type: the option names it.
  assert.equal((out.record as TestedOption).changes[0]!.action!.name, "School measures");
});

test("a transfer is held to the patients a day and the sites its action type allows", async () => {
  const ctx = context(declared({ key: "transfer", name: "Divert to Nord", effect: "transfer", bounds: { maxPerDay: 5, to: ["site:north"] }, approver: "Bed coordinator" }));
  const sent = (over: Record<string, unknown>) => ({ label: "Send patients away", changes: [{ kind: "transfer", from: "Lakeshore", to: "Nord", patients_per_day: 5, from_day: 2, ...over }] });
  await assert.rejects(test_(ctx, sent({ patients_per_day: 9 })), refused(/sends 5 patients a day at most: 9 is more than that/));
  await assert.rejects(test_(ctx, sent({ from: "Nord", to: "Est" })), refused(/does not send patients to Est\. It sends them to: Nord\./));
  const out = (await test_(ctx, sent({}))) as Recorded;
  assert.deepEqual((out.record as TestedOption).changes[0]!.action, { key: "transfer", name: "Divert to Nord", approver: "Bed coordinator" });
});

test("a recorded response is held to the ones its action type includes", async () => {
  const ctx = context(declared({ key: "response", name: "Approved plans", effect: "response", bounds: { responses: [WINTER.id] } }), [WINTER]);
  await assert.rejects(
    test_(ctx, { label: "Let the engine balance", changes: [{ kind: "response", response: "transfer-when-full" }] }),
    refused(/does not include the response “Transfer when full”\. It includes: Winter plan\./),
  );
  const out = (await test_(ctx, { label: "The winter plan", changes: [{ kind: "response", response: "Winter plan", from_day: 2 }] })) as Recorded;
  assert.equal((out.record as TestedOption).changes[0]!.action!.name, "Approved plans");
});

// --- the delay in hours, the size from a function, and what is listed without being run -----------

const RELEASE = { key: "early-discharge", name: "Bring discharges forward", effect: "release", bounds: { activity: "lit", maxPatients: 12 }, lead_hours: 2, sized_by: "beds_to_open", approver: "Bed coordinator" };
const STAFF = { key: "recall-staff", name: "Recall staff", effect: "unmodelled", bounds: { lacks: "It holds no roster by shift." }, lead_hours: 6, approver: "Staffing office" };

test("list_actions gives a delay under a day in hours, with the first day of a run it can apply on", async () => {
  const out = (await listActions.run(context(declared({ ...OVERFLOW, lead_hours: 3 }, { key: "transfer", name: "Divert", effect: "transfer", lead_hours: 0 })), {})) as Record<string, any>;
  const byRef = (ref: string) => out.action_types.find((a: any) => a.ref === ref);
  assert.deepEqual([byRef("overflow-beds").hours_before_it_can_apply, byRef("overflow-beds").first_day_of_a_run_it_can_apply], [3, 1]);
  // Ready at once is said, and is not the same as no delay declared.
  assert.deepEqual([byRef("transfer").hours_before_it_can_apply, byRef("transfer").first_day_of_a_run_it_can_apply], [0, 0]);
  assert.ok(!("hours_before_it_can_apply" in byRef("capacity")));
  assert.match(out.how_to_read, /a type that takes three hours can start on day 1 of a run, not on day 0/);
});

test("list_actions names the tool an action type is sized by, and says to call it first", async () => {
  const ctx = reading(context(declared({ ...OVERFLOW, sized_by: "beds_to_open" }, CAPACITY_OFF)), {});
  const out = (await listActions.run(ctx, {})) as Record<string, any>;
  const overflow = out.action_types.find((a: any) => a.ref === "overflow-beds");
  assert.equal(overflow.sized_by.tool, "beds_to_open");
  assert.equal(overflow.sized_by.name, "Beds that can be opened");
  assert.match(overflow.sized_by.how, /Call this tool before you test a change under this type\. The change cannot ask for more than it returned/);
  assert.equal(overflow.can_be_tested, true);
  // The function is gone: the type cannot be tested, and says what is missing.
  const gone = (await listActions.run(reading(context(declared({ ...OVERFLOW, sized_by: "beds_to_open" })), {}, []), {})) as Record<string, any>;
  const stale = gone.action_types.find((a: any) => a.ref === "overflow-beds");
  assert.equal(stale.can_be_tested, false);
  assert.match(stale.missing, /The function it is sized by \("beds_to_open"\) is not in this project any more/);
});

test("list_actions gives what a run cannot apply as listed, with its delay and no way to test it", async () => {
  const out = (await listActions.run(reading(context(declared(RELEASE, STAFF)), {}), {})) as Record<string, any>;
  const release = out.action_types.find((a: any) => a.ref === "early-discharge");
  assert.deepEqual(release, {
    ref: "early-discharge",
    name: "Bring discharges forward",
    changes: "a release: patients who leave their place sooner (a discharge brought forward, a move up to a ward). Listed, not run",
    bounds: { activity: "lit", patients_at_most: 12, sites: "any site that provides the activity" },
    hours_before_it_can_apply: 2,
    // Its size can be read; nothing says to test under it, because nothing can.
    sized_by: { tool: "beds_to_open", name: "Beds that can be opened" },
    approved_by: "Bed coordinator",
    can_be_tested: false,
    not_run:
      "A run cannot release patients: the engine frees a place only when a stay ends. No option can contain it and no test can say what it does. Where it matters, name it in limits as something the establishment can do, with its delay and who can approve it. Give no figure of its effect.",
  });
  const staff = out.action_types.find((a: any) => a.ref === "recall-staff");
  assert.deepEqual(staff.bounds, { the_twin_lacks: "It holds no roster by shift." });
  assert.equal(staff.hours_before_it_can_apply, 6);
  assert.equal(staff.can_be_tested, false);
  assert.match(staff.not_run, /The twin does not hold what it acts on, so no run can say what it does\. No option can contain it/);
  assert.ok(!("sized_by" in staff) && !("missing" in staff) && !("first_day_of_a_run_it_can_apply" in staff));
  assert.match(out.how_to_read, /A type marked not_run is listed and not tested: it is never part of an option, and its effect has no figure/);
});

test("a change under a type a run cannot apply is refused before anything runs, and the analyst is told so beforehand", async () => {
  const ctx = context(declared(RELEASE, STAFF));
  await assert.rejects(test_(ctx, beds({ action: "early-discharge" })), refused(/"Bring discharges forward" cannot be part of an option\. A run cannot release patients/));
  await assert.rejects(test_(ctx, beds({ action: "recall-staff" })), refused(/"Recall staff" cannot be part of an option\. The twin does not hold what it acts on/));
  assert.equal(ctx.bench!.tested.length, 0);
  // Listing them takes nothing away from what a run applies: capacity still falls under its one type.
  await assert.doesNotReject(test_(ctx, beds()));
  assert.match(ACTIONS_PROMPT, /An action type marked not_run is something the establishment can do and that no run can apply\. It is never part of an option/);
  assert.match(ACTIONS_PROMPT, /a run counts in whole days/);
  assert.match(ACTIONS_PROMPT, /Call the tool before the test and ask for no more than it returned/);
});

test("a change under a type that takes three hours starts on day 1 of the run at the earliest", async () => {
  const ctx = context(declared({ ...OVERFLOW, lead_hours: 3 }, CAPACITY_OFF));
  await assert.rejects(test_(ctx, beds({ from_day: 0 })), refused(/takes 3 hours before it can apply\. A run counts in whole days\..*ask for day 1 or later/));
  await assert.doesNotReject(test_(ctx, beds({ from_day: 1 })));
});

test("a change under a type sized by a function takes its size from what that function returned in the exchange", async () => {
  const types = declared({ ...OVERFLOW, sized_by: "beds_to_open" }, CAPACITY_OFF);
  // Never called: refused, whatever the bounds allow.
  const cold = reading(context(types), {});
  await assert.rejects(test_(cold, beds()), refused(/is sized by beds_to_open \(“Beds that can be opened”\)\. Call it first/));
  assert.equal(cold.bench!.tested.length, 0);
  // Called: no more than it returned.
  const warm = reading(context(types), { beds_to_open: [{ beds: 4, computed_from: { closed: 4 }, formula: "closed" }] });
  await assert.rejects(test_(warm, beds({ units: 6 })), refused(/which returned 4: 6 units is more than that\. Ask for 4 or fewer\./));
  const out = (await test_(warm, beds({ units: 4 }))) as Recorded;
  assert.deepEqual((out.record as TestedOption).changes[0]!.action, { key: "overflow-beds", name: "Open overflow beds", approver: "Director of nursing" });
});

test("a transfer sized by a function per site is held to the room where the patients arrive", async () => {
  const types = declared({ key: "transfer", name: "Divert to Nord", effect: "transfer", bounds: { to: ["site:north"] }, sized_by: "free_beds_by_site" });
  const sent = (perDay: number) => ({ label: "Send patients away", changes: [{ kind: "transfer", from: "Lakeshore", to: "Nord", patients_per_day: perDay, from_day: 2 }] });
  const ctx = reading(context(types), { free_beds_by_site: [{ by: "site", groups: [{ site: "Lakeshore", free_beds: 0 }, { site: "Nord", free_beds: 3 }] }] });
  await assert.rejects(test_(ctx, sent(5)), refused(/which returned 3 for Nord: 5 patients a day is more than that\. Ask for 3 or fewer\./));
  await assert.doesNotReject(test_(ctx, sent(3)));
});

test("taking a choice out of the scenario needs no action type", async () => {
  // Every kind of change switched off: nothing can be placed, and a choice can still be removed.
  const off = declared(
    CAPACITY_OFF,
    { key: "measure", name: "m", effect: "measure", active: false },
    { key: "transfer", name: "t", effect: "transfer", active: false },
    { key: "response", name: "r", effect: "response", active: false },
  );
  const ctx = context(off, [], [...fixture.asItIs.overrides, ...fixture.withOption.added]);
  const open = await ctx.bench!.open();
  const ref = [...open.choices.keys()][0];
  assert.ok(ref, "the scenario holds a choice to take out");
  await assert.rejects(test_(ctx, beds()), refused(/No action type of this project lets an option contain capacity/));
  const out = (await test_(ctx, { label: "Without that choice", changes: [{ kind: "remove", ref }] })) as Recorded;
  assert.equal((out.record as TestedOption).changes[0]!.does, "removes");
  assert.equal((out.record as TestedOption).changes[0]!.action, undefined);
});
