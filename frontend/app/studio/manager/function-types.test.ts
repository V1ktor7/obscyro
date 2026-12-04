import { describe, expect, it } from "vitest";

import type { AggregateConfig, FormulaConfig, FunctionInput, FunctionType, HistoryConfig } from "../analyst-api";
import { blankFunctionForm, blankValue, blockLabel, draftOfFunction, formOfFunction, inputText, saysOf, trialInput, withSiteInputs, type FunctionForm } from "./function-types";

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
