import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import type { DbClient } from "../lib/db.js";
import { AppError, NotFound } from "../lib/errors.js";
import { VIEWS_LISTED, keepAnalysisView, listAnalysisViews, removeAnalysisView, viewDraft, viewQuestion } from "../services/analysis-views.js";
import { recordAudit } from "../services/audit.js";
import { resolveUserIdForApiKey } from "../services/login.js";
import { resolveEnvironment } from "../services/ontology.js";

// ---------------------------------------------------------------------------
// Kept views of the Analysis page: questions asked again when opened.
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

const viewOut = z.object({
  id: z.string(),
  name: z.string(),
  series: z.string(),
  question: viewQuestion,
  keptBy: z.string().nullable(),
  keptAt: z.string(),
});

const analysisViewRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/ontology/:env/analysis-views",
    {
      schema: {
        summary: "The views kept from the Analysis page",
        description:
          `The views of the project, most recent first (${VIEWS_LISTED} at most). A view is a question and holds no value: the kept ` +
          "series it is asked of (`series`: a declared key, or `twin:<measure>`), and `question`: the `step` (hour or " +
          "day), what each step holds (`agg`), the `period` (the last `days` days, which move with the clock, or a " +
          "fixed `from` and `to`), the `sites` drawn with the colour each one keeps (`slot`), the site held against " +
          "its own past (`focus`), what it is held against (`shift`) and how the sites are ranked (`rank`). Read the " +
          "values with `POST /series/read`. Reads only.",
        tags: ["series"],
        params: z.object({ env: z.string().min(1) }),
        response: { 200: z.object({ views: z.array(viewOut) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      return { views: await listAnalysisViews(req.db, env.id) };
    },
  );

  app.post(
    "/ontology/:env/analysis-views",
    {
      schema: {
        summary: "Keep a view of the Analysis page",
        description:
          "Keeps the question under a `name`, for everyone in the project. No value is kept: whoever opens the view " +
          "has the question asked again. A name already taken in the project, whatever its capitals, is refused " +
          "(`VIEW_NAME_TAKEN`) and the view under it is left as it was. Kept in the audit log.",
        tags: ["series"],
        params: z.object({ env: z.string().min(1) }),
        body: viewDraft,
        response: { 200: viewOut, 400: errorEnvelope, 404: errorEnvelope, 409: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const view = await keepAnalysisView(req.db, env.id, userId, req.body);
      await recordAudit(req.db, {
        actorUserId: userId,
        projectId: env.id,
        action: "analysis_view.keep",
        resourceType: "analysis_view",
        resourceId: view.id,
        metadata: { name: view.name, series: view.series },
      });
      return view;
    },
  );

  app.delete(
    "/ontology/:env/analysis-views/:id",
    {
      schema: {
        summary: "Delete a kept view",
        description: "Removes the view for everyone in the project. The series it was asked of is untouched. Kept in the audit log.",
        tags: ["series"],
        params: z.object({ env: z.string().min(1), id: z.string().uuid() }),
        response: { 200: z.object({ deleted: z.literal(true) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const name = await removeAnalysisView(req.db, env.id, req.params.id);
      if (name === null) throw NotFound("VIEW_NOT_FOUND", "This view is no longer there.");
      await recordAudit(req.db, {
        actorUserId: userId,
        projectId: env.id,
        action: "analysis_view.remove",
        resourceType: "analysis_view",
        resourceId: req.params.id,
        metadata: { name },
      });
      return { deleted: true as const };
    },
  );
};

export default analysisViewRoutes;
