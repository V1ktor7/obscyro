import { config } from "../lib/config.js";
import type { DbClient } from "../lib/db.js";

import { BadRequest, NotFound } from "../lib/errors.js";
import { identityKeyOf } from "./identity.js";
import { assertLensSupported, type ReadLens } from "./ontology-lens.js";
import type { PropertyDef, SimRole } from "./property-schema.js";
import { applyOverridesToInstances, applyOverridesToLinks } from "./scenario-apply.js";
import { resolveOverrides } from "./scenario-overrides.js";

export interface EnvInstanceRow {
  id: string;
  typeId: string;
  typeName: string;
  properties: Record<string, unknown>;
  provenance: Record<string, unknown>;
  propertySchema: PropertyDef[];
  /**
   * The part this instance's type plays in a run. Carried on every instance
   * because the metric roll-up counts capacity by role rather than by name,
   * and a second query per type to find out would be one per bed.
   */
  simRole: SimRole | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface EnvLinkRow {
  id: string;
  linkTypeName: string;
  /**
   * What the link type declares it does — see migration 044. The engine reads
   * this and never the name: an institution may call its hierarchy whatever it
   * likes.
   */
  aggregates: "metrics" | null;
  aggregateToward: "source" | "target" | null;
  transitive: boolean;
  fromInstanceId: string;
  toInstanceId: string;
  fromTypeName: string;
  toTypeName: string;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type EnvironmentType = "reference" | "entity" | "operations";

export interface EnvironmentRow {
  id: string;
  name: string;
  slug: string;
  ownerUserId: string;
  organizationId: string;
  environmentType: EnvironmentType;
  createdAt: Date;
}

// A property declaration now carries what the simulation needs to compose an
// effect on it — unit, bounds, behaviour — so the definition moved somewhere it
// can be reasoned about on its own. Re-exported here because most of the
// codebase reaches for it through this module.
export type {
  PropertyBehaviour,
  PropertyBounds,
  PropertyDef,
  PropertyType,
} from "./property-schema.js";

/**
 * Property schema for the canonical ClinicalFinding type: the full ConText
 * envelope so the persisted instance carries everything a downstream query
 * (a plain code store cannot) would need.
 */
export const CLINICAL_FINDING_SCHEMA: PropertyDef[] = [
  { key: "span", type: "string", label: "Span" },
  { key: "snomed_code", type: "string", label: "SNOMED code" },
  { key: "display", type: "string", label: "Display" },
  { key: "assertion", type: "string", label: "Assertion" },
  { key: "subject", type: "string", label: "Subject" },
  { key: "temporality", type: "string", label: "Temporality" },
  { key: "certainty", type: "string", label: "Certainty" },
  { key: "trigger", type: "string", label: "Trigger" },
  { key: "confidence", type: "number", label: "Context confidence" },
  { key: "decision", type: "string", label: "Decision" },
  { key: "readable_note", type: "string", label: "Readable note" },
];

export const PATIENT_SCHEMA: PropertyDef[] = [
  { key: "identifier", type: "string", label: "Identifier" },
  { key: "label", type: "string", label: "Label" },
  { key: "external_id", type: "string", label: "External ID" },
];

/**
 * Resolve an environment by slug or UUID, scoped to org membership. Returns
 * null when the environment does not exist or the user is not a member of its org.
 */
export async function findEnvironment(
  db: DbClient,
  userId: string,
  envParam: string,
): Promise<EnvironmentRow | null> {
  const byUuid = UUID_RE.test(envParam);
  const { rows } = await db.query<{
    id: string;
    name: string;
    slug: string;
    owner_user_id: string;
    organization_id: string;
    project_kind: EnvironmentType;
    created_at: Date;
  }>(
    `SELECT e.id, e.name, e.slug, e.owner_user_id, e.organization_id,
            e.project_kind, e.created_at
       FROM app.project e
       JOIN app.organization_members om ON om.organization_id = e.organization_id
      WHERE om.user_id = $1 AND ${byUuid ? "e.id = $2" : "e.slug = $2"}`,
    [userId, envParam],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    ownerUserId: row.owner_user_id,
    organizationId: row.organization_id,
    environmentType: row.project_kind,
    createdAt: row.created_at,
  };
}

/** Seed Patient, ClinicalFinding, and has_finding for entity environments. */
export async function seedEntityEnvironmentSchema(
  db: DbClient,
  environmentId: string,
): Promise<void> {
  const findingTypeId = await getOrCreateObjectType(
    db,
    environmentId,
    "ClinicalFinding",
    "Clinical finding extracted from text with its context envelope",
    CLINICAL_FINDING_SCHEMA,
  );
  const patientTypeId = await getOrCreateObjectType(
    db,
    environmentId,
    "Patient",
    "Subject of clinical findings",
    PATIENT_SCHEMA,
  );
  await getOrCreateLinkType(
    db,
    environmentId,
    "has_finding",
    patientTypeId,
    findingTypeId,
    "many_to_many",
  );
}

/** Like {@link findEnvironment} but throws a 404 when not found/accessible. */
export async function resolveEnvironment(
  db: DbClient,
  userId: string,
  envParam: string,
): Promise<EnvironmentRow> {
  const env = await findEnvironment(db, userId, envParam);
  if (!env) {
    throw NotFound("ENV_NOT_FOUND", `Environment "${envParam}" not found.`);
  }
  return env;
}

/**
 * Resolve or create an object type.
 *
 * The ontology is one namespace per ORGANIZATION (the resolution tree), while
 * the project it is filed under is the environment (the filing tree). So a
 * type is unique on (organization_id, name): defining `Patient` in a second
 * project returns the existing type rather than a rival copy.
 */
export async function getOrCreateObjectType(
  db: DbClient,
  environmentId: string,
  name: string,
  description: string | null,
  propertySchema: PropertyDef[],
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO app.ontology_object_types
            (project_id, organization_id, name, description, property_schema)
     SELECT $1, e.organization_id, $2, $3, $4::jsonb
       FROM app.project e
      WHERE e.id = $1
     ON CONFLICT (organization_id, name) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`,
    [environmentId, name, description, JSON.stringify(propertySchema)],
  );
  const id = rows[0]?.id;
  if (!id) {
    throw NotFound("ENVIRONMENT_NOT_FOUND", "Environment not found or has no organization.");
  }
  return id;
}

/**
 * What a link type declares it does, as an argument.
 *
 * Three orthogonal settings rather than a closed list of meanings: the engine
 * implements traversal and accumulation, and everything it can do is a
 * combination of "does anything flow", "which way", and "does it chain".
 */
export interface LinkBehaviourInput {
  aggregates?: "metrics" | null;
  aggregateToward?: "source" | "target" | null;
  transitive?: boolean;
}

export async function getOrCreateLinkType(
  db: DbClient,
  environmentId: string,
  name: string,
  fromTypeId: string,
  toTypeId: string,
  cardinality: string,
  /**
   * What the link does, when it is structural. Only applied on creation — an
   * existing type keeps what it declares, because changing how a relation
   * aggregates silently would move every number that depends on it.
   */
  behaviour: LinkBehaviourInput = {},
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO app.ontology_link_types
            (project_id, organization_id, name, from_type_id, to_type_id,
             cardinality, aggregates, aggregate_toward, transitive)
     SELECT $1, e.organization_id, $2, $3, $4, $5, $6, $7, COALESCE($8, false)
       FROM app.project e
      WHERE e.id = $1
     ON CONFLICT (organization_id, name) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`,
    [
      environmentId,
      name,
      fromTypeId,
      toTypeId,
      cardinality,
      behaviour.aggregates ?? null,
      behaviour.aggregateToward ?? null,
      behaviour.transitive ?? false,
    ],
  );
  const id = rows[0]?.id;
  if (!id) {
    throw NotFound("ENVIRONMENT_NOT_FOUND", "Environment not found or has no organization.");
  }
  return id;
}

export async function insertObjectInstance(
  db: DbClient,
  objectTypeId: string,
  properties: Record<string, unknown>,
  provenance: Record<string, unknown>,
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO app.ontology_object_instances (object_type_id, properties, provenance)
     VALUES ($1, $2::jsonb, $3::jsonb)
     RETURNING id`,
    [objectTypeId, JSON.stringify(properties), JSON.stringify(provenance)],
  );
  return rows[0]!.id;
}

export interface KeyLookup {
  id: string | null;
  /** True when the key matched more than one instance and the oldest was taken. */
  ambiguous: boolean;
}

/**
 * Find one instance of a type whose property equals a value (text compare).
 *
 * The oldest match wins, which is arbitrary but deterministic. What matters is
 * that the caller is told when it happened: a network with two `HND Emergency`
 * units — one modelled under CHUM, one under a regional tree — silently
 * attached every imported bed to whichever was created first, and the run
 * reported complete success. Counting the misses and not the collisions made a
 * mis-linked import indistinguishable from a clean one.
 */
export async function findInstanceIdByKey(
  db: DbClient,
  objectTypeId: string,
  keyProp: string,
  keyValue: string,
): Promise<KeyLookup> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM app.ontology_object_instances
      WHERE object_type_id = $1 AND properties ->> $2 = $3
      ORDER BY created_at ASC
      LIMIT 2`,
    [objectTypeId, keyProp, keyValue],
  );
  if (rows[0]) return { id: rows[0].id, ambiguous: rows.length > 1 };
  // "u-120" and "U-120" are one object where this property alone identifies it:
  // two sources that spell it differently were merged by that rule, so a link
  // has to find it by the same one.
  const { rows: same } = await db.query<{ id: string }>(
    `SELECT x.instance_id AS id
       FROM app.instance_identity x JOIN app.ontology_object_types t ON t.id = x.object_type_id
      WHERE x.object_type_id = $1 AND t.identity_properties = ARRAY[$2::text] AND x.identity_key = $3`,
    [objectTypeId, keyProp, identityKeyOf({ [keyProp]: keyValue }, [keyProp])],
  );
  return { id: same[0]?.id ?? null, ambiguous: false };
}

/**
 * Upsert an instance by a natural key: if one already exists whose identity
 * properties all match, merge the new properties into it; otherwise insert.
 * This is the ingestion-path dedupe that a plain insert lacks — webhook
 * retries and looped feeds re-send the same object, and without a key that
 * silently doubles the graph.
 */
export async function upsertInstanceByIdentity(
  db: DbClient,
  objectTypeId: string,
  identityKeys: string[],
  properties: Record<string, unknown>,
  provenance: Record<string, unknown>,
): Promise<{ id: string; created: boolean }> {
  // The type's own declaration wins over the caller's.
  //
  // `identityKeys` comes from whichever channel mapping or pipeline is running,
  // which is how the ontology ended up with two objects for one bed: two
  // pipelines, two opinions about what a bed is called. When the type says what
  // identifies it, that is the answer for every writer — and it is the same
  // rule the database enforces, so agreeing with it here is what turns a
  // constraint violation into an ordinary update.
  const { rows: typeRows } = await db.query<{ identity_properties: string[] | null }>(
    `SELECT identity_properties FROM app.ontology_object_types WHERE id = $1`,
    [objectTypeId],
  );
  const declared = typeRows[0]?.identity_properties ?? [];

  if (declared.length > 0) {
    // Look the instance up through `instance_identity` rather than by matching
    // properties. The trigger writes that table with `lower(btrim(...))`, so a
    // raw comparison here would miss "HND-01" against "hnd-01 " — and then try
    // to insert, and be refused by the very constraint this is meant to honour.
    // Reading the same index the constraint uses makes the two agree by
    // construction instead of by care.
    const key = identityKeyOf(properties, declared);
    if (key === null) {
      throw BadRequest(
        "IDENTITY_INCOMPLETE",
        `This type is identified by ${declared.join(", ")}, and the incoming record ` +
          `is missing at least one of them.`,
      );
    }
    const { rows } = await db.query<{ instance_id: string }>(
      `SELECT instance_id FROM app.instance_identity
        WHERE object_type_id = $1 AND identity_key = $2`,
      [objectTypeId, key],
    );
    const found = rows[0]?.instance_id;
    if (found) {
      await db.query(
        `UPDATE app.ontology_object_instances
            SET properties = properties || $2::jsonb,
                provenance = provenance || $3::jsonb,
                updated_at = now()
          WHERE id = $1`,
        [found, JSON.stringify(properties), JSON.stringify(provenance)],
      );
      return { id: found, created: false };
    }
    const id = await insertObjectInstance(db, objectTypeId, properties, provenance);
    return { id, created: true };
  }

  // No declared identity: the caller's keys, as before. Types keep working
  // exactly as they did until someone declares an identity for them.
  const usableKeys = identityKeys.filter(
    (k) => properties[k] !== undefined && properties[k] !== null && properties[k] !== "",
  );
  if (usableKeys.length === 0) {
    const id = await insertObjectInstance(db, objectTypeId, properties, provenance);
    return { id, created: true };
  }

  const conds: string[] = [];
  const params: unknown[] = [objectTypeId];
  for (const k of usableKeys) {
    params.push(k, String(properties[k]));
    conds.push(`properties ->> $${params.length - 1} = $${params.length}`);
  }
  const found = await db.query<{ id: string }>(
    `SELECT id FROM app.ontology_object_instances
      WHERE object_type_id = $1 AND ${conds.join(" AND ")}
      ORDER BY created_at ASC
      LIMIT 1`,
    params,
  );
  const existing = found.rows[0]?.id;
  if (existing) {
    await db.query(
      `UPDATE app.ontology_object_instances
          SET properties = properties || $2::jsonb,
              provenance = provenance || $3::jsonb,
              updated_at = now()
        WHERE id = $1`,
      [existing, JSON.stringify(properties), JSON.stringify(provenance)],
    );
    return { id: existing, created: false };
  }
  const id = await insertObjectInstance(db, objectTypeId, properties, provenance);
  return { id, created: true };
}

export interface FindingInstanceColumns {
  codeSystem?: string | null;
  code?: string | null;
  display?: string | null;
  context?: Record<string, unknown> | null;
}

export async function insertFindingInstance(
  db: DbClient,
  objectTypeId: string,
  properties: Record<string, unknown>,
  provenance: Record<string, unknown>,
  columns: FindingInstanceColumns,
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO app.ontology_object_instances (
       object_type_id, properties, provenance, code_system, code, display, context
     )
     VALUES ($1, $2::jsonb, $3::jsonb, $4, $5, $6, $7::jsonb)
     RETURNING id`,
    [
      objectTypeId,
      JSON.stringify(properties),
      JSON.stringify(provenance),
      columns.codeSystem ?? null,
      columns.code ?? null,
      columns.display ?? null,
      columns.context ? JSON.stringify(columns.context) : null,
    ],
  );
  return rows[0]!.id;
}

export async function createPipelineRun(
  db: DbClient,
  environmentId: string,
  inputHash: string,
  source = "rest",
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO app.ontology_pipeline_run (project_id, source, input_hash, status)
     VALUES ($1, $2, $3, 'running')
     RETURNING id`,
    [environmentId, source, inputHash],
  );
  return rows[0]!.id;
}

export async function finishPipelineRun(
  db: DbClient,
  runId: string,
  status: "succeeded" | "failed",
  stats?: Record<string, unknown>,
): Promise<void> {
  await db.query(
    `UPDATE app.ontology_pipeline_run
        SET status = $2,
            finished_at = NOW(),
            stats = COALESCE($3::jsonb, stats)
      WHERE id = $1`,
    [runId, status, stats ? JSON.stringify(stats) : null],
  );
}

export async function insertFailedPipelineRun(
  db: DbClient,
  environmentId: string,
  inputHash: string,
  source = "rest",
): Promise<void> {
  await db.query(
    `INSERT INTO app.ontology_pipeline_run (project_id, source, input_hash, status, finished_at)
     VALUES ($1, $2, $3, 'failed', NOW())`,
    [environmentId, source, inputHash],
  );
}

export async function insertLinkInstance(
  db: DbClient,
  linkTypeId: string,
  fromInstanceId: string,
  toInstanceId: string,
  provenance: Record<string, unknown>,
): Promise<string | null> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO app.ontology_link_instances (link_type_id, from_instance_id, to_instance_id, provenance)
     VALUES ($1, $2, $3, $4::jsonb)
     ON CONFLICT (link_type_id, from_instance_id, to_instance_id)
            WHERE valid_to IS NULL DO NOTHING
     RETURNING id`,
    [linkTypeId, fromInstanceId, toInstanceId, JSON.stringify(provenance)],
  );
  return rows[0]?.id ?? null;
}

/** List object instances in an environment with optional type/where filters. */
export async function listInstancesForEnv(
  db: DbClient,
  environmentId: string,
  opts?: { type?: string; wherePairs?: Array<[string, string]>; limit?: number } & ReadLens,
): Promise<EnvInstanceRow[]> {
  assertLensSupported(opts, ["live", "scenario"]);
  const params: unknown[] = [environmentId];
  let sql = `SELECT oi.id, oi.object_type_id, t.name AS type_name,
                    oi.properties, oi.provenance, t.property_schema, t.sim_role,
                    oi.created_at, oi.updated_at
               FROM app.ontology_object_instances oi
               JOIN app.ontology_object_types t ON t.id = oi.object_type_id
              WHERE t.organization_id = (SELECT organization_id FROM app.project WHERE id = $1)`;
  if (opts?.type) {
    params.push(opts.type);
    sql += ` AND t.name = $${params.length}`;
  }
  for (const [key, value] of opts?.wherePairs ?? []) {
    params.push(key);
    const keyParam = params.length;
    params.push(value);
    const valueParam = params.length;
    sql += ` AND oi.properties ->> $${keyParam} = $${valueParam}`;
  }
  params.push(opts?.limit ?? 5000);
  sql += ` ORDER BY oi.created_at DESC LIMIT $${params.length}`;

  const { rows } = await db.query<{
    id: string;
    object_type_id: string;
    type_name: string;
    properties: Record<string, unknown>;
    provenance: Record<string, unknown>;
    property_schema: PropertyDef[];
    sim_role: SimRole | null;
    created_at: Date;
    updated_at: Date;
  }>(sql, params);

  const live: EnvInstanceRow[] = rows.map((r) => ({
    id: r.id,
    typeId: r.object_type_id,
    typeName: r.type_name,
    properties: r.properties,
    provenance: r.provenance,
    propertySchema: r.property_schema ?? [],
    simRole: r.sim_role ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
  if (!opts?.scenarioId) return live;

  const overrides = await resolveOverrides(db, opts.scenarioId, opts.atOffsetHours ?? 0);
  const merged = applyOverridesToInstances(live, overrides, opts.scenarioId);
  // The base query filtered by type; a scenario that creates something of
  // another type must not leak into that answer.
  return opts.type ? merged.filter((i) => i.typeName === opts.type) : merged;
}

/** List link instances within an environment. */
export async function listLinksForEnv(
  db: DbClient,
  environmentId: string,
  lens?: ReadLens,
): Promise<EnvLinkRow[]> {
  assertLensSupported(lens, ["live", "scenario"]);
  const { rows } = await db.query<{
    id: string;
    link_type_name: string;
    aggregates: "metrics" | null;
    aggregate_toward: "source" | "target" | null;
    transitive: boolean;
    from_instance_id: string;
    to_instance_id: string;
    from_type_name: string;
    to_type_name: string;
  }>(
    `SELECT li.id, lt.name AS link_type_name,
            lt.aggregates, lt.aggregate_toward, lt.transitive,
            li.from_instance_id, li.to_instance_id,
            ft.name AS from_type_name, tt.name AS to_type_name
       FROM app.ontology_link_instances li
       JOIN app.ontology_link_types lt ON lt.id = li.link_type_id
       JOIN app.ontology_object_instances fi ON fi.id = li.from_instance_id
       JOIN app.ontology_object_types ft ON ft.id = fi.object_type_id
       JOIN app.ontology_object_instances ti ON ti.id = li.to_instance_id
       JOIN app.ontology_object_types tt ON tt.id = ti.object_type_id
      -- open links only; a closed one was true once, not now
      WHERE lt.organization_id = (SELECT organization_id FROM app.project WHERE id = $1)
        AND li.valid_to IS NULL`,
    [environmentId],
  );
  const liveLinks: EnvLinkRow[] = rows.map((r) => ({
    id: r.id,
    linkTypeName: r.link_type_name,
    aggregates: r.aggregates,
    aggregateToward: r.aggregate_toward,
    transitive: r.transitive,
    fromInstanceId: r.from_instance_id,
    toInstanceId: r.to_instance_id,
    fromTypeName: r.from_type_name,
    toTypeName: r.to_type_name,
  }));
  if (!lens?.scenarioId) return liveLinks;

  // Endpoints are needed for two things: the type names of links the scenario
  // creates, and dropping links whose endpoint the scenario deleted. Both need
  // the instances *after* overrides, not the base ones.
  //
  // The configured ceiling, not a literal. This read used to stop at 20 000,
  // newest first, and the filter below drops every link whose endpoint is not
  // in the read — so on a twin of 25 566 instances the oldest ones, the units
  // themselves, fell off the end and took every bed and every route with them.
  // Through a scenario the network had no capacity at all, and the engine
  // refused to run.
  const instances = await listInstancesForEnv(db, environmentId, {
    limit: config.rollupInstanceCap,
    ...lens,
  });
  const overrides = await resolveOverrides(db, lens.scenarioId, lens.atOffsetHours ?? 0);
  return applyOverridesToLinks(liveLinks, overrides, lens.scenarioId, instances);
}

/** Count instances in an environment (for simulation read-only guard tests). */
export async function countInstancesForEnv(
  db: DbClient,
  environmentId: string,
): Promise<number> {
  const { rows } = await db.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
       FROM app.ontology_object_instances oi
       JOIN app.ontology_object_types t ON t.id = oi.object_type_id
      WHERE t.organization_id = (SELECT organization_id FROM app.project WHERE id = $1)`,
    [environmentId],
  );
  return Number(rows[0]?.count ?? 0);
}

/**
 * Copy an environment's ontology into another: object types (merged by name,
 * nature filled in when the target lacks one), instances, link types, and
 * link instances. Used to consolidate domain-split environments into one
 * "world" environment. Instance copies record their origin in provenance.
 */
export async function importEnvironment(
  db: DbClient,
  targetEnvId: string,
  sourceEnvId: string,
): Promise<{ types: number; instances: number; linkTypes: number; links: number }> {
  const srcTypes = await db.query<{
    id: string;
    name: string;
    description: string | null;
    nature: "physical" | "conceptual" | null;
    property_schema: PropertyDef[];
    event: unknown;
  }>(
    `SELECT id, name, description, nature, property_schema, event
       FROM app.ontology_object_types
      WHERE organization_id = (SELECT organization_id FROM app.project WHERE id = $1)`,
    [sourceEnvId],
  );

  const typeMap = new Map<string, string>();
  for (const t of srcTypes.rows) {
    const targetTypeId = await getOrCreateObjectType(
      db,
      targetEnvId,
      t.name,
      t.description,
      t.property_schema ?? [],
    );
    if (t.nature) {
      await db.query(
        `UPDATE app.ontology_object_types SET nature = COALESCE(nature, $2) WHERE id = $1`,
        [targetTypeId, t.nature],
      );
    }
    if (t.event) {
      await db.query(`UPDATE app.ontology_object_types SET event = COALESCE(event, $2::jsonb) WHERE id = $1`, [targetTypeId, JSON.stringify(t.event)]);
    }
    typeMap.set(t.id, targetTypeId);
  }

  const srcInstances = await db.query<{
    id: string;
    object_type_id: string;
    properties: Record<string, unknown>;
    provenance: Record<string, unknown>;
  }>(
    `SELECT oi.id, oi.object_type_id, oi.properties, oi.provenance
       FROM app.ontology_object_instances oi
       JOIN app.ontology_object_types t ON t.id = oi.object_type_id
      WHERE t.organization_id = (SELECT organization_id FROM app.project WHERE id = $1)
      ORDER BY oi.created_at ASC
      LIMIT 10000`,
    [sourceEnvId],
  );

  const instanceMap = new Map<string, string>();
  for (const inst of srcInstances.rows) {
    const targetTypeId = typeMap.get(inst.object_type_id);
    if (!targetTypeId) continue;
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO app.ontology_object_instances (object_type_id, properties, provenance)
       VALUES ($1, $2::jsonb, $3::jsonb)
       RETURNING id`,
      [
        targetTypeId,
        JSON.stringify(inst.properties ?? {}),
        JSON.stringify({
          ...(inst.provenance ?? {}),
          importedFromEnvironment: sourceEnvId,
          importedFromInstance: inst.id,
        }),
      ],
    );
    instanceMap.set(inst.id, rows[0]!.id);
  }

  const srcLinkTypes = await db.query<{
    id: string;
    name: string;
    from_type_id: string;
    to_type_id: string;
    cardinality: string;
  }>(
    `SELECT id, name, from_type_id, to_type_id, cardinality
       FROM app.ontology_link_types
      WHERE organization_id = (SELECT organization_id FROM app.project WHERE id = $1)`,
    [sourceEnvId],
  );

  const linkTypeMap = new Map<string, string>();
  for (const lt of srcLinkTypes.rows) {
    const fromType = typeMap.get(lt.from_type_id);
    const toType = typeMap.get(lt.to_type_id);
    if (!fromType || !toType) continue;
    const targetLinkTypeId = await getOrCreateLinkType(
      db,
      targetEnvId,
      lt.name,
      fromType,
      toType,
      lt.cardinality,
    );
    linkTypeMap.set(lt.id, targetLinkTypeId);
  }

  const srcLinks = await db.query<{
    link_type_id: string;
    from_instance_id: string;
    to_instance_id: string;
    provenance: Record<string, unknown>;
  }>(
    `SELECT li.link_type_id, li.from_instance_id, li.to_instance_id, li.provenance
       FROM app.ontology_link_instances li
       JOIN app.ontology_link_types lt ON lt.id = li.link_type_id
      WHERE lt.organization_id = (SELECT organization_id FROM app.project WHERE id = $1)
        AND li.valid_to IS NULL
      LIMIT 20000`,
    [sourceEnvId],
  );

  let links = 0;
  for (const li of srcLinks.rows) {
    const linkTypeId = linkTypeMap.get(li.link_type_id);
    const fromId = instanceMap.get(li.from_instance_id);
    const toId = instanceMap.get(li.to_instance_id);
    if (!linkTypeId || !fromId || !toId) continue;
    const inserted = await db.query(
      `INSERT INTO app.ontology_link_instances (link_type_id, from_instance_id, to_instance_id, provenance)
       VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (link_type_id, from_instance_id, to_instance_id)
            WHERE valid_to IS NULL DO NOTHING`,
      [linkTypeId, fromId, toId, JSON.stringify(li.provenance ?? {})],
    );
    links += inserted.rowCount ?? 0;
  }

  return {
    types: typeMap.size,
    instances: instanceMap.size,
    linkTypes: linkTypeMap.size,
    links,
  };
}
