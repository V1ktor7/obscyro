import { z } from "zod";

import type { DbClient } from "../lib/db.js";
import { BadRequest, Conflict, NotFound } from "../lib/errors.js";
import { buildMapProperties, type MappingRule } from "./channel-runner.js";
import { currentRows, isDate, isNumber, newestIn, readOntology, type OntologyLink, type OntologyType, type Source } from "./data-profile.js";
import { slugify } from "./datasets.js";
import { identityKeyOf, setIdentityProperties } from "./identity.js";
import { getOrCreateObjectType, type EnvironmentRow } from "./ontology.js";
import { applyCast, createPipeline, deletePipeline, execute, getPipeline, savePipeline, type LinkRule, type PipelineEdge, type PipelineNode, type Row } from "./pipeline.js";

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
});
export type Plan = z.infer<typeof planSchema>;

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
  const properties = plan.fields.map((f) => f.property);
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
export function compile(plan: Plan, source: Pick<Source, "dataset">, madeType: boolean): { nodes: PipelineNode[]; edges: PipelineEdge[] } {
  const numbers = plan.fields.filter((f) => f.kind === "number");
  // A blank in the key would make one new object at every run. Where the key is
  // text, the blank is said instead.
  const said = plan.fields.filter((f) => f.kind === "text" && plan.key.includes(f.property)).map((f) => f.column);
  const mapping: (MappingRule & { kind: "scalar" })[] = plan.fields.map((f) => ({ from: f.column, to: f.property, kind: "scalar", coerce: f.kind === "number" ? "number" : "string" }));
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
      {
        id: "out", kind: "object_output", name: plan.type, x: 660, y: 100,
        config: {
          objectTypeName: plan.type, identityProperties: plan.key, columnMapping: mapping, linkRules, madeType,
          // What the newest no longer lists goes, among what this pipeline wrote. An installation absent altogether keeps its own: absent is not closed.
          ...(plan.newest ? { retireUnwritten: true, retireOwnOnly: true } : {}),
        },
      },
    ],
    edges: [{ from: "in", to: "clean" }, { from: "clean", to: "out" }],
  };
}

const text = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** Try the plan on every row. Nothing is written. */
export async function testPlan(db: DbClient, env: Pick<EnvironmentRow, "organizationId">, source: Source, plan: Plan): Promise<Report> {
  const { types, links } = await readOntology(db, env.organizationId);
  const type = types.find((t) => t.name === plan.type);
  const report: Report = {
    rows: source.rows, kept: source.rows, newest: null, objects: 0, isNew: !type, updates: 0, duplicates: 0, duplicateExample: [],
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
  const clean = applyCast(raw, nodes[1]!.config).rows;
  const rules = nodes[2]!.config.columnMapping as MappingRule[];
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
    const known = new Set(hit.map((h) => h.v));
    const missing = values.filter((v) => !known.has(v));
    report.links.push({ link: l.link, type: l.type, values: values.length, matched: known.size, missing: missing.slice(0, 20) });
    if (!known.size) report.problems.push(`No value of "${l.column}" is a ${l.property} of ${l.type}.`);
  }

  if (type) {
    const { rows: there } = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM app.instance_identity x JOIN app.ontology_object_types t ON t.id = x.object_type_id
        WHERE t.organization_id = $1 AND t.name = $2 AND x.identity_key = ANY($3::text[])`,
      [env.organizationId, plan.type, [...seen.keys()]],
    );
    report.updates = there[0]?.n ?? 0;
  }
  if (noKey) report.problems.push(`${plural(noKey, "row")} ${noKey === 1 ? "has" : "have"} no value for the key ${plan.key.join(" + ")}.`);
  if (report.duplicates) report.problems.push(`${plan.key.join(" + ")} cannot be the key: ${plural(report.duplicates, "duplicate")}.`);
  return report;
}

const slugOf = (datasetId: string, type: string) => `link-${datasetId.slice(0, 8)}-${slugify(type)}`;
export interface Connected {
  pipelineId: string;
  objects: number;
  linked: number;
  /** Whether it can be taken back whole: the type exists only because of this. */
  undoable: boolean;
}

/** A person confirmed the plan: test it once more, then write it as a pipeline and run it. */
export async function connect(db: DbClient, env: EnvironmentRow, source: Source, plan: Plan, userId: string): Promise<Connected> {
  const report = await testPlan(db, env, source, plan);
  if (report.problems.length) throw BadRequest("PLAN_NOT_READY", report.problems.join(" "));

  const slug = slugOf(source.dataset.id, plan.type);
  const { rows: before } = await db.query<{ made: boolean | null }>(
    `SELECT (n->'config'->>'madeType')::boolean AS made FROM app.pipeline p, jsonb_array_elements(p.nodes) n
      WHERE p.project_id = $1 AND p.slug = $2 AND n->>'kind' = 'object_output'`,
    [env.id, slug],
  );
  const madeType = report.isNew || before[0]?.made === true;
  const schema = plan.fields.map((f) => ({ key: f.property, type: f.kind === "number" ? ("number" as const) : ("string" as const), label: f.property.replace(/_/g, " ") }));
  const typeId = await getOrCreateObjectType(db, env.id, plan.type, plan.description || null, schema);
  const remove = async (pipelineId?: string) => {
    if (pipelineId && !before.length) await deletePipeline(db, pipelineId);
    if (report.isNew) await db.query(`DELETE FROM app.ontology_object_types WHERE id = $1`, [typeId]);
  };
  let pipelineId: string | undefined;
  try {
    if (report.isNew) await setIdentityProperties(db, typeId, plan.key);
    else {
      const fresh = schema.filter((s) => report.fields.some((f) => f.property === s.key && f.isNew));
      if (fresh.length) await db.query(`UPDATE app.ontology_object_types SET property_schema = property_schema || $2::jsonb WHERE id = $1`, [typeId, JSON.stringify(fresh)]);
    }
    const made = await createPipeline(db, { projectId: env.id, name: `${source.dataset.name} → ${plan.type}`, slug, description: "Built on the Data page", createdBy: userId });
    pipelineId = made.id;
    const ready = await savePipeline(db, made.id, { ...compile(plan, source, madeType), status: "draft" });
    const run = await execute(db, ready, { trigger: "manual" });
    if (run.status === "failed") throw BadRequest("CONNECT_FAILED", run.error ?? "The rows could not be written.");
    // Live only once a first run went through: from here it follows the source.
    await savePipeline(db, made.id, { status: "live" });
    return { pipelineId: made.id, objects: run.rowsOut, linked: run.nodeStats.out?.linked ?? 0, undoable: madeType };
  } catch (err) {
    await remove(pipelineId);
    throw err;
  }
}

/** Take a connection back: the pipeline, and the type when it exists only because of it. */
export async function disconnect(db: DbClient, env: EnvironmentRow, pipelineId: string): Promise<{ type: string; objects: number }> {
  const p = await getPipeline(db, pipelineId);
  const out = p.nodes.find((n) => n.kind === "object_output");
  if (p.projectId !== env.id || !p.slug.startsWith("link-") || !out) throw NotFound("PIPELINE_NOT_FOUND", "This connection is not in this project.");
  const type = String(out.config.objectTypeName);
  if (out.config.madeType !== true) throw Conflict("TYPE_SHARED", `"${type}" was there before this source. Pause the pipeline instead: its objects stay.`);
  const { rows } = await db.query<{ id: string; mine: number; others: number; readers: number }>(
    `SELECT t.id,
            (SELECT count(*)::int FROM app.ontology_object_instances i WHERE i.object_type_id = t.id AND i.provenance->>'pipelineId' = $3) AS mine,
            (SELECT count(*)::int FROM app.ontology_object_instances i WHERE i.object_type_id = t.id AND i.provenance->>'pipelineId' IS DISTINCT FROM $3) AS others,
            (SELECT count(*)::int FROM app.pipeline q, jsonb_array_elements(q.nodes) n
              WHERE q.id <> $3::uuid AND n->>'kind' = 'object_output' AND n->'config'->>'objectTypeName' = t.name
                AND q.project_id IN (SELECT id FROM app.project WHERE organization_id = $1)) AS readers
       FROM app.ontology_object_types t WHERE t.organization_id = $1 AND t.name = $2`,
    [env.organizationId, type, pipelineId],
  );
  const t = rows[0];
  if (t && (t.others > 0 || t.readers > 0)) throw Conflict("TYPE_SHARED", `Something else writes "${type}" now. Nothing was removed.`);
  await deletePipeline(db, pipelineId);
  if (t) await db.query(`DELETE FROM app.ontology_object_types WHERE id = $1`, [t.id]);
  return { type, objects: t?.mine ?? 0 };
}
