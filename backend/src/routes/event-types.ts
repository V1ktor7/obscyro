import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import type { DbClient } from "../lib/db.js";
import { AppError, NotFound } from "../lib/errors.js";
import { recordAudit } from "../services/audit.js";
import { EVENTS_LISTED, EVENTS_MOST, checkCapability, eventCapability, listEventTypes, objectName, readEvents, readStruck, struckOf, struckReadable, struckReads, type EventObject, type EventType } from "../services/event-types.js";
import { UNITS_MOST, listUnitGroups, strikeSeveral } from "../services/events-several.js";
import { unitsAround } from "../services/forecast-options.js";
import { functionReads } from "../services/function-reads.js";
import { resolveUserIdForApiKey } from "../services/login.js";
import { resolveEnvironment } from "../services/ontology.js";
import { PAST_PLAN_HOURS, momentBehind, pastEnd, pastReads } from "../services/past-reads.js";
import { listTwinMetrics } from "../services/twin-metrics.js";
import { getUnitTree } from "../services/twin.js";

// ---------------------------------------------------------------------------
// Events: the types of objects that are events, the events written down, and a
// forecast with events set on it.
// ---------------------------------------------------------------------------

const errorEnvelope = z.object({
  error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }),
});

async function requireUserId(req: { apiKey?: { id: string } | null; db: DbClient }): Promise<string> {
  const apiKey = req.apiKey;
  if (!apiKey) throw new AppError("INVALID_API_KEY", "API key required.", 401);
  const userId = await resolveUserIdForApiKey(req.db, apiKey.id);
  if (!userId) throw NotFound("USER_NOT_FOUND", "User not found for API key.");
  return userId;
}

const eventTypeRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.put(
    "/ontology/:env/types/:name/event",
    {
      schema: {
        summary: "Say that the objects of a type are events, or that they no longer are",
        description:
          "An event is an object with a start and an end. `event` names which properties of the type say it: " +
          "`start` (required), `end` (an object without one is still going on), `title`, `about`, and `where`, the " +
          "unit or the site it strikes, by name or identifier (without one it strikes the whole network). " +
          "`changes`, optional, says what its events change: a measure of the organisation that is a count or a " +
          "total (`measure`), more or fewer (`way`: `adds` or `takes`), by a number or by a share (`in`: `units` or " +
          "`percent`), and the property that holds how much (`amount`). Without it, events are drawn and never " +
          "counted. `stated` says where the amounts come from: `example`, `establishment`, or null when nobody said. " +
          "`event: null` takes the capability off: the objects stay. Refused when a property is not on the type, " +
          "when the amount is not a number, or when the measure is a ratio or a mean.",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1), name: z.string().min(1) }),
        body: z.object({ event: eventCapability.nullable() }),
        response: { 200: z.object({ name: z.string(), event: eventCapability.nullable() }), 400: errorEnvelope, 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const { rows } = await req.db.query<{ id: string; property_schema: { key: string; type: string }[] | null }>(
        `SELECT id, property_schema FROM app.ontology_object_types
          WHERE organization_id = (SELECT organization_id FROM app.project WHERE id = $1) AND name = $2`,
        [env.id, req.params.name],
      );
      const type = rows[0];
      if (!type) throw NotFound("TYPE_NOT_FOUND", `Object type "${req.params.name}" not found.`);
      const { event } = req.body;
      if (event) checkCapability(event, type.property_schema ?? [], await listTwinMetrics(req.db, env.organizationId));
      await req.db.query(`UPDATE app.ontology_object_types SET event = $2::jsonb WHERE id = $1`, [type.id, event ? JSON.stringify(event) : null]);
      await recordAudit(req.db, { organizationId: env.organizationId, actorUserId: userId, action: event ? "object_type.event_set" : "object_type.event_cleared", resourceType: "object_type", resourceId: type.id, metadata: { name: req.params.name } });
      return { name: req.params.name, event };
    },
  );

  app.get(
    "/ontology/:env/events",
    {
      schema: {
        summary: "The types of events of a project, and the events written down that strike a unit",
        description:
          "`types` are the object types declared as events, each with what its events change (`changes`, with the " +
          "measure's `label`), where the amounts come from (`stated`), and `problem`: why an event of that type cannot " +
          "be set on the measure `metric` (it names no measure, or the measure is not what `metric` is counted from), " +
          "null when it can. `events` are the objects of those types that strike the unit `unit`, one above it, one " +
          "under it, the site a map shows for it (`site`, optional), or the whole network: their `title`, `about`, " +
          "`start` and `end` as they were written (a date with no clock is read on the clock of whoever looks), `where`, " +
          `and \`amount\`, null when the object holds none. An object with no start is not listed. The latest ${EVENTS_LISTED} ` +
          "objects are read (`capped` when there are more). Facts somebody wrote down: nothing here says an event " +
          "caused what was measured while it lasted.",
        tags: ["ontology"],
        params: z.object({ env: z.string().min(1) }),
        querystring: z.object({ unit: z.string().uuid(), metric: z.string().trim().min(1).max(200), site: z.string().uuid().optional() }),
        response: {
          200: z.object({
            types: z.array(z.custom<EventType>((v) => typeof v === "object" && v !== null)),
            events: z.array(z.custom<EventObject>((v) => typeof v === "object" && v !== null)),
            capped: z.boolean(),
          }),
          404: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const types = await listEventTypes(req.db, env.id);
      // Most projects have none: nothing else is read then.
      if (types.length === 0) return { types: [], events: [], capped: false };
      const [tree, defs] = await Promise.all([getUnitTree(req.db, env.id), listTwinMetrics(req.db, env.organizationId)]);
      if (!tree.nodes.some((n) => n.id === req.query.unit)) throw NotFound("UNIT_NOT_FOUND", "That unit is not in this project.");
      const ids = unitsAround(tree.nodes, req.query.unit);
      const around = tree.nodes.filter((n) => ids.has(n.id)).map((n) => ({ id: n.id, name: n.name }));
      // The site a map shows may be another object than the unit, with a name of its own.
      // Its name alone is read: the whole network would be read again for it.
      if (req.query.site && !ids.has(req.query.site)) around.push({ id: req.query.site, name: await objectName(req.db, env.id, req.query.site) });
      return readEvents({ db: req.db, types, defs, metric: req.query.metric, around });
    },
  );

  app.get(
    "/ontology/:env/forecasts/with-events",
    {
      schema: {
        summary: "The forecast of a measure at a unit, with events set on it",
        description:
          "Events a person tries on a forecast: `events` is `type:amount@from~until`, the type by its identifier, how " +
          "much it changes (in what the type declares: a number, or a share), and when, in whole minutes since 1970 " +
          `(\`~until\` left out: to the end of the forecast); at most ${EVENTS_MOST}, separated by commas. \`forecast\` is the ` +
          "forecast a screen may show, with the change counted at every step an event is there, at its likely value and " +
          "at both ends of its range, through the twin's own definitions; null when no model is shown there. While an " +
          "event lasts its change is there whole, and after it, it is gone: nothing is simulated, no patient is routed " +
          "and no wave spreads. `events` answers each in the same order, with `problem` when it is not counted. `asOf`, " +
          `optional, is a moment behind now: what was measured over the ${PAST_PLAN_HOURS} hours after it takes the place of the ` +
          "forecast. Nothing is written: an event tried here is kept nowhere.",
        tags: ["forecast-models"],
        params: z.object({ env: z.string().min(1) }),
        querystring: z.object({
          unit: z.string().uuid(),
          metric: z.string().trim().min(1).max(200),
          events: z.string().max(800).refine(struckReadable, "An event is its type, how much, and when: type:amount@from or type:amount@from~until, in minutes."),
          asOf: z.string().datetime().optional(),
        }),
        response: {
          200: z.object({
            forecast: z
              .object({ model: z.string(), step: z.enum(["hour", "day"]), origin: z.string(), issuedAt: z.string(), low: z.array(z.number().nullable()), likely: z.array(z.number().nullable()), high: z.array(z.number().nullable()) })
              .nullable(),
            events: z.array(z.object({ type: z.string(), name: z.string().nullable(), problem: z.string().nullable() })),
          }),
          400: errorEnvelope,
          404: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const clock = new Date();
      const asOf = momentBehind(req.query.asOf, clock.getTime());
      const [tree, defs, types] = await Promise.all([getUnitTree(req.db, env.id), listTwinMetrics(req.db, env.organizationId), listEventTypes(req.db, env.id)]);
      const node = tree.nodes.find((n) => n.id === req.query.unit);
      if (!node) throw NotFound("UNIT_NOT_FOUND", "That unit is not in this project.");
      const now = asOf ?? clock;
      const today = functionReads(req.db, env);
      const reads = asOf ? pastReads(req.db, env.id, today, asOf, pastEnd(asOf, clock)) : today;
      const { said, placed } = struckOf(readStruck(req.query.events), types, defs, req.query.metric);
      const f = await struckReads({ reads, defs, unit: { id: node.id, name: node.name }, placed, now })(now.getTime()).forecast(node.id, req.query.metric);
      return { forecast: f ? { model: f.model, step: f.step, origin: f.origin, issuedAt: f.issuedAt, low: f.low, likely: f.likely, high: f.high } : null, events: said };
    },
  );

  app.get(
    "/ontology/:env/forecasts/groups",
    {
      schema: {
        summary: "The groups that the units a measure is forecast at make",
        description:
          "An event hits a region, an establishment, a floor. Each text property of these units, or of the place they " +
          "are at, whose values several of them share makes a set of groups, `by` the name the ontology gives it; one " +
          "that says the same of all of them, something else of nearly each, or is written on a few only, makes none. Of two properties that cut the units the same way, a " +
          "code and its name, only the one written in words is given. Nothing is recognised by its name. Reads only.",
        tags: ["forecast-models"],
        params: z.object({ env: z.string().min(1) }),
        querystring: z.object({ metric: z.string().trim().min(1).max(200) }),
        response: {
          200: z.object({ groups: z.array(z.object({ by: z.string(), groups: z.array(z.object({ name: z.string(), units: z.array(z.string()) })) })) }),
          404: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      return { groups: await listUnitGroups(req.db, env, req.query.metric) };
    },
  );

  const cells = z.array(z.number().nullable());
  app.post(
    "/ontology/:env/forecasts/with-events/units",
    {
      schema: {
        summary: "The forecasts of a measure at several units, with events set on them",
        description:
          "One event may hit several sites, harder at some. `units` names each with its own `events`, written as " +
          "`GET /forecasts/with-events` reads them, so that the figure of a unit is the same here and there. " +
          `At most ${UNITS_MOST} units. Each comes back in the same order with its likely values step by step, as forecast ` +
          "(`before`) and with the events (`after`), or with a `problem` that says why it is not counted. `usual` is what " +
          "is usual at that unit at each hour, from its own last days: the two values past which a reading would be " +
          "unusual there; null when too little of its past was kept. The other `usual` says how sure that is " +
          "(`confidence`, that of the project's own rule on the measure when it has one) and over how many days. No " +
          "patient moves from one unit to another. `asOf`, optional, is a moment behind now: what was measured after it " +
          "takes the place of the forecast. Reads only: nothing is written.",
        tags: ["forecast-models"],
        params: z.object({ env: z.string().min(1) }),
        body: z
          .object({
            metric: z.string().trim().min(1).max(200),
            units: z
              .array(z.object({ unit: z.string().uuid(), events: z.string().min(1).max(800).refine(struckReadable, "An event is its type, how much, and when: type:amount@from or type:amount@from~until, in minutes.") }).strict())
              .min(1)
              .max(UNITS_MOST),
            asOf: z.string().datetime().optional(),
          })
          .strict(),
        response: {
          200: z.object({
            units: z.array(
              z.object({
                unit: z.string(),
                name: z.string(),
                origin: z.string().nullable(),
                step: z.enum(["hour", "day"]).nullable(),
                before: cells,
                after: cells,
                usual: z.object({ low: cells, high: cells }).nullable(),
                problem: z.string().nullable(),
              }),
            ),
            usual: z.object({ confidence: z.number(), days: z.number() }).nullable(),
          }),
          400: errorEnvelope,
          404: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const clock = new Date();
      return strikeSeveral({
        db: req.db,
        env,
        metric: req.body.metric,
        asked: req.body.units.map((u) => ({ unit: u.unit, events: readStruck(u.events) })),
        asOf: momentBehind(req.body.asOf, clock.getTime()),
        clock,
      });
    },
  );
};

export default eventTypeRoutes;
