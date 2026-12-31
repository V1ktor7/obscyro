import { z } from "zod";

import type { DbClient } from "../lib/db.js";
import { BadRequest, Conflict, NotFound } from "../lib/errors.js";
import { buildMapProperties, type MappingRule } from "./channel-runner.js";
import { currentRows, isDate, isNumber, newestIn, readOntology, type OntologyLink, type OntologyType, type Source } from "./data-profile.js";
import { slugify } from "./datasets.js";
import { identityKeyOf, setIdentityProperties } from "./identity.js";
import { getOrCreateObjectType, type EnvironmentRow } from "./ontology.js";
import { applyCast, applyDerive, createPipeline, deletePipeline, execute, getPipeline, listPipelines, savePipeline, type LinkRule, type Pipeline, type PipelineEdge, type PipelineNode, type Row } from "./pipeline.js";

// ---------------------------------------------------------------------------
// How a source enters the ontology, as one small object a person can read.
//
// The agent writes it, a person changes it, and neither is believed: `testPlan`
// tries it on every row with the functions the real run uses, and `connect`
// tests it again before writing. A plan becomes an ordinary pipeline, so what
// the agent built is seen, paused and changed where every other pipeline is.
// ---------------------------------------------------------------------------

const word = z.string().trim().min(1).max(80);
export const KINDS = ["text", "number", "date"] as const;
export const planSchema = z.object({
  type: word,
  description: z.string().trim().max(200),
  /** Properties that, together, say which object a row is about. */
  key: z.array(word).min(1).max(8),
  /** Keep only the rows carrying this column's newest value; null for every row. */
  newest: z.string().min(1).max(200).nullable(),
  fields: z.array(z.object({ column: z.string().min(1).max(200), property: word, kind: z.enum(KINDS) })).min(1).max(80),
  links: z.array(z.object({ column: z.string().min(1).max(200), link: word, type: word, property: word })).max(6),
  /** The property that says which source an object came from, for sources that never say it in their rows. Its value is `originOf`. */
  origin: word.nullable().optional(),
});
export type Plan = z.infer<typeof planSchema>;
/** One source and how it enters. Several are proposed, tested and connected together. */
export interface Part {
  source: Source;
  plan: Plan;
}
/** Sources one conversation can hold. */
export const MAX_SOURCES = 6;

/** What a source is called when its own rows do not say: its folder, or its name when it is in none. Never written by a model. */
export const originOf = (d: Pick<Source["dataset"], "name" | "path">): string => (d.path ?? "").replace(/^\/+/, "") || d.name;
const ORIGIN_COLUMN = "obscyro_origin";

/** More objects than this in one go, and it is a history, not a set of things. */
export const MAX_OBJECTS = 20_000;
export const NOT_STATED = "Not stated";

export interface Report {
  /** Rows of the source, and those the plan keeps. */
  rows: number;
  kept: number;
  newest: string | null;
  objects: number;
  isNew: boolean;
  /** Objects already there that this would update. */
  updates: number;
  /** Objects another source of the same proposal also describes: one object, written by both. */
  shared: number;
  /** Rows whose key another, different row already has. */
  duplicates: number;
  duplicateExample: Record<string, unknown>[];
  fields: { property: string; filled: number; blank: number; unreadable: number; unreadableAs: string[]; isNew: boolean }[];
  links: { link: string; type: string; values: number; matched: number; missing: string[] }[];
  /** The first objects, as they would be written. */
  sample: Record<string, unknown>[];
  /** What stops it, in words. Empty when it can be connected. */
  problems: string[];
}

const plural = (n: number, one: string) => `${n.toLocaleString("en-CA")} ${one}${n === 1 ? "" : "s"}`;
const NAME = /^[\p{L}][\p{L}\p{N} _-]*$/u;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** What is wrong with a plan before a row is read: a column that is not there, a locked one, a link that means something else. */
export function planProblems(plan: Plan, source: Source, types: OntologyType[], links: OntologyLink[]): string[] {
  const out: string[] = [];
  const columns = new Map(source.columns.map((c) => [c.name, c]));
  for (const name of new Set([...plan.fields.map((f) => f.column), ...plan.links.map((l) => l.column), ...(plan.newest ? [plan.newest] : [])])) {
    const c = columns.get(name);
    if (!c) out.push(`The source has no column "${name}".`);
    else if (c.locked) out.push(`"${name}" identifies a person and stays out.`);
    // A dot reads as a path into a nested value, all along the pipeline.
    else if (name.includes(".")) out.push(`"${name}" has a dot in its name, which a pipeline cannot read.`);
  }
  const newest = plan.newest ? columns.get(plan.newest) : undefined;
  if (newest && !isDate(newest) && !isNumber(newest)) out.push(`"${newest.name}" has no newest value: it is neither a date written year first nor a number.`);

  if (!NAME.test(plan.type)) out.push(`"${plan.type}" cannot name a type: letters, digits, spaces and dashes only.`);
  const properties = [...plan.fields.map((f) => f.property), ...(plan.origin ? [plan.origin] : [])];
  for (const p of new Set(properties)) {
    if (properties.filter((x) => x === p).length > 1) out.push(`Two columns enter as "${p}".`);
    if (!NAME.test(p)) out.push(`"${p}" cannot name a property: letters, digits, spaces and dashes only.`);
  }
  for (const k of plan.key) if (!properties.includes(k)) out.push(`"${k}" is part of the key but no column enters as it.`);

  const type = types.find((t) => t.name === plan.type);
  const near = type ? undefined : types.find((t) => same(t.name, plan.type));
  if (near) out.push(`There is already a type called "${near.name}".`);
  if (type?.identity.length && (type.identity.length !== plan.key.length || !type.identity.every((k) => plan.key.includes(k)))) {
    out.push(`"${type.name}" is already told apart by ${type.identity.join(" + ")}. Use the same key.`);
  }
  for (const f of plan.fields) {
    const p = type?.properties.find((x) => x.key === f.property);
    if (p && (p.type === "number") !== (f.kind === "number")) out.push(`"${f.property}" is ${p.type === "number" ? "a number" : "text"} on "${plan.type}".`);
  }
  if (plan.origin && type?.properties.some((x) => x.key === plan.origin && x.type === "number")) out.push(`"${plan.origin}" is a number on "${plan.type}".`);
  for (const l of plan.links) {
    const to = types.find((t) => t.name === l.type);
    if (!to) out.push(`There is no type "${l.type}" to link to.`);
    else if (!to.properties.some((p) => p.key === l.property)) out.push(`"${l.type}" has no property "${l.property}".`);
    const known = links.find((x) => same(x.name, l.link));
    if (known && (known.name !== l.link || known.from !== plan.type || known.to !== l.type)) out.push(`The link "${known.name}" already goes from ${known.from} to ${known.to}. Give this one another name.`);
  }
  if (new Set(plan.links.map((l) => l.link)).size < plan.links.length) out.push("Two links have the same name.");
  return out;
}

/** The plan as the pipeline that carries it out: read, clean, write. */
export function compile(
  plan: Plan,
  source: Pick<Source, "dataset">,
  madeType: boolean,
  /** `together`: the connections made in the same click. `keepsAll`: another source describes the same objects, so one leaving this source is not gone. */
  { together = [], keepsAll = false }: { together?: string[]; keepsAll?: boolean } = {},
): { nodes: PipelineNode[]; edges: PipelineEdge[] } {
  const numbers = plan.fields.filter((f) => f.kind === "number");
  // A blank in the key would make one new object at every run. Where the key is
  // text, the blank is said instead.
  const said = plan.fields.filter((f) => f.kind === "text" && plan.key.includes(f.property)).map((f) => f.column);
  const mapping: (MappingRule & { kind: "scalar" })[] = plan.fields.map((f) => ({ from: f.column, to: f.property, kind: "scalar", coerce: f.kind === "number" ? "number" : "string" }));
  if (plan.origin) mapping.push({ from: ORIGIN_COLUMN, to: plan.origin, kind: "scalar", coerce: "string" });
  const linkRules: LinkRule[] = plan.links.map((l) => ({ linkType: l.link, targetType: l.type, fromColumn: l.column, targetProperty: l.property, direction: "out" }));
  return {
    nodes: [
      {
        id: "in", kind: "dataset_input", x: 60, y: 100,
        name: plan.newest ? `${source.dataset.name}, newest ${plan.newest} only` : source.dataset.name,
        config: { datasetId: source.dataset.id, ...(plan.newest ? { newestOf: plan.newest } : {}) },
      },
      {
        id: "clean", kind: "cast", name: "Clean", x: 360, y: 100,
        config: { casts: numbers.map((f) => ({ column: f.column, to: "number" })), trim: plan.fields.map((f) => f.column), fillNulls: Object.fromEntries(said.map((c) => [c, NOT_STATED])), onError: "null" },
      },
      ...(plan.origin
        ? [{ id: "origin", kind: "derive" as const, name: `From ${originOf(source.dataset)}`, x: 510, y: 100, config: { as: ORIGIN_COLUMN, op: "constant", value: originOf(source.dataset) } }]
        : []),
      {
        id: "out", kind: "object_output", name: plan.type, x: 660, y: 100,
        config: {
          objectTypeName: plan.type, identityProperties: plan.key, columnMapping: mapping, linkRules, madeType, ...(together.length > 1 ? { together } : {}),
          // What the newest no longer lists goes, among what this pipeline wrote. An installation absent altogether keeps its own: absent is not closed.
          ...(plan.newest && !keepsAll ? { retireUnwritten: true, retireOwnOnly: true } : {}),
        },
      },
    ],
    edges: [{ from: "in", to: "clean" }, ...(plan.origin ? [{ from: "clean", to: "origin" }, { from: "origin", to: "out" }] : [{ from: "clean", to: "out" }])],
  };
}

const text = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** A source that links to the objects of another comes after it. Otherwise the order given stands. */
export function inOrder<T extends { plan: Plan }>(parts: readonly T[]): T[] {
  const left = [...parts];
  const out: T[] = [];
  while (left.length) {
    const free = left.findIndex((p) => !left.some((q) => q !== p && q.plan.type !== p.plan.type && p.plan.links.some((l) => l.type === q.plan.type)));
    out.push(...left.splice(Math.max(free, 0), 1));
  }
  return out;
}

/** What the sources tested so far would have put in the ontology. */
interface Ahead {
  types: OntologyType[];
  links: OntologyLink[];
  objects: Map<string, Map<string, Record<string, unknown>>>;
}

/**
 * Try plans on every row, each one as if those before it had entered: a source
 * can then link to, or complete, objects that another of them brings. Nothing
 * is written. The reports are in the order of the parts.
 */
export async function testPlans(db: DbClient, env: Pick<EnvironmentRow, "organizationId">, parts: readonly Part[]): Promise<Report[]> {
  const ahead: Ahead = { ...(await readOntology(db, env.organizationId)), objects: new Map() };
  const reports = new Map<Part, Report>();
  for (const part of inOrder(parts)) reports.set(part, await testOne(db, env, part, ahead));
  return parts.map((p) => reports.get(p)!);
}
export async function testPlan(db: DbClient, env: Pick<EnvironmentRow, "organizationId">, source: Source, plan: Plan): Promise<Report> {
  return (await testPlans(db, env, [{ source, plan }]))[0]!;
}

async function testOne(db: DbClient, env: Pick<EnvironmentRow, "organizationId">, { source, plan }: Part, ahead: Ahead): Promise<Report> {
  const { types, links } = ahead;
  const type = types.find((t) => t.name === plan.type);
  const report: Report = {
    rows: source.rows, kept: source.rows, newest: null, objects: 0, isNew: !type, updates: 0, shared: 0, duplicates: 0, duplicateExample: [],
    fields: [], links: [], sample: [], problems: planProblems(plan, source, types, links),
  };
  if (report.problems.length) return report;
  const now = await currentRows(db, source.dataset);
  if (!now || !source.rows) return { ...report, kept: 0, problems: ["The source has no rows."] };

  if (plan.newest) {
    const last = await newestIn(db, source.dataset, plan.newest);
    report.newest = last?.value ?? null;
    report.kept = last?.rows ?? 0;
  }
  if (report.kept > MAX_OBJECTS) {
    report.problems.push(`${plural(report.kept, "object")} would be written, and the limit is ${MAX_OBJECTS.toLocaleString("en-CA")}. A source that keeps its history enters by its newest date.`);
    return report;
  }

  // Only the columns the plan uses leave the database.
  const columns = [...new Set([...plan.fields.map((f) => f.column), ...plan.links.map((l) => l.column)])];
  const params: unknown[] = [now.id, ...columns];
  let only = "";
  if (plan.newest) {
    params.push(plan.newest, report.newest);
    only = ` AND r.data->>$${params.length - 1} = $${params.length}`;
  }
  const { rows: read } = await db.query<{ v: (string | null)[] }>(
    `SELECT jsonb_build_array(${columns.map((_, i) => `r.data->>$${i + 2}`).join(", ")}) AS v FROM app.dataset_row r WHERE ${now.where}${only} ORDER BY r.id`,
    params,
  );
  const raw: Row[] = read.map((r) => Object.fromEntries(columns.map((c, i) => [c, r.v[i] ?? null])));

  // From here on, the functions of the real run.
  const { nodes } = compile(plan, source, !type);
  const config = (kind: PipelineNode["kind"]) => nodes.find((n) => n.kind === kind)?.config;
  const trimmed = applyCast(raw, config("cast")!).rows;
  const clean = plan.origin ? applyDerive(trimmed, config("derive")!) : trimmed;
  const rules = config("object_output")!.columnMapping as MappingRule[];
  const objects = clean.map((r) => buildMapProperties(r, rules, []).properties);

  const seen = new Map<string, Record<string, unknown>>();
  let noKey = 0;
  for (const o of objects) {
    const k = identityKeyOf(o, plan.key);
    if (k === null) {
      noKey++;
      continue;
    }
    const first = seen.get(k);
    if (!first) seen.set(k, o);
    // The same line twice is one object. Two lines that differ would overwrite each other.
    else if (JSON.stringify(first) !== JSON.stringify(o)) {
      report.duplicates++;
      if (!report.duplicateExample.length) report.duplicateExample = [first, o];
    }
  }
  report.objects = seen.size;
  report.sample = [...seen.values()].slice(0, 8);

  report.fields = plan.fields.map((f) => {
    let filled = 0;
    let blank = 0;
    const bad = new Map<string, number>();
    raw.forEach((r, i) => {
      const was = text(r[f.column]);
      if (!was) blank++;
      else if (f.kind === "number" ? objects[i]![f.property] === null : f.kind === "date" && !/^\d{4}(-\d{2}){0,2}/.test(was)) bad.set(was, (bad.get(was) ?? 0) + 1);
      else filled++;
    });
    return {
      property: f.property, filled, blank,
      unreadable: [...bad.values()].reduce((a, b) => a + b, 0),
      unreadableAs: [...bad].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([v]) => v.slice(0, 60)),
      isNew: !type?.properties.some((p) => p.key === f.property),
    };
  });

  for (const l of plan.links) {
    const values = [...new Set(raw.map((r) => text(r[l.column])).filter(Boolean))];
    const { rows: hit } = await db.query<{ v: string }>(
      `SELECT DISTINCT i.properties->>$2 AS v
         FROM app.ontology_object_instances i JOIN app.ontology_object_types t ON t.id = i.object_type_id
        WHERE t.organization_id = $1 AND t.name = $3 AND i.properties->>$2 = ANY($4::text[])`,
      [env.organizationId, l.property, l.type, values],
    );
    // The run finds an object by the property that alone identifies it whatever the case, and by any other as it is written.
    const alone = types.find((t) => t.name === l.type)?.identity.join("\n") === l.property;
    const as = (v: string) => (alone ? identityKeyOf({ v }, ["v"]) ?? v : v);
    const known = new Set(hit.map((h) => as(h.v)));
    for (const o of ahead.objects.get(l.type)?.values() ?? []) known.add(as(text(o[l.property])));
    const left = alone ? values.map(as).filter((k) => !known.has(k)) : [];
    if (left.length) {
      const { rows: same } = await db.query<{ k: string }>(
        `SELECT x.identity_key AS k FROM app.instance_identity x JOIN app.ontology_object_types t ON t.id = x.object_type_id
          WHERE t.organization_id = $1 AND t.name = $2 AND x.identity_key = ANY($3::text[])`,
        [env.organizationId, l.type, left],
      );
      for (const s of same) known.add(s.k);
    }
    const missing = values.filter((v) => !known.has(as(v)));
    report.links.push({ link: l.link, type: l.type, values: values.length, matched: values.length - missing.length, missing: missing.slice(0, 20) });
    if (missing.length === values.length) report.problems.push(`No value of "${l.column}" is a ${l.property} of ${l.type}.`);
  }

  // The same objects from somewhere else: those of the sources before this one,
  // and those another connection still writes. Where the two say different things
  // of one property, each run would erase what the other wrote.
  const others = ahead.objects.get(plan.type) ?? new Map<string, Record<string, unknown>>();
  const clash = new Map<string, number>();
  const compare = (mine: Record<string, unknown>, theirs: Record<string, unknown>) => {
    for (const p of schemaOf(plan).map((s) => s.key)) if (!plan.key.includes(p) && p in theirs && text(mine[p]) !== text(theirs[p])) clash.set(p, (clash.get(p) ?? 0) + 1);
  };
  const there = new Set<string>();
  if (type) {
    const { rows } = await db.query<{ k: string; other: Record<string, unknown> | null }>(
      `SELECT x.identity_key AS k,
              CASE WHEN q.id IS NOT NULL THEN i.properties END AS other
         FROM app.instance_identity x
         JOIN app.ontology_object_types t ON t.id = x.object_type_id
         JOIN app.ontology_object_instances i ON i.id = x.instance_id
         LEFT JOIN app.pipeline q ON q.id::text = i.provenance->>'pipelineId' AND q.status = 'live' AND NOT (q.nodes @> $4::jsonb)
        WHERE t.organization_id = $1 AND t.name = $2 AND x.identity_key = ANY($3::text[])`,
      [env.organizationId, plan.type, [...seen.keys()], JSON.stringify([{ kind: "dataset_input", config: { datasetId: source.dataset.id } }])],
    );
    for (const r of rows) {
      there.add(r.k);
      if (r.other && !others.has(r.k)) compare(seen.get(r.k)!, r.other);
    }
  }
  for (const [k, mine] of seen) {
    const theirs = others.get(k);
    if (!theirs) continue;
    there.add(k);
    report.shared++;
    compare(mine, theirs);
  }
  report.updates = there.size;
  for (const [p, n] of clash) report.problems.push(`"${p}" is not the same for ${plural(n, "object")} that another source also describes. Give each source its own property.`);
  if (noKey) report.problems.push(`${plural(noKey, "row")} ${noKey === 1 ? "has" : "have"} no value for the key ${plan.key.join(" + ")}.`);
  if (report.duplicates) report.problems.push(`${plan.key.join(" + ")} cannot be the key: ${plural(report.duplicates, "duplicate")}.`);

  // What comes next is tested as if this had entered.
  const schema = schemaOf(plan).map((s) => ({ key: s.key, type: s.type }));
  if (type) type.properties = [...type.properties, ...schema.filter((s) => !type.properties.some((p) => p.key === s.key))];
  else types.push({ name: plan.type, instances: 0, identity: plan.key, properties: schema });
  for (const l of plan.links) if (!links.some((x) => x.name === l.link)) links.push({ name: l.link, from: plan.type, to: l.type });
  for (const [k, o] of seen) others.set(k, { ...others.get(k), ...o });
  ahead.objects.set(plan.type, others);
  return report;
}

/** The properties a plan writes, as a type declares them. */
const schemaOf = (plan: Plan) => [
  ...plan.fields.map((f) => ({ key: f.property, type: f.kind === "number" ? ("number" as const) : ("string" as const), label: f.property.replace(/_/g, " ") })),
  ...(plan.origin ? [{ key: plan.origin, type: "string" as const, label: plan.origin.replace(/_/g, " ") }] : []),
];

const slugOf = (datasetId: string, type: string) => `link-${datasetId.slice(0, 8)}-${slugify(type)}`;
export interface Connected {
  /** The first connection. Taking it back takes back those made with it. */
  pipelineId: string;
  objects: number;
  linked: number;
  /** Whether it can be taken back whole: the types exist only because of this. */
  undoable: boolean;
}

/** One source, written: its type, its properties, and a pipeline that ran once and follows it from now on. */
async function enter(db: DbClient, env: EnvironmentRow, { source, plan }: Part, report: Report, slug: string, had: boolean, graph: ReturnType<typeof compile>, userId: string) {
  const schema = schemaOf(plan);
  const typeId = await getOrCreateObjectType(db, env.id, plan.type, plan.description || null, schema);
  let pipelineId: string | undefined;
  try {
    if (report.isNew) await setIdentityProperties(db, typeId, plan.key);
    else await db.query(
      `UPDATE app.ontology_object_types t
          SET property_schema = coalesce(t.property_schema, '[]'::jsonb) || (
            SELECT coalesce(jsonb_agg(f), '[]'::jsonb) FROM jsonb_array_elements($2::jsonb) f
             WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(t.property_schema, '[]'::jsonb)) p WHERE p->>'key' = f->>'key'))
        WHERE t.id = $1`,
      [typeId, JSON.stringify(schema)],
    );
    const made = await createPipeline(db, { projectId: env.id, name: `${source.dataset.name} → ${plan.type}`, slug, description: "Built on the Data page", createdBy: userId });
    pipelineId = made.id;
    const ready = await savePipeline(db, made.id, { ...graph, status: "draft" });
    const run = await execute(db, ready, { trigger: "manual" });
    if (run.status === "failed") throw BadRequest("CONNECT_FAILED", run.error ?? "The rows could not be written.");
    // Live only once a first run went through: from here it follows the source.
    await savePipeline(db, made.id, { status: "live" });
    return { pipelineId: made.id, typeId, objects: run.rowsOut, linked: run.nodeStats.out?.linked ?? 0 };
  } catch (err) {
    if (pipelineId && !had) await deletePipeline(db, pipelineId);
    if (report.isNew) await db.query(`DELETE FROM app.ontology_object_types WHERE id = $1`, [typeId]);
    throw err;
  }
}

/** A person confirmed the plans: test them once more, then write each as a pipeline and run it. All of them enter, or none when that can be undone. */
export async function connect(db: DbClient, env: EnvironmentRow, given: readonly Part[], userId: string, onPart: (at: number, of: number) => void = () => undefined): Promise<Connected> {
  const parts = inOrder(given);
  const reports = await testPlans(db, env, parts);
  const several = parts.length > 1;
  const problems = reports.flatMap((r, i) => r.problems.map((p) => (several ? `${parts[i]!.source.dataset.name}: ${p}` : p)));
  if (problems.length) throw BadRequest("PLAN_NOT_READY", problems.join(" "));

  const slugs = parts.map((p) => slugOf(p.source.dataset.id, p.plan.type));
  const { rows: before } = await db.query<{ slug: string; made: boolean | null; together: string[] | null }>(
    `SELECT p.slug, (n->'config'->>'madeType')::boolean AS made, n->'config'->'together' AS together
       FROM app.pipeline p, jsonb_array_elements(p.nodes) n
      WHERE p.project_id = $1 AND p.slug = ANY($2::text[]) AND n->>'kind' = 'object_output'`,
    [env.id, slugs],
  );
  const was = (slug: string) => before.find((b) => b.slug === slug);
  // A type is this connection's own when one of its sources brought it, now or before.
  const own = new Set(parts.flatMap((p, i) => (reports[i]!.isNew || was(slugs[i]!)?.made === true ? [p.plan.type] : [])));
  const together = [...new Set([...slugs, ...before.flatMap((b) => b.together ?? [])])];
  const sharedTypes = new Set(parts.flatMap((p, i) => (reports[i]!.shared ? [p.plan.type] : [])));

  const done: Awaited<ReturnType<typeof enter>>[] = [];
  for (const [i, part] of parts.entries()) {
    onPart(i + 1, parts.length);
    const { type } = part.plan;
    const graph = compile(part.plan, part.source, own.has(type), { together, keepsAll: sharedTypes.has(type) });
    try {
      done.push(await enter(db, env, part, reports[i]!, slugs[i]!, !!was(slugs[i]!), graph, userId));
    } catch (err) {
      if (!done.length) throw err;
      const names = parts.slice(0, i).map((p) => p.source.dataset.name).join(", ");
      const why = (err as Error).message;
      // Nothing of what entered was there before: it goes too, and the ontology is as it was.
      const fresh = parts.slice(0, i).every((p, j) => !was(slugs[j]!) && parts.some((q, k) => k < i && q.plan.type === p.plan.type && reports[k]!.isNew));
      if (!fresh) throw BadRequest("CONNECT_PARTLY", `${names} entered. ${part.source.dataset.name} did not: ${why}`);
      for (const d of done) await deletePipeline(db, d.pipelineId);
      await db.query(`DELETE FROM app.ontology_object_types WHERE id = ANY($1::uuid[])`, [done.map((d) => d.typeId)]);
      throw BadRequest("CONNECT_FAILED", `${part.source.dataset.name}: ${why} Nothing was kept.`);
    }
  }
  return {
    pipelineId: done[0]!.pipelineId,
    objects: reports.reduce((n, r) => n + r.objects - r.shared, 0),
    linked: done.reduce((n, d) => n + d.linked, 0),
    undoable: parts.every((p) => own.has(p.plan.type)),
  };
}

/** Take a connection back, and those made with it: the pipelines, and the types when they exist only because of them. */
export async function disconnect(db: DbClient, env: EnvironmentRow, pipelineId: string): Promise<{ type: string; objects: number }> {
  const p = await getPipeline(db, pipelineId);
  const outOf = (x: Pick<Pipeline, "nodes">) => x.nodes.find((n) => n.kind === "object_output")?.config;
  if (p.projectId !== env.id || !p.slug.startsWith("link-") || !outOf(p)) throw NotFound("PIPELINE_NOT_FOUND", "This connection is not in this project.");
  const together = (outOf(p)!.together ?? []) as string[];
  const all = together.length ? (await listPipelines(db, env.id)).filter((x) => x.id === p.id || (together.includes(x.slug) && x.slug.startsWith("link-") && outOf(x))) : [p];
  const kept = all.find((x) => outOf(x)!.madeType !== true);
  if (kept) throw Conflict("TYPE_SHARED", `"${String(outOf(kept)!.objectTypeName)}" was there before this source. Pause the pipeline instead: its objects stay.`);
  const names = [...new Set(all.map((x) => String(outOf(x)!.objectTypeName)))];
  const { rows } = await db.query<{ id: string; name: string; mine: number; others: number; readers: number }>(
    `SELECT t.id, t.name,
            (SELECT count(*)::int FROM app.ontology_object_instances i WHERE i.object_type_id = t.id AND i.provenance->>'pipelineId' = ANY($3::text[])) AS mine,
            (SELECT count(*)::int FROM app.ontology_object_instances i WHERE i.object_type_id = t.id AND (i.provenance->>'pipelineId' = ANY($3::text[])) IS NOT TRUE) AS others,
            (SELECT count(*)::int FROM app.pipeline q, jsonb_array_elements(q.nodes) n
              WHERE q.id::text <> ALL($3::text[]) AND n->>'kind' = 'object_output' AND n->'config'->>'objectTypeName' = t.name
                AND q.project_id IN (SELECT id FROM app.project WHERE organization_id = $1)) AS readers
       FROM app.ontology_object_types t WHERE t.organization_id = $1 AND t.name = ANY($2::text[])`,
    [env.organizationId, names, all.map((x) => x.id)],
  );
  const busy = rows.find((t) => t.others > 0 || t.readers > 0);
  if (busy) throw Conflict("TYPE_SHARED", `Something else writes "${busy.name}" now. Nothing was removed.`);
  for (const x of all) await deletePipeline(db, x.id);
  await db.query(`DELETE FROM app.ontology_object_types WHERE id = ANY($1::uuid[])`, [rows.map((t) => t.id)]);
  return { type: names.join(", "), objects: rows.reduce((n, t) => n + t.mine, 0) };
}
