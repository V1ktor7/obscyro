/**
 * The agent on a file that has not entered yet.
 *
 * The model decides what to look at and what to build; it runs on the server
 * and never has the rows. This file has them: it computes each table the model
 * asks for, on every row, in the browser, and sends back totals. It is the
 * loop too, so each step is on screen as it happens.
 *
 * The limits are here and not in the model: a column that identifies a person
 * can only be counted, and where rows are people a line holds five or more.
 */

import type { Opening, Step } from "./data-agent-api";
import { ageGroup, describe, isBirth, isCode, MIN_CELL, peopleIn, toDay, toMinutes, toNumber, yearsBetween, type Column, type Draft, type Row } from "./import-engine";

export type Group = "value" | "hour" | "weekday" | "day" | "month" | "year" | "age" | "range";
export type Measure = "count" | "share" | "distinct" | "average" | "median" | "sum" | "hours_between" | "days_between";
export interface Table {
  name: string;
  by: { column: string; label: string; group: Group; width: number; names: { code: string; means: string }[] }[];
  measures: { of: Measure; column: string; until: string; label: string }[];
  only: { column: string; op: "is" | "is_not" | "from" | "to"; values: string[] }[];
}
export type Cell = string | number;
export interface Result {
  columns: string[];
  /** `n`: the people a line is made of, or its rows when rows are not people. */
  lines: { n: number; cells: Cell[] }[];
  /** Groups under five, folded into "Other" or left out. */
  hidden: number;
  /** Rows kept by the filters. */
  rows: number;
}
/** A request that cannot be computed: said to the model, which tries something else. */
export class Refused extends Error {}
const no = (why: string): never => { throw new Refused(why); };

const OTHER = "Other";
const BLANK = "not given";
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const round = (x: number, by = 100) => Math.round(x * by) / by;
const pad = (n: number) => String(n).padStart(2, "0");
interface Put {
  text: string;
  /** Where it stands among the others; words stand by themselves. */
  at: number | null;
}

/** How a column's values are put together. Refuses what the values cannot give. */
function grouper(d: Draft, b: Table["by"][number], c: Column, today: string): (r: Row) => Put | null {
  const raw = (r: Row) => (r[c.name] ?? "").trim();
  const people = d.people !== false;
  const dated = () => (c.kind === "date" ? null : no(`"${c.name}" holds no date.`));
  const day = (f: (day: string) => Put) => (r: Row) => { const x = toDay(raw(r), c.order); return x ? f(x) : null; };
  const numeric = (x: string, text = x): Put => ({ text, at: Number(x.replace(/-/g, "")) });
  if (people && isBirth(c) && b.group !== "age" && b.group !== "year") return no(`"${c.name}" is a birth date: group it by age.`);
  switch (b.group) {
    case "day": dated(); return day((x) => numeric(x));
    case "month": dated(); return day((x) => numeric(x.slice(0, 7)));
    case "year": dated(); return day((x) => numeric(x.slice(0, 4)));
    case "weekday": dated(); return day((x) => { const n = new Date(`${x}T00:00:00Z`).getUTCDay(); return { text: DAYS[n]!, at: (n + 6) % 7 }; });
    case "hour": {
      dated();
      const at = (r: Row) => toMinutes(raw(r), c.order, true);
      if (!d.rows.some((r) => at(r) !== null)) return no(`"${c.name}" holds no hour.`);
      return (r) => { const m = at(r); if (m === null) return null; const h = Math.floor(m / 60) % 24; return { text: `${pad(h)}:00`, at: h }; };
    }
    case "age": {
      if (c.kind !== "date" && c.kind !== "number") return no(`"${c.name}" holds no age.`);
      // The age at the visit, where the file dates it.
      const ref = d.columns.find((x) => d.steps[0]!.fields[x.name]?.role === "when");
      const width = b.width > 0 ? Math.max(5, Math.round(b.width)) : 0;
      return (r) => {
        const birth = c.kind === "date" ? toDay(raw(r), c.order) : null;
        const n = c.kind === "number" ? toNumber(raw(r)) : birth ? yearsBetween(birth, (ref && toDay(r[ref.name] ?? "", ref.order)) || today) : null;
        if (n === null || n < 0 || n > 120) return null;
        const from = Math.min(90, Math.floor(n / (width || 1)) * (width || 1));
        const text = !width ? ageGroup(n, null) : n >= 90 ? "90 or more" : `${from} to ${from + width - 1}`;
        return { text, at: parseInt(text, 10) };
      };
    }
    case "range": {
      if (c.kind !== "number" || isCode(c)) return no(`"${c.name}" holds no quantity.`);
      if (!(b.width > 0)) return no("A range needs a width above 0.");
      const whole = Number.isInteger(b.width) && d.rows.every((r) => Number.isInteger(toNumber(raw(r)) ?? 0));
      return (r) => {
        const n = toNumber(raw(r));
        if (n === null) return null;
        const from = round(Math.floor(round(n / b.width, 1e9)) * b.width, 1e6);
        return { text: `${from} to ${whole ? from + b.width - 1 : `under ${round(from + b.width, 1e6)}`}`, at: from };
      };
    }
    default: {
      const means = new Map(b.names.map((x) => [x.code.trim(), x.means.trim()]));
      return (r) => {
        const v = raw(r);
        if (!v) return null;
        const text = means.get(v) || (c.kind === "date" ? (toDay(v, c.order) ?? v) : v);
        // A long text can say who someone is.
        return people && text.length > 80 ? { text: OTHER, at: null } : { text, at: !means.size && c.kind === "number" ? toNumber(v) : c.kind === "date" ? Number(text.replace(/\D/g, "")) || null : null };
      };
    }
  }
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** One table, on every row of the file. */
export function compute(d: Draft, t: Table, today: string): Result {
  const people = d.people !== false;
  const least = people ? MIN_CELL : 1;
  const size = peopleIn(d);
  const column = (name: string, counted = false): Column => {
    const c = d.columns.find((x) => x.name === name) ?? no(`There is no column "${name}".`);
    return c.identity && !counted ? no(`"${name}" identifies a person: it can only be counted, with distinct.`) : c;
  };
  const columns = [...t.by.map((b) => b.label.trim() || b.column), ...t.measures.map((m) => m.label.trim() || m.of)];
  if (!columns.length) no("This table has no column.");
  if (new Set(columns.map((c) => c.toLowerCase())).size < columns.length) no("Two columns have the same label.");

  const keeps = t.only.map((f) => {
    const c = column(f.column);
    if (f.op === "is" || f.op === "is_not") return (r: Row) => f.values.some((v) => same(r[c.name] ?? "", v)) === (f.op === "is");
    const value = f.values[0] ?? "";
    const of: (v: string) => number | null = c.kind === "date" ? (v) => { const x = toDay(v, c.order); return x ? Number(x.replace(/-/g, "")) : null; } : toNumber;
    const edge = (c.kind === "date" ? Number((toDay(value, "ymd") ?? "").replace(/-/g, "")) || null : toNumber(value)) ?? no(`"${value}" is not a ${c.kind === "date" ? "date written YYYY-MM-DD" : "number"}.`);
    return (r: Row) => { const x = of(r[c.name] ?? ""); return x !== null && (f.op === "from" ? x >= edge : x <= edge); };
  });
  const rows = keeps.length ? d.rows.filter((r) => keeps.every((k) => k(r))) : d.rows;
  const groups = t.by.map((b) => grouper(d, b, column(b.column), today));

  if (!t.measures.length) {
    if (people) no("Rows are people: a table needs a measure, such as count.");
    return { columns, rows: rows.length, hidden: 0, lines: rows.map((r) => ({ n: 1, cells: groups.map((g, i) => { const p = g(r); return !p ? "" : t.by[i]!.group === "value" && p.at !== null && column(t.by[i]!.column).kind === "number" && !isCode(column(t.by[i]!.column)) ? p.at : p.text; }) })) };
  }

  const measures = t.measures.map((m): ((of: Row[]) => Cell) => {
    if (m.of === "count") return (of) => of.length;
    if (m.of === "share") return (of) => round((100 * of.length) / rows.length, 10);
    if (m.of === "distinct") {
      const c = column(m.column, true);
      return (of) => { const n = new Set(of.map((r) => (r[c.name] ?? "").trim().toLowerCase()).filter(Boolean)).size; return c.identity && n < least ? "" : n; };
    }
    const c = column(m.column);
    let value: (r: Row) => number | null;
    if (m.of === "hours_between" || m.of === "days_between") {
      const to = column(m.until);
      if (c.kind !== "date" || to.kind !== "date") no(`"${c.kind !== "date" ? c.name : to.name}" holds no date.`);
      const hour = m.of === "hours_between";
      if (hour && ![c, to].every((x) => d.rows.some((r) => toMinutes(r[x.name] ?? "", x.order, true) !== null))) no("These dates hold no hour: use days_between.");
      value = (r) => {
        const a = toMinutes(r[c.name] ?? "", c.order, hour);
        const b = toMinutes(r[to.name] ?? "", to.order, hour);
        // An end before its start is a mistake of the file, not a length.
        return a === null || b === null || b < a ? null : (b - a) / (hour ? 60 : 1440);
      };
    } else {
      if (c.kind !== "number") no(`"${c.name}" holds no number.`);
      if (isCode(c)) no(`"${c.name}" holds codes: its digits name something and measure nothing.`);
      value = (r) => toNumber(r[c.name] ?? "");
    }
    return (of) => {
      const held = of.filter((r) => value(r) !== null);
      if (!held.length || size(held) < least) return "";
      const v = held.map((r) => value(r)!);
      const sum = v.reduce((a, b) => a + b, 0);
      if (m.of === "sum") return round(sum);
      if (m.of !== "median") return round(sum / v.length);
      v.sort((a, b) => a - b);
      return round((v[Math.floor((v.length - 1) / 2)]! + v[Math.ceil((v.length - 1) / 2)]!) / 2);
    };
  });

  const cells = new Map<string, { put: Put[]; rows: Row[] }>();
  for (const r of rows) {
    const put = groups.map((g) => g(r) ?? { text: BLANK, at: Infinity });
    const k = JSON.stringify(put.map((p) => p.text));
    const cell = cells.get(k);
    if (cell) cell.rows.push(r);
    else cells.set(k, { put, rows: [r] });
  }
  let kept = Array.from(cells.values());
  let hidden = 0;
  if (least > 1) {
    // Small groups of one column are folded; those of a date or an age, which have an order, are left out.
    const fold = t.by.reduce((at, b, i) => (b.group === "value" && column(b.column).kind !== "date" ? i : at), -1);
    const sets = new Map<string, typeof kept>();
    for (const c of kept) { const k = JSON.stringify(c.put.map((p, i) => (i === fold ? "" : p.text))); sets.set(k, [...(sets.get(k) ?? []), c]); }
    kept = Array.from(sets.values()).flatMap((set) => {
      const big = set.filter((c) => size(c.rows) >= least).sort((a, b) => b.rows.length - a.rows.length);
      const small = set.filter((c) => size(c.rows) < least);
      hidden += small.length;
      if (fold < 0 || !small.length) return big;
      const other = { put: small[0]!.put.map((p, i) => (i === fold ? { text: OTHER, at: Infinity } : p)), rows: small.flatMap((c) => c.rows) };
      const already = big.findIndex((c) => c.put[fold]!.text === OTHER);
      if (already >= 0) other.rows.push(...big.splice(already, 1)[0]!.rows);
      // Were "Other" under five, the total less the rest would give it away: the smallest shown joins it.
      while (size(other.rows) < least && big.length) other.rows.push(...big.pop()!.rows);
      return size(other.rows) >= least ? [...big, other] : big;
    });
  }
  const only = t.by.length === 1 && t.by[0]!.group === "value";
  const last = (p: Put) => (p.text === BLANK ? 2 : p.text === OTHER ? 1 : 0);
  kept.sort((a, b) => {
    for (let i = 0; i < a.put.length; i++) {
      const [x, y] = [a.put[i]!, b.put[i]!];
      const by = last(x) - last(y) || (only ? b.rows.length - a.rows.length : 0) || (x.at !== null && y.at !== null && x.at !== y.at ? x.at - y.at : 0) || x.text.localeCompare(y.text);
      if (by) return by;
    }
    return 0;
  });
  return { columns, rows: rows.length, hidden, lines: kept.map((c) => ({ n: size(c.rows), cells: [...c.put.map((p) => p.text), ...measures.map((m) => m(c.rows))] })) };
}

export interface ColumnRead {
  name: string;
  codes: { code: string; rows: number }[];
  average: number | null;
  median: number | null;
  from: string | null;
  to: string | null;
}
/** What one column holds: its shared codes, the middle of its numbers, the months it covers. */
export function readColumn(d: Draft, name: string, today: string): ColumnRead {
  const c = d.columns.find((x) => x.name === name) ?? no(`There is no column "${name}".`);
  if (c.identity) no(`"${name}" identifies a person: it cannot be read.`);
  const by = { column: name, label: "v", group: "value" as const, width: 0, names: [] };
  const of = (measures: Table["measures"], on: Table["by"] = []) => compute(d, { name, by: on, measures, only: [] }, today).lines;
  const quantity = c.kind === "number" && !isCode(c);
  const middle = quantity ? of([{ of: "average", column: name, until: "", label: "a" }, { of: "median", column: name, until: "", label: "m" }])[0]?.cells : undefined;
  const number = (v: Cell | undefined) => (typeof v === "number" ? v : null);
  const days = c.kind === "date" && !isBirth(c) ? d.rows.flatMap((r) => toDay(r[name] ?? "", c.order)?.slice(0, 7) ?? []).sort() : [];
  const codes = c.kind === "date" || c.kind === "empty" ? [] : of([{ of: "count", column: "", until: "", label: "n" }], [by]).filter((l) => l.cells[0] !== OTHER && l.cells[0] !== BLANK && l.n >= MIN_CELL);
  return { name, codes: codes.slice(0, 60).map((l) => ({ code: String(l.cells[0]), rows: l.cells[1] as number })), average: number(middle?.[0]), median: number(middle?.[1]), from: days[0] ?? null, to: days.at(-1) ?? null };
}

// ---------------------------------------------------------------------------
// The conversation.
// ---------------------------------------------------------------------------

export interface Shown {
  table: Table;
  result: Result;
}
export type FileEntry = { k: "me"; text: string } | { k: "say"; text: string } | { k: "step"; step: Step } | { k: "open"; open: Opening } | { k: "tables" };
export type Wire = { who: "person"; text: string } | { who: "agent"; say: string; action: object } | { who: "software"; result: object };
interface Kept {
  log: FileEntry[];
  /** The same conversation as the model is told it: totals, never a row. */
  wire: Wire[];
  tables: Shown[];
}
export interface FileTalk extends Kept {
  busy: string | null;
  past: Kept[];
}
export const NEW_FILE_TALK: FileTalk = { log: [], wire: [], tables: [], busy: null, past: [] };
const keep = (t: FileTalk): FileTalk => ({ ...t, past: [...t.past.slice(-19), { log: t.log, wire: t.wire, tables: t.tables }] });
export const undo = (t: FileTalk): FileTalk => { const last = t.past.at(-1); return last ? { ...t, ...last, busy: null, past: t.past.slice(0, -1) } : t; };
export const without = (t: FileTalk, at: number): FileTalk => { const k = keep(t); const tables = t.tables.filter((_, i) => i !== at); return { ...k, tables, log: tables.length ? k.log : k.log.filter((e) => e.k !== "tables") }; };

export type FileAction =
  | { do: "look"; table: Table }
  | { do: "read_column"; column: string }
  | { do: "show"; tables: Table[] }
  | { do: "open"; page: string; type: string }
  | { do: "answer" }
  | { do: "unclear" };
export interface FileAsk {
  model: string;
  file: string;
  columns: ReturnType<typeof describe>;
  people: boolean | null;
  tables: Table[];
  talk: Wire[];
}
export interface FileTurn {
  say: string | null;
  untraced: boolean;
  action: FileAction;
}

/** Past it, the person is asked whether to go on. */
export const MAX_STEPS = 14;
/** What the model is told of a long conversation: its end. */
const TOLD = 80;
const SENT = 40;

const WHAT: Record<Measure, (c: string) => string> = { count: () => "Count", share: () => "Share", distinct: (c) => `Different ${c}`, average: (c) => `Average ${c}`, median: (c) => `Median ${c}`, sum: (c) => `Sum of ${c}`, hours_between: () => "Hours", days_between: () => "Days" };
/** What a table holds, in the file's own words. */
export function titleOf(t: Table): string {
  const what = t.measures.map((m) => (m.of === "hours_between" || m.of === "days_between" ? `${WHAT[m.of]("")} from ${m.column} to ${m.until}` : WHAT[m.of](m.column))).join(", ") || "Rows";
  const by = t.by.map((b) => (b.group === "value" ? b.column : `${b.column} (${b.group})`)).join(" and ");
  return `${what}${by ? ` by ${by}` : ""}`;
}

/** Work until the person has an answer or tables to look at. `put` draws each step; `live` says whether anybody still waits. */
export async function work({ ask, draft, talk, model, request, today, live, put, pause = () => Promise.resolve() }: {
  ask: (body: FileAsk) => Promise<FileTurn>;
  draft: Draft;
  talk: FileTalk;
  model: string;
  request: string | null;
  today: string;
  live: () => boolean;
  put: (t: FileTalk) => void;
  /** Lets the screen draw before a long count. */
  pause?: () => Promise<void>;
}): Promise<Opening | null> {
  let t = keep(talk);
  const show = (next: Partial<FileTalk>) => { t = { ...t, ...next }; if (live()) put(t); };
  const log = (...e: FileEntry[]) => [...t.log, ...e];
  const end = (say: string, ...before: FileEntry[]) => show({ busy: null, log: log(...before, { k: "say", text: say }) });
  show({ busy: request ? "Thinking" : "Reading the file", ...(request ? { log: log({ k: "me", text: request }), wire: [...t.wire, { who: "person", text: request }] } : {}) });
  const columns = describe(draft);
  let again = true;
  try {
    for (let n = 0; n < MAX_STEPS; n++) {
      const turn = await ask({ model, file: draft.file.slice(0, 200), columns, people: draft.people, tables: t.tables.map((x) => x.table), talk: t.wire.slice(-TOLD) });
      if (!live()) return null;
      const { action } = turn;
      const tell = (result: object) => { t = { ...t, wire: [...t.wire, { who: "agent", say: turn.say ?? "", action }, { who: "software", result }] }; };
      const spoken = () => { t = { ...t, wire: [...t.wire, { who: "agent", say: turn.say ?? "", action }] }; };
      const why = turn.say ? { why: turn.say } : {};

      if (action.do === "answer") {
        if (!turn.say && again) {
          again = false;
          tell({ error: turn.untraced ? "Your sentence carries a figure that no result gave. Say it again with figures copied from the results, or look first." : "Your answer is empty. Say it in words." });
          continue;
        }
        spoken();
        end(turn.say ?? "I could not put this in words without a figure I did not check. Ask me in another way.");
        return null;
      }
      if (action.do === "open") {
        spoken();
        const open = { page: action.page, object: action.type || null };
        show({ busy: null, log: log({ k: "open", open }, ...(turn.say ? [{ k: "say" as const, text: turn.say }] : [])) });
        return open;
      }
      if (action.do === "unclear") {
        tell({ error: "This did not follow the form. Choose one of the actions." });
        continue;
      }
      show({ busy: "Counting on every row" });
      await pause();
      try {
        if (action.do === "look") {
          if (!action.table.measures.length) no("A look needs a measure, such as count.");
          const r = compute(draft, action.table, today);
          tell({ look: { columns: r.columns.map((c) => c.slice(0, 80)), rows: r.rows, hidden: r.hidden, total: r.lines.length, lines: r.lines.slice(0, SENT).map((l) => ({ n: l.n, cells: l.cells.map((c) => (typeof c === "string" ? c.slice(0, 200) : c)) })) } });
          show({ busy: "Thinking", log: log({ k: "step", step: { title: titleOf(action.table), ok: true, detail: [], ...why, table: { columns: r.columns, lines: r.lines.map((l) => l.cells), total: r.lines.length, hidden: r.hidden } } }) });
        } else if (action.do === "read_column") {
          const c = readColumn(draft, action.column, today);
          tell({ column: c });
          const facts = [...(c.average !== null ? [`average ${c.average}, median ${c.median}`] : []), ...(c.from ? [`${c.from} to ${c.to}`] : [])];
          show({ busy: "Thinking", log: log({ k: "step", step: { title: `Read ${c.name}`, ok: true, detail: facts, ...why, ...(c.codes.length ? { table: { columns: [c.name, "Count"], lines: c.codes.map((x) => [x.code, x.rows]), total: c.codes.length, hidden: 0 } } : {}) } }) });
        } else {
          const tables = action.tables.map((table) => {
            const result = compute(draft, table, today);
            if (!result.lines.length) no(`"${table.name}" holds nothing that can be shown. Use wider groups.`);
            return { table, result };
          });
          tell({ shown: tables.map((x) => ({ name: x.table.name, lines: x.result.lines.length, hidden: x.result.hidden })) });
          show({ tables, busy: null, log: [...t.log.filter((e) => e.k !== "tables"), { k: "tables" }, { k: "say", text: turn.say ?? "Here is what I would keep." }] });
          return null;
        }
      } catch (e) {
        if (!(e instanceof Refused)) throw e;
        tell({ error: e.message.slice(0, 600) });
        show({ busy: "Thinking" });
      }
    }
    end("I stopped here to ask you: should I go on, or do you want something else?");
  } catch (e) {
    if (live()) end((e as Error).message);
  }
  return null;
}
