import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import type { DbClient } from "../lib/db.js";
import { AppError, NotFound } from "../lib/errors.js";
import { listActionTypes } from "../services/action-types.js";
import { recordAudit } from "../services/audit.js";
import { resolveUserIdForApiKey } from "../services/login.js";
import { resolveEnvironment } from "../services/ontology.js";
import { PAST_ACTIONS_LISTED, checkTimes, estimatePastAction, listPastActions, listPastUses, notePastAction, removePastAction, type EstimateAnswer, type PastAction, type PastUses } from "../services/past-actions.js";
import { ALIKE_LEAST, ALIKE_MOST } from "../services/past-effect.js";
import { getUnitTree } from "../services/twin.js";
import { listTwinMetrics } from "../services/twin-metrics.js";

// ---------------------------------------------------------------------------
// Past actions: noted by a person, and what each did, estimated by the program.
// ---------------------------------------------------------------------------

const errorEnvelope = z.object({
  error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }),
});
const isObject = (v: unknown) => typeof v === "object" && v !== null;

async function requireUserId(req: { apiKey?: { id: string } | null; db: DbClient }): Promise<string> {
  const apiKey = req.apiKey;
  if (!apiKey) throw new AppError("INVALID_API_KEY", "API key required.", 401);
  const userId = await resolveUserIdForApiKey(req.db, apiKey.id);
  if (!userId) throw NotFound("USER_NOT_FOUND", "User not found for API key.");
  return userId;
}

const pastActionRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/ontology/:env/past-actions",
    {
      schema: {
        summary: "The past actions noted at a unit, most recent first, each with its estimated effect",
        description:
          "Each is an action type a person noted as done: when it started, when it ended when that is known, a " +
          "note, who noted it. `estimates` holds the effect the program estimated, by the key of the measure; it " +
          "is empty until `POST /past-actions/:id/estimate` is asked. `alongside` names the other actions noted " +
          "at that unit over the same hours: with one, the effect is theirs together. The latest " +
          PAST_ACTIONS_LISTED +
          " are listed. Aggregate values about a unit, never about a person.",
        tags: ["past-actions"],
        params: z.object({ env: z.string().min(1) }),
        querystring: z.object({ unit: z.string().uuid() }),
        response: { 200: z.object({ actions: z.array(z.custom<PastAction>(isObject)) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      return { actions: await listPastActions(req.db, env.id, req.query.unit) };
    },
  );

  app.get(
    "/ontology/:env/past-actions/uses",
    {
      schema: {
        summary: "What the past uses of each action type add up to",
        description:
          "One line per action type and measure: how many times it was noted (`noted`), how many of those have " +
          "an estimate and no other action over the same hours (`estimated`), and the mean of their effects with " +
          "its margin (`effect`), also in what the measure is counted from when the twin reads it (`count`). " +
          "`beyond` is false when the margin holds zero: units that did nothing moved as much. It stands beside " +
          "the size the action type declares and never replaces it.",
        tags: ["past-actions"],
        params: z.object({ env: z.string().min(1) }),
        response: { 200: z.object({ uses: z.array(z.custom<PastUses>(isObject)) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const [uses, defs] = await Promise.all([listPastUses(req.db, env.id), listTwinMetrics(req.db, env.organizationId)]);
      return { uses: uses(defs) };
    },
  );

  app.post(
    "/ontology/:env/past-actions",
    {
      schema: {
        summary: "Note an action an establishment took",
        description:
          "The body names the unit, the action type by its key, when it started, when it ended when that is " +
          "known, and a note. It carries no figure: the effect is estimated by the program. Refused when the " +
          "start or the end is in the future, when it ends before it starts, and when the same action is already " +
          "noted at that unit for that start (409). It is never edited: one noted by mistake is removed.",
        tags: ["past-actions"],
        params: z.object({ env: z.string().min(1) }),
        body: z.object({
          unit: z.string().uuid(),
          action: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
          startedAt: z.string().datetime(),
          endedAt: z.string().datetime().nullable().default(null),
          note: z.string().trim().max(1000).nullable().default(null),
        }),
        response: { 201: z.custom<PastAction>(isObject), 400: errorEnvelope, 404: errorEnvelope, 409: errorEnvelope },
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const startedAt = new Date(req.body.startedAt);
      const endedAt = req.body.endedAt ? new Date(req.body.endedAt) : null;
      checkTimes(startedAt, endedAt, new Date());
      const [tree, types] = await Promise.all([getUnitTree(req.db, env.id), listActionTypes(req.db, env.id)]);
      const node = tree.nodes.find((n) => n.id === req.body.unit);
      if (!node) throw NotFound("UNIT_NOT_FOUND", "That unit is not in this project.");
      // One switched off today may well have been used then: it can be noted.
      const type = types.find((t) => t.key === req.body.action);
      if (!type) throw NotFound("ACTION_UNKNOWN", "This project declares no action type by that key.");
      const noted = await notePastAction(req.db, { projectId: env.id, userId, unit: { id: node.id, name: node.name }, action: { key: type.key, name: type.name }, startedAt, endedAt, note: req.body.note || null });
      await recordAudit(req.db, {
        actorUserId: userId,
        projectId: env.id,
        action: "past_action.note",
        resourceType: "past_action",
        resourceId: noted.id,
        metadata: { unit: node.id, action: type.key, startedAt: noted.startedAt },
      });
      return reply.code(201).send(noted);
    },
  );

  app.post(
    "/ontology/:env/past-actions/:id/estimate",
    {
      schema: {
        summary: "Estimate what a past action did to a measure",
        description:
          "The shown model of the measure is asked again from the hour before the action, with what was measured " +
          "until then and nothing after. What was measured over the day that followed (or until it ended, six " +
          "hours at least), less that forecast, is the gap of the unit. The " +
          ALIKE_MOST +
          " units that looked most like it before (how full, how much it swings, how full just before) and noted " +
          "no action met the same hours: their median gap is what moved everyone. The effect is the first less " +
          "the second; its margin is what eight in ten of those units strayed by while doing nothing. `estimate` " +
          "is null when it cannot be worked out, with `why`, and `ready` when time is what is missing. At least " +
          ALIKE_LEAST +
          " such units are needed. A result replaces the one kept before. It is an estimate from one use, not a " +
          "proof, and no language model takes part.",
        tags: ["past-actions"],
        params: z.object({ env: z.string().min(1), id: z.string().uuid() }),
        body: z.object({ metric: z.string().trim().min(1).max(200) }),
        response: { 200: z.custom<EstimateAnswer>(isObject), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const defs = await listTwinMetrics(req.db, env.organizationId);
      return estimatePastAction(req.db, env, req.params.id, req.body.metric, defs);
    },
  );

  app.delete(
    "/ontology/:env/past-actions/:id",
    {
      schema: {
        summary: "Remove a past action noted by mistake",
        description: "Removes one past action of the project with the effect estimated for it. 404 when the project holds none by that identifier.",
        tags: ["past-actions"],
        params: z.object({ env: z.string().min(1), id: z.string().uuid() }),
        response: { 204: z.null(), 404: errorEnvelope },
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const was = await removePastAction(req.db, env.id, req.params.id);
      if (!was) throw NotFound("PAST_ACTION_NOT_FOUND", "This project holds no past action by that identifier.");
      await recordAudit(req.db, { actorUserId: userId, projectId: env.id, action: "past_action.remove", resourceType: "past_action", resourceId: req.params.id, metadata: { unit: was.unitId, action: was.action } });
      return reply.code(204).send(null);
    },
  );
};

export default pastActionRoutes;
