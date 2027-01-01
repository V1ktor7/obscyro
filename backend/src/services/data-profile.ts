import type { DbClient } from "../lib/db.js";
import { MIN_ROWS, shape } from "./data-assistant.js";
import { getDataset, type DatasetRow } from "./datasets.js";

// ---------------------------------------------------------------------------
// What a connected source holds, and which of its columns already name
// something in the ontology.
//
// All of it is counted by the database, on every row. A model is never asked
// how many rows there are or whether two codes are the same: it is told.
//
// What identifies a person is locked here, by the same rules the browser
// applies to a file (`import-engine.ts`): a locked column reaches a model by
// its name alone, and no plan can use it.
// ---------------------------------------------------------------------------

const flat = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const words = (name: string) => flat(name.replace(/([a-z])([A-Z])/g, "$1 $2")).split(/[^a-z0-9]+/).filter(Boolean);

const PLACE = /^(install|hopita|hospita|etabliss|site|facilit|centre|center|clini|unit|service|ville|city|region|station|muni)/;
const ID_WORD: [RegExp, string][] = [
  [/^(nom|noms|prenom|prenoms|name|names|firstname|lastname|surname|fullname)$/, "A name"],
  [/^(ramq|nam|nas|nss|sin|ssn|medicare|assurance)$/, "A health or social number"],
  [/^(tel|telephone|phone|cell|mobile|courriel|email|mail)$/, "A way to reach someone"],
  [/^(adresse|address|rue|street|postal|postaux|zip|zipcode|postcode|codepostal|cp)$/, "Where someone lives"],
  [/^(mrn|dossier|patient|patientid|usager|chart)$/, "A record number"],
];
const SOCIAL = /(^| )(social (security|insurance)|(securite|assurance) sociale)( |$)/;
const CAREGIVER = /^(medecin|docteur|chirurgien|chirurgienne|praticien|praticienne|infirmier|infirmiere|doctor|physician|surgeon|provider|practitioner|clinician|nurse)$/;
const ABOUT_MANY = /^(nb|nbre|nombre|count|total|heure|heures|hour|hours|etp|fte|ratio|taux|rate|type|specialite|specialty|cout|cost)$/;
const YES_NO = /^(0|1|o|n|y|oui|non|yes|no|true|false|vrai|faux)$/i;
const ID_VALUE: [RegExp, string][] = [
  [/[a-z]{4}[ -]?\d{4}[ -]?\d{4}\b/i, "Looks like a health number"],
  [/(^|\D)(\d{3}-\d{2}-\d{4}|\d{3}-\d{3}-\d{3})(\D|$)/, "Looks like a social number"],
  [/[^\s@]+@[^\s@]+\.[a-z]{2,}/i, "Looks like an e-mail address"],
  [/(^|\D)\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}(\D|$)/, "Looks like a phone number"],
  [/\b[a-z]\d[a-z] ?\d[a-z]\d\b/i, "Looks like a postal code"],
];

/** Why a column identifies a person; null when it does not. */
export function identityOf(name: string, values: string[]): string | null {
  const w = words(name);
  if (!w.some((x) => PLACE.test(x))) {
    for (const [re, why] of ID_WORD) if (w.some((x) => re.test(x))) return why;
    if (SOCIAL.test(w.join(" "))) return "A health or social number";
    const one = w.some((x) => CAREGIVER.test(x)) || (w.some((x) => /^(med|dr)$/.test(x)) && w.some((x) => /^(resp|responsable|traitant|trait|famille)$/.test(x)));
    if (one && !w.some((x) => ABOUT_MANY.test(x)) && !(values.length > 0 && values.every((v) => YES_NO.test(v)))) return "Follows one caregiver";
  }
  for (const [re, why] of ID_VALUE) if (values.filter((v) => re.test(v)).length * 20 >= Math.max(values.length, 1)) return why;
  return null;
}

export interface SourceColumn {
  name: string;
  filled: number;
  distinct: number;
  /** Rows whose value reads as a number, and as a date written year first. */
  numbers: number;
  dates: number;
  /** The most frequent values, with the rows behind each. Never sent as they are: see `columnShown`. */
  top: { value: string; rows: number }[];
  locked: string | null;
}
export interface Source {
  dataset: DatasetRow;
  rows: number;
  columns: SourceColumn[];
}
export interface OntologyType {
  name: string;
  instances: number;
  properties: { key: string; type: string }[];
  identity: string[];
}
export interface OntologyLink {
  name: string;
  from: string;
  to: string;
}
/** A column whose values are, for a good part, the ones that tell objects of a type apart. */
export interface Match {
  column: string;
  type: string;
  property: string;
  distinct: number;
  matched: number;
}

/**
 * The rows a source holds now, as a condition on `app.dataset_row r`: the last
 * version of a table, every kept row of a stream. `$1` is the only parameter.
 */
export async function currentRows(db: DbClient, dataset: DatasetRow): Promise<{ where: string; id: string } | null> {
  if (dataset.kind === "stream") return { where: "r.dataset_id = $1", id: dataset.id };
  const { rows } = await db.query<{ id: string }>(`SELECT id FROM app.dataset_version WHERE dataset_id = $1 ORDER BY version DESC LIMIT 1`, [dataset.id]);
  return rows[0] ? { where: "r.version_id = $1", id: rows[0].id } : null;
}

const NUMBER = String.raw`^\s*-?\d+([.,]\d+)?\s*$`;
const DATE = String.raw`^\d{4}-\d{2}-\d{2}`;
const TOP = 200;

export async function readSource(db: DbClient, datasetId: string): Promise<Source> {
  const dataset = await getDataset(db, datasetId);
  const now = await currentRows(db, dataset);
  if (!now) return { dataset, rows: 0, columns: [] };
  const { rows: count } = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM app.dataset_row r WHERE ${now.where}`, [now.id]);
  const { rows } = await db.query<{ key: string; filled: number; distinct: number; numbers: number; dates: number; top: string[] | null; tops: number[] | null }>(
    `WITH v AS (
       SELECT e.key, e.value, count(*)::int AS n
         FROM app.dataset_row r, jsonb_each_text(r.data) e
        WHERE ${now.where}
        GROUP BY 1, 2)
     SELECT key,
            coalesce(sum(n) FILTER (WHERE btrim(value) <> ''), 0)::int AS filled,
            (count(*) FILTER (WHERE btrim(value) <> ''))::int AS distinct,
            coalesce(sum(n) FILTER (WHERE value ~ $2), 0)::int AS numbers,
            coalesce(sum(n) FILTER (WHERE value ~ $3), 0)::int AS dates,
            (array_agg(left(value, 200) ORDER BY n DESC, value) FILTER (WHERE btrim(value) <> ''))[1:${TOP}] AS top,
            (array_agg(n ORDER BY n DESC, value) FILTER (WHERE btrim(value) <> ''))[1:${TOP}] AS tops
       FROM v GROUP BY key`,
    [now.id, NUMBER, DATE],
  );
  // In the order the source declares them: a JSON object keeps none.
  const order = new Map(dataset.columnSchema.map((c, i) => [c.name, i]));
  const columns = rows
    .map((r): SourceColumn => {
      const top = (r.top ?? []).map((value, i) => ({ value, rows: r.tops![i]! }));
      return { name: r.key, filled: r.filled, distinct: r.distinct, numbers: r.numbers, dates: r.dates, top, locked: identityOf(r.key, top.map((t) => t.value)) };
    })
    .sort((a, b) => (order.get(a.name) ?? 1e6) - (order.get(b.name) ?? 1e6) || a.name.localeCompare(b.name));
  return { dataset, rows: count[0]?.n ?? 0, columns };
}

const kept = new Map<string, { at: string | null; source: Source }>();
/** The same reading while the source has not been written since: a conversation asks for it at every turn. */
export async function readSourceOnce(db: DbClient, datasetId: string): Promise<Source> {
  const at = (await getDataset(db, datasetId)).lastWrittenAt;
  const had = kept.get(datasetId);
  if (had && had.at === at) return had.source;
  const source = await readSource(db, datasetId);
  kept.delete(datasetId);
  kept.set(datasetId, { at, source });
  if (kept.size > 8) kept.delete(kept.keys().next().value!);
  return source;
}

export const isDate = (c: SourceColumn) => c.filled > 0 && c.dates >= c.filled * 0.95;
export const isNumber = (c: SourceColumn) => c.filled > 0 && c.numbers >= c.filled * 0.95;

/**
 * A column as a model is shown it: how much of it is filled and how it is
 * written, and a value itself only when it is a code that at least five rows
 * share. A column with many different values shows none, save the odd word
 * among numbers ("n.a."), which is what says how to read them.
 */
export function columnShown(c: SourceColumn, most = 12) {
  if (c.locked) return { column: c.name, locked: true };
  const shared = c.top.filter((t) => t.rows >= MIN_ROWS && t.value.length <= 80);
  const number = new RegExp(NUMBER);
  const mixed = c.numbers >= c.filled * 0.1 && !isNumber(c) ? shared.filter((t) => !number.test(t.value)).slice(0, 4) : [];
  const codes = c.distinct <= 50 ? shared.slice(0, most) : mixed;
  return {
    column: c.name,
    filled: c.filled,
    distinct: c.distinct,
    ...(c.numbers ? { numbers: c.numbers } : {}),
    ...(c.dates ? { dates: c.dates } : {}),
    ...(codes.length ? { codes: codes.map((t) => t.value) } : {}),
    written_like: [...new Set(c.top.slice(0, 20).map((t) => shape(t.value).slice(0, 60)))].slice(0, 2),
  };
}

export async function readOntology(db: DbClient, organizationId: string): Promise<{ types: OntologyType[]; links: OntologyLink[] }> {
  const { rows: types } = await db.query<{ name: string; property_schema: { key: string; type: string }[] | null; identity_properties: string[] | null; n: number }>(
    `SELECT t.name, t.property_schema, t.identity_properties,
            (SELECT count(*)::int FROM app.ontology_object_instances i WHERE i.object_type_id = t.id) AS n
       FROM app.ontology_object_types t
      WHERE t.organization_id = $1 ORDER BY t.name`,
    [organizationId],
  );
  const { rows: links } = await db.query<OntologyLink>(
    `SELECT l.name, f.name AS "from", t.name AS "to"
       FROM app.ontology_link_types l
       JOIN app.ontology_object_types f ON f.id = l.from_type_id
       JOIN app.ontology_object_types t ON t.id = l.to_type_id
      WHERE l.organization_id = $1 ORDER BY l.name`,
    [organizationId],
  );
  return {
    types: types.map((t) => ({ name: t.name, instances: t.n, identity: t.identity_properties ?? [], properties: (t.property_schema ?? []).map((p) => ({ key: p.key, type: p.type })) })),
    links,
  };
}

/** Columns worth comparing: a small number ("1", "24") is the same everywhere and links nothing. */
const comparable = (c: SourceColumn) => !c.locked && c.distinct >= 2 && !isDate(c) && !(isNumber(c) && c.top.every((t) => t.value.trim().length <= 4));

/**
 * Every column against every property of every object: where the values of a
 * column are the ones that tell the objects of a type apart, the two name the
 * same things.
 */
export async function findMatches(db: DbClient, organizationId: string, source: Source): Promise<Match[]> {
  const now = await currentRows(db, source.dataset);
  const names = source.columns.filter(comparable).map((c) => c.name);
  if (!now || !names.length) return [];
  const { rows } = await db.query<Match>(
    `WITH src AS (
       SELECT DISTINCT e.key AS col, btrim(e.value) AS value
         FROM app.dataset_row r, jsonb_each_text(r.data) e
        WHERE ${now.where} AND e.key = ANY($2::text[]) AND btrim(e.value) <> ''),
     obj AS (
       SELECT i.object_type_id, e.key AS prop, e.value, count(*) AS n
         FROM app.ontology_object_instances i
         JOIN app.ontology_object_types t ON t.id = i.object_type_id
         , jsonb_each_text(i.properties) e
        WHERE t.organization_id = $3 AND length(e.value) BETWEEN 2 AND 200
        GROUP BY 1, 2, 3),
     uniq AS (
       SELECT object_type_id, prop FROM obj GROUP BY 1, 2 HAVING count(*) >= 0.9 * sum(n)),
     size AS (SELECT col, count(*)::int AS n FROM src GROUP BY 1)
     SELECT src.col AS "column", t.name AS type, obj.prop AS property, size.n AS distinct, count(*)::int AS matched
       FROM src
       JOIN obj ON obj.value = src.value
       JOIN uniq ON uniq.object_type_id = obj.object_type_id AND uniq.prop = obj.prop
       JOIN size ON size.col = src.col
       JOIN app.ontology_object_types t ON t.id = obj.object_type_id
      GROUP BY 1, 2, 3, 4
     HAVING count(*) >= greatest(2, 0.3 * size.n)
      ORDER BY count(*)::float / size.n DESC, count(*) DESC, 1, 2, 3
      LIMIT 12`,
    [now.id, names, organizationId],
  );
  return rows;
}

/** Two columns of two sources whose values are, for a good part, the same. */
export interface Shared {
  /** Which source of the list, and its column. */
  a: { source: number; column: string; distinct: number };
  b: { source: number; column: string; distinct: number };
  matched: number;
}

/** Every column of each source against every column of the others. Case and outer spaces do not count, as for a key. */
export async function findShared(db: DbClient, sources: readonly Source[]): Promise<Shared[]> {
  const params: unknown[] = [];
  const reads: string[] = [];
  for (const [i, s] of sources.entries()) {
    const now = await currentRows(db, s.dataset);
    const names = s.columns.filter(comparable).map((c) => c.name);
    if (!now || !names.length) continue;
    params.push(now.id, names);
    reads.push(
      `SELECT DISTINCT ${i} AS s, e.key AS col, lower(btrim(e.value)) AS value
         FROM app.dataset_row r, jsonb_each_text(r.data) e
        WHERE ${now.where.replace("$1", `$${params.length - 1}`)} AND e.key = ANY($${params.length}::text[]) AND length(btrim(e.value)) BETWEEN 2 AND 200`,
    );
  }
  if (reads.length < 2) return [];
  const { rows } = await db.query<{ sa: number; ca: string; na: number; sb: number; cb: string; nb: number; matched: number }>(
    `WITH src AS (${reads.join(" UNION ALL ")}),
     size AS (SELECT s, col, count(*)::int AS n FROM src GROUP BY 1, 2)
     SELECT a.s AS sa, a.col AS ca, x.n AS na, b.s AS sb, b.col AS cb, y.n AS nb, count(*)::int AS matched
       FROM src a JOIN src b ON b.value = a.value AND b.s > a.s
       JOIN size x ON x.s = a.s AND x.col = a.col
       JOIN size y ON y.s = b.s AND y.col = b.col
      GROUP BY 1, 2, 3, 4, 5, 6
     HAVING count(*) >= greatest(2, 0.3 * least(x.n, y.n))
      ORDER BY count(*)::float / least(x.n, y.n) DESC, count(*) DESC, 1, 2, 4, 5
      LIMIT 20`,
    params,
  );
  return rows.map((r) => ({ a: { source: r.sa, column: r.ca, distinct: r.na }, b: { source: r.sb, column: r.cb, distinct: r.nb }, matched: r.matched }));
}

/** The types each source already feeds, by a pipeline that reads it. */
export async function typesFed(db: DbClient, datasetIds: string[]): Promise<Map<string, string[]>> {
  const { rows } = await db.query<{ dataset: string; types: string[] }>(
    `SELECT i->'config'->>'datasetId' AS dataset, array_agg(DISTINCT o->'config'->>'objectTypeName') AS types
       FROM app.pipeline p, jsonb_array_elements(p.nodes) i, jsonb_array_elements(p.nodes) o
      WHERE p.status = 'live' AND i->>'kind' = 'dataset_input' AND o->>'kind' = 'object_output' AND i->'config'->>'datasetId' = ANY($1::text[])
      GROUP BY 1`,
    [datasetIds],
  );
  return new Map(rows.map((r) => [r.dataset, r.types.filter(Boolean)]));
}

/** The newest of a column's values: as numbers when all are, else as text, which is right for dates written year first. */
export function newestOf(values: readonly (string | null)[]): string | null {
  const real = values.filter((v): v is string => v !== null && v.trim() !== "");
  if (!real.length) return null;
  const numeric = real.every((v) => Number.isFinite(Number(v)));
  return real.reduce((a, b) => ((numeric ? Number(b) > Number(a) : b > a) ? b : a));
}

/** The newest value a column holds now, and how many rows carry it. */
export async function newestIn(db: DbClient, dataset: DatasetRow, column: string): Promise<{ value: string; rows: number } | null> {
  const now = await currentRows(db, dataset);
  if (!now) return null;
  const { rows } = await db.query<{ v: string | null; n: number }>(`SELECT r.data->>$2 AS v, count(*)::int AS n FROM app.dataset_row r WHERE ${now.where} GROUP BY 1`, [now.id, column]);
  const value = newestOf(rows.map((r) => r.v));
  return value === null ? null : { value, rows: rows.find((r) => r.v === value)!.n };
}

/** The rows carrying a column's newest value. */
export async function newestRows(db: DbClient, datasetId: string, column: string, limit: number): Promise<Record<string, unknown>[]> {
  const dataset = await getDataset(db, datasetId);
  const now = await currentRows(db, dataset);
  const last = now && (await newestIn(db, dataset, column));
  if (!now || !last) return [];
  const { rows } = await db.query<{ data: Record<string, unknown> }>(
    `SELECT r.data FROM app.dataset_row r WHERE ${now.where} AND r.data->>$2 = $3 ORDER BY r.id + 0 LIMIT $4`,
    [now.id, column, last.value, limit],
  );
  return rows.map((r) => r.data);
}

export const LOOK_GROUPS = ["value", "hour", "day", "month", "year"] as const;
export const LOOK_MEASURES = ["count", "distinct", "average", "sum", "smallest", "largest"] as const;
export interface Look {
  by: { column: string; group: (typeof LOOK_GROUPS)[number] }[];
  measures: { of: (typeof LOOK_MEASURES)[number]; column: string }[];
  only: { column: string; op: "is" | "is_not" | "from" | "to"; values: string[] }[];
  /** Largest first measure first, or in the order of the groups. */
  order: "largest" | "smallest" | "group";
}
export interface Looked {
  columns: string[];
  lines: (string | number | null)[][];
  /** Lines there are in all, and those left out for holding too few rows. */
  total: number;
  hidden: number;
}
const LOOK_LINES = 40;
/** What is counted may be people: where a column identifies one, or says an age, a line needs five rows. */
export const leastRows = (s: Source) => (s.columns.some((c) => c.locked || /(^|[^a-z])(age|dob|ddn|naiss|birth)/i.test(c.name)) ? MIN_ROWS : 1);

/** One table computed on every row a source holds now. Every name and value travels as a parameter. */
export async function lookAt(db: DbClient, source: Source, look: Look): Promise<Looked> {
  const columns = [...look.by.map((b) => (b.group === "value" ? b.column : `${b.column} by ${b.group}`)), ...look.measures.map((m) => (m.of === "count" ? "count" : `${m.of} ${m.column}`))];
  const now = await currentRows(db, source.dataset);
  if (!now) return { columns, lines: [], total: 0, hidden: 0 };
  const params: unknown[] = [now.id];
  const put = (v: unknown) => `$${params.push(v)}`;
  const text = (c: string) => `btrim(coalesce(r.data->>${put(c)}::text, ''))`;
  const num = (c: string) => { const t = text(c); return `CASE WHEN ${t} ~ ${put(NUMBER)} THEN replace(${t}, ',', '.')::float8 END`; };
  const cut = { value: null, hour: [12, 2], day: [1, 10], month: [1, 7], year: [1, 4] } as const;
  const by = look.by.map((b) => { const part = cut[b.group]; return part ? `CASE WHEN ${text(b.column)} ~ ${put(DATE)} THEN substr(${text(b.column)}, ${part[0]}, ${part[1]}) ELSE '' END` : `left(${text(b.column)}, 200)`; });
  const as = { average: "avg", sum: "sum", smallest: "min", largest: "max" } as const;
  const measures = look.measures.map((m) => (m.of === "count" ? "count(*)::float8" : m.of === "distinct" ? `count(DISTINCT nullif(lower(${text(m.column)}), ''))::float8` : `round(${as[m.of]}(${num(m.column)})::numeric, 2)::float8`));
  const only = look.only.map((f) => {
    if (f.op === "is" || f.op === "is_not") return `${f.op === "is" ? "" : "NOT "}lower(${text(f.column)}) = ANY(${put(f.values.map((v) => v.trim().toLowerCase()))}::text[])`;
    const v = f.values[0] ?? "";
    const sign = f.op === "from" ? ">=" : "<=";
    const dated = source.columns.some((c) => c.name === f.column && isDate(c));
    return !dated && new RegExp(NUMBER).test(v) ? `${num(f.column)} ${sign} ${put(Number(v.trim().replace(",", ".")))}::float8` : `left(${text(f.column)}, ${put(v.length)}::int) ${sign} ${put(v)}::text`;
  });
  const least = put(leastRows(source));
  const first = look.order === "group" ? `g` : `(m->>0)::float8 ${look.order === "largest" ? "DESC" : "ASC"} NULLS LAST, g`;
  const { rows } = await db.query<{ lines: { g: string[]; m: (number | null)[] }[] | null; total: number; hidden: number }>(
    `WITH c AS (
       SELECT jsonb_build_array(${by.join(", ")}) AS g, jsonb_build_array(${measures.join(", ")}) AS m, count(*) AS n
         FROM app.dataset_row r
        WHERE ${[now.where, ...only].join(" AND ")}
        GROUP BY 1),
     kept AS (SELECT g, m, row_number() OVER (ORDER BY ${first}) AS at FROM c WHERE n >= ${least}::int)
     SELECT (SELECT jsonb_agg(jsonb_build_object('g', g, 'm', m) ORDER BY at) FROM kept WHERE at <= ${LOOK_LINES}) AS lines,
            (SELECT count(*)::int FROM kept) AS total, (SELECT count(*)::int FROM c WHERE n < ${least}::int) AS hidden`,
    params,
  );
  // Few people behind many rows is something said of them.
  const few = look.measures.map((m) => m.of === "distinct" && source.columns.some((c) => c.name === m.column && c.locked));
  return {
    columns,
    lines: (rows[0]?.lines ?? []).map((r) => [...r.g.map((v) => v || "not given"), ...r.m.map((v, i) => (few[i] && v !== null && v < MIN_ROWS ? null : v))]),
    total: rows[0]?.total ?? 0,
    hidden: rows[0]?.hidden ?? 0,
  };
}

/** How many rows, and how many different ones by these columns. A blank counts as a value of its own. */
export async function countUnique(db: DbClient, dataset: DatasetRow, columns: string[], newest: string | null): Promise<{ rows: number; distinct: number }> {
  const now = await currentRows(db, dataset);
  if (!now || !columns.length) return { rows: 0, distinct: 0 };
  const params: unknown[] = [now.id, ...columns];
  let only = "";
  if (newest) {
    const last = await newestIn(db, dataset, newest);
    if (!last) return { rows: 0, distinct: 0 };
    params.push(newest, last.value);
    only = ` AND r.data->>$${params.length - 1} = $${params.length}`;
  }
  const { rows } = await db.query<{ rows: number; distinct: number }>(
    `SELECT count(*)::int AS rows, (count(DISTINCT jsonb_build_array(${columns.map((_, i) => `lower(btrim(coalesce(r.data->>$${i + 2}, '')))`).join(", ")})))::int AS distinct
       FROM app.dataset_row r WHERE ${now.where}${only}`,
    params,
  );
  return rows[0] ?? { rows: 0, distinct: 0 };
}
