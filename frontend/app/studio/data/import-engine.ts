/**
 * A file, from its rows to what enters Obscyro.
 *
 * All of it runs in the browser, on the person's computer. A file of patient
 * records is read here, its identifying columns are locked here, and it is
 * counted here: what leaves is totals. The server and the model are sent a
 * description of the columns (`describe`), never a row.
 *
 * Rules, not a model, decide what is locked. The agent works from the same rows
 * through `file-agent.ts`; this file is also the way by hand, without a model.
 */

export type Row = Record<string, string>;
export type Kind = "number" | "date" | "code" | "text" | "empty";
export type Role = "hospital" | "when" | "age" | "category" | "number";
/** passed: every check held. ask: only a person can tell. ok: confirmed. out: left out. locked: identifies a person. */
export type State = "passed" | "ask" | "ok" | "out" | "locked";

/** What the software measured on a column. It never changes. */
export interface Column {
  name: string;
  kind: Kind;
  filled: number;
  distinct: number;
  /** How a slashed date is written, once one value settles it. */
  order: "ymd" | "dmy" | "mdy" | null;
  codes: { code: string; rows: number }[];
  /** Why it identifies a person; null when it does not. */
  identity: string | null;
}

/** How a column enters. This is what a person changes by hand. */
export interface Field {
  state: State;
  label: string;
  role: Role | null;
  group: string | null;
  means: Record<string, string>;
  /** Why it stands as it does, in a sentence the screen shows. */
  note: string;
}
export type Fields = Record<string, Field>;

export interface Step {
  t: string;
  by: string;
  fields: Fields;
  people: boolean | null;
}

export interface Draft {
  file: string;
  rows: Row[];
  columns: Column[];
  fields: Fields;
  /** Whether a row is one person. Null until it is known. */
  people: boolean | null;
  /** Known from the columns, so not a question. */
  peopleKnown: boolean;
  steps: Step[];
  at: number;
}

/** Fewer people than this in a cell, and the cell is not shown. */
export const MIN_CELL = 5;
export const GROUPS: Record<"when" | "age", { id: string; label: string }[]> = {
  when: [
    { id: "day", label: "By day" },
    { id: "month", label: "By month" },
    { id: "whole", label: "Whole file" },
  ],
  age: [
    { id: "wide", label: "Wide groups" },
    { id: "10", label: "By 10 years" },
    { id: "5", label: "By 5 years" },
  ],
};
export const ROLE_LABEL: Record<Role, string> = { hospital: "Hospital", when: "Date", age: "Age", category: "Category", number: "Number" };

const flat = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** "dateNaissance", "date_naiss", "Date de naissance": the same words. */
const words = (name: string) => flat(name.replace(/([a-z])([A-Z])/g, "$1 $2")).split(/[^a-z0-9]+/).filter(Boolean);

// ---------------------------------------------------------------------------
// What identifies a person.
// ---------------------------------------------------------------------------

const PLACE = /^(install|hopita|hospita|etabliss|site|facilit|centre|center|clini|unit|service|ville|city|region|station|muni)/;
const ID_WORD: [RegExp, string][] = [
  [/^(nom|noms|prenom|prenoms|name|names|firstname|lastname|surname|fullname)$/, "A name"],
  [/^(ramq|nam|nas|nss|sin|ssn|medicare|assurance)$/, "A health or social number"],
  [/^(tel|telephone|phone|cell|mobile|courriel|email|mail)$/, "A way to reach someone"],
  [/^(adresse|address|rue|street|postal|postaux|zip|zipcode|postcode|codepostal|cp)$/, "Where someone lives"],
  [/^(mrn|dossier|patient|patientid|usager|chart)$/, "A record number"],
];
const SOCIAL = /(^| )(social (security|insurance)|(securite|assurance) sociale)( |$)/;
/** One caregiver. The plural is left alone: "medecins" counts them. */
const CAREGIVER = /^(medecin|docteur|chirurgien|chirurgienne|praticien|praticienne|infirmier|infirmiere|doctor|physician|surgeon|provider|practitioner|clinician|nurse)$/;
/** What makes such a column about caregivers in general: how many, how long, of what kind. */
const ABOUT_MANY = /^(nb|nbre|nombre|count|total|heure|heures|hour|hours|etp|fte|ratio|taux|rate|type|specialite|specialty|cout|cost)$/;
const YES_NO = /^(0|1|o|n|y|oui|non|yes|no|true|false|vrai|faux)$/i;
const ID_VALUE: [RegExp, string][] = [
  [/[a-z]{4}[ -]?\d{4}[ -]?\d{4}\b/i, "Looks like a health number"],
  [/(^|\D)(\d{3}-\d{2}-\d{4}|\d{3}-\d{3}-\d{3})(\D|$)/, "Looks like a social number"],
  [/[^\s@]+@[^\s@]+\.[a-z]{2,}/i, "Looks like an e-mail address"],
  [/(^|\D)\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}(\D|$)/, "Looks like a phone number"],
  [/\b[a-z]\d[a-z] ?\d[a-z]\d\b/i, "Looks like a postal code"],
];

/** "medecin", "provider_id", "med_resp": a column that names one caregiver. The product follows the network, never a person. */
function namesCaregiver(w: string[], values: string[]): boolean {
  const one = w.some((x) => CAREGIVER.test(x)) || (w.some((x) => /^(med|dr)$/.test(x)) && w.some((x) => /^(resp|responsable|traitant|trait|famille)$/.test(x)));
  return one && !w.some((x) => ABOUT_MANY.test(x)) && !(values.length > 0 && values.every((v) => YES_NO.test(v)));
}

function identityOf(name: string, values: string[]): string | null {
  const w = words(name);
  if (!w.some((x) => PLACE.test(x))) {
    for (const [re, why] of ID_WORD) if (w.some((x) => re.test(x))) return why;
    if (SOCIAL.test(w.join(" "))) return "A health or social number";
    if (namesCaregiver(w, values)) return "Follows one caregiver";
  }
  // One value in twenty is enough: a free text that carries a few health numbers is a file of health numbers.
  for (const [re, why] of ID_VALUE) if (values.filter((v) => re.test(v)).length * 20 >= Math.max(values.length, 1)) return why;
  return null;
}

// ---------------------------------------------------------------------------
// Reading values.
// ---------------------------------------------------------------------------

export function toNumber(v: string): number | null {
  const s = v.trim().replace(/[\s\u00a0\u202f](?=\d{3}(\D|$))/g, "");
  if (!/^-?\d+([.,]\d+)?$/.test(s)) return null;
  return Number(s.replace(",", "."));
}

const ISO = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2}).*)?$/;
const SLASH = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:[ T](\d{1,2}):(\d{2}).*)?$/;

/** The day a value names, as YYYY-MM-DD; null when it names none. */
export function toDay(v: string, order: Column["order"]): string | null {
  const s = v.trim();
  let m = ISO.exec(s);
  let parts: [number, number, number] | null = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
  if (!parts && order && order !== "ymd") {
    m = SLASH.exec(s);
    if (m) parts = order === "dmy" ? [Number(m[3]), Number(m[2]), Number(m[1])] : [Number(m[3]), Number(m[1]), Number(m[2])];
  }
  if (!parts) return null;
  const [y, mo, d] = parts;
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (y < 1880 || y > 2200 || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

/** The moment a value names, in minutes; null without an hour when `hour` is asked for. */
export function toMinutes(v: string, order: Column["order"], hour = false): number | null {
  const day = toDay(v, order);
  const m = ISO.exec(v.trim()) ?? SLASH.exec(v.trim());
  if (!day || (hour && m?.[4] === undefined)) return null;
  return Date.parse(`${day}T00:00:00Z`) / 60_000 + Number(m?.[4] ?? 0) * 60 + Number(m?.[5] ?? 0);
}

function dateOrder(values: string[]): { order: Column["order"]; unclear: boolean } {
  const near = (n: number) => n >= values.length * 0.95;
  if (near(values.filter((v) => ISO.test(v.trim())).length)) return { order: "ymd", unclear: false };
  const hits = values.map((v) => SLASH.exec(v.trim())).filter((m): m is RegExpExecArray => m !== null);
  if (!hits.length || !near(hits.length)) return { order: null, unclear: false };
  const first = hits.some((m) => Number(m[1]) > 12);
  const second = hits.some((m) => Number(m[2]) > 12);
  return first === second ? { order: null, unclear: true } : { order: first ? "dmy" : "mdy", unclear: false };
}

export function measure(name: string, rows: Row[]): { column: Column; unclearDate: boolean } {
  const values = rows.map((r) => (r[name] ?? "").trim()).filter(Boolean);
  const count = new Map<string, number>();
  for (const v of values) count.set(v, (count.get(v) ?? 0) + 1);
  const distinct = count.size;
  const base = { name, filled: values.length, distinct, order: null as Column["order"], codes: [] as Column["codes"], identity: identityOf(name, values) };
  if (!values.length) return { column: { ...base, kind: "empty" }, unclearDate: false };
  const coded = () => Array.from(count).map(([code, n]) => ({ code, rows: n })).sort((a, b) => b.rows - a.rows || a.code.localeCompare(b.code));
  const numbers = values.filter((v) => toNumber(v) !== null).length;
  if (numbers >= values.length * 0.95) {
    return { column: { ...base, kind: "number", codes: distinct <= 12 ? coded() : [] }, unclearDate: false };
  }
  const d = dateOrder(values);
  if (d.order && values.filter((v) => toDay(v, d.order) !== null).length >= values.length * 0.95) {
    return { column: { ...base, kind: "date", order: d.order }, unclearDate: false };
  }
  const long = values.reduce((n, v) => n + v.length, 0) / values.length > 40;
  const free = long || distinct > 50 || (values.length >= 20 && distinct > values.length / 2);
  return { column: { ...base, kind: free ? "text" : "code", codes: free ? [] : coded() }, unclearDate: d.unclear };
}

// ---------------------------------------------------------------------------
// The first reading.
// ---------------------------------------------------------------------------

const BIRTH = /^(naiss|birth|dob|ddn)/;
const SITE = /^(install|hopita|hospita|etabliss|site|facilit|inst$)/;
const NAMES_A_ROW = /^(id|no|num|numero|number|ident|identifiant|key|cle|code)$/;
const RANK = /^(prio|triage|niveau|level|code|statut|status|type|cat|echelle|scale|sexe|sex|genre|gender)/;

/** A number that names something, a procedure or a diagnosis: its average means nothing. */
const NAMES = /^(code|cd|id|ident|identifiant|numero|no|cle|key|cim|cim10|icd|icd10|snomed|cpt|loinc)$/;
export const isCode = (c: Column) => c.kind === "number" && words(c.name).some((w) => NAMES.test(w));
export const isBirth = (c: Column) => c.kind === "date" && words(c.name).some((w) => BIRTH.test(w));

const human = (name: string) => {
  const s = name.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_\-.]+/g, " ").trim().toLowerCase();
  return s ? s[0]!.toUpperCase() + s.slice(1) : name;
};
/** A code nobody can read by itself: "A", "IRA", "3". */
const cryptic = (code: string) => code.length <= 3 || /^\d+$/.test(code);
const plural = (n: number, one: string) => `${n.toLocaleString("en-CA")} ${one}${n === 1 ? "" : "s"}`;

export function newDraft(file: string, rows: Row[]): Draft {
  const names = Object.keys(rows[0] ?? {});
  const read = names.map((n) => measure(n, rows));
  const columns = read.map((r) => r.column);
  const birth = (c: Column) => words(c.name).some((w) => BIRTH.test(w));
  const isAge = (c: Column) => c.kind === "number" && words(c.name).some((w) => w === "age");
  const known = columns.some((c) => c.identity !== null || birth(c) || isAge(c));

  const dates = columns.filter((c) => c.kind === "date" && !c.identity && !birth(c));
  const when = dates.find((c) => words(c.name).some((w) => /^(arriv|admi|visit|debut|start)/.test(w))) ?? dates[0];
  const site = columns.find((c) => !c.identity && (c.kind === "code" || c.kind === "text") && words(c.name).some((w) => SITE.test(w)));
  const age = columns.find((c) => !c.identity && ((c.kind === "date" && birth(c)) || isAge(c)));

  const fields: Fields = {};
  read.forEach(({ column: c, unclearDate }) => {
    const f = (state: State, role: Role | null, note: string, group: string | null = null): Field => ({ state, label: human(c.name), role, group, means: {}, note });
    const all = `${c.filled.toLocaleString("en-CA")} of ${plural(rows.length, "row")} filled`;
    fields[c.name] =
      c.identity !== null ? f("locked", null, `${c.identity}. No one can let it in from here`)
      : c.kind === "empty" ? f("out", null, "Every row is empty")
      : unclearDate ? f("out", null, "The day and the month cannot be told apart, so the dates are not guessed")
      : c === site ? f("passed", "hospital", `${plural(c.distinct, "hospital")} in this column`)
      : c === age ? f("passed", "age", `${all}. Only the age group is kept`, "wide")
      : c === when ? f("passed", "when", `${all} with a date`, grain(rows, c, site))
      : c.kind === "date" ? f("out", null, "Rows are already dated by another column")
      : c.kind === "text" ? f("out", null, "Free text: it may say who the person is")
      : c.kind === "number" && c.distinct === c.filled && c.filled > 1 && words(c.name).some((w) => NAMES_A_ROW.test(w)) ? f("out", null, "It numbers the rows, it measures nothing")
      : isCode(c) && !c.codes.length ? f("out", null, "Its digits name something, they measure nothing")
      : c.kind === "number" && !isCode(c) && !(c.codes.length && words(c.name).some((w) => RANK.test(w))) ? f("passed", "number", `${all} with a number`)
      : c.codes.some((x) => cryptic(x.code)) ? f("ask", "category", "Some codes do not say what they mean")
      : f("passed", "category", `${plural(c.distinct, "different value")}`);
  });
  const people = known ? true : null;
  return { file, rows, columns, fields, people, peopleKnown: known, steps: [{ t: "As it was read", by: "Obscyro", fields, people }], at: 0 };
}

/** The finest grain at which most cells hold enough people to be shown. */
function grain(rows: Row[], when: Column, site: Column | undefined): string {
  for (const g of ["day", "month"]) {
    const cells = new Map<string, number>();
    for (const r of rows) {
      const d = toDay(r[when.name] ?? "", when.order);
      if (d) {
        const k = `${site ? r[site.name] : ""}|${d.slice(0, g === "day" ? 10 : 7)}`;
        cells.set(k, (cells.get(k) ?? 0) + 1);
      }
    }
    if (cells.size && rows.length / cells.size >= MIN_CELL * 4) return g;
  }
  return "whole";
}

// ---------------------------------------------------------------------------
// Changing it, and going back.
// ---------------------------------------------------------------------------

/** One change, kept as a step. What came after the step one is on is forgotten, as in any editor. */
export function step(d: Draft, t: string, by: string, change: { fields?: Fields; people?: boolean | null }): Draft {
  const fields = change.fields ?? d.fields;
  const people = change.people === undefined ? d.people : change.people;
  const steps = [...d.steps.slice(0, d.at + 1), { t, by, fields, people }];
  return { ...d, fields, people, steps, at: steps.length - 1 };
}
export function goTo(d: Draft, at: number): Draft {
  const s = d.steps[at];
  return s ? { ...d, at, fields: s.fields, people: s.people } : d;
}

const inside = (f: Field) => f.state !== "out" && f.state !== "locked";
export const isIn = inside;

export function edit(fields: Fields, names: string[], change: (f: Field) => Partial<Field>): Fields {
  const next = { ...fields };
  // A locked column is never edited, whoever asks: this is the one door every change goes through.
  for (const n of names) if (next[n] && next[n]!.state !== "locked") next[n] = { ...next[n]!, ...change(next[n]!) };
  return next;
}

/** Why a column that is out cannot come back; null when it can. */
export function stuck(d: Draft, name: string): string | null {
  const c = d.columns.find((x) => x.name === name)!;
  if (c.identity) return "It identifies a person, so it cannot enter";
  if (c.kind === "empty") return "Every row is empty";
  if (c.kind === "text" && d.people !== false) return "Free text may say who a person is, so it cannot enter";
  return null;
}

/** A column that comes back takes the state it had before it left, or waits for a person. */
export function putBack(d: Draft, name: string): Fields {
  if (stuck(d, name)) return d.fields;
  for (let i = d.at; i >= 0; i--) {
    const f = d.steps[i]!.fields[name]!;
    if (inside(f)) return { ...d.fields, [name]: f };
  }
  const c = d.columns.find((x) => x.name === name)!;
  const role: Role = c.kind === "date" ? "when" : c.kind === "number" ? "number" : "category";
  return edit(alone(d.fields, name, role), [name], () => ({ state: "ask", role, group: role === "when" ? "month" : null, note: "You let it back in" }));
}

/** One hospital column, one date and one age: taking the role takes it from the other, which leaves. */
function alone(fields: Fields, name: string, role: Role | null): Fields {
  if (role !== "hospital" && role !== "when" && role !== "age") return fields;
  const other = Object.keys(fields).filter((n) => n !== name && inside(fields[n]!) && fields[n]!.role === role);
  return edit(fields, other, () => ({ state: "out", note: `Another column is now the ${ROLE_LABEL[role].toLowerCase()}` }));
}

/** The roles a column can play, from what its values are. */
export function rolesOf(c: Column): Role[] {
  if (c.kind === "number") return c.codes.length ? ["number", "category", "age"] : ["number", "age"];
  if (c.kind === "date") return ["when", "age"];
  if (c.kind === "code") return ["category", "hospital"];
  return c.kind === "text" ? ["hospital"] : [];
}

export interface Correction {
  label?: string | null;
  role?: Role | null;
  group?: string | null;
  means?: Record<string, string>;
}

export function correct(d: Draft, fields: Fields, name: string, to: Correction, state: State, note?: string): Fields {
  const c = d.columns.find((x) => x.name === name);
  const f = fields[name];
  if (!c || !f || !inside(f)) return fields;
  const role = to.role && rolesOf(c).includes(to.role) ? to.role : f.role;
  const groups = role === "when" || role === "age" ? GROUPS[role].map((g) => g.id) : [];
  const group = to.group && groups.includes(to.group) ? to.group : f.group && groups.includes(f.group) ? f.group : (groups.at(role === "when" ? 1 : 0) ?? null);
  const codes = new Set(c.codes.map((x) => x.code));
  const means = { ...f.means };
  for (const [k, v] of Object.entries(to.means ?? {})) {
    if (!codes.has(k)) continue;
    if (v.trim()) means[k] = v.trim().slice(0, 60);
    else delete means[k];
  }
  const label = to.label?.trim().slice(0, 60) || f.label;
  return edit(alone(fields, name, role), [name], () => ({ label, role, group, means, state, ...(note ? { note } : {}) }));
}

/** Whether a row is one person. When it is not, free text and further dates have nobody to give away, and come in. */
export function answerPeople(d: Draft, people: boolean): Draft {
  const back = people ? [] : d.columns.filter((c) => d.fields[c.name]!.state === "out" && (c.kind === "text" || (c.kind === "date" && c.order !== null))).map((c) => c.name);
  const fields = edit(d.fields, back, () => ({ state: "passed", note: "Enters as it is written" }));
  return step(d, people ? "Each row is one person" : "Rows are not people", "You", { people, fields });
}

// ---------------------------------------------------------------------------
// What the agent is told of the columns.
// ---------------------------------------------------------------------------

/** Letters to X or x, digits to 0. */
// Built from text: the compiler targets ES5 and refuses the `u` flag in a literal.
const SIGN = new RegExp("\\p{L}|\\p{N}", "gu");
const DIGIT = new RegExp("\\p{N}", "u");
const UPPER = new RegExp("\\p{Lu}", "u");
export const shape = (v: string) => v.replace(SIGN, (c) => (DIGIT.test(c) ? "0" : UPPER.test(c) ? "X" : "x"));

/** What a value looks like to the assistant: a shared code as it is, anything else by its shape alone, and nothing of a locked column. */
export function asSeen(c: Column, value: string): string {
  if (c.identity) return "·····";
  const v = value.trim();
  return (c.codes.find((x) => x.code === v)?.rows ?? 0) >= MIN_CELL ? v : shape(v);
}

// ---------------------------------------------------------------------------
// People behind rows.
// ---------------------------------------------------------------------------

/** The column that says which rows are the same person. It is locked, and only ever counted. */
function personOf(d: Draft): string | null {
  const best = (why: RegExp) => d.columns.filter((c) => c.identity !== null && why.test(c.identity) && c.filled >= d.rows.length / 2).sort((a, b) => b.distinct - a.distinct)[0];
  return (best(/record number|health|social/) ?? best(/^A name/))?.name ?? null;
}
/** How many people these rows are. Five visits of one person are one person. */
export function peopleIn(d: Draft): (rows: readonly Row[]) => number {
  const key = d.people === false ? null : personOf(d);
  return key ? (rows) => new Set(rows.map((r) => (r[key] ?? "").trim())).size : (rows) => rows.length;
}

export function describe(d: Draft) {
  const people = peopleIn(d);
  return d.columns.map((c) => {
    const locked = c.identity !== null;
    const behind = new Map<string, Row[]>();
    if (!locked && c.codes.length) for (const r of d.rows) { const v = (r[c.name] ?? "").trim(); const of = behind.get(v); if (of) of.push(r); else behind.set(v, [r]); }
    const codes = locked ? [] : c.codes.filter((x) => x.rows >= MIN_CELL && people(behind.get(x.code) ?? []) >= MIN_CELL).slice(0, 50).map((x) => ({ code: x.code.slice(0, 80), rows: x.rows }));
    const shapes = locked ? [] : Array.from(new Set(d.rows.slice(0, 200).map((r) => shape((r[c.name] ?? "").slice(0, 60))).filter(Boolean))).slice(0, 3);
    return { name: c.name.slice(0, 200), kind: c.kind, rows: d.rows.length, filled: c.filled, distinct: c.distinct, shapes, codes, locked };
  });
}

// ---------------------------------------------------------------------------
// What enters.
// ---------------------------------------------------------------------------

export interface Entry {
  rows: Record<string, string | number>[];
  /** Groups of fewer than five people that were folded or dropped. */
  hidden: number;
}

/** Whole years between two days. */
export function yearsBetween(birth: string, day: string): number {
  return Number(day.slice(0, 4)) - Number(birth.slice(0, 4)) - (day.slice(5) < birth.slice(5) ? 1 : 0);
}
export function ageGroup(age: number, group: string | null): string {
  if (group === "5" || group === "10") {
    const w = Number(group);
    const from = Math.floor(age / w) * w;
    return from >= 90 ? "90 or more" : `${from} to ${from + w - 1}`;
  }
  return age < 18 ? "0 to 17" : age < 65 ? "18 to 64" : age < 75 ? "65 to 74" : age < 85 ? "75 to 84" : "85 or more";
}

const said = (f: Field, code: string) => f.means[code] ?? code;

/** What enters, computed on every row. `today` dates an age when no other date does. */
export function entry(d: Draft, today: string): Entry {
  const live = d.columns.filter((c) => inside(d.fields[c.name]!));
  if (!live.length) return { rows: [], hidden: 0 };
  if (d.people === false) return { rows: plainRows(d, live), hidden: 0 };

  const by = (role: Role) => live.find((c) => d.fields[c.name]!.role === role);
  const site = by("hospital");
  const when = by("when");
  const age = by("age");
  const grouped = when ? d.fields[when.name]!.group : null;
  const cells = new Map<string, { hospital: string | null; period: string | null; rows: Row[] }>();
  let hidden = 0;
  for (const r of d.rows) {
    const day = when ? toDay(r[when.name] ?? "", when.order) : null;
    const period = !when ? null : grouped === "whole" ? "whole file" : day === null ? "no date" : grouped === "day" ? day : day.slice(0, 7);
    const code = site ? (r[site.name] ?? "").trim() : "";
    const hospital = site ? (code ? said(d.fields[site.name]!, code) : "not given") : null;
    const k = JSON.stringify([hospital, period]);
    const cell = cells.get(k) ?? { hospital, period, rows: [] };
    cell.rows.push(r);
    cells.set(k, cell);
  }

  const out: Entry["rows"] = [];
  for (const cell of Array.from(cells.values()).sort((a, b) => `${a.hospital}${a.period}`.localeCompare(`${b.hospital}${b.period}`))) {
    if (cell.rows.length < MIN_CELL) {
      hidden++;
      continue;
    }
    const at = { ...(cell.hospital !== null ? { hospital: cell.hospital } : {}), ...(cell.period !== null ? { period: cell.period } : {}) };
    const put = (measured: string, group: string, value: number) => out.push({ ...at, measure: measured, group, value });
    put("Count", "All", cell.rows.length);

    const split = (label: string, of: (r: Row) => string | null) => {
      const n = new Map<string, number>();
      for (const r of cell.rows) {
        const g = of(r) ?? "not given";
        n.set(g, (n.get(g) ?? 0) + 1);
      }
      // A group under five is folded into "Other". While "Other" is itself under five, the smallest
      // group shown joins it: otherwise the total minus the rest would give it away.
      const shown = Array.from(n).filter(([, v]) => v >= MIN_CELL).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      const small = Array.from(n).filter(([, v]) => v < MIN_CELL);
      let other = small.reduce((s, [, v]) => s + v, 0);
      hidden += small.length;
      while (other > 0 && other < MIN_CELL && shown.length) other += shown.pop()![1];
      for (const [g, v] of shown) put(label, g, v);
      if (other >= MIN_CELL && shown.length) put(label, "Other", other);
    };

    for (const c of live) {
      const f = d.fields[c.name]!;
      if (f.role === "category") split(f.label, (r) => ((r[c.name] ?? "").trim() ? said(f, r[c.name]!.trim()) : null));
      else if (c === age) {
        split(f.label, (r) => {
          const raw = r[c.name] ?? "";
          const birth = c.kind === "date" ? toDay(raw, c.order) : null;
          const n = c.kind === "date" ? (birth ? yearsBetween(birth, (when && toDay(r[when.name] ?? "", when.order)) || today) : null) : toNumber(raw);
          return n === null || n < 0 || n > 120 ? null : ageGroup(n, f.group);
        });
      } else if (f.role === "number") {
        const v = cell.rows.map((r) => toNumber(r[c.name] ?? "")).filter((x): x is number => x !== null);
        if (v.length >= MIN_CELL) put(f.label, "Average", Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100);
        else if (v.length) hidden++;
      }
    }
  }
  return { rows: out, hidden };
}

/** Rows that are not people enter as they are: named, translated, with real numbers and dates. */
function plainRows(d: Draft, live: Column[]): Entry["rows"] {
  const used = new Set<string>();
  const heads = live.map((c) => {
    const base = d.fields[c.name]!.label;
    let h = base;
    for (let i = 2; used.has(h); i++) h = `${base} ${i}`;
    used.add(h);
    return h;
  });
  return d.rows.map((r) =>
    Object.fromEntries(
      live.map((c, i) => {
        const raw = (r[c.name] ?? "").trim();
        const f = d.fields[c.name]!;
        if (!raw) return [heads[i]!, ""];
        if (f.means[raw]) return [heads[i]!, f.means[raw]!];
        if (c.kind === "number" && f.role === "number") return [heads[i]!, toNumber(raw) ?? raw];
        // An hour is kept as the file wrote it: rows that are not people hide nothing.
        if (c.kind === "date" && c.order !== "ymd") return [heads[i]!, toDay(raw, c.order) ?? raw];
        return [heads[i]!, raw];
      }),
    ),
  );
}

/** What a person is asked next, in order. */
export type Next = { k: "people" } | { k: "all"; names: string[] } | { k: "one"; name: string } | { k: "end" };
export function next(d: Draft, oneByOne: boolean): Next {
  if (d.people === null) return { k: "people" };
  const names = (s: State) => d.columns.filter((c) => d.fields[c.name]!.state === s).map((c) => c.name);
  const passed = names("passed");
  if (passed.length > 1 && !oneByOne) return { k: "all", names: passed };
  const one = passed[0] ?? names("ask")[0];
  return one ? { k: "one", name: one } : { k: "end" };
}

/** A name no dataset has yet. The server reuses a dataset of the same name, and a new file must not replace a connected one. */
export function freeName(file: string, taken: string[]): string {
  const base = file.replace(/\.[^.]+$/, "").trim().slice(0, 100) || "File";
  const key = (s: string) => flat(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const has = new Set(taken.map(key));
  let n = base;
  for (let i = 2; has.has(key(n)); i++) n = `${base} ${i}`;
  return n;
}
