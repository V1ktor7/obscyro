import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import type { DbClient } from "../lib/db.js";
import { AppError, NotFound } from "../lib/errors.js";
import { clockNamed } from "../lib/zone.js";
import { recordAudit } from "../services/audit.js";
import { suppliesAhead } from "../services/forecast-count.js";
import { listFunctionTypes } from "../services/function-types.js";
import { resolveUserIdForApiKey } from "../services/login.js";
import { resolveEnvironment } from "../services/ontology.js";
import { COUNT_DAYS_MOST, checkLevel, levelDraft, saveLevel, type SupplyRead } from "../services/supplies.js";
import { getUnitTree } from "../services/twin.js";

// ---------------------------------------------------------------------------
// Staff and supplies: what a unit has, and what will be missing.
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

const supplyRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/ontology/:env/supplies",
    {
      schema: {
        summary: "What will be missing at a unit: staff by shift and stocks, over the hours a model forecasts",
        description:
          "For each formula of the project that follows the forecast of `metric` and is held against what a " +
          "hospital has (`config.held`). The formula says what is needed at each hour. `has` is what the unit " +
          "has, with its `basis`: `measured` (the twin reads it), `reported` (a person gave a real figure) or " +
          "`example`; null when nobody said. Staff: `shifts` gives each eight-hour shift ahead on the clock named " +
          "by `zone`, the most its hours need in whole people, how many are planned and how many are `short`; " +
          "`worst` is the shift furthest short. Stock: `stock` starts from what was counted, takes off what was " +
          "used since (the formula run on what was measured) and what the forecast uses, and gives when it runs " +
          "out (`runsOut`, with the two ends of the forecast's range) and the last moment an order can leave " +
          "(`orderBy`). Past the forecast only a pace is given (`paceDays`). An hour with no value is never " +
          `filled in (\`gaps\`). A stock counted more than ${COUNT_DAYS_MOST} days ago has to be counted again. \`fills\` lists ` +
          "the declared actions that add to it (an action type whose effect is `supply`), each with what would " +
          "still be missing with it alone: people are added to whole shifts that start once it is ready, a " +
          "delivery from the hour it arrives. Not ranked. No figure is a " +
          "language model's. Numbers of people on a shift, never who they are.",
        tags: ["supplies"],
        params: z.object({ env: z.string().min(1) }),
        querystring: z.object({ unit: z.string().uuid(), metric: z.string().trim().min(1).max(200), zone: z.string().trim().min(1).max(64).optional() }),
        response: { 200: z.object({ supplies: z.array(z.custom<SupplyRead>((v) => typeof v === "object" && v !== null)) }), 400: errorEnvelope, 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const zone = clockNamed(req.query.zone);
      const supplies = await suppliesAhead({ db: req.db, env, unitId: req.query.unit, metric: req.query.metric, zone });
      if (!supplies) throw NotFound("UNIT_NOT_FOUND", "That unit is not in this project.");
      return { supplies };
    },
  );

  app.post(
    "/ontology/:env/supplies/levels",
    {
      schema: {
        summary: "Say what a unit has: people on each shift, or a quantity counted",
        description:
          "`function` is the formula it is held against. `level` is the number of people planned on each shift " +
          "(`night` 0 to 8, `day` 8 to 16, `evening` 16 to 24; null for one that is not known), or a `quantity`; " +
          "null says it is not known any more. `basis` says whether the figure is real (`reported`) or an " +
          "`example`: whatever is computed from it says so. `countedAt` is when a stock was counted, now when " +
          "left out. Nothing is overwritten: a new figure is a new line, and the latest stands.",
        tags: ["supplies"],
        params: z.object({ env: z.string().min(1) }),
        body: levelDraft,
        response: { 201: z.object({ id: z.string() }), 400: errorEnvelope, 404: errorEnvelope },
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const [tree, { types }] = await Promise.all([getUnitTree(req.db, env.id), listFunctionTypes(req.db, env.id)]);
      const node = tree.nodes.find((n) => n.id === req.body.unit);
      if (!node) throw NotFound("UNIT_NOT_FOUND", "That unit is not in this project.");
      clockNamed(req.body.zone);
      const { type, countedAt } = checkLevel(req.body, types, new Date());
      const id = await saveLevel(req.db, { projectId: env.id, userId, unit: { id: node.id, name: node.name }, type, draft: req.body, countedAt });
      await recordAudit(req.db, { actorUserId: userId, projectId: env.id, action: "supply_level.set", resourceType: "supply_level", resourceId: id, metadata: { unit: node.id, function: type.key, basis: req.body.basis, level: req.body.level } });
      return reply.code(201).send({ id });
    },
  );
};

export default supplyRoutes;
