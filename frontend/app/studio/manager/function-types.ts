import type { FormulaValue, FunctionAgg, FunctionBlock, FunctionFilter, FunctionInput, FunctionSlot, FunctionType, FunctionTypeDraft, HeldConfig } from "../analyst-api";

// ---------------------------------------------------------------------------
// Function types, as the ontology manager words and edits them. No screen here.
//
// A function type is a reading tool of the analyst that the project declares:
// one of five blocks, set by a person. This file says a type in a sentence a
// person can check against what they meant, and turns what they fill in into
// what the server reads. The server holds the rules and checks everything
// again.
// ---------------------------------------------------------------------------

export const BLOCKS: { key: FunctionBlock; label: string; says: string }[] = [
  { key: "aggregate", label: "Count or total", says: "A count, a sum, a mean, a minimum or a maximum over the objects of a type, in one value or by group: a property, the unit each is attached to, or its site." },
  { key: "objects", label: "List of objects", says: "The objects of a type, filtered, with the properties to return." },
  {
    key: "formula",
    label: "Formula",
    says: "A calculation over named values: a count or a total over objects, a measure of a site (as last read, or as a shown model forecasts it), or a number you declare as assumed. It is evaluated by the calculator, never run as code.",
  },
  { key: "history", label: "History of a measure", says: "The readings the twin kept of a measure at a unit, over a window." },
  { key: "dataset", label: "Rows of a dataset", says: "Columns of a dataset of the project, filtered." },
];
export const blockLabel = (block: FunctionBlock): string => BLOCKS.find((b) => b.key === block)!.label;

export const AGGS: { key: FunctionAgg; label: string; verb: string }[] = [
  { key: "count", label: "Count", verb: "Counts" },
  { key: "sum", label: "Sum", verb: "Adds up" },
  { key: "mean", label: "Mean", verb: "Averages" },
  { key: "min", label: "Minimum", verb: "Takes the lowest" },
  { key: "max", label: "Maximum", verb: "Takes the highest" },
];

/** What a name of a formula stands for. */
export const readsMeasure = (v: FormulaValue): v is Extract<FormulaValue, { measure: string }> => "measure" in v;
export const isAssumed = (v: FormulaValue): v is Extract<FormulaValue, { assumed: number }> => "assumed" in v;
/**
 * The numbers a formula that reads a measure may write as they are: a unit
 * conversion, a number of decimals. The server holds the rule; this is said
 * in the form so that a person is not surprised by it.
 */
export const PLAIN_NUMBERS: readonly number[] = [0, 1, 2, 10, 100, 1000];
/** How far ahead of now a formula reads a forecast, in hours, at most. */
export const AHEAD_MAX = 24 * 14;

const slotText = (s: FunctionSlot): string => ("value" in s ? `“${s.value}”` : `the input ${s.input}`);
const whereText = (where: readonly { property?: string; column?: string; equals: FunctionSlot }[]): string =>
  where.length ? ` where ${where.map((f) => `${f.property ?? f.column} is ${slotText(f.equals)}`).join(" and ")}` : "";
const hoursText = (h: number): string => (h % 24 === 0 && h >= 48 ? `${h / 24} days` : `${h} hour${h === 1 ? "" : "s"}`);
/** The two places an object stands at, as a group is worded. */
export const STANDINGS: { key: "unit" | "site"; label: string }[] = [
  { key: "unit", label: "the unit each is attached to" },
  { key: "site", label: "the site each stands at" },
];

/** What a function type reads, in one sentence a person can check. */
export function saysOf(t: Pick<FunctionType, "block" | "config">): string {
  if (t.block === "objects") {
    const c = t.config as Extract<FunctionType, { block: "objects" }>["config"];
    return `Lists up to ${c.limit} ${c.type}${whereText(c.where)}, with ${c.fields.map((f) => f.property).join(", ")}.`;
  }
  if (t.block === "aggregate") {
    const c = t.config as Extract<FunctionType, { block: "aggregate" }>["config"];
    const verb = AGGS.find((a) => a.key === c.agg)!.verb;
    const what = c.agg === "count" ? `the ${c.type}` : `${c.property} over the ${c.type}`;
    const g = c.groupBy;
    const by = g === null ? "" : `, by ${"of" in g ? STANDINGS.find((s) => s.key === g.of)!.label : "value" in g ? g.value : `the input ${g.input}`}`;
    return `${verb} ${what}${whereText(c.where)}${by}.`;
  }
  if (t.block === "formula") {
    const c = t.config as Extract<FunctionType, { block: "formula" }>["config"];
    const from = `Computes ${c.expression}, from ${c.values.map((v) => v.name).join(", ")}.`;
    const measures = c.values.filter(readsMeasure);
    // A formula over objects alone is said as it always was.
    if (measures.length === 0 && !c.values.some(isAssumed)) return from;
    const read = measures.map((v) => `${v.name} is ${v.measure} ${v.at === "ahead" ? "as a shown model forecasts it" : "as last read"}`);
    const ahead = c.hoursAhead ?? null;
    const where = c.unit ? ` at ${slotText(c.unit)}` : "";
    const when = !measures.some((v) => v.at === "ahead") || ahead === null ? "" : typeof ahead === "number" ? `, ${hoursText(ahead)} ahead of now` : `, as many hours ahead of now as ${ahead.input} says`;
    const assumed = c.values.filter(isAssumed).map((v) => `${v.name} = ${v.assumed} (${v.says})`);
    return [from, read.length ? `Read${where}${when}: ${read.join("; ")}.` : "", assumed.length ? `Assumed: ${assumed.join("; ")}.` : "Nothing assumed."].filter(Boolean).join(" ");
  }
  if (t.block === "history") {
    const c = t.config as Extract<FunctionType, { block: "history" }>["config"];
    return `Reads what the twin kept of ${c.metric} at ${slotText(c.unit)}, over ${typeof c.hours === "number" ? `the last ${hoursText(c.hours)}` : `the hours given as ${c.hours.input}`}.`;
  }
  const c = t.config as Extract<FunctionType, { block: "dataset" }>["config"];
  return `Lists up to ${c.limit} rows of ${c.dataset}${whereText(c.where)}, with ${c.columns.join(", ")}.`;
}

/** What an input is, in a few words: "text, optional", "number from 1 to 72". */
export function inputText(i: FunctionInput): string {
  const bounds = i.kind === "number" && (i.min !== null || i.max !== null) ? ` from ${i.min ?? "any"} to ${i.max ?? "any"}` : "";
  const list = i.kind === "choice" ? `: ${i.choices.join(", ")}` : "";
  return `${i.kind === "choice" ? "one of a list" : i.kind}${bounds}${list}${i.required ? "" : ", optional"}`;
}

// --- the form -----------------------------------------------------------------

/** A filter as it is filled in: on a property (or a column), equal to a written value or to an input. */
export interface FilterForm {
  on: string;
  /** "" for a written value, or the name of the input it takes. */
  from: string;
  value: string;
}
export interface InputForm {
  name: string;
  kind: FunctionInput["kind"];
  required: boolean;
  says: string;
  min: string;
  max: string;
  /** A choice's list, one per line or separated by commas. */
  choices: string;
}

/** What a person fills in. Numbers are kept as typed, so an empty box is "no bound". */
export interface FunctionForm {
  label: string;
  description: string;
  active: boolean;
  inputs: InputForm[];
  block: FunctionBlock;
  /** objects, aggregate: the object type. dataset: the dataset. */
  source: string;
  where: FilterForm[];
  // objects, dataset
  fields: { property: string; as: string }[];
  limit: string;
  // aggregate
  agg: FunctionAgg;
  property: string;
  /** "" for one value, "=<property>" for a written group, "@unit" or "@site" for where each object stands, "<input>" for a choice input. */
  groupBy: string;
  as: string;
  // formula
  values: ValueForm[];
  expression: string;
  /** formula: how far ahead of now a forecast is read. A number of hours, or "@<input>". */
  ahead: string;
  /** formula: what its result is held against at each hospital. "": nothing. */
  held: "" | "staff" | "stock";
  /** stock: the hours the result covers, and those a delivery takes. */
  perHours: string;
  deliveryHours: string;
  /** The measure that reads what there is; "" when a person types it. */
  heldMeasure: string;
  // history
  metric: string;
  /** history: the unit read. formula: the site whose measures are read. */
  unit: FilterForm;
  /** A number of hours, or "@<input>". */
  hours: string;
}

/** A named value of a formula, as it is filled in: what it stands for, then what that needs. */
export interface ValueForm {
  name: string;
  /** A count or total over objects, a measure of the site, or a number nobody measured. */
  kind: "objects" | "measure" | "assumed";
  // objects
  type: string;
  agg: FunctionAgg;
  property: string;
  where: FunctionFilter[];
  // measure
  measure: string;
  at: "latest" | "ahead";
  // assumed: the number as typed, and what it stands for
  assumed: string;
  says: string;
}
export const blankValue = (kind: ValueForm["kind"] = "objects"): ValueForm => ({ name: "", kind, type: "", agg: "sum", property: "", where: [], measure: "", at: "latest", assumed: "", says: "" });

/** The two inputs a formula over measures usually takes, so that a screen or the analyst can say where and when. */
const SITE_INPUT: InputForm = { name: "site", kind: "text", required: true, says: "The site, by its name.", min: "", max: "", choices: "" };
const AHEAD_INPUT: InputForm = { name: "hours_ahead", kind: "number", required: true, says: "How many hours ahead of now.", min: "0", max: String(AHEAD_MAX), choices: "" };

/**
 * A form whose formula reads a measure, with what it then needs filled in for
 * the person: an input for the site, and one for the hours ahead when a name
 * reads a forecast. Nothing a person already set is touched.
 */
export function withSiteInputs(f: FunctionForm): FunctionForm {
  if (f.block !== "formula") return f;
  const measures = f.values.filter((v) => v.kind === "measure");
  if (measures.length === 0) return f;
  let inputs = f.inputs;
  let unit = f.unit;
  let ahead = f.ahead;
  const named = (name: string) => inputs.some((i) => i.name === name);
  if (!unit.from && !unit.value.trim()) {
    if (!named(SITE_INPUT.name) && inputs.length < 6) inputs = [...inputs, SITE_INPUT];
    if (inputs.some((i) => i.name === SITE_INPUT.name && (i.kind === "text" || i.kind === "choice"))) unit = { ...unit, from: SITE_INPUT.name };
  }
  // The default of the form is a written number: only a formula that just started reading a forecast is pointed at an input.
  if (measures.some((v) => v.at === "ahead") && ahead === "") {
    if (!named(AHEAD_INPUT.name) && inputs.length < 6) inputs = [...inputs, AHEAD_INPUT];
    ahead = inputs.some((i) => i.name === AHEAD_INPUT.name && i.kind === "number") ? `@${AHEAD_INPUT.name}` : "6";
  }
  return { ...f, inputs, unit, ahead };
}

export function blankFunctionForm(block: FunctionBlock = "aggregate"): FunctionForm {
  return {
    label: "",
    description: "",
    active: true,
    inputs: [],
    block,
    source: "",
    where: [],
    fields: [],
    limit: "20",
    agg: "count",
    property: "",
    groupBy: "",
    as: "",
    values: [],
    expression: "",
    ahead: "",
    held: "",
    perHours: "8",
    deliveryHours: "",
    heldMeasure: "",
    metric: "",
    unit: { on: "unit", from: "", value: "" },
    hours: "24",
  };
}

const filterForm = (on: string, s: FunctionSlot): FilterForm => ("value" in s ? { on, from: "", value: s.value } : { on, from: s.input, value: "" });
const slotOf = (f: FilterForm): FunctionSlot => (f.from ? { input: f.from } : { value: f.value.trim() });
const text = (n: number | null): string => (n === null ? "" : String(n));

export function formOfFunction(t: FunctionType): FunctionForm {
  const f: FunctionForm = {
    ...blankFunctionForm(t.block),
    label: t.label,
    description: t.description,
    active: t.active,
    inputs: t.inputs.map((i) => ({ name: i.name, kind: i.kind, required: i.required, says: i.says, min: text(i.min), max: text(i.max), choices: i.choices.join(", ") })),
  };
  if (t.block === "objects") {
    return { ...f, source: t.config.type, where: t.config.where.map((w) => filterForm(w.property, w.equals)), fields: t.config.fields, limit: String(t.config.limit) };
  }
  if (t.block === "aggregate") {
    const g = t.config.groupBy;
    return {
      ...f,
      source: t.config.type,
      where: t.config.where.map((w) => filterForm(w.property, w.equals)),
      agg: t.config.agg,
      property: t.config.property ?? "",
      groupBy: g === null ? "" : "of" in g ? `@${g.of}` : "value" in g ? `=${g.value}` : g.input,
      as: t.config.as,
    };
  }
  if (t.block === "formula") {
    const ahead = t.config.hoursAhead ?? null;
    return {
      ...f,
      values: t.config.values.map((v): ValueForm =>
        readsMeasure(v)
          ? { ...blankValue("measure"), name: v.name, measure: v.measure, at: v.at }
          : isAssumed(v)
            ? { ...blankValue("assumed"), name: v.name, assumed: String(v.assumed), says: v.says }
            : { ...blankValue("objects"), name: v.name, type: v.type, agg: v.agg, property: v.property ?? "", where: v.where },
      ),
      expression: t.config.expression,
      as: t.config.as,
      unit: t.config.unit ? filterForm("unit", t.config.unit) : f.unit,
      ahead: ahead === null ? "" : typeof ahead === "number" ? String(ahead) : `@${ahead.input}`,
      held: t.config.held?.kind ?? "",
      perHours: text(t.config.held?.perHours ?? null) || f.perHours,
      deliveryHours: text(t.config.held?.deliveryHours ?? null),
      heldMeasure: t.config.held?.measure ?? "",
    };
  }
  if (t.block === "history") {
    return { ...f, metric: t.config.metric, unit: filterForm("unit", t.config.unit), hours: typeof t.config.hours === "number" ? String(t.config.hours) : `@${t.config.hours.input}` };
  }
  return { ...f, source: t.config.dataset, where: t.config.where.map((w) => filterForm(w.column, w.equals)), fields: t.config.columns.map((c) => ({ property: c, as: c })), limit: String(t.config.limit) };
}

const NAME = /^[a-z][a-z0-9_]{0,47}$/;
const named = (what: string, value: string, problems: string[]) => {
  if (!NAME.test(value)) problems.push(`${what} “${value}” has to be in lower-case letters, digits and underscores, starting with a letter: it is what the analyst reads.`);
};

function whole(box: string, what: string, problems: string[], min: number, max: number): number {
  const n = Number(box.trim());
  if (!Number.isInteger(n) || n < min || n > max) {
    problems.push(`${what} is a whole number from ${min} to ${max}.`);
    return min;
  }
  return n;
}

/**
 * What the server is sent for a form, or what to correct first.
 *
 * These are the mistakes a person can be told about before a round trip. The
 * server checks the rest: that every input a slot takes exists and is of a
 * kind that slot can take, and that a formula can be evaluated.
 */
export function draftOfFunction(f: FunctionForm): { draft: FunctionTypeDraft; problems: string[] } {
  const problems: string[] = [];
  if (!f.label.trim()) problems.push("Give the tool a name, in your own words.");
  if (f.description.trim().length < 10) problems.push("Say what it reads and when to use it: the analyst decides to call it from that sentence.");

  const inputs: FunctionInput[] = f.inputs.map((i) => {
    named("The input", i.name, problems);
    if (!i.says.trim()) problems.push(`Say what the input “${i.name}” is for.`);
    const bound = (box: string, side: string): number | null => {
      if (i.kind !== "number" || box.trim() === "") return null;
      const n = Number(box.trim().replace(",", "."));
      if (!Number.isFinite(n)) problems.push(`The ${side} of the input “${i.name}” has to be a number, or left empty.`);
      return Number.isFinite(n) ? n : null;
    };
    const min = bound(i.min, "least");
    const max = bound(i.max, "most");
    if (min !== null && max !== null && min > max) problems.push(`On the input “${i.name}”, the least (${min}) is above the most (${max}).`);
    const choices = i.kind === "choice" ? i.choices.split(/[\n,]/).map((c) => c.trim()).filter(Boolean) : [];
    if (i.kind === "choice" && choices.length === 0) problems.push(`The input “${i.name}” is a choice among a list: write the list.`);
    return { name: i.name, kind: i.kind, required: i.required, says: i.says.trim(), min, max, choices };
  });

  const filters = (what: "property" | "column") =>
    f.where.map((w) => {
      if (!w.on) problems.push(`A filter needs the ${what} it is on.`);
      if (!w.from && !w.value.trim()) problems.push(`The filter on ${w.on || `a ${what}`} needs a value, or an input to take it from.`);
      return { on: w.on, equals: slotOf(w) };
    });

  let config: Record<string, unknown> = {};
  if (f.block === "objects") {
    if (!f.source) problems.push("Pick the object type it lists.");
    if (f.fields.length === 0) problems.push("Pick at least one property to return.");
    for (const field of f.fields) named("The field", field.as, problems);
    config = { type: f.source, where: filters("property").map((w) => ({ property: w.on, equals: w.equals })), fields: f.fields, limit: whole(f.limit, "The number of objects listed", problems, 1, 50) };
  } else if (f.block === "aggregate") {
    if (!f.source) problems.push("Pick the object type it counts.");
    if (f.agg !== "count" && !f.property) problems.push("A sum, a mean, a minimum or a maximum needs the property it is taken over.");
    named("The value", f.as, problems);
    config = {
      type: f.source,
      where: filters("property").map((w) => ({ property: w.on, equals: w.equals })),
      agg: f.agg,
      property: f.agg === "count" ? null : f.property || null,
      groupBy: f.groupBy === "" ? null : f.groupBy.startsWith("@") ? { of: f.groupBy.slice(1) } : f.groupBy.startsWith("=") ? { value: f.groupBy.slice(1) } : { input: f.groupBy },
      as: f.as,
    };
  } else if (f.block === "formula") {
    if (f.values.length === 0) problems.push("A formula needs at least one named value to compute from.");
    const values: FormulaValue[] = f.values.map((v) => {
      named("The value", v.name, problems);
      if (v.kind === "measure") {
        if (!v.measure) problems.push(`Pick the measure the value “${v.name}” reads.`);
        return { name: v.name, measure: v.measure, at: v.at };
      }
      if (v.kind === "assumed") {
        const n = Number(v.assumed.trim().replace(",", "."));
        if (v.assumed.trim() === "" || !Number.isFinite(n)) problems.push(`The value “${v.name}” is assumed: write the number.`);
        if (!v.says.trim()) problems.push(`Say what the assumed value “${v.name}” stands for: it is what the screens show beside every figure that rests on it.`);
        return { name: v.name, assumed: Number.isFinite(n) ? n : 0, says: v.says.trim() };
      }
      if (!v.type) problems.push(`Pick the object type the value “${v.name}” is taken over.`);
      if (v.agg !== "count" && !v.property) problems.push(`The value “${v.name}” needs the property it is taken over.`);
      return { name: v.name, type: v.type, where: v.where, agg: v.agg, property: v.agg === "count" ? null : v.property || null };
    });
    if (!f.expression.trim()) problems.push("Write the formula, with the names of its values.");
    named("The result", f.as, problems);
    // Where and when: only a formula that reads a measure has a site, only one that reads a forecast has a distance ahead.
    const measures = values.filter(readsMeasure);
    const forecast = measures.some((v) => v.at === "ahead");
    if (measures.length > 0 && !f.unit.from && !f.unit.value.trim()) problems.push("A formula that reads a measure needs its site: name it, or take it from an input.");
    // An empty box is not "zero hours ahead": it is a question left open.
    if (forecast && f.ahead.trim() === "") problems.push("A formula that reads a forecast needs how far ahead: a number of hours, or an input to take it from.");
    const hoursAhead = !forecast || f.ahead.trim() === "" ? null : f.ahead.startsWith("@") ? { input: f.ahead.slice(1) } : whole(f.ahead, "How far ahead the forecast is read, in hours,", problems, 0, AHEAD_MAX);
    // Only what will be needed can be held against what there is: a formula that reads no forecast is held against nothing.
    const stock = f.held === "stock";
    const held: HeldConfig | null =
      !forecast || f.held === ""
        ? null
        : {
            kind: f.held,
            perHours: stock ? whole(f.perHours, "The hours the result covers", problems, 1, 168) : null,
            deliveryHours: stock && f.deliveryHours.trim() !== "" ? whole(f.deliveryHours, "The hours a delivery takes", problems, 0, 24 * 90) : null,
            measure: f.heldMeasure || null,
          };
    config = { values, expression: f.expression.trim(), as: f.as, unit: measures.length > 0 ? slotOf(f.unit) : null, hoursAhead, ...(held ? { held } : {}) };
  } else if (f.block === "history") {
    if (!f.metric) problems.push("Pick the measure whose history it reads.");
    if (!f.unit.from && !f.unit.value.trim()) problems.push("Name the unit, or take it from an input.");
    const hours = f.hours.startsWith("@") ? { input: f.hours.slice(1) } : whole(f.hours, "The window in hours", problems, 1, 24 * 90);
    config = { metric: f.metric, unit: slotOf(f.unit), hours };
  } else {
    if (!f.source) problems.push("Pick the dataset it reads.");
    if (f.fields.length === 0) problems.push("Pick at least one column to return.");
    config = { dataset: f.source, columns: f.fields.map((c) => c.property), where: filters("column").map((w) => ({ column: w.on, equals: w.equals })), limit: whole(f.limit, "The number of rows listed", problems, 1, 50) };
  }
  return { draft: { label: f.label.trim(), description: f.description.trim(), inputs, block: f.block, config, active: f.active }, problems: Array.from(new Set(problems)) };
}

/** What a trial sends for the inputs a person filled in: a number as a number, an empty box as nothing. */
export function trialInput(inputs: readonly FunctionInput[], filled: Readonly<Record<string, string>>): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const i of inputs) {
    const v = (filled[i.name] ?? "").trim();
    if (v === "") continue;
    out[i.name] = i.kind === "number" ? Number(v.replace(",", ".")) : v;
  }
  return out;
}

// ---------------------------------------------------------------------------
// What a function is used by.
//
// A function is declared once and read in more than one place: an action type
// names it for its size, the Network page runs a formula again when the
// forecast it reads moves, and the analyst is offered every one that is on.
// The list says which, so that a person who changes a formula knows what
// changes with it. Nothing here is guessed from a name: a use is a reference
// another declaration holds, or a value the formula itself reads.
// ---------------------------------------------------------------------------

export type FunctionUse = "size" | "follow" | "analyst";

/** The groups of the list, in the order they are shown. */
export const USES: { use: FunctionUse; title: string; says: string }[] = [
  { use: "size", title: "Size an action", says: "An action type names it: what it returns is how many units or patients the action is counted for." },
  { use: "follow", title: "Follow a forecast", says: "A formula that reads what a shown model forecasts: the Network page runs it again at the hour aimed at." },
  { use: "analyst", title: "Read by the analyst", says: "A reading tool the analyst is offered. Nothing else of the project names it." },
];

export interface FunctionUses {
  /** The action types sized by it, by name. Null: the action types could not be read, so nothing is said of them. */
  sizes: string[] | null;
  /** The measures whose forecast it reads, by key, each once. */
  follows: string[];
}

/** What an action type says of its size: the function it names, by key. */
export type Sizer = { name: string; sizedBy: string | null };

export function usesOf(t: FunctionType, actions: readonly Sizer[] | null): FunctionUses {
  const follows = t.block === "formula" ? Array.from(new Set(t.config.values.flatMap((v) => (readsMeasure(v) && v.at === "ahead" ? [v.measure] : [])))) : [];
  return { sizes: actions ? actions.filter((a) => a.sizedBy === t.key).map((a) => a.name) : null, follows };
}

/** The group a function is listed under: the first of its uses, in the order of the groups. */
export function useOf(u: FunctionUses): FunctionUse {
  if (u.sizes && u.sizes.length > 0) return "size";
  return u.follows.length > 0 ? "follow" : "analyst";
}

export interface UseGroup {
  use: FunctionUse;
  title: string;
  says: string;
  types: FunctionType[];
}

/** The functions of a project by what they are used by: each listed once, in the order of the project's list. A group with nothing in it is left out. */
export function groupedByUse(types: readonly FunctionType[], actions: readonly Sizer[] | null): UseGroup[] {
  return USES.map((g) => ({ ...g, types: types.filter((t) => useOf(usesOf(t, actions)) === g.use) })).filter((g) => g.types.length > 0);
}

/** What a formula is held against, as its card says it. Null when nothing. */
export function heldSaid(t: Partial<Pick<FunctionType, "block" | "config">>): string | null {
  const held = t.block === "formula" ? ((t.config as { held?: HeldConfig | null }).held ?? null) : null;
  if (!held) return null;
  const what = held.kind === "staff" ? "the staff each hospital plans on a shift" : "the stock each hospital has";
  return `Held against ${what}: read on the Network page, under “Staff and supplies”.`;
}

const quoted = (names: readonly string[]): string => names.map((n) => `« ${n} »`).join(", ");

/**
 * What a function is used by, one sentence per use. A function that is
 * switched off is used by nothing: the sentence says what is left without it.
 */
export function usedByLines(t: Pick<FunctionType, "active"> & Partial<Pick<FunctionType, "block" | "config">>, u: FunctionUses, measureLabel: (key: string) => string): string[] {
  const lines: string[] = [];
  if (u.sizes === null) lines.push("The action types could not be read, so it is not said here whether an action is sized by it.");
  else if (u.sizes.length > 0) {
    const named = `${u.sizes.length === 1 ? "the action" : "the actions"} ${quoted(u.sizes)}`;
    lines.push(t.active ? `Used by ${named}.` : `Named by ${named}, which ${u.sizes.length === 1 ? "has" : "have"} no figure while it is switched off.`);
  }
  if (u.follows.length > 0) {
    const of = u.follows.map(measureLabel).join(", ");
    lines.push(t.active ? `Follows the forecast of ${of}: read on the Network page, under “What follows”.` : `Reads the forecast of ${of}, and is not shown on the Network page while it is switched off.`);
  }
  const held = heldSaid(t);
  if (held && t.active) lines.push(held);
  if (t.active) lines.push(lines.length === 0 || (u.sizes === null && u.follows.length === 0) ? "A reading tool of the analyst." : "Also a reading tool of the analyst.");
  return lines;
}

/** The numbers a formula assumes, as its card says them: "patients_per_nurse = 5". Empty for any other block. */
export function assumedOf(t: FunctionType): string[] {
  return t.block === "formula" ? t.config.values.filter(isAssumed).map((v) => `${v.name} = ${v.assumed}`) : [];
}

/** The formula as it is written, for a card. Null for a block that is not a formula. */
export const formulaOf = (t: FunctionType): string | null => (t.block === "formula" ? t.config.expression : null);

// ---------------------------------------------------------------------------
// A trial, read by a person.
//
// A formula that reads the twin says what each of its names rests on. A trial
// shows that as a person reads it: the result, then each name with its value
// and whether it was measured, forecast or assumed. What rests on a forecast
// is a forecast, and is never shown as measured.
// ---------------------------------------------------------------------------

export type RestIs = "measured" | "forecast" | "assumed" | "read";

export interface TrialName {
  name: string;
  value: number;
  is: RestIs;
  /** Where the value comes from: how old the reading is, the forecast's range and model, what an assumed number stands for. */
  detail: string;
}

export interface TrialSaid {
  value: number | null;
  /** The two ends of the result's range, when it rests on a forecast. */
  low: number | null;
  high: number | null;
  /** The weakest thing the result rests on: a forecast, else an assumed number, else readings. Null: objects only. */
  basis: "forecast" | "assumed" | "measured" | null;
  /** The instant the forecast is read for. */
  forAt: string | null;
  site: string | null;
  names: TrialName[];
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const aText = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
/** A number as a person reads it: no more than two decimals. */
export const figure = (v: number): string => v.toLocaleString("en-US", { maximumFractionDigits: 2 });

/** How long ago a reading was taken: "just now", "12 min ago", "3 h ago", "2 days ago". */
export function agoText(seconds: number): string {
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 48 * 3600) return `${Math.floor(seconds / 3600)} h ago`;
  return `${Math.floor(seconds / 86_400)} days ago`;
}

const CLOCK: Intl.DateTimeFormatOptions = { weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false };
/** An instant on the clock of the person looking: "Fri 07:29". `timeZone` is for tests. */
export const clockOf = (iso: string, timeZone?: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("en-CA", { ...CLOCK, timeZone }).replace(",", "");
};

/**
 * What a trial of a formula returned, as a person reads it. Null when the
 * result does not say what it rests on: another block, a formula over objects
 * alone, or a shape this screen does not know. The raw result is then all
 * there is to show.
 */
export function trialSaid(t: FunctionType, result: unknown, timeZone?: string): TrialSaid | null {
  if (t.block !== "formula" || typeof result !== "object" || result === null) return null;
  const r = result as Record<string, unknown>;
  if (!Array.isArray(r.rests_on)) return null;
  const names: TrialName[] = [];
  for (const raw of r.rests_on as unknown[]) {
    if (typeof raw !== "object" || raw === null) return null;
    const x = raw as Record<string, unknown>;
    const name = aText(x.name);
    const value = num(x.value);
    if (name === null || value === null) return null;
    if (x.is === "measured") {
      const age = num(x.read_seconds_ago);
      names.push({ name, value, is: "measured", detail: age === null ? "the latest reading" : `read ${agoText(age)}` });
    } else if (x.is === "forecast") {
      const [low, high] = [num(x.low), num(x.high)];
      const made = aText(x.made_at);
      const from = [aText(x.model), made ? `made ${clockOf(made, timeZone)}` : null].filter(Boolean).join(", ");
      names.push({ name, value, is: "forecast", detail: [low !== null && high !== null ? `${figure(low)} to ${figure(high)}` : null, from || null].filter(Boolean).join(" · ") });
    } else if (x.is === "assumed") {
      names.push({ name, value, is: "assumed", detail: aText(x.says) ?? "no source given" });
    } else if (x.is === "read") {
      names.push({ name, value, is: "read", detail: aText(x.read_from) ?? "" });
    } else return null;
  }
  const has = (is: RestIs) => names.some((n) => n.is === is);
  return {
    value: num(r[t.config.as]),
    low: num(r[`${t.config.as}_low`]),
    high: num(r[`${t.config.as}_high`]),
    basis: has("forecast") ? "forecast" : has("assumed") ? "assumed" : has("measured") ? "measured" : null,
    forAt: aText(r.for),
    site: aText(r.site),
    names,
  };
}
