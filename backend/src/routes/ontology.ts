import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import type { DbClient } from "../lib/db.js";
import { AppError, BadRequest, Conflict, NotFound } from "../lib/errors.js";
import { parseWhere } from "../lib/where-filter.js";
import { recordAudit } from "../services/audit.js";
import { capabilityOf, eventCapability } from "../services/event-types.js";
import {
  clearIdentityProperties,
  identityReadiness,
  setIdentityProperties,
} from "../services/identity.js";
import { resolveUserIdForApiKey } from "../services/login.js";
import { ensureUserOrganization, resolveOrganizationsForUser } from "../services/organization.js";
import {
  getOrCreateLinkType,
  getOrCreateObjectType,
  importEnvironment,
  resolveEnvironment,
  seedEntityEnvironmentSchema,
  type EnvironmentType,
} from "../services/ontology.js";
import {
  LAYER_AGGREGATES,
  LAYER_ROLES,
  MECHANICS,
  PROPERTY_BEHAVIOURS,
  PROPERTY_TYPES,
  VALUE_PERIODS,
  propertyProblem,
} from "../services/property-schema.js";

/**
 * A property declaration, on the wire.
 *
 * Two schemas from one field set, and the split matters. The inbound one
 * refuses combinations that would render a field an author then fills in and
 * believes — a unit beside a status, a minimum above a maximum. The outbound
 * one refuses nothing, because a response schema that rejects is a 500 on read:
 * a declaration that was legal when it was saved must still be readable after
 * the rules tighten, or an ontology becomes unopenable by a deploy.
 */
const propertyDefFields = {
  key: z.string().min(1),
  type: z.enum(PROPERTY_TYPES),
  label: z.string().optional(),
  // Read by the channel runner to reject an ingested object missing it. It was
  // absent from this schema, so every save from the type editor silently
  // dropped it — a round trip through the UI turned a required property into an
  // optional one with nothing raised.
  required: z.boolean().optional(),
  unit: z.string().trim().max(24).optional(),
  bounds: z
    .object({
      min: z.number().finite().nullable().default(null),
      max: z.number().finite().nullable().default(null),
    })
    .nullable()
    .optional(),
  behaviour: z.enum(PROPERTY_BEHAVIOURS).optional(),
  mechanic: z.enum(MECHANICS).optional(),
  // The same omission as `required` above, and it costs the same. These two
  // are what let the twin say how old a reading is; absent from this schema
  // they were stripped on the way out and on the way back, so a declaration
  // made in the database survived until somebody saved the type from the UI
  // and then quietly did not.
  observedAt: z.boolean().optional(),
  observedAtZone: z.string().trim().min(1).max(64).optional(),
  // Which stretch of time the number describes, when it is not the moment of
  // its reading. Listed here for the same reason: left out, a save from the
  // type editor would turn yesterday's average back into "14 minutes old".
  period: z.enum(VALUE_PERIODS).optional(),
  // The map layer this property is, when it was added as one. Here for the
  // reason the two above learned the hard way: a field missing from this
  // schema is stripped on every save from the type editor.
  layer: z
    .object({
      role: z.enum(LAYER_ROLES),
      aggregate: z.enum(LAYER_AGGREGATES),
      source: z
        .object({
          file: z.string().max(240).optional(),
          column: z.string().max(240).optional(),
          filter: z.string().max(500).optional(),
          datasetId: z.string().uuid().nullable().optional(),
          rows: z.number().int().min(0).optional(),
          loadedAt: z.string().max(40).optional(),
        })
        .optional(),
    })
    .optional(),
};

const propertyDefOut = z.object(propertyDefFields);

/**
 * The inbound declaration, refusing what an author would otherwise fill in and
 * believe. Exported for the tests that pin what survives a round trip.
 */
export const propertyDefWire = propertyDefOut.superRefine((def, ctx) => {
  const problem = propertyProblem(def);
  if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
});

const propertyDef = propertyDefWire;

const errorEnvelope = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

const ontologyRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/ontology/types",
    {
      schema: {
        summary: "List ontology object types",
        tags: ["ontology"],
        response: {
          200: z.object({
            types: z.array(
              z.object({
                id: z.string().uuid(),
                name: z.string(),
                description: z.string().nullable(),
                properties: z.array(propertyDefOut),
                createdAt: z.string(),
              }),
            ),
          }),
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const { rows } = await req.db.query<{
        id: string;
        name: string;
        description: string | null;
        properties: unknown;
        created_at: Date;
      }>(
        `SELECT id, name, description, properties, created_at
           FROM app.object_types
          WHERE user_id = $1
          ORDER BY name ASC`,
        [userId],
      );
      return {
        types: rows.map((r) => ({
          id: r.id,
          name: r.name,
          description: r.description,
          properties: r.properties as z.infer<typeof propertyDefOut>[],
          createdAt: r.created_at.toISOString(),
        })),
      };
    },
  );

  app.post(
    "/ontology/types",
    {
      schema: {
        summary: "Create an ontology object type",
        tags: ["ontology"],
        body: z.object({
          name: z.string().trim().min(1).max(120),
          description: z.string().trim().max(500).optional().nullable(),
          properties: z.array(propertyDef).default([]),
        }),
        response: { 201: z.object({ id: z.string().uuid() }), 409: errorEnvelope },
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      try {
        const inserted = await req.db.query<{ id: string }>(
          `INSERT INTO app.object_types (user_id, name, description, properties)
           VALUES ($1, $2, $3, $4::jsonb)
           RETURNING id`,
          [
            userId,
            req.body.name,
            req.body.description ?? null,
            JSON.stringify(req.body.properties),
          ],
        );
        return reply.code(201).send({ id: inserted.rows[0]!.id });
      } catch (err: unknown) {
        if ((err as { code?: string }).code === "23505") {
          throw Conflict("TYPE_EXISTS", `Object type "${req.body.name}" already exists.`);
        }
        throw err;
      }
    },
  );

  app.get(
    "/ontology/objects",
    {
      schema: {
        summary: "List ontology object instances",
        tags: ["ontology"],
        querystring: z.object({
          typeId: z.string().uuid().optional(),
          limit: z.coerce.number().int().min(1).max(100).default(50),
        }),
        response: {
          200: z.object({
            objects: z.array(
              z.object({
                id: z.string().uuid(),
                typeId: z.string().uuid(),
                typeName: z.string(),
                properties: z.record(z.unknown()),
                sourceEventId: z.string().uuid().nullable(),
                createdAt: z.string(),
                updatedAt: z.string(),
              }),
            ),
          }),
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const params: unknown[] = [userId];
      let sql = `SELECT o.id, o.type_id, t.name AS type_name, o.properties,
                        o.source_event_id, o.created_at, o.updated_at
                   FROM app.objects o
                   JOIN app.object_types t ON t.id = o.type_id
                  WHERE o.user_id = $1`;
      if (req.query.typeId) {
        params.push(req.query.typeId);
        sql += ` AND o.type_id = $${params.length}`;
      }
      sql += ` ORDER BY o.created_at DESC LIMIT $${params.length + 1}`;
      params.push(req.query.limit);

      const { rows } = await req.db.query<{
        id: string;
        type_id: string;
        type_name: string;
        properties: Record<string, unknown>;
        source_event_id: string | null;
        created_at: Date;
        updated_at: Date;
      }>(sql, params);

      return {
        objects: rows.map((r) => ({
          id: r.id,
          typeId: r.type_id,
          typeName: r.type_name,
          properties: r.properties,
          sourceEventId: r.source_event_id,
          createdAt: r.created_at.toISOString(),
          updatedAt: r.updated_at.toISOString(),
        })),
      };
    },
  );

  app.post(
    "/ontology/objects",
    {
      schema: {
        summary: "Create an ontology object instance",
        tags: ["ontology"],
        body: z.object({
          typeId: z.string().uuid(),
          properties: z.record(z.unknown()),
          sourceEventId: z.string().uuid().optional().nullable(),
        }),
        response: { 201: z.object({ id: z.string().uuid() }), 404: errorEnvelope },
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const typeCheck = await req.db.query(
        `SELECT id FROM app.object_types WHERE id = $1 AND user_id = $2`,
        [req.body.typeId, userId],
      );
      if (typeCheck.rowCount === 0) {
        throw NotFound("TYPE_NOT_FOUND", "Object type not found.");
      }

      const inserted = await req.db.query<{ id: string }>(
        `INSERT INTO app.objects (type_id, user_id, properties, source_event_id)
         VALUES ($1, $2, $3::jsonb, $4)
         RETURNING id`,
        [
          req.body.typeId,
          userId,
          JSON.stringify(req.body.properties),
          req.body.sourceEventId ?? null,
        ],
      );
      return reply.code(201).send({ id: inserted.rows[0]!.id });
    },
  );

  app.patch(
    "/ontology/objects/:id",
    {
      schema: {
        summary: "Update ontology object properties",
        tags: ["ontology"],
        params: z.object({ id: z.string().uuid() }),
        body: z.object({ properties: z.record(z.unknown()) }),
        response: { 200: z.object({ ok: z.literal(true) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const result = await req.db.query(
        `UPDATE app.objects
            SET properties = $1::jsonb, updated_at = NOW()
          WHERE id = $2 AND user_id = $3`,
        [JSON.stringify(req.body.properties), req.params.id, userId],
      );
      if (result.rowCount === 0) {
        throw NotFound("OBJECT_NOT_FOUND", "Object not found.");
      }
      return { ok: true as const };
    },
  );

  // --- Environment-scoped, multi-domain ontology (migration 010) ------------

  const environmentTypeSchema = z.enum(["reference", "entity", "operations"]);

  const environmentOut = z.object({
    id: z.string().uuid(),
    name: z.string(),
    slug: z.string(),
    type: environmentTypeSchema,
    organizationId: z.string().uuid(),
    organizationName: z.string(),
    createdAt: z.string(),
  });

  const organizationOut = z.object({
    id: z.string().uuid(),
    name: z.string(),
    slug: z.string(),
    role: z.enum(["owner", "member"]),
    createdAt: z.string(),
  });

  app.get(
    "/ontology/organizations",
    {
      schema: {
        summary: "List organizations the caller belongs to",
        tags: ["ontology"],
        response: { 200: z.object({ organizations: z.array(organizationOut) }) },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const orgs = await resolveOrganizationsForUser(req.db, userId);
      return {
        organizations: orgs.map((o) => ({
          id: o.id,
          name: o.name,
          slug: o.slug,
          role: o.role,
          createdAt: o.createdAt.toISOString(),
        })),
      };
    },
  );

  app.get(
    "/ontology/environments",
    {
      schema: {
        summary: "List ontology environments for the caller's organizations",
        tags: ["ontology"],
        response: { 200: z.object({ environments: z.array(environmentOut) }) },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const { rows } = await req.db.query<{
        id: string;
        name: string;
        slug: string;
        project_kind: EnvironmentType;
        organization_id: string;
        organization_name: string;
        created_at: Date;
      }>(
        `SELECT e.id, e.name, e.slug, e.project_kind, e.organization_id,
                o.name AS organization_name, e.created_at
           FROM app.project e
           JOIN app.organization_members om ON om.organization_id = e.organization_id
           JOIN app.organizations o ON o.id = e.organization_id
          WHERE om.user_id = $1
          ORDER BY o.name ASC, e.name ASC`,
        [userId],
      );
      return {
        environments: rows.map((r) => ({
          id: r.id,
          name: r.name,
          slug: r.slug,
          type: r.project_kind,
          organizationId: r.organization_id,
          organizationName: r.organization_name,
          createdAt: r.created_at.toISOString(),
        })),
      };
    },
  );

  app.post(
    "/ontology/environments",
    {
      schema: {
        summary: "Create an ontology environment",
        tags: ["ontology"],
        body: z.object({
          name: z.string().trim().min(1).max(120),
          slug: z.string().trim().min(1).max(64).optional(),
          type: environmentTypeSchema,
        }),
        response: { 201: environmentOut, 409: errorEnvelope },
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const org = await ensureUserOrganization(req.db, userId);
      const slug = slugify(req.body.slug ?? req.body.name);
      if (!slug) {
        throw BadRequest("INVALID_SLUG", "Could not derive a slug from the name.");
      }
      try {
        const { rows } = await req.db.query<{
          id: string;
          name: string;
          slug: string;
          project_kind: EnvironmentType;
          organization_id: string;
          created_at: Date;
        }>(
          `INSERT INTO app.project
             (owner_user_id, organization_id, name, slug, project_kind)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, name, slug, project_kind, organization_id, created_at`,
          [userId, org.id, req.body.name, slug, req.body.type],
        );
        const r = rows[0]!;
        if (req.body.type === "entity") {
          await seedEntityEnvironmentSchema(req.db, r.id);
        }
        return reply.code(201).send({
          id: r.id,
          name: r.name,
          slug: r.slug,
          type: r.project_kind,
          organizationId: r.organization_id,
          organizationName: org.name,
          createdAt: r.created_at.toISOString(),
        });
      } catch (err: unknown) {
        if ((err as { code?: string }).code === "23505") {
          throw Conflict("ENV_EXISTS", `Environment "${slug}" already exists.`);
        }
        throw err;
      }
    },
  );

  /**
   * What deleting a project would take with it.
   *
   * Offered separately from the delete so the confirmation can name real
   * numbers instead of asking "are you sure?", which is answered yes by
   * reflex. Counting first also means the caller finds out about a project
   * holding four thousand instances *before* choosing, not after.
   */
  app.get(
    "/ontology/environments/:env/contents",
    {
      schema: {
        summary: "How much a project holds, for a delete confirmation",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1) }),
        response: {
          200: z.object({
            name: z.string(),
            slug: z.string(),
            objectTypes: z.number(),
            instances: z.number(),
            links: z.number(),
            datasets: z.number(),
            scenarios: z.number(),
            events: z.number(),
          }),
          404: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      // One round trip. Counting six tables in six queries is six chances for
      // the answer to describe six slightly different moments.
      const { rows } = await req.db.query<{
        object_types: string;
        instances: string;
        links: string;
        datasets: string;
        scenarios: string;
        events: string;
      }>(
        `SELECT
           (SELECT COUNT(*) FROM app.ontology_object_types t
             WHERE t.project_id = $1)::text AS object_types,
           (SELECT COUNT(*) FROM app.ontology_object_instances i
             JOIN app.ontology_object_types t ON t.id = i.object_type_id
            WHERE t.project_id = $1)::text AS instances,
           (SELECT COUNT(*) FROM app.ontology_link_instances li
             JOIN app.ontology_link_types lt ON lt.id = li.link_type_id
            WHERE lt.project_id = $1)::text AS links,
           (SELECT COUNT(*) FROM app.dataset d
             WHERE d.project_id = $1)::text AS datasets,
           (SELECT COUNT(*) FROM app.scenario s
             WHERE s.project_id = $1)::text AS scenarios,
           (SELECT COUNT(*) FROM app.sim_event e
             WHERE e.organization_id = (SELECT organization_id FROM app.project WHERE id = $1)
           )::text AS events`,
        [env.id],
      );
      const r = rows[0]!;
      return {
        name: env.name,
        slug: env.slug,
        objectTypes: Number(r.object_types),
        instances: Number(r.instances),
        links: Number(r.links),
        datasets: Number(r.datasets),
        scenarios: Number(r.scenarios),
        events: Number(r.events),
      };
    },
  );

  /**
   * Delete a project and everything filed under it.
   *
   * The cascade is the database's, declared on every foreign key that points at
   * `app.project`, so this route does not enumerate what goes — a list written
   * here would fall behind the schema and start lying about what survived.
   *
   * Only the owner. A project shared with someone is still somebody's, and a
   * member deleting the thing they were invited into is not a permission this
   * grants.
   */
  app.delete(
    "/ontology/environments/:env",
    {
      schema: {
        summary: "Delete a project and everything in it",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1) }),
        response: {
          200: z.object({ deleted: z.boolean(), slug: z.string() }),
          403: errorEnvelope,
          404: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const { rows } = await req.db.query<{ owner_user_id: string; name: string }>(
        `SELECT owner_user_id, name FROM app.project WHERE id = $1`,
        [env.id],
      );
      const row = rows[0];
      if (!row) throw NotFound("ENV_NOT_FOUND", "Project not found.");
      if (row.owner_user_id !== userId) {
        throw new AppError(
          "NOT_PROJECT_OWNER",
          "Only the project's owner can delete it.",
          403,
        );
      }
      // Recorded before the row stops existing, so the trail says what was
      // destroyed rather than only which uuid used to be there.
      await recordAudit(req.db, {
        projectId: env.id,
        actorUserId: userId,
        action: "project.delete",
        resourceType: "project",
        resourceId: env.id,
        metadata: { name: row.name, slug: env.slug },
      });
      await req.db.query(`DELETE FROM app.project WHERE id = $1`, [env.id]);
      return { deleted: true, slug: env.slug };
    },
  );

  const natureEnum = z.enum(["physical", "conceptual"]);

  /**
   * What this type constrains when an event hits.
   *
   * The four S's plus the demand that runs through them. Not derivable from
   * `nature`: a ventilator and an EHR are both physical, and a cyberattack
   * ruins one while leaving the other alone. Null means the type sits out of
   * the simulation, which is a legitimate answer for most of an ontology.
   */
  const simRoleEnum = z.enum(["space", "staff", "stuff", "systems", "demand"]);

  const objectTypeOut = z.object({
    id: z.string().uuid(),
    name: z.string(),
    description: z.string().nullable(),
    nature: natureEnum.nullable(),
    simRole: simRoleEnum.nullable().default(null),
    propertySchema: z.array(propertyDefOut),
    /** Empty means nothing identifies an instance of this type — see migration 043. */
    identityProperties: z.array(z.string()).default([]),
    /** Which properties make its objects events, and what they change (`PUT /types/:name/event`). Null: they are not events. */
    event: eventCapability.nullable().default(null),
    createdAt: z.string(),
  });

  /**
   * What a relationship does, declared rather than inferred from its name.
   *
   * `transitive` is only meaningful when both ends are the same type — a bed is
   * in a ward and the chain has no second link to make — so the server refuses
   * it otherwise rather than accepting a setting that could never fire.
   */
  const linkBehaviour = z.object({
    aggregates: z.enum(["metrics"]).nullable().default(null),
    aggregateToward: z.enum(["source", "target"]).nullable().default(null),
    transitive: z.boolean().default(false),
  });

  const linkTypeOut = z.object({
    id: z.string().uuid(),
    name: z.string(),
    fromType: z.string(),
    toType: z.string(),
    cardinality: z.string(),
    aggregates: z.enum(["metrics"]).nullable().default(null),
    aggregateToward: z.enum(["source", "target"]).nullable().default(null),
    transitive: z.boolean().default(false),
  });

  /** Shared by create and update: the rules a declaration has to satisfy. */
  function checkBehaviour(
    b: z.infer<typeof linkBehaviour>,
    fromType: string,
    toType: string,
  ): void {
    if (b.aggregates && !b.aggregateToward) {
      throw BadRequest(
        "AGGREGATE_NEEDS_DIRECTION",
        "A relationship that aggregates has to say which end receives.",
      );
    }
    if (b.transitive && fromType !== toType) {
      throw BadRequest(
        "TRANSITIVE_NEEDS_SAME_TYPE",
        `A relationship can only chain with itself when both ends are the same type. ` +
          `This one runs ${fromType} → ${toType}, so there is no second link to follow.`,
      );
    }
  }

  app.get(
    "/ontology/:env/types",
    {
      schema: {
        summary: "List object types and link types for an environment",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1) }),
        response: {
          200: z.object({
            types: z.array(objectTypeOut),
            linkTypes: z.array(linkTypeOut),
          }),
          404: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const types = await req.db.query<{
        id: string;
        name: string;
        description: string | null;
        nature: "physical" | "conceptual" | null;
        sim_role: string | null;
        property_schema: unknown;
        identity_properties: string[] | null;
        event: unknown;
        created_at: Date;
      }>(
        `SELECT id, name, description, nature, sim_role, property_schema, identity_properties, event, created_at
           FROM app.ontology_object_types
          WHERE organization_id = (SELECT organization_id FROM app.project WHERE id = $1)
          ORDER BY name ASC`,
        [env.id],
      );
      const links = await req.db.query<{
        id: string;
        name: string;
        from_type: string;
        to_type: string;
        cardinality: string;
        aggregates: "metrics" | null;
        aggregate_toward: "source" | "target" | null;
        transitive: boolean;
      }>(
        `SELECT lt.id, lt.name, ft.name AS from_type, tt.name AS to_type, lt.cardinality,
                lt.aggregates, lt.aggregate_toward, lt.transitive
           FROM app.ontology_link_types lt
           JOIN app.ontology_object_types ft ON ft.id = lt.from_type_id
           JOIN app.ontology_object_types tt ON tt.id = lt.to_type_id
          WHERE lt.organization_id = (SELECT organization_id FROM app.project WHERE id = $1)
          ORDER BY lt.name ASC`,
        [env.id],
      );
      return {
        types: types.rows.map((r) => ({
          id: r.id,
          name: r.name,
          description: r.description,
          nature: r.nature,
        simRole: (r.sim_role ?? null) as "space"|"staff"|"stuff"|"systems"|"demand"|null,
          propertySchema: r.property_schema as z.infer<typeof propertyDefOut>[],
        identityProperties: r.identity_properties ?? [],
        event: capabilityOf(r.event),
          createdAt: r.created_at.toISOString(),
        })),
        linkTypes: links.rows.map((r) => ({
          id: r.id,
          name: r.name,
          fromType: r.from_type,
          toType: r.to_type,
          cardinality: r.cardinality,
          aggregates: r.aggregates,
          aggregateToward: r.aggregate_toward,
          transitive: r.transitive,
        })),
      };
    },
  );

  app.post(
    "/ontology/:env/import",
    {
      schema: {
        summary: "Import another environment's ontology into this one",
        description:
          "Copies object types (merged by name), instances, link types, and links from " +
          "the source environment into :env — used to consolidate domain-split " +
          "environments into one world environment. Instance copies keep their origin " +
          "in provenance. The source environment is left untouched.",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1) }),
        body: z.object({ fromEnv: z.string().min(1) }),
        response: {
          200: z.object({
            types: z.number().int(),
            instances: z.number().int(),
            linkTypes: z.number().int(),
            links: z.number().int(),
          }),
          400: errorEnvelope,
          404: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const target = await resolveEnvironment(req.db, userId, req.params.env);
      const source = await resolveEnvironment(req.db, userId, req.body.fromEnv);
      if (target.id === source.id) {
        throw BadRequest("SAME_ENVIRONMENT", "Source and target environments are the same.");
      }
      return importEnvironment(req.db, target.id, source.id);
    },
  );

  /**
   * Create many instances, and the links between them, in one call.
   *
   * Modelling a network is bulk work by nature: sixteen hospitals and their
   * three hundred stretchers is six hundred writes one at a time, which is
   * slower than the rate limit allows and fails halfway through leaving an
   * ontology that is neither the old one nor the new one.
   *
   * `localKey` is what makes the links possible without a second round trip:
   * an object names itself, and a link refers to that name. Nothing has a uuid
   * until the server assigns one, so a caller building a graph would otherwise
   * have to create every node, read the ids back, and only then attach them.
   *
   * The whole thing is one transaction. A partial import is worse than a
   * refused one — half a hospital's stretchers is a capacity figure that looks
   * plausible and is wrong.
   */
  app.post(
    "/ontology/:env/objects/bulk",
    {
      schema: {
        summary: "Create many instances and links in one transaction",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1) }),
        body: z.object({
          objects: z
            .array(
              z.object({
                localKey: z.string().min(1).max(120),
                type: z.string().trim().min(1),
                properties: z.record(z.unknown()).default({}),
              }),
            )
            .max(5000),
          links: z
            .array(
              z.object({
                linkType: z.string().trim().min(1),
                // Either end may name an object created in this same call, or
                // an existing one by uuid.
                from: z.string().min(1),
                to: z.string().min(1),
              }),
            )
            .max(20000)
            .default([]),
        }),
        response: {
          201: z.object({
            objects: z.number().int(),
            links: z.number().int(),
            ids: z.record(z.string().uuid()),
          }),
          400: errorEnvelope,
          404: errorEnvelope,
        },
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);

      const duplicate = req.body.objects
        .map((o) => o.localKey)
        .find((k, i, all) => all.indexOf(k) !== i);
      if (duplicate) {
        throw BadRequest(
          "DUPLICATE_LOCAL_KEY",
          `Two objects both call themselves "${duplicate}". A link naming it could not say which one it meant.`,
        );
      }

      const ids: Record<string, string> = {};
      let links = 0;

      await req.db.query("BEGIN");
      try {
        for (const o of req.body.objects) {
          const { rows } = await req.db.query<{ id: string }>(
            `INSERT INTO app.ontology_object_instances (object_type_id, properties)
             SELECT t.id, $3::jsonb FROM app.ontology_object_types t
              WHERE t.project_id = $1 AND t.name = $2
             RETURNING id`,
            [env.id, o.type, JSON.stringify(o.properties)],
          );
          const id = rows[0]?.id;
          if (!id) {
            throw NotFound(
              "TYPE_NOT_FOUND",
              `Object type "${o.type}" does not exist in this project, so "${o.localKey}" has nothing to be.`,
            );
          }
          ids[o.localKey] = id;
        }

        for (const l of req.body.links) {
          const from = ids[l.from] ?? l.from;
          const to = ids[l.to] ?? l.to;
          const { rowCount } = await req.db.query(
            `INSERT INTO app.ontology_link_instances (link_type_id, from_instance_id, to_instance_id)
             SELECT lt.id, $3::uuid, $4::uuid FROM app.ontology_link_types lt
              WHERE lt.project_id = $1 AND lt.name = $2
             ON CONFLICT DO NOTHING`,
            [env.id, l.linkType, from, to],
          );
          links += rowCount ?? 0;
        }
        await req.db.query("COMMIT");
      } catch (err) {
        await req.db.query("ROLLBACK");
        throw err;
      }

      await recordAudit(req.db, {
        projectId: env.id,
        actorUserId: userId,
        action: "ontology.bulk.create",
        resourceType: "project",
        resourceId: env.id,
        metadata: { objects: req.body.objects.length, links },
      });

      return reply
        .code(201)
        .send({ objects: req.body.objects.length, links, ids });
    },
  );

  const typeSummaryOut = z.object({
    id: z.string().uuid(),
    name: z.string(),
    description: z.string().nullable(),
    propertyCount: z.number().int(),
    instanceCount: z.number().int(),
    dependents: z.number().int(),
    createdAt: z.string(),
  });

  app.get(
    "/ontology/:env/summary",
    {
      schema: {
        summary: "Aggregate counts for an environment (ontology manager landing page)",
        description:
          "One call returning per-object-type instance/dependent counts plus environment totals: object types, link types, properties, instances, and open data-quality flags.",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1) }),
        response: {
          200: z.object({
            totals: z.object({
              objectTypes: z.number().int(),
              linkTypes: z.number().int(),
              properties: z.number().int(),
              instances: z.number().int(),
              openFlags: z.number().int(),
            }),
            types: z.array(typeSummaryOut),
          }),
          404: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);

      const types = await req.db.query<{
        id: string;
        name: string;
        description: string | null;
        property_count: number;
        instance_count: string;
        created_at: Date;
      }>(
        `SELECT t.id, t.name, t.description,
                COALESCE(jsonb_array_length(t.property_schema), 0) AS property_count,
                COUNT(oi.id) AS instance_count,
                t.created_at
           FROM app.ontology_object_types t
           LEFT JOIN app.ontology_object_instances oi ON oi.object_type_id = t.id
          WHERE t.organization_id = (SELECT organization_id FROM app.project WHERE id = $1)
          GROUP BY t.id
          ORDER BY t.name ASC`,
        [env.id],
      );

      const links = await req.db.query<{ from_type_id: string; to_type_id: string }>(
        `SELECT from_type_id, to_type_id
           FROM app.ontology_link_types
          WHERE organization_id = (SELECT organization_id FROM app.project WHERE id = $1)`,
        [env.id],
      );

      const flags = await req.db.query<{ count: string }>(
        `SELECT COUNT(*) AS count
           FROM app.data_quality_flag
          WHERE project_id = $1 AND status = 'open'`,
        [env.id],
      );

      const dependents = new Map<string, number>();
      for (const l of links.rows) {
        dependents.set(l.from_type_id, (dependents.get(l.from_type_id) ?? 0) + 1);
        if (l.to_type_id !== l.from_type_id) {
          dependents.set(l.to_type_id, (dependents.get(l.to_type_id) ?? 0) + 1);
        }
      }

      const typeSummaries = types.rows.map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        propertyCount: r.property_count,
        instanceCount: Number(r.instance_count),
        dependents: dependents.get(r.id) ?? 0,
        createdAt: r.created_at.toISOString(),
      }));

      return {
        totals: {
          objectTypes: typeSummaries.length,
          linkTypes: links.rows.length,
          properties: typeSummaries.reduce((sum, t) => sum + t.propertyCount, 0),
          instances: typeSummaries.reduce((sum, t) => sum + t.instanceCount, 0),
          openFlags: Number(flags.rows[0]?.count ?? 0),
        },
        types: typeSummaries,
      };
    },
  );

  app.get(
    "/ontology/:env/types/:name",
    {
      schema: {
        summary: "Get a single object type by name",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1), name: z.string().min(1) }),
        response: { 200: objectTypeOut, 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const { rows } = await req.db.query<{
        id: string;
        name: string;
        description: string | null;
        nature: "physical" | "conceptual" | null;
        sim_role: string | null;
        property_schema: unknown;
        identity_properties: string[] | null;
        event: unknown;
        created_at: Date;
      }>(
        `SELECT id, name, description, nature, sim_role, property_schema, identity_properties, event, created_at
           FROM app.ontology_object_types
          WHERE organization_id = (SELECT organization_id FROM app.project WHERE id = $1) AND name = $2`,
        [env.id, req.params.name],
      );
      const r = rows[0];
      if (!r) throw NotFound("TYPE_NOT_FOUND", `Object type "${req.params.name}" not found.`);
      return {
        id: r.id,
        name: r.name,
        description: r.description,
        nature: r.nature,
        simRole: (r.sim_role ?? null) as "space"|"staff"|"stuff"|"systems"|"demand"|null,
        propertySchema: r.property_schema as z.infer<typeof propertyDefOut>[],
        identityProperties: r.identity_properties ?? [],
        event: capabilityOf(r.event),
        createdAt: r.created_at.toISOString(),
      };
    },
  );

  const instanceOut = z.object({
    id: z.string().uuid(),
    typeId: z.string().uuid(),
    typeName: z.string(),
    properties: z.record(z.unknown()),
    provenance: z.record(z.unknown()),
    createdAt: z.string(),
    updatedAt: z.string(),
  });

  app.get(
    "/ontology/:env/objects",
    {
      schema: {
        summary: "Query object instances with a context-envelope filter",
        description:
          "Lists instances in the environment. `where` accepts comma-separated key:value pairs matched against instance properties (e.g. `assertion:affirmed,subject:patient`) — the structured query a plain code store cannot do.",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1) }),
        querystring: z.object({
          type: z.string().min(1).optional(),
          where: z.string().optional(),
          limit: z.coerce.number().int().min(1).max(200).default(50),
        }),
        response: {
          200: z.object({ objects: z.array(instanceOut) }),
          400: errorEnvelope,
          404: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const wherePairs = parseWhere(req.query.where);

      const params: unknown[] = [env.id];
      let sql = `SELECT oi.id, oi.object_type_id, t.name AS type_name,
                        oi.properties, oi.provenance, oi.created_at, oi.updated_at
                   FROM app.ontology_object_instances oi
                   JOIN app.ontology_object_types t ON t.id = oi.object_type_id
                  WHERE t.organization_id = (SELECT organization_id FROM app.project WHERE id = $1)`;
      if (req.query.type) {
        params.push(req.query.type);
        sql += ` AND t.name = $${params.length}`;
      }
      for (const [key, value] of wherePairs) {
        params.push(key);
        const keyParam = params.length;
        params.push(value);
        const valueParam = params.length;
        sql += ` AND oi.properties ->> $${keyParam} = $${valueParam}`;
      }
      params.push(req.query.limit);
      sql += ` ORDER BY oi.created_at DESC LIMIT $${params.length}`;

      const { rows } = await req.db.query<{
        id: string;
        object_type_id: string;
        type_name: string;
        properties: Record<string, unknown>;
        provenance: Record<string, unknown>;
        created_at: Date;
        updated_at: Date;
      }>(sql, params);

      return {
        objects: rows.map((r) => ({
          id: r.id,
          typeId: r.object_type_id,
          typeName: r.type_name,
          properties: r.properties,
          provenance: r.provenance,
          createdAt: r.created_at.toISOString(),
          updatedAt: r.updated_at.toISOString(),
        })),
      };
    },
  );

  app.get(
    "/ontology/:env/objects/:id",
    {
      schema: {
        summary: "Get an object instance with its linked instances",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1), id: z.string().uuid() }),
        response: {
          200: z.object({
            object: instanceOut,
            links: z.array(
              z.object({
                id: z.string().uuid(),
                linkType: z.string(),
                direction: z.enum(["out", "in"]),
                otherId: z.string().uuid(),
                otherType: z.string(),
                otherProperties: z.record(z.unknown()),
              }),
            ),
          }),
          404: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const objRes = await req.db.query<{
        id: string;
        object_type_id: string;
        type_name: string;
        properties: Record<string, unknown>;
        provenance: Record<string, unknown>;
        created_at: Date;
        updated_at: Date;
      }>(
        `SELECT oi.id, oi.object_type_id, t.name AS type_name,
                oi.properties, oi.provenance, oi.created_at, oi.updated_at
           FROM app.ontology_object_instances oi
           JOIN app.ontology_object_types t ON t.id = oi.object_type_id
          WHERE oi.id = $1 AND t.organization_id = (SELECT organization_id FROM app.project WHERE id = $2)`,
        [req.params.id, env.id],
      );
      const obj = objRes.rows[0];
      if (!obj) throw NotFound("OBJECT_NOT_FOUND", "Object not found.");

      const linkRes = await req.db.query<{
        id: string;
        link_name: string;
        direction: "out" | "in";
        other_id: string;
        other_type: string;
        other_props: Record<string, unknown>;
      }>(
        `SELECT li.id,
                lt.name AS link_name,
                CASE WHEN li.from_instance_id = $1 THEN 'out' ELSE 'in' END AS direction,
                other.id AS other_id,
                ot.name AS other_type,
                other.properties AS other_props
           FROM app.ontology_link_instances li
           JOIN app.ontology_link_types lt
             ON lt.id = li.link_type_id AND lt.organization_id = (SELECT organization_id FROM app.project WHERE id = $2)
           JOIN app.ontology_object_instances other
             ON other.id = CASE WHEN li.from_instance_id = $1
                                THEN li.to_instance_id ELSE li.from_instance_id END
           JOIN app.ontology_object_types ot ON ot.id = other.object_type_id
          WHERE (li.from_instance_id = $1 OR li.to_instance_id = $1)
            AND li.valid_to IS NULL
          ORDER BY li.created_at DESC`,
        [req.params.id, env.id],
      );

      return {
        object: {
          id: obj.id,
          typeId: obj.object_type_id,
          typeName: obj.type_name,
          properties: obj.properties,
          provenance: obj.provenance,
          createdAt: obj.created_at.toISOString(),
          updatedAt: obj.updated_at.toISOString(),
        },
        links: linkRes.rows.map((r) => ({
          id: r.id,
          linkType: r.link_name,
          direction: r.direction,
          otherId: r.other_id,
          otherType: r.other_type,
          otherProperties: r.other_props,
        })),
      };
    },
  );

  app.post(
    "/ontology/:env/objects",
    {
      schema: {
        summary: "Create an object instance in an environment",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1) }),
        body: z.object({
          type: z.string().trim().min(1),
          properties: z.record(z.unknown()).default({}),
          provenance: z.record(z.unknown()).optional(),
        }),
        response: { 201: z.object({ id: z.string().uuid() }), 404: errorEnvelope },
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const typeRes = await req.db.query<{ id: string }>(
        `SELECT id FROM app.ontology_object_types WHERE organization_id = (SELECT organization_id FROM app.project WHERE id = $1) AND name = $2`,
        [env.id, req.body.type],
      );
      const typeId = typeRes.rows[0]?.id;
      if (!typeId) throw NotFound("TYPE_NOT_FOUND", `Object type "${req.body.type}" not found.`);

      const inserted = await req.db.query<{ id: string }>(
        `INSERT INTO app.ontology_object_instances (object_type_id, properties, provenance)
         VALUES ($1, $2::jsonb, $3::jsonb)
         RETURNING id`,
        [
          typeId,
          JSON.stringify(req.body.properties),
          JSON.stringify(req.body.provenance ?? { source: "api" }),
        ],
      );
      return reply.code(201).send({ id: inserted.rows[0]!.id });
    },
  );

  app.post(
    "/ontology/:env/links",
    {
      schema: {
        summary: "Create a link between two object instances",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1) }),
        body: z.object({
          linkType: z.string().trim().min(1),
          fromId: z.string().uuid(),
          toId: z.string().uuid(),
          provenance: z.record(z.unknown()).optional(),
        }),
        response: {
          201: z.object({ id: z.string().uuid() }),
          404: errorEnvelope,
          409: errorEnvelope,
        },
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);

      const linkRes = await req.db.query<{ id: string }>(
        `SELECT id FROM app.ontology_link_types WHERE organization_id = (SELECT organization_id FROM app.project WHERE id = $1) AND name = $2`,
        [env.id, req.body.linkType],
      );
      const linkTypeId = linkRes.rows[0]?.id;
      if (!linkTypeId) {
        throw NotFound("LINK_TYPE_NOT_FOUND", `Link type "${req.body.linkType}" not found.`);
      }

      // Both endpoints must be instances within this environment.
      const endpoints = await req.db.query<{ id: string }>(
        `SELECT oi.id
           FROM app.ontology_object_instances oi
           JOIN app.ontology_object_types t ON t.id = oi.object_type_id
          WHERE t.organization_id = (SELECT organization_id FROM app.project WHERE id = $1) AND oi.id = ANY($2::uuid[])`,
        [env.id, [req.body.fromId, req.body.toId]],
      );
      if (endpoints.rowCount !== new Set([req.body.fromId, req.body.toId]).size) {
        throw NotFound("INSTANCE_NOT_FOUND", "from/to instance not found in this environment.");
      }

      try {
        const inserted = await req.db.query<{ id: string }>(
          `INSERT INTO app.ontology_link_instances (link_type_id, from_instance_id, to_instance_id, provenance)
           VALUES ($1, $2, $3, $4::jsonb)
           RETURNING id`,
          [
            linkTypeId,
            req.body.fromId,
            req.body.toId,
            JSON.stringify(req.body.provenance ?? { source: "api" }),
          ],
        );
        return reply.code(201).send({ id: inserted.rows[0]!.id });
      } catch (err: unknown) {
        if ((err as { code?: string }).code === "23505") {
          throw Conflict("LINK_EXISTS", "This link already exists.");
        }
        throw err;
      }
    },
  );

  // --- Manager CRUD: object types, link types, instances --------------------

  app.post(
    "/ontology/:env/types",
    {
      schema: {
        summary: "Create an object type in an environment",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1) }),
        body: z.object({
          name: z.string().trim().min(1).max(120),
          description: z.string().trim().max(500).optional(),
          nature: natureEnum.nullable().optional(),
          simRole: simRoleEnum.nullable().optional(),
          propertySchema: z.array(propertyDef).default([]),
        }),
        response: { 201: objectTypeOut, 404: errorEnvelope, 409: errorEnvelope },
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);

      const existing = await req.db.query(
        `SELECT 1 FROM app.ontology_object_types WHERE organization_id = (SELECT organization_id FROM app.project WHERE id = $1) AND name = $2`,
        [env.id, req.body.name],
      );
      if (existing.rowCount && existing.rowCount > 0) {
        throw Conflict("TYPE_EXISTS", `Object type "${req.body.name}" already exists.`);
      }

      const typeId = await getOrCreateObjectType(
        req.db,
        env.id,
        req.body.name,
        req.body.description ?? null,
        req.body.propertySchema,
      );
      if (req.body.nature !== undefined || req.body.simRole !== undefined) {
        await req.db.query(
          `UPDATE app.ontology_object_types
              SET nature      = CASE WHEN $2::boolean THEN $3 ELSE nature END,
                  sim_role = CASE WHEN $4::boolean THEN $5 ELSE sim_role END
            WHERE id = $1`,
          [
            typeId,
            req.body.nature !== undefined,
            req.body.nature ?? null,
            req.body.simRole !== undefined,
            req.body.simRole ?? null,
          ],
        );
      }
      const { rows } = await req.db.query<{
        id: string;
        name: string;
        description: string | null;
        nature: "physical" | "conceptual" | null;
        sim_role: string | null;
        property_schema: unknown;
        identity_properties: string[] | null;
        event: unknown;
        created_at: Date;
      }>(
        `SELECT id, name, description, nature, sim_role, property_schema, identity_properties, event, created_at
           FROM app.ontology_object_types WHERE id = $1`,
        [typeId],
      );
      const r = rows[0]!;
      return reply.code(201).send({
        id: r.id,
        name: r.name,
        description: r.description,
        nature: r.nature,
        simRole: (r.sim_role ?? null) as "space"|"staff"|"stuff"|"systems"|"demand"|null,
        propertySchema: r.property_schema as z.infer<typeof propertyDefOut>[],
        identityProperties: r.identity_properties ?? [],
        event: capabilityOf(r.event),
        createdAt: r.created_at.toISOString(),
      });
    },
  );

  app.patch(
    "/ontology/:env/types/:name",
    {
      schema: {
        summary: "Update an object type's description and property schema",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1), name: z.string().min(1) }),
        body: z.object({
          description: z.string().trim().max(500).nullable().optional(),
          nature: natureEnum.nullable().optional(),
          simRole: simRoleEnum.nullable().optional(),
          propertySchema: z.array(propertyDef).optional(),
        }),
        response: { 200: objectTypeOut, 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const { rows } = await req.db.query<{
        id: string;
        name: string;
        description: string | null;
        nature: "physical" | "conceptual" | null;
        sim_role: string | null;
        property_schema: unknown;
        identity_properties: string[] | null;
        event: unknown;
        created_at: Date;
      }>(
        `UPDATE app.ontology_object_types
            SET description = COALESCE($3, description),
                property_schema = COALESCE($4::jsonb, property_schema),
                nature = CASE WHEN $5::boolean THEN $6 ELSE nature END,
                -- Same shape as nature, and for the same reason: clearing a
                -- role is a decision. COALESCE would make "no role" mean "leave
                -- it", so a type could never be taken back out of the
                -- simulation once it was put in.
                sim_role = CASE WHEN $7::boolean THEN $8 ELSE sim_role END
          WHERE project_id = $1 AND name = $2
          RETURNING id, name, description, nature, sim_role, property_schema,
                    identity_properties, event, created_at`,
        [
          env.id,
          req.params.name,
          req.body.description ?? null,
          req.body.propertySchema ? JSON.stringify(req.body.propertySchema) : null,
          req.body.nature !== undefined,
          req.body.nature ?? null,
          req.body.simRole !== undefined,
          req.body.simRole ?? null,
        ],
      );
      const r = rows[0];
      if (!r) throw NotFound("TYPE_NOT_FOUND", `Object type "${req.params.name}" not found.`);
      return {
        id: r.id,
        name: r.name,
        description: r.description,
        nature: r.nature,
        simRole: (r.sim_role ?? null) as "space"|"staff"|"stuff"|"systems"|"demand"|null,
        propertySchema: r.property_schema as z.infer<typeof propertyDefOut>[],
        identityProperties: r.identity_properties ?? [],
        event: capabilityOf(r.event),
        createdAt: r.created_at.toISOString(),
      };
    },
  );

  // --- identity ------------------------------------------------------------
  //
  // Which properties say "this is the same thing". Three routes rather than a
  // field on PATCH, because declaring an identity is not editing a description:
  // it can be refused by data that already exists, and the refusal has to be
  // readable before anyone commits to it.

  const identityBody = z.object({
    properties: z.array(z.string().trim().min(1)).min(1).max(5),
  });

  const readinessOut = z.object({
    ready: z.boolean(),
    total: z.number(),
    missing: z.number(),
    unknownProperties: z.array(z.string()),
    duplicates: z.array(
      z.object({
        values: z.array(z.string()),
        count: z.number(),
        instanceIds: z.array(z.string()),
      }),
    ),
  });

  async function typeIdByName(
    db: DbClient,
    projectId: string,
    name: string,
  ): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `SELECT id FROM app.ontology_object_types WHERE project_id = $1 AND name = $2`,
      [projectId, name],
    );
    const id = rows[0]?.id;
    if (!id) throw NotFound("TYPE_NOT_FOUND", `Object type "${name}" not found.`);
    return id;
  }

  app.post(
    "/ontology/:env/types/:name/identity/check",
    {
      schema: {
        summary: "What stands between this type and this identity",
        description:
          "Read-only. Returns the groups of instances that already share these " +
          "values, and how many are missing them. Call before offering the change.",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1), name: z.string().min(1) }),
        body: identityBody,
        response: { 200: readinessOut, 400: errorEnvelope, 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const typeId = await typeIdByName(req.db, env.id, req.params.name);
      const r = await identityReadiness(req.db, typeId, req.body.properties);
      return { ...r, ready: r.duplicates.length === 0 && r.missing === 0 };
    },
  );

  app.put(
    "/ontology/:env/types/:name/identity",
    {
      schema: {
        summary: "Declare which properties identify an instance of this type",
        description:
          "Refused if instances already collide on these values, or if any lack " +
          "them. The database enforces it afterwards, on every write path.",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1), name: z.string().min(1) }),
        body: identityBody,
        response: {
          200: z.object({ identityProperties: z.array(z.string()), indexed: z.number() }),
          400: errorEnvelope,
          404: errorEnvelope,
          409: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const typeId = await typeIdByName(req.db, env.id, req.params.name);
      const result = await setIdentityProperties(req.db, typeId, req.body.properties);
      await recordAudit(req.db, {
        projectId: env.id,
        actorUserId: userId,
        action: "ontology.set_identity",
        resourceType: "object_type",
        resourceId: typeId,
        metadata: { type: req.params.name, properties: result.identityProperties },
      });
      return result;
    },
  );

  app.delete(
    "/ontology/:env/types/:name/identity",
    {
      schema: {
        summary: "Stop identifying instances of this type",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1), name: z.string().min(1) }),
        response: { 200: z.object({ ok: z.literal(true) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const typeId = await typeIdByName(req.db, env.id, req.params.name);
      await clearIdentityProperties(req.db, typeId);
      await recordAudit(req.db, {
        projectId: env.id,
        actorUserId: userId,
        action: "ontology.clear_identity",
        resourceType: "object_type",
        resourceId: typeId,
        metadata: { type: req.params.name },
      });
      return { ok: true as const };
    },
  );

  app.delete(
    "/ontology/:env/types/:name",
    {
      schema: {
        summary: "Delete an object type (cascades its instances)",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1), name: z.string().min(1) }),
        response: { 200: z.object({ ok: z.literal(true) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const result = await req.db.query(
        `DELETE FROM app.ontology_object_types WHERE organization_id = (SELECT organization_id FROM app.project WHERE id = $1) AND name = $2`,
        [env.id, req.params.name],
      );
      if (result.rowCount === 0) {
        throw NotFound("TYPE_NOT_FOUND", `Object type "${req.params.name}" not found.`);
      }
      return { ok: true as const };
    },
  );

  app.post(
    "/ontology/:env/link-types",
    {
      schema: {
        summary: "Create a link type (relationship) between two object types",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1) }),
        body: z.object({
          name: z.string().trim().min(1).max(120),
          fromType: z.string().trim().min(1),
          toType: z.string().trim().min(1),
          cardinality: z
            .enum(["one_to_one", "one_to_many", "many_to_one", "many_to_many"])
            .default("many_to_many"),
          behaviour: linkBehaviour.optional(),
        }),
        response: {
          201: linkTypeOut,
          400: errorEnvelope,
          404: errorEnvelope,
          409: errorEnvelope,
        },
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);

      const typeRows = await req.db.query<{ id: string; name: string }>(
        `SELECT id, name FROM app.ontology_object_types
          WHERE organization_id = (SELECT organization_id FROM app.project WHERE id = $1) AND name = ANY($2::text[])`,
        [env.id, [req.body.fromType, req.body.toType]],
      );
      const byName = new Map(typeRows.rows.map((t) => [t.name, t.id]));
      const fromId = byName.get(req.body.fromType);
      const toId = byName.get(req.body.toType);
      if (!fromId || !toId) {
        throw NotFound("TYPE_NOT_FOUND", "from/to object type not found in this environment.");
      }

      const existing = await req.db.query(
        `SELECT 1 FROM app.ontology_link_types WHERE organization_id = (SELECT organization_id FROM app.project WHERE id = $1) AND name = $2`,
        [env.id, req.body.name],
      );
      if (existing.rowCount && existing.rowCount > 0) {
        throw Conflict("LINK_TYPE_EXISTS", `Link type "${req.body.name}" already exists.`);
      }

      const behaviour = req.body.behaviour ?? {
        aggregates: null,
        aggregateToward: null,
        transitive: false,
      };
      checkBehaviour(behaviour, req.body.fromType, req.body.toType);

      const linkTypeId = await getOrCreateLinkType(
        req.db,
        env.id,
        req.body.name,
        fromId,
        toId,
        req.body.cardinality,
        behaviour,
      );
      return reply.code(201).send({
        id: linkTypeId,
        name: req.body.name,
        fromType: req.body.fromType,
        toType: req.body.toType,
        cardinality: req.body.cardinality,
        ...behaviour,
      });
    },
  );

  app.patch(
    "/ontology/:env/link-types/:name",
    {
      schema: {
        summary: "Change what a relationship does",
        description:
          "Declaring that a relationship aggregates moves every number that " +
          "depends on it, so this is its own route rather than a field on " +
          "creation — and it records an audit entry.",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1), name: z.string().min(1) }),
        body: linkBehaviour.extend({
          // Documentary today — nothing enforces it — which is exactly why a
          // wrong one is worth being able to correct. `sited_at` shipped as
          // one_to_one while five units sat at the same building.
          cardinality: z
            .enum(["one_to_one", "one_to_many", "many_to_one", "many_to_many"])
            .optional(),
        }),
        response: { 200: linkTypeOut, 400: errorEnvelope, 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);

      const { rows: found } = await req.db.query<{
        id: string;
        cardinality: string;
        from_type: string;
        to_type: string;
      }>(
        `SELECT lt.id, lt.cardinality, ft.name AS from_type, tt.name AS to_type
           FROM app.ontology_link_types lt
           JOIN app.ontology_object_types ft ON ft.id = lt.from_type_id
           JOIN app.ontology_object_types tt ON tt.id = lt.to_type_id
          WHERE lt.organization_id = (SELECT organization_id FROM app.project WHERE id = $1)
            AND lt.name = $2`,
        [env.id, req.params.name],
      );
      const row = found[0];
      if (!row) {
        throw NotFound("LINK_TYPE_NOT_FOUND", `Link type "${req.params.name}" not found.`);
      }
      checkBehaviour(req.body, row.from_type, row.to_type);

      const cardinality = req.body.cardinality ?? row.cardinality;
      await req.db.query(
        `UPDATE app.ontology_link_types
            SET aggregates = $2, aggregate_toward = $3, transitive = $4, cardinality = $5
          WHERE id = $1`,
        [
          row.id,
          req.body.aggregates,
          req.body.aggregateToward,
          req.body.transitive,
          cardinality,
        ],
      );
      await recordAudit(req.db, {
        projectId: env.id,
        actorUserId: userId,
        action: "ontology.set_link_behaviour",
        resourceType: "link_type",
        resourceId: row.id,
        metadata: { linkType: req.params.name, ...req.body, cardinality },
      });

      return {
        id: row.id,
        name: req.params.name,
        fromType: row.from_type,
        toType: row.to_type,
        ...req.body,
        cardinality,
      };
    },
  );

  app.delete(
    "/ontology/:env/link-types/:name",
    {
      schema: {
        summary: "Delete a link type (cascades its link instances)",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1), name: z.string().min(1) }),
        response: { 200: z.object({ ok: z.literal(true) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const result = await req.db.query(
        `DELETE FROM app.ontology_link_types WHERE organization_id = (SELECT organization_id FROM app.project WHERE id = $1) AND name = $2`,
        [env.id, req.params.name],
      );
      if (result.rowCount === 0) {
        throw NotFound("LINK_TYPE_NOT_FOUND", `Link type "${req.params.name}" not found.`);
      }
      return { ok: true as const };
    },
  );

  app.patch(
    "/ontology/:env/objects/:id",
    {
      schema: {
        summary: "Update an object instance's properties",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1), id: z.string().uuid() }),
        body: z.object({ properties: z.record(z.unknown()) }),
        response: { 200: z.object({ ok: z.literal(true) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const result = await req.db.query(
        `UPDATE app.ontology_object_instances oi
            SET properties = $1::jsonb, updated_at = NOW()
           FROM app.ontology_object_types t
          WHERE oi.object_type_id = t.id
            AND t.organization_id = (SELECT organization_id FROM app.project WHERE id = $2)
            AND oi.id = $3`,
        [JSON.stringify(req.body.properties), env.id, req.params.id],
      );
      if (result.rowCount === 0) {
        throw NotFound("OBJECT_NOT_FOUND", "Object not found in this environment.");
      }
      return { ok: true as const };
    },
  );

  app.delete(
    "/ontology/:env/objects/:id",
    {
      schema: {
        summary: "Delete an object instance",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1), id: z.string().uuid() }),
        response: { 200: z.object({ ok: z.literal(true) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const result = await req.db.query(
        `DELETE FROM app.ontology_object_instances oi
          USING app.ontology_object_types t
          WHERE oi.object_type_id = t.id
            AND t.organization_id = (SELECT organization_id FROM app.project WHERE id = $1)
            AND oi.id = $2`,
        [env.id, req.params.id],
      );
      if (result.rowCount === 0) {
        throw NotFound("OBJECT_NOT_FOUND", "Object not found in this environment.");
      }
      return { ok: true as const };
    },
  );

  app.delete(
    "/ontology/:env/links/:id",
    {
      schema: {
        summary: "Delete a link instance between two objects",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1), id: z.string().uuid() }),
        response: { 200: z.object({ ok: z.literal(true) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      // Closing rather than deleting: the link stops being true now, but it
      // stays on the record as having been true until now. Deleting the row
      // makes every past moment unreconstructable.
      const result = await req.db.query(
        `UPDATE app.ontology_link_instances li
            SET valid_to = NOW()
           FROM app.ontology_link_types lt
          WHERE li.link_type_id = lt.id
            AND lt.organization_id = (SELECT organization_id FROM app.project WHERE id = $1)
            AND li.id = $2
            AND li.valid_to IS NULL`,
        [env.id, req.params.id],
      );
      if (result.rowCount === 0) {
        throw NotFound("LINK_NOT_FOUND", "Link not found in this environment, or already closed.");
      }
      return { ok: true as const };
    },
  );
};

async function requireUserId(req: {
  apiKey?: { id: string } | null;
  db: DbClient;
}): Promise<string> {
  const apiKey = req.apiKey;
  if (!apiKey) throw new AppError("INVALID_API_KEY", "API key required.", 401);
  const userId = await resolveUserIdForApiKey(req.db, apiKey.id);
  if (!userId) throw NotFound("USER_NOT_FOUND", "User not found for API key.");
  return userId;
}

export default ontologyRoutes;
