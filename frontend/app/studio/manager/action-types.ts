import type { ActionEffect, ActionType, ActionTypeDraft, Stated, TwinOffer } from "../analyst-api";

// ---------------------------------------------------------------------------
// Action types, as the ontology manager words and edits them. No screen here.
//
// An action type is something the establishment can do in a project: what it
// changes, within what bounds, in how many hours, what gives its size, which
// measure of a site that size is counted in, and who can approve it. The server holds the rules; this file says a type in
// sentences, and turns what a person fills in into what the server reads.
//
// Four effects are what a run applies: the analyst tests them. Three are
// listed and never run: a release, staff or supplies added, and something the
// twin does not hold. They carry a delay and an approver, and the last never
// carries a number.
//
// Nothing here is typed by name: an activity, a layer, a site, a response, a
// function or a measure is picked from what the project declares (`TwinOffer`).
// ---------------------------------------------------------------------------

export const EFFECTS: { key: ActionEffect; label: string; says: string; runs: boolean }[] = [
  { key: "capacity", label: "Capacity", says: "Units of an activity added or closed at a site, from a day until the end of the run.", runs: true },
  { key: "measure", label: "Measure", says: "Contact layers the twin declares, scaled in some catchments for some days.", runs: true },
  { key: "transfer", label: "Transfer", says: "Waiting patients sent each day from one site to another, along a transfer route the twin holds.", runs: true },
  { key: "response", label: "Recorded response", says: "Rules the engine evaluates at every step: a response of the library, or one the engine writes itself.", runs: true },
  {
    key: "release",
    label: "Release",
    says: "Patients leave their place sooner: a discharge brought forward, a move up to a ward. Listed with its delay and who can approve it. The simulation engine cannot run it. It is counted on a forecast once a measure is chosen below.",
    runs: false,
  },
  {
    key: "supply",
    label: "Staff or supplies",
    says: "People added to a shift, or a quantity brought to a stock. Counted on the Network page against what will be missing; the occupancy stays as it is.",
    runs: false,
  },
  {
    key: "unmodelled",
    label: "No figure",
    says: "Something the twin does not hold. Listed with its delay and who can approve it, never with a number: no run can say what it does.",
    runs: false,
  },
];

export const effectLabel = (effect: ActionEffect): string => EFFECTS.find((e) => e.key === effect)!.label;
/** Whether a run can apply that kind of change. A type it cannot apply is listed, never tested. */
export const effectRuns = (effect: ActionEffect): boolean => EFFECTS.find((e) => e.key === effect)!.runs;

/** The effects whose changes have a size a function can give: units, patients a day, patients. */
export const SIZED: readonly ActionEffect[] = ["capacity", "transfer", "release", "supply"];

/** The longest delay a type can declare, in hours: a year. */
export const LEAD_HOURS_MAX = 365 * 24;

const days = (n: number): string => `${n} day${n === 1 ? "" : "s"}`;
const some = (names: string[], most = 4): string => (names.length <= most ? names.join(", ") : `${names.slice(0, most).join(", ")} and ${names.length - most} more`);
const nameOf = (list: readonly { id: string; name: string }[] | undefined, id: string): string => list?.find((x) => x.id === id)?.name ?? id;
/** The line that says which measure of a site a size is counted in. Nothing is said of a type that names none. */
const countedIn = (measure: string | null | undefined, offer: TwinOffer | null): string[] =>
  measure ? [`Counted on a forecast in “${offer?.measures?.find((m) => m.key === measure)?.label ?? measure}”`] : [];

/** A range of units in words. Negative units are units closed. */
export function unitsText(min: number | null, max: number | null): string {
  if (min === null && max === null) return "any number of units";
  if (min !== null && max !== null) return min === max ? `${min} units` : `${min} to ${max} units`;
  return min !== null ? `${min} units or more` : `${max} units or fewer`;
}

/**
 * The bounds of an action type, one short line each, in the order a person
 * would say them. An unbounded type says so in one line. Something the twin
 * does not hold has no bound to say: what it lacks is said apart.
 */
export function boundsLines(t: ActionType, offer: TwinOffer | null): string[] {
  const lines: string[] = [];
  if (t.effect === "capacity") {
    const b = t.bounds;
    lines.push(b.activity ? `On ${b.activity}` : "On any activity a site provides");
    if (b.minUnits !== null || b.maxUnits !== null) lines.push(unitsText(b.minUnits, b.maxUnits));
    lines.push(b.sites === null ? "At any site that provides it" : `At ${some(b.sites.map((id) => nameOf(offer?.sites, id)))}`);
    if (b.mode) lines.push(`Opened in mode “${b.mode}” of the price list`);
    lines.push(...countedIn(b.measure, offer));
  } else if (t.effect === "measure") {
    const b = t.bounds;
    lines.push(b.layers === null ? "On any contact layer the twin declares" : b.layers.map((l) => `${l.layer}, factor ${l.minFactor} to ${l.maxFactor}`).join(" · "));
    if (b.maxDays !== null) lines.push(`${days(b.maxDays)} at most`);
    lines.push(b.catchments === null ? "In any catchment, or all of them" : `In ${some(b.catchments.map((id) => nameOf(offer?.catchments, id)))}`);
  } else if (t.effect === "transfer") {
    const b = t.bounds;
    if (b.maxPerDay !== null) lines.push(`${b.maxPerDay} patient${b.maxPerDay === 1 ? "" : "s"} a day at most`);
    lines.push(b.from === null ? "From any site a route leaves" : `From ${some(b.from.map((id) => nameOf(offer?.sites, id)))}`);
    lines.push(b.to === null ? "To any site a route reaches" : `To ${some(b.to.map((id) => nameOf(offer?.sites, id)))}`);
    lines.push(...countedIn(b.measure, offer));
  } else if (t.effect === "response") {
    const allowed = t.bounds.responses;
    lines.push(allowed === null ? "Any recorded response" : `Only ${some(allowed.map((id) => nameOf(offer?.responses, id)))}`);
  } else if (t.effect === "release") {
    const b = t.bounds;
    lines.push(b.activity ? `On ${b.activity}` : "On any activity a site provides");
    if (b.maxPatients !== null) lines.push(`${b.maxPatients} patient${b.maxPatients === 1 ? "" : "s"} at most`);
    lines.push(b.sites === null ? "At any site that provides it" : `At ${some(b.sites.map((id) => nameOf(offer?.sites, id)))}`);
    lines.push(...countedIn(b.measure, offer));
  } else if (t.effect === "supply") {
    const b = t.bounds;
    const to = offer?.functions?.find((f) => f.key === b.supply);
    lines.push(`Adds to “${to?.label ?? b.supply ?? "nothing yet"}”`);
    if (b.maxAmount !== null) lines.push(`${b.maxAmount} at most`);
    if (to?.held === "staff") lines.push(b.every ? "On every shift that starts once it is ready" : "On the one shift furthest short");
    lines.push(b.sites === null ? "At any site" : `At ${some(b.sites.map((id) => nameOf(offer?.sites, id)))}`);
  }
  return lines;
}

/** A delay in words: whole days as days, anything else in hours. */
export function delayText(hours: number): string {
  if (hours > 0 && hours % 24 === 0) return days(hours / 24);
  return `${hours} hour${hours === 1 ? "" : "s"}`;
}

/** What the list says of a type's delay. Null: it declares none, which is not the same as ready at once. */
export function delayLabel(t: ActionType): string | null {
  const hours = t.leadHours ?? null;
  if (hours === null) return null;
  return hours === 0 ? "Ready at once" : `Takes ${delayText(hours)}`;
}

/**
 * Where a type's size comes from, in one line. Null for a type that has no
 * size a function could give: a measure, a recorded response.
 */
export function sizeLabel(t: ActionType, offer: TwinOffer | null): string | null {
  if (t.effect === "unmodelled") return "Listed with its delay, never with a number";
  if (!SIZED.includes(t.effect)) return null;
  const key = t.sizedBy ?? null;
  if (key !== null) return `Sized by “${offer?.functions?.find((f) => f.key === key)?.label ?? key}”`;
  // Without a function the size is what the bounds say, and a type that bounds nothing declares none.
  const declared =
    t.effect === "capacity" ? t.bounds.minUnits !== null || t.bounds.maxUnits !== null : t.effect === "transfer" ? t.bounds.maxPerDay !== null : t.effect === "supply" ? t.bounds.maxAmount !== null : t.effect === "release" && t.bounds.maxPatients !== null;
  return declared ? "No function: the size is the one declared" : "No function, and no size declared";
}

/** What the list says beside a type's name. */
export function standingOf(t: ActionType): "built-in" | "built-in, changed here" | "this project's" {
  return !t.builtIn ? "this project's" : t.declared ? "built-in, changed here" : "built-in";
}

// --- the form -----------------------------------------------------------------

/**
 * What a person fills in. Numbers are kept as the text typed, so an empty box
 * is "no bound" and not a zero.
 */
export interface ActionForm {
  name: string;
  description: string;
  effect: ActionEffect;
  approver: string;
  /** The time before it can apply, as typed, and what it is counted in. */
  lead: string;
  leadUnit: "hours" | "days";
  /** The key of the function that gives its size; "": none. */
  sizedBy: string;
  /** The key of the measure of a site its size is counted in on a forecast; "": it is not counted on one. */
  measure: string;
  /** The staff it keeps busy while it is in place: a formula held against what is planned, and how many. */
  uses: { supply: string; amount: string }[];
  /** Where its figures come from; "": nobody said. */
  stated: Stated | "";
  active: boolean;
  // capacity, and a release for the first and the fourth
  activity: string;
  minUnits: string;
  maxUnits: string;
  sites: string[] | null;
  mode: string;
  // measure
  layers: { layer: string; minFactor: string; maxFactor: string }[] | null;
  maxDays: string;
  catchments: string[] | null;
  // transfer
  maxPerDay: string;
  from: string[] | null;
  to: string[] | null;
  // response
  responses: string[] | null;
  // release
  maxPatients: string;
  // staff or supplies
  supply: string;
  maxAmount: string;
  every: boolean;
  // something the twin does not hold
  lacks: string;
}

const text = (n: number | null): string => (n === null ? "" : String(n));

export function blankForm(effect: ActionEffect = "capacity"): ActionForm {
  return {
    name: "",
    description: "",
    effect,
    approver: "",
    lead: "",
    leadUnit: "hours",
    sizedBy: "",
    measure: "",
    uses: [],
    stated: "",
    active: true,
    activity: "",
    minUnits: "",
    maxUnits: "",
    sites: null,
    mode: "",
    layers: null,
    maxDays: "",
    catchments: null,
    maxPerDay: "",
    from: null,
    to: null,
    responses: null,
    maxPatients: "",
    supply: "",
    maxAmount: "",
    every: false,
    lacks: "",
  };
}

/**
 * The same form for another effect: what a type is keeps, what it bounds starts
 * again. The function and the measure a size is counted in stay only where a
 * size still means something.
 */
export function withEffect(f: ActionForm, effect: ActionEffect): ActionForm {
  return {
    ...blankForm(effect),
    name: f.name,
    description: f.description,
    approver: f.approver,
    lead: f.lead,
    leadUnit: f.leadUnit,
    sizedBy: SIZED.includes(effect) ? f.sizedBy : "",
    measure: SIZED.includes(effect) ? f.measure : "",
    uses: f.uses,
    stated: f.stated,
    active: f.active,
  };
}

export function formOf(t: ActionType): ActionForm {
  const hours = t.leadHours ?? null;
  // Whole days are shown in days, as they were typed; anything else in hours.
  const inDays = hours !== null && hours > 0 && hours % 24 === 0;
  const f: ActionForm = {
    ...blankForm(t.effect),
    name: t.name,
    description: t.description,
    approver: t.approver,
    lead: hours === null ? "" : String(inDays ? hours / 24 : hours),
    leadUnit: inDays ? "days" : "hours",
    sizedBy: t.sizedBy ?? "",
    uses: (t.uses ?? []).map((u) => ({ supply: u.supply, amount: String(u.amount) })),
    stated: t.stated ?? "",
    active: t.active,
  };
  if (t.effect === "capacity") return { ...f, activity: t.bounds.activity ?? "", minUnits: text(t.bounds.minUnits), maxUnits: text(t.bounds.maxUnits), sites: t.bounds.sites, mode: t.bounds.mode ?? "", measure: t.bounds.measure ?? "" };
  if (t.effect === "measure") {
    return {
      ...f,
      layers: t.bounds.layers ? t.bounds.layers.map((l) => ({ layer: l.layer, minFactor: String(l.minFactor), maxFactor: String(l.maxFactor) })) : null,
      maxDays: text(t.bounds.maxDays),
      catchments: t.bounds.catchments,
    };
  }
  if (t.effect === "transfer") return { ...f, maxPerDay: text(t.bounds.maxPerDay), from: t.bounds.from, to: t.bounds.to, measure: t.bounds.measure ?? "" };
  if (t.effect === "release") return { ...f, activity: t.bounds.activity ?? "", maxPatients: text(t.bounds.maxPatients), sites: t.bounds.sites, measure: t.bounds.measure ?? "" };
  if (t.effect === "supply") return { ...f, supply: t.bounds.supply ?? "", maxAmount: text(t.bounds.maxAmount), every: t.bounds.every, sites: t.bounds.sites };
  if (t.effect === "unmodelled") return { ...f, lacks: t.bounds.lacks ?? "" };
  return { ...f, responses: t.bounds.responses };
}

/** A box read as a number: empty is no bound, anything else has to be a number. */
function numberIn(box: string, what: string, problems: string[], whole = true, empty = "no bound"): number | null {
  const s = box.trim();
  if (s === "") return null;
  const n = Number(s.replace(",", "."));
  if (!Number.isFinite(n) || (whole && !Number.isInteger(n))) {
    problems.push(`${what} has to be a ${whole ? "whole " : ""}number, or left empty for ${empty}.`);
    return null;
  }
  return n;
}

/**
 * What the server is sent for a form, or what to correct first.
 *
 * The server checks everything again. These are the mistakes a person can be
 * told about before a round trip.
 */
export function draftOf(f: ActionForm): { draft: ActionTypeDraft; problems: string[] } {
  const problems: string[] = [];
  if (!f.name.trim()) problems.push("Give the action type a name, in your own words.");
  const lead = numberIn(f.lead, "The time before it can apply", problems, true, "no delay");
  if (lead !== null && lead < 0) problems.push("The time before it can apply cannot be negative.");
  const leadHours = lead === null ? null : f.leadUnit === "days" ? lead * 24 : lead;
  if (leadHours !== null && leadHours > LEAD_HOURS_MAX) problems.push("The time before it can apply is a year at most.");
  let bounds: Record<string, unknown> = {};
  if (f.effect === "capacity") {
    const minUnits = numberIn(f.minUnits, "The fewest units", problems);
    const maxUnits = numberIn(f.maxUnits, "The most units", problems);
    if (minUnits !== null && maxUnits !== null && minUnits > maxUnits) problems.push(`The fewest units (${minUnits}) is above the most (${maxUnits}).`);
    if (f.sites !== null && f.sites.length === 0) problems.push("Pick at least one site, or allow any site.");
    bounds = { activity: f.activity || null, minUnits, maxUnits, sites: f.sites, mode: f.mode || null, measure: f.measure || null };
  } else if (f.effect === "measure") {
    const layers =
      f.layers === null
        ? null
        : f.layers.map((l) => {
            const minFactor = numberIn(l.minFactor, `The lowest factor on ${l.layer}`, problems, false) ?? 0;
            const maxFactor = numberIn(l.maxFactor, `The highest factor on ${l.layer}`, problems, false) ?? 1;
            if (minFactor > maxFactor) problems.push(`On ${l.layer}, the lowest factor (${minFactor}) is above the highest (${maxFactor}).`);
            if (minFactor < 0 || maxFactor > 5) problems.push(`On ${l.layer}, a factor stays between 0 and 5.`);
            return { layer: l.layer, minFactor, maxFactor };
          });
    if (layers !== null && layers.length === 0) problems.push("Pick at least one contact layer, or allow any layer.");
    const maxDays = numberIn(f.maxDays, "The most days", problems);
    if (maxDays !== null && maxDays < 1) problems.push("A measure lasts at least one day.");
    if (f.catchments !== null && f.catchments.length === 0) problems.push("Pick at least one catchment, or allow any catchment.");
    bounds = { layers, maxDays, catchments: f.catchments };
  } else if (f.effect === "transfer") {
    const maxPerDay = numberIn(f.maxPerDay, "The most patients a day", problems);
    if (maxPerDay !== null && maxPerDay < 1) problems.push("A transfer sends at least one patient a day.");
    if (f.from !== null && f.from.length === 0) problems.push("Pick at least one site to send from, or allow any.");
    if (f.to !== null && f.to.length === 0) problems.push("Pick at least one site to send to, or allow any.");
    bounds = { maxPerDay, from: f.from, to: f.to, measure: f.measure || null };
  } else if (f.effect === "release") {
    const maxPatients = numberIn(f.maxPatients, "The most patients", problems);
    if (maxPatients !== null && maxPatients < 1) problems.push("A release frees at least one place.");
    if (f.sites !== null && f.sites.length === 0) problems.push("Pick at least one site, or allow any site.");
    bounds = { activity: f.activity || null, maxPatients, sites: f.sites, measure: f.measure || null };
  } else if (f.effect === "supply") {
    const maxAmount = numberIn(f.maxAmount, "How much it adds", problems);
    if (!f.supply) problems.push("Pick the staff or the stock it adds to.");
    if (maxAmount !== null && maxAmount < 1) problems.push("It adds at least one.");
    if (maxAmount === null && !f.sizedBy) problems.push("Say how much it adds, or pick the function that gives it.");
    if (f.sites !== null && f.sites.length === 0) problems.push("Pick at least one site, or allow any site.");
    bounds = { supply: f.supply || null, maxAmount, every: f.every, sites: f.sites };
  } else if (f.effect === "unmodelled") {
    bounds = { lacks: f.lacks.trim() };
  } else {
    if (f.responses !== null && f.responses.length === 0) problems.push("Pick at least one recorded response, or allow any.");
    bounds = { responses: f.responses };
  }
  if (f.uses.some((u) => !u.supply || !/^[1-9]\d*$/.test(u.amount.trim()))) problems.push("For the staff it takes, pick which and say how many, a whole number from 1.");
  if (new Set(f.uses.map((u) => u.supply)).size < f.uses.length) problems.push("The same staff is named twice: keep one line, with the whole number.");
  return {
    draft: {
      name: f.name.trim(),
      description: f.description.trim(),
      effect: f.effect,
      bounds,
      leadHours,
      sizedBy: SIZED.includes(f.effect) ? f.sizedBy || null : null,
      approver: f.approver.trim(),
      uses: f.uses.map((u) => ({ supply: u.supply, amount: Number(u.amount) })),
      stated: f.stated || null,
      active: f.active,
    },
    problems,
  };
}

/** The staff a type can keep busy: the formulas of the project held against what a hospital plans. */
export const staffOf = (offer: TwinOffer | null): { key: string; label: string }[] => (offer?.functions ?? []).filter((f) => f.active && f.held === "staff").map((f) => ({ key: f.key, label: f.label }));

/** "Takes 2 of “Nurses needed” while it is in place", one line for each. */
export const usesLines = (t: Pick<ActionType, "uses">, offer: TwinOffer | null): string[] => (t.uses ?? []).map((u) => `Takes ${u.amount} of “${offer?.functions.find((f) => f.key === u.supply)?.label ?? u.supply}” while it is in place`);

/** The modes the price list holds for what a capacity type changes: for one activity, or for any. */
export function modesFor(offer: TwinOffer | null, activity: string): { mode: string; leadDays: number }[] {
  if (!offer) return [];
  const held = activity ? (offer.modes[activity] ?? []) : Object.values(offer.modes).flat();
  const seen = new Map<string, number>();
  for (const m of held) seen.set(m.mode, Math.min(seen.get(m.mode) ?? m.leadDays, m.leadDays));
  return Array.from(seen, ([mode, leadDays]) => ({ mode, leadDays }));
}

/**
 * The functions a type can be sized by: those of the project that return one
 * value, or one value per site. The one a type already names stays on the list
 * whatever became of it, with what became of it, so it is never dropped by
 * opening the form.
 */
export function sizersFor(offer: TwinOffer | null, current: string): { key: string; label: string; note: string | null }[] {
  const all = offer?.functions ?? [];
  const out = all
    .filter((f) => f.givesSize || f.key === current)
    .map((f) => ({ key: f.key, label: f.label, note: !f.givesSize ? "does not return a size" : !f.active ? "switched off" : null }));
  if (current && !all.some((f) => f.key === current)) {
    out.push({ key: current, label: current, note: offer ? "not in this project any more" : "not listed: the twin could not be read" });
  }
  return out;
}

/**
 * The measures a size can be counted in: those of the twin that are a count.
 * A ratio is not one of them, since units or patients cannot be added to a
 * percentage. The one a type already names stays on the list whatever became
 * of it, with what became of it.
 */
export function measuresFor(offer: TwinOffer | null, current: string): { key: string; label: string; note: string | null }[] {
  const all = offer?.measures ?? [];
  const out = all.filter((m) => m.counts || m.key === current).map((m) => ({ key: m.key, label: m.label, note: m.counts ? null : "not a count: a size cannot be counted in it" }));
  if (current && !all.some((m) => m.key === current)) {
    out.push({ key: current, label: current, note: offer ? "not a measure of the twin any more" : "not listed: the twin could not be read" });
  }
  return out;
}

/**
 * The staff and the stocks an action can add to: the formulas of the project
 * held against what each hospital has. The one a type already names stays on
 * the list whatever became of it.
 */
export function suppliesFor(offer: TwinOffer | null, current: string): { key: string; label: string; held: "staff" | "stock" | null }[] {
  const all = offer?.functions ?? [];
  const out = all.filter((f) => f.held || f.key === current).map((f) => ({ key: f.key, label: f.label, held: f.held ?? null }));
  return current && !all.some((f) => f.key === current) ? [...out, { key: current, label: current, held: null }] : out;
}

/** What a size is counted in, in the words of each effect that has one. */
export const COUNTED_SAYS: Record<"capacity" | "transfer" | "release", string> = {
  capacity: "Its units are added to that measure of the site.",
  transfer: "Its patients are taken from that measure of the site they leave.",
  release: "Its patients are taken from that measure of the site.",
};

// ---------------------------------------------------------------------------
// What the hours of notice buy.
//
// A peak seen N hours ahead leaves open only the actions that can be in place
// within N hours. The delays are the ones the project declared; the notice is
// a supposition a person picks, never a forecast. The Network page sets the
// same list against the forecast of a site (`command/site-levers.ts`).
// ---------------------------------------------------------------------------

/** The notices offered, in hours. */
export const NOTICES: readonly number[] = [1, 3, 6, 12, 24, 48];

export interface NoticeRow {
  key: string;
  name: string;
  /** "Ready at once", "Takes 3 hours": the delay as the project declared it. */
  delay: string;
  inTime: boolean;
  /** "Ready 3 hours before the peak", "Ready as the peak begins", "Ready 6 hours after the peak begins". */
  says: string;
  /** The share of the track its delay covers, from the decision: 0 to 1. */
  bar: number;
}

export interface NoticeBoard {
  /** The types switched on that declare a delay, soonest first. */
  rows: NoticeRow[];
  /** The names of those switched on that declare none: nothing says when they would be in place. */
  undated: string[];
  /** How many of the rows can be in place when the peak begins. */
  inTime: number;
  /** Where the supposed peak stands on the track, from the decision: 0 to 1. */
  peakAt: number;
  /** The fewest hours of notice that leave every dated action open. Null when none is dated. */
  allOpenAt: number | null;
}

/**
 * The action types switched on, set against a peak supposed `noticeHours`
 * after a decision taken now. In time means in place when the peak begins, at
 * the latest. The track runs a little past the longer of the notice and the
 * longest delay, and never past three times the notice: a type that takes a
 * month would flatten every other bar.
 */
export function noticeBoard(types: readonly ActionType[], noticeHours: number): NoticeBoard {
  const on = types.filter((t) => t.active);
  const lead = (t: ActionType): number | null => t.leadHours ?? null;
  const dated = on.filter((t) => lead(t) !== null).sort((a, b) => lead(a)! - lead(b)! || a.name.localeCompare(b.name));
  const longest = dated.length ? lead(dated[dated.length - 1]!)! : null;
  const track = Math.max(Math.min(Math.max(noticeHours, longest ?? 0) * 1.1, noticeHours * 3), 1);
  const rows = dated.map((t): NoticeRow => {
    const hours = lead(t)!;
    const inTime = hours <= noticeHours;
    const says = !inTime
      ? `Ready ${delayText(hours - noticeHours)} after the peak begins`
      : hours === noticeHours
        ? "Ready as the peak begins"
        : `Ready ${delayText(noticeHours - hours)} before the peak`;
    return { key: t.key, name: t.name, delay: delayLabel(t)!, inTime, says, bar: Math.min(1, hours / track) };
  });
  return {
    rows,
    undated: on.filter((t) => lead(t) === null).map((t) => t.name),
    inTime: rows.filter((r) => r.inTime).length,
    peakAt: Math.min(1, noticeHours / track),
    allOpenAt: longest,
  };
}

/** How many of the dated actions a notice leaves open, in a sentence. */
export function noticeCount(board: Pick<NoticeBoard, "rows" | "inTime">, noticeHours: number): string {
  const n = board.rows.length;
  const notice = `With ${delayText(noticeHours)} of notice`;
  if (n === 1) return board.inTime === 1 ? `${notice}, the one dated action can be in place before the peak.` : `${notice}, the one dated action cannot be in place before the peak.`;
  if (board.inTime === n) return `${notice}, all ${n} dated actions can be in place before the peak.`;
  if (board.inTime === 0) return `${notice}, none of the ${n} dated actions can be in place before the peak.`;
  return `${notice}, ${board.inTime} of the ${n} dated actions can be in place before the peak.`;
}

/** The notice that leaves the whole list open, in a sentence. Null when no action is dated. */
export function allOpenText(board: Pick<NoticeBoard, "allOpenAt">): string | null {
  if (board.allOpenAt === null) return null;
  return board.allOpenAt === 0 ? "Every dated action is ready at once." : `The whole list stays open from ${delayText(board.allOpenAt)} of notice.`;
}
