import { describe, expect, it } from "vitest";

import type { AggregateConfig, FormulaConfig, FunctionInput, FunctionType, HistoryConfig } from "../analyst-api";
import {
  agoText,
  assumedOf,
  blankFunctionForm,
  blankValue,
  blockLabel,
  clockOf,
  draftOfFunction,
  figure,
  formOfFunction,
  formulaOf,
  groupedByUse,
  inputText,
  saysOf,
  trialInput,
  trialSaid,
  useOf,
  usedByLines,
  usesOf,
  withSiteInputs,
  type FunctionForm,
} from "./function-types";

const common = { key: "k", label: "L", description: "A sentence that says what it reads.", inputs: [] as FunctionInput[], active: true, missing: null };
const input = (over: Partial<FunctionInput> = {}): FunctionInput => ({ name: "site", kind: "text", required: true, says: "The site's name.", min: null, max: null, choices: [], ...over });

const COUNTED: AggregateConfig = {
  type: "Ventilator",
  where: [{ property: "status", equals: { value: "available" } }, { property: "site", equals: { input: "site" } }],
  agg: "count",
  property: null,
  groupBy: { value: "site" },
  as: "ventilators_available",
};
const BY_SITE: FunctionType = {
  ...common,
  key: "ventilators_available_by_site",
  label: "Ventilators available by site",
  inputs: [input({ required: false })],
  block: "aggregate",
  config: COUNTED,
};
const aggregate = (over: Partial<AggregateConfig>): FunctionType => ({ ...common, block: "aggregate", config: { ...COUNTED, ...over } });
const history = (config: HistoryConfig): FunctionType => ({ ...common, block: "history", config });
const LISTED: FunctionType = {
  ...common,
  block: "objects",
  config: { type: "Ventilator", where: [], fields: [{ property: "Serial", as: "serial" }, { property: "Flow", as: "flow_litres_per_minute" }], limit: 20 },
};
const CLOSED: FunctionType = {
  ...common,
  block: "formula",
  config: {
    values: [
      { name: "closed", type: "Bed", where: [{ property: "state", equals: { value: "closed" } }], agg: "count", property: null },
      { name: "staffed", type: "Bed", where: [], agg: "sum", property: "staffed" },
    ],
    expression: "round(closed / (closed + staffed) * 100, 1)",
    as: "beds_closed_pct",
    unit: null,
    hoursAhead: null,
  },
};
// What follows from a forecast: a reading, a forecast, and one number nobody measured.
const SITE_AND_HOURS: FunctionInput[] = [input({ says: "The site, by its name." }), input({ name: "hours_ahead", kind: "number", says: "How many hours ahead of now.", min: 0, max: 336 })];
const NURSES: FunctionType = {
  ...common,
  key: "nurses_needed",
  label: "Nurses needed, evening shift",
  inputs: SITE_AND_HOURS,
  block: "formula",
  config: {
    values: [
      { name: "functional", measure: "functional_stretchers", at: "latest" },
      { name: "occupancy_ahead", measure: "occupancy", at: "ahead" },
      { name: "patients_per_nurse", assumed: 5, says: "1 nurse for 5 patients" },
    ],
    expression: "ceil(occupancy_ahead / 100 * functional / patients_per_nurse)",
    as: "nurses",
    unit: { input: "site" },
    hoursAhead: { input: "hours_ahead" },
  },
};
const formula = (config: Partial<FormulaConfig>): FunctionType => ({ ...common, block: "formula", config: { ...(NURSES.config as FormulaConfig), ...config } });
const KEPT: FunctionType = {
  ...common,
  inputs: [input({ name: "unit" }), input({ name: "hours", kind: "number", min: 1, max: 72 })],
  block: "history",
  config: { metric: "occupancy", unit: { input: "unit" }, hours: { input: "hours" } },
};
const ROWS: FunctionType = {
  ...common,
  block: "dataset",
  config: { dataset: "surgeries", columns: ["period", "waiting"], where: [{ column: "region", equals: { value: "06" } }], limit: 12 },
};

describe("a function type in a sentence", () => {
  it("says what each block reads, with its filters and where a value is taken from", () => {
    expect(saysOf(BY_SITE)).toBe("Counts the Ventilator where status is “available” and site is the input site, by site.");
    expect(saysOf(aggregate({ agg: "sum", property: "Flow", where: [], groupBy: null }))).toBe("Adds up Flow over the Ventilator.");
    expect(saysOf(aggregate({ where: [], groupBy: { input: "by" } }))).toBe("Counts the Ventilator, by the input by.");
    expect(saysOf(aggregate({ where: [], groupBy: { of: "unit" } }))).toBe("Counts the Ventilator, by the unit each is attached to.");
    expect(saysOf(aggregate({ agg: "max", property: "Flow", where: [], groupBy: { of: "site" } }))).toBe("Takes the highest Flow over the Ventilator, by the site each stands at.");
    expect(saysOf(LISTED)).toBe("Lists up to 20 Ventilator, with Serial, Flow.");
    expect(saysOf(CLOSED)).toBe("Computes round(closed / (closed + staffed) * 100, 1), from closed, staffed.");
    // A formula over measures says where and when each is read, and what it assumed: nothing is left to guess.
    expect(saysOf(NURSES)).toBe(
      "Computes ceil(occupancy_ahead / 100 * functional / patients_per_nurse), from functional, occupancy_ahead, patients_per_nurse. " +
        "Read at the input site, as many hours ahead of now as hours_ahead says: functional is functional_stretchers as last read; occupancy_ahead is occupancy as a shown model forecasts it. " +
        "Assumed: patients_per_nurse = 5 (1 nurse for 5 patients).",
    );
    expect(saysOf(formula({ values: [{ name: "o", measure: "occupancy", at: "ahead" }], expression: "o", unit: { value: "CHUM" }, hoursAhead: 6 }))).toBe(
      "Computes o, from o. Read at “CHUM”, 6 hours ahead of now: o is occupancy as a shown model forecasts it. Nothing assumed.",
    );
    expect(saysOf(formula({ values: [{ name: "s", measure: "functional_stretchers", at: "latest" }], expression: "s", hoursAhead: null }))).toBe(
      "Computes s, from s. Read at the input site: s is functional_stretchers as last read. Nothing assumed.",
    );
    expect(saysOf(KEPT)).toBe("Reads what the twin kept of occupancy at the input unit, over the hours given as hours.");
    expect(saysOf(history({ metric: "occupancy", unit: { value: "CHUM" }, hours: 72 }))).toBe("Reads what the twin kept of occupancy at “CHUM”, over the last 3 days.");
    expect(saysOf(history({ metric: "occupancy", unit: { value: "CHUM" }, hours: 1 }))).toBe("Reads what the twin kept of occupancy at “CHUM”, over the last 1 hour.");
    expect(saysOf(ROWS)).toBe("Lists up to 12 rows of surgeries where region is “06”, with period, waiting.");
  });

  it("names a block and says an input in a few words", () => {
    expect(blockLabel("aggregate")).toBe("Count or total");
    expect(blockLabel("history")).toBe("History of a measure");
    expect(inputText(input())).toBe("text");
    expect(inputText(input({ required: false }))).toBe("text, optional");
    expect(inputText(input({ kind: "number", min: 1, max: 72 }))).toBe("number from 1 to 72");
    expect(inputText(input({ kind: "number", min: 1 }))).toBe("number from 1 to any");
    expect(inputText(input({ kind: "choice", choices: ["site", "status"], required: false }))).toBe("one of a list: site, status, optional");
  });
});

describe("the form of a function type", () => {
  it("gives back what was declared, for every block", () => {
    const written = formula({ values: [{ name: "o", measure: "occupancy", at: "ahead" }], expression: "o", unit: { value: "CHUM" }, hoursAhead: 6 });
    for (const t of [BY_SITE, aggregate({ groupBy: { of: "unit" } }), aggregate({ groupBy: { of: "site" } }), aggregate({ groupBy: null }), LISTED, CLOSED, NURSES, written, KEPT, ROWS]) {
      const { draft, problems } = draftOfFunction(formOfFunction(t));
      expect(problems).toEqual([]);
      expect(draft).toEqual({ label: t.label, description: t.description, inputs: t.inputs, block: t.block, config: t.config, active: t.active });
    }
  });

  it("keeps a filter's value as it is written or the input it takes", () => {
    const form = formOfFunction(BY_SITE);
    expect(form.where).toEqual([
      { on: "status", from: "", value: "available" },
      { on: "site", from: "site", value: "" },
    ]);
    expect(form.groupBy).toBe("=site");
    // Where each object stands is neither a property nor an input: it has its own mark.
    expect(formOfFunction(aggregate({ groupBy: { of: "site" } })).groupBy).toBe("@site");
    expect(formOfFunction(KEPT).hours).toBe("@hours");
    expect(formOfFunction(KEPT).unit).toEqual({ on: "unit", from: "unit", value: "" });
  });

  it("says what to correct before anything is sent", () => {
    const blank = draftOfFunction(blankFunctionForm());
    expect(blank.problems).toEqual([
      "Give the tool a name, in your own words.",
      "Say what it reads and when to use it: the analyst decides to call it from that sentence.",
      "Pick the object type it counts.",
      "The value “” has to be in lower-case letters, digits and underscores, starting with a letter: it is what the analyst reads.",
    ]);

    const of = (over: Partial<FunctionForm>) => draftOfFunction({ ...formOfFunction(BY_SITE), ...over }).problems;
    expect(of({ agg: "sum", property: "" })).toEqual(["A sum, a mean, a minimum or a maximum needs the property it is taken over."]);
    expect(of({ where: [{ on: "", from: "", value: "" }] })).toEqual(["A filter needs the property it is on.", "The filter on a property needs a value, or an input to take it from."]);
    expect(of({ inputs: [{ name: "Site Name", kind: "text", required: true, says: "", min: "", max: "", choices: "" }] })).toEqual([
      "The input “Site Name” has to be in lower-case letters, digits and underscores, starting with a letter: it is what the analyst reads.",
      "Say what the input “Site Name” is for.",
    ]);
    expect(of({ inputs: [{ name: "hours", kind: "number", required: true, says: "The window.", min: "72", max: "1", choices: "" }] })).toEqual(["On the input “hours”, the least (72) is above the most (1)."]);
    expect(of({ inputs: [{ name: "hours", kind: "number", required: true, says: "The window.", min: "a lot", max: "", choices: "" }] })).toEqual(["The least of the input “hours” has to be a number, or left empty."]);
    expect(of({ inputs: [{ name: "by", kind: "choice", required: true, says: "The group.", min: "", max: "", choices: " , " }] })).toEqual(["The input “by” is a choice among a list: write the list."]);
  });

  it("holds every block to its own rules", () => {
    const from = (t: FunctionType, over: Partial<FunctionForm>) => draftOfFunction({ ...formOfFunction(t), ...over }).problems;
    expect(from(LISTED, { fields: [], limit: "200" })).toEqual(["Pick at least one property to return.", "The number of objects listed is a whole number from 1 to 50."]);
    expect(from(LISTED, { fields: [{ property: "Flow", as: "Flow L/min" }] })).toEqual([
      "The field “Flow L/min” has to be in lower-case letters, digits and underscores, starting with a letter: it is what the analyst reads.",
    ]);
    expect(from(CLOSED, { values: [], expression: " " })).toEqual(["A formula needs at least one named value to compute from.", "Write the formula, with the names of its values."]);
    expect(from(CLOSED, { values: [{ ...blankValue(), name: "staffed" }] })).toEqual([
      "Pick the object type the value “staffed” is taken over.",
      "The value “staffed” needs the property it is taken over.",
    ]);
    // A measure is picked; an assumed number is written, with what it stands for.
    expect(
      from(NURSES, {
        values: [
          { ...blankValue("measure"), name: "o", at: "ahead" },
          { ...blankValue("assumed"), name: "k", assumed: "five" },
        ],
        unit: { on: "unit", from: "", value: " " },
        ahead: "",
      }),
    ).toEqual([
      "Pick the measure the value “o” reads.",
      "The value “k” is assumed: write the number.",
      "Say what the assumed value “k” stands for: it is what the screens show beside every figure that rests on it.",
      "A formula that reads a measure needs its site: name it, or take it from an input.",
      "A formula that reads a forecast needs how far ahead: a number of hours, or an input to take it from.",
    ]);
    expect(from(NURSES, { ahead: "400" })).toEqual(["How far ahead the forecast is read, in hours, is a whole number from 0 to 336."]);
    // Zero hours ahead is the step that is running: it is a distance like another.
    expect(draftOfFunction({ ...formOfFunction(NURSES), ahead: "0" }).draft.config.hoursAhead).toBe(0);
    expect(from(KEPT, { metric: "", unit: { on: "unit", from: "", value: " " }, hours: "0" })).toEqual([
      "Pick the measure whose history it reads.",
      "Name the unit, or take it from an input.",
      "The window in hours is a whole number from 1 to 2160.",
    ]);
    expect(from(ROWS, { source: "", fields: [] })).toEqual(["Pick the dataset it reads.", "Pick at least one column to return."]);
  });

  it("keeps apart what a name of a formula stands for, and sends a site and a distance only to a formula that needs them", () => {
    const form = formOfFunction(NURSES);
    expect(form.values.map((v) => [v.name, v.kind])).toEqual([
      ["functional", "measure"],
      ["occupancy_ahead", "measure"],
      ["patients_per_nurse", "assumed"],
    ]);
    expect(form.values[2]).toMatchObject({ assumed: "5", says: "1 nurse for 5 patients" });
    expect(form.unit).toEqual({ on: "unit", from: "site", value: "" });
    expect(form.ahead).toBe("@hours_ahead");
    // A decimal comma is a decimal: 2,5 patients for a nurse is 2.5.
    const half = draftOfFunction({ ...form, values: form.values.map((v) => (v.kind === "assumed" ? { ...v, assumed: "2,5" } : v)) });
    expect((half.draft.config.values as { assumed?: number }[])[2]!.assumed).toBe(2.5);

    // A formula that reads only what was measured has a site and no distance ahead.
    const measured = draftOfFunction({ ...form, values: form.values.filter((v) => v.name !== "occupancy_ahead"), expression: "functional / patients_per_nurse" });
    expect(measured.problems).toEqual([]);
    expect(measured.draft.config).toMatchObject({ unit: { input: "site" }, hoursAhead: null });
    // One that reads no measure has neither, whatever was left in the form.
    const objects = draftOfFunction({ ...formOfFunction(CLOSED), unit: { on: "unit", from: "site", value: "" }, ahead: "6" });
    expect(objects.draft.config).toMatchObject({ unit: null, hoursAhead: null });
  });

  it("sets up a site and a distance ahead as a value starts reading a measure, and touches nothing a person set", () => {
    const start: FunctionForm = { ...blankFunctionForm("formula"), values: [{ ...blankValue("measure"), name: "o", measure: "occupancy", at: "latest" }] };
    const latest = withSiteInputs(start);
    expect(latest.inputs).toEqual([{ name: "site", kind: "text", required: true, says: "The site, by its name.", min: "", max: "", choices: "" }]);
    expect(latest.unit.from).toBe("site");
    // No forecast is read yet: no distance ahead is asked for.
    expect(latest.ahead).toBe("");

    const ahead = withSiteInputs({ ...latest, values: [{ ...latest.values[0]!, at: "ahead" }] });
    expect(ahead.inputs.map((i) => i.name)).toEqual(["site", "hours_ahead"]);
    expect(ahead.inputs[1]).toMatchObject({ kind: "number", min: "0", max: "336" });
    expect(ahead.ahead).toBe("@hours_ahead");
    // What it gives is a form the server takes as it is.
    expect(draftOfFunction({ ...ahead, label: "Occupancy ahead", description: "The occupancy a shown model forecasts.", expression: "o", as: "occupancy_ahead" }).problems).toEqual([]);

    // A site written by hand and a written number of hours are left alone, and add no input.
    const set: FunctionForm = { ...start, values: [{ ...start.values[0]!, at: "ahead" }], unit: { on: "unit", from: "", value: "CHUM" }, ahead: "12" };
    expect(withSiteInputs(set)).toEqual(set);
    // A formula over objects alone is not given a site.
    const counted: FunctionForm = { ...blankFunctionForm("formula"), values: [blankValue()] };
    expect(withSiteInputs(counted)).toEqual(counted);
    // Six inputs is the most: with no room for one more, a written number of hours stands in.
    const full: FunctionForm = { ...start, values: [{ ...start.values[0]!, at: "ahead" }], inputs: Array.from({ length: 6 }, (_, i) => ({ name: `n${i}`, kind: "number" as const, required: true, says: "x", min: "", max: "", choices: "" })) };
    expect(withSiteInputs(full)).toMatchObject({ inputs: full.inputs, unit: { from: "" }, ahead: "6" });
  });

  it("holds a formula that reads a forecast against what each hospital has, and no other", () => {
    const base = { values: [{ name: "o", measure: "occupancy", at: "ahead" as const }], expression: "o", unit: { value: "CHUM" }, hoursAhead: 6 };
    const stock = formula({ ...base, held: { kind: "stock", perHours: 8, deliveryHours: 48, measure: null } });
    expect(draftOfFunction(formOfFunction(stock))).toMatchObject({ problems: [], draft: { config: { held: { kind: "stock", perHours: 8, deliveryHours: 48, measure: null } } } });
    expect(draftOfFunction({ ...formOfFunction(stock), held: "staff", heldMeasure: "nurses_on_shift" }).draft.config).toMatchObject({ held: { kind: "staff", perHours: null, deliveryHours: null, measure: "nurses_on_shift" } });
    expect(draftOfFunction({ ...formOfFunction(stock), perHours: "" }).problems).toHaveLength(1);
    // Nothing is sent for a formula held against nothing, nor for one that reads no forecast.
    expect(draftOfFunction(formOfFunction(formula(base))).draft.config).not.toHaveProperty("held");
    expect(draftOfFunction(formOfFunction(formula({ ...base, values: [{ name: "o", measure: "occupancy", at: "latest" }], hoursAhead: null, held: stock.block === "formula" ? stock.config.held : null }))).draft.config).not.toHaveProperty("held");
    expect(usedByLines(stock, usesOf(stock, []), (k) => k).join(" ")).toContain("Held against the stock each hospital has");
    expect(usedByLines({ ...stock, active: false }, usesOf(stock, []), (k) => k).join(" ")).not.toContain("Held against");
  });
  it("reads a choice's list by line or by comma, and a count needs no property", () => {
    const { draft } = draftOfFunction({
      ...formOfFunction(BY_SITE),
      property: "Flow",
      groupBy: "by",
      inputs: [{ name: "by", kind: "choice", required: false, says: "The group.", min: "5", max: "", choices: "site\nstatus, ward" }],
    });
    expect(draft.inputs).toEqual([{ name: "by", kind: "choice", required: false, says: "The group.", min: null, max: null, choices: ["site", "status", "ward"] }]);
    expect(draft.config.property).toBeNull();
    expect(draft.config.groupBy).toEqual({ input: "by" });
  });
});

describe("the inputs of a trial", () => {
  it("sends a number as a number, a text as it is, and an empty box as nothing", () => {
    const inputs = [input(), input({ name: "hours", kind: "number" }), input({ name: "since", kind: "date", required: false })];
    expect(trialInput(inputs, { site: " CHUM ", hours: "1,5", since: "" })).toEqual({ site: "CHUM", hours: 1.5 });
    expect(trialInput(inputs, {})).toEqual({});
    // What a person typed in a box of another tool is not sent.
    expect(trialInput([input()], { site: "CHUM", other: "x" })).toEqual({ site: "CHUM" });
  });
});

// A formula that reads a reading and a forecast of the site, and one that also assumes a number.
const ROOM_FREE: FunctionType = {
  ...common,
  key: "room",
  label: "Room at the receiving site",
  block: "formula",
  config: {
    values: [
      { name: "functional", measure: "functional", at: "latest" },
      { name: "occupancy_ahead", measure: "occupancy", at: "ahead" },
    ],
    expression: "functional * (100 - occupancy_ahead) / 100",
    as: "stretchers_free",
    unit: { input: "site" },
    hoursAhead: { input: "hours_ahead" },
  },
};
const STAFF: FunctionType = {
  ...common,
  key: "nurses",
  label: "Nurses needed",
  block: "formula",
  config: {
    values: [
      { name: "occupancy_ahead", measure: "occupancy", at: "ahead" },
      { name: "wait_ahead", measure: "wait", at: "ahead" },
      { name: "again", measure: "occupancy", at: "ahead" },
      { name: "patients_per_nurse", assumed: 5, says: "1 nurse for 5 patients" },
    ],
    expression: "ceil(occupancy_ahead / patients_per_nurse)",
    as: "nurses",
    unit: { input: "site" },
    hoursAhead: 6,
  },
};
const SIZERS = [
  { name: "Divert ambulances", sizedBy: "room" },
  { name: "Open overflow stretchers", sizedBy: null },
  { name: "Transfer waiting patients", sizedBy: "room" },
];
const label = (key: string): string => ({ occupancy: "Occupation des civières", wait: "Séjour moyen" })[key] ?? key;

describe("what a function is used by", () => {
  it("is what another declaration holds, or what the formula itself reads: never a name", () => {
    expect(usesOf(ROOM_FREE, SIZERS)).toEqual({ sizes: ["Divert ambulances", "Transfer waiting patients"], follows: ["occupancy"] });
    // Each forecast measure once, in the order the formula names them.
    expect(usesOf(STAFF, SIZERS)).toEqual({ sizes: [], follows: ["occupancy", "wait"] });
    // A reading as last taken is not a forecast; nor is a formula over objects, or another block.
    expect(usesOf(CLOSED, SIZERS)).toEqual({ sizes: [], follows: [] });
    expect(usesOf(BY_SITE, SIZERS)).toEqual({ sizes: [], follows: [] });
  });

  it("says nothing of the actions when they could not be read", () => {
    expect(usesOf(ROOM_FREE, null)).toEqual({ sizes: null, follows: ["occupancy"] });
  });

  it("lists a function under the first of its uses: an action, then a forecast, then the analyst", () => {
    expect(useOf(usesOf(ROOM_FREE, SIZERS))).toBe("size");
    expect(useOf(usesOf(STAFF, SIZERS))).toBe("follow");
    expect(useOf(usesOf(BY_SITE, SIZERS))).toBe("analyst");
    // The actions unread: what the formula reads still places it.
    expect(useOf(usesOf(ROOM_FREE, null))).toBe("follow");
  });

  it("groups the list by use, each function once, in the order of the project, and leaves out an empty group", () => {
    const groups = groupedByUse([BY_SITE, STAFF, CLOSED, ROOM_FREE], SIZERS);
    expect(groups.map((g) => [g.title, g.types.map((t) => t.key)])).toEqual([
      ["Size an action", ["room"]],
      ["Follow a forecast", ["nurses"]],
      ["Read by the analyst", ["ventilators_available_by_site", "k"]],
    ]);
    expect(groupedByUse([BY_SITE], SIZERS).map((g) => g.use)).toEqual(["analyst"]);
    expect(groupedByUse([], SIZERS)).toEqual([]);
  });

  it("is said in one sentence per use", () => {
    expect(usedByLines(ROOM_FREE, usesOf(ROOM_FREE, SIZERS), label)).toEqual([
      "Used by the actions « Divert ambulances », « Transfer waiting patients ».",
      "Follows the forecast of Occupation des civières: read on the Network page, under “What follows”.",
      "Also a reading tool of the analyst.",
    ]);
    expect(usedByLines(ROOM_FREE, usesOf(ROOM_FREE, [SIZERS[0]!]), label)[0]).toBe("Used by the action « Divert ambulances ».");
    expect(usedByLines(STAFF, usesOf(STAFF, SIZERS), label)).toEqual([
      "Follows the forecast of Occupation des civières, Séjour moyen: read on the Network page, under “What follows”.",
      "Also a reading tool of the analyst.",
    ]);
    expect(usedByLines(BY_SITE, usesOf(BY_SITE, SIZERS), label)).toEqual(["A reading tool of the analyst."]);
  });

  it("says what is left without a function that is switched off", () => {
    const off = { ...ROOM_FREE, active: false };
    expect(usedByLines(off, usesOf(off, SIZERS), label)).toEqual([
      "Named by the actions « Divert ambulances », « Transfer waiting patients », which have no figure while it is switched off.",
      "Reads the forecast of Occupation des civières, and is not shown on the Network page while it is switched off.",
    ]);
    expect(usedByLines({ active: false }, usesOf(off, [SIZERS[0]!]), label)[0]).toBe("Named by the action « Divert ambulances », which has no figure while it is switched off.");
    // Off, and used by nothing: there is nothing to say here.
    expect(usedByLines({ ...BY_SITE, active: false }, usesOf(BY_SITE, SIZERS), label)).toEqual([]);
  });

  it("says what it cannot say when the action types were not read", () => {
    expect(usedByLines(BY_SITE, usesOf(BY_SITE, null), label)).toEqual([
      "The action types could not be read, so it is not said here whether an action is sized by it.",
      "A reading tool of the analyst.",
    ]);
    expect(usedByLines(ROOM_FREE, usesOf(ROOM_FREE, null), label)).toEqual([
      "The action types could not be read, so it is not said here whether an action is sized by it.",
      "Follows the forecast of Occupation des civières: read on the Network page, under “What follows”.",
      "Also a reading tool of the analyst.",
    ]);
  });

  it("gives the formula as written, and the numbers it assumes", () => {
    expect(formulaOf(ROOM_FREE)).toBe("functional * (100 - occupancy_ahead) / 100");
    expect(formulaOf(BY_SITE)).toBeNull();
    expect(assumedOf(STAFF)).toEqual(["patients_per_nurse = 5"]);
    expect(assumedOf(ROOM_FREE)).toEqual([]);
    expect(assumedOf(BY_SITE)).toEqual([]);
  });
});

describe("a trial, as a person reads it", () => {
  const FORECAST = {
    stretchers_free: 5.46,
    stretchers_free_low: -1.3,
    stretchers_free_high: 11.96,
    is: "a forecast, not a measurement: it rests on what a model forecasts",
    for: "2026-12-04T20:00:00.000Z",
    site: "Hôpital de Verdun",
    rests_on: [
      { name: "functional", is: "measured", measure: "functional", value: 26, read_seconds_ago: 3700 },
      { name: "occupancy_ahead", is: "forecast", measure: "occupancy", value: 79, low: 54, high: 105, for: "2026-12-04T20:00:00.000Z", model: "Chronos-2", made_at: "2026-12-04T12:29:00.000Z" },
    ],
  };

  it("gives the result with its range, and each name with its value and where it comes from", () => {
    expect(trialSaid(ROOM_FREE, FORECAST, "America/Toronto")).toEqual({
      value: 5.46,
      low: -1.3,
      high: 11.96,
      basis: "forecast",
      forAt: "2026-12-04T20:00:00.000Z",
      site: "Hôpital de Verdun",
      names: [
        { name: "functional", value: 26, is: "measured", detail: "read 1 h ago" },
        { name: "occupancy_ahead", value: 79, is: "forecast", detail: "54 to 105 · Chronos-2, made Fri 07:29" },
      ],
    });
  });

  it("calls a result by the weakest thing it rests on: a forecast, else an assumed number, else readings", () => {
    const measured = { name: "functional", is: "measured", value: 26 };
    const assumed = { name: "patients_per_nurse", is: "assumed", value: 5, says: "1 nurse for 5 patients" };
    const counted = { name: "closed", is: "read", value: 3, read_from: "the twin's objects of type Bed" };
    const of = (rests: unknown[]) => trialSaid(STAFF, { nurses: 6, rests_on: rests });

    expect(of([measured])?.basis).toBe("measured");
    expect(of([measured, assumed])?.basis).toBe("assumed");
    expect(of([measured, assumed, FORECAST.rests_on[1]])?.basis).toBe("forecast");
    // Counted over objects alone: neither measured at a site, nor forecast, nor assumed.
    expect(of([counted])).toMatchObject({ basis: null, low: null, high: null, forAt: null, site: null });
    expect(of([measured, assumed, counted])?.names).toEqual([
      { name: "functional", value: 26, is: "measured", detail: "the latest reading" },
      { name: "patients_per_nurse", value: 5, is: "assumed", detail: "1 nurse for 5 patients" },
      { name: "closed", value: 3, is: "read", detail: "the twin's objects of type Bed" },
    ]);
  });

  it("claims nothing of a result that does not say what it rests on, or that it cannot read", () => {
    // Another block, a formula over objects alone, a refusal: the raw result is all there is.
    expect(trialSaid(BY_SITE, FORECAST)).toBeNull();
    expect(trialSaid(CLOSED, { beds_closed_pct: 12.5, computed_from: ["closed", "staffed"] })).toBeNull();
    expect(trialSaid(ROOM_FREE, null)).toBeNull();
    expect(trialSaid(ROOM_FREE, "text")).toBeNull();
    // A name with no value, or a kind this screen does not know: nothing is guessed.
    expect(trialSaid(ROOM_FREE, { rests_on: [{ name: "functional", is: "measured" }] })).toBeNull();
    expect(trialSaid(ROOM_FREE, { rests_on: [{ name: "functional", is: "guessed", value: 3 }] })).toBeNull();
    // A result with no figure under the name the formula gives it is said as that.
    expect(trialSaid(ROOM_FREE, { rests_on: [] })).toMatchObject({ value: null, names: [] });
  });

  it("writes an age, an instant and a figure the way a person reads them", () => {
    expect([30, 60, 3599, 3600, 3700, 47 * 3600, 48 * 3600, 5 * 86_400].map(agoText)).toEqual(["just now", "1 min ago", "59 min ago", "1 h ago", "1 h ago", "47 h ago", "2 days ago", "5 days ago"]);
    expect(clockOf("2026-12-04T12:29:00.000Z", "America/Toronto")).toBe("Fri 07:29");
    // What is not a date is left as written.
    expect(clockOf("soon")).toBe("soon");
    expect([5, 5.456, 1234.5, -1.3].map(figure)).toEqual(["5", "5.46", "1,234.5", "-1.3"]);
  });
});
