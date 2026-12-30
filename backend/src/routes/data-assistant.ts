import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import type { DbClient } from "../lib/db.js";
import { AppError, NotFound } from "../lib/errors.js";
import { defaultModel, providers } from "../services/ai-models.js";
import { recordAudit } from "../services/audit.js";
import { changeOut, columnIn, propose } from "../services/data-assistant.js";
import { resolveUserIdForApiKey } from "../services/login.js";
import { resolveEnvironment } from "../services/ontology.js";

// ---------------------------------------------------------------------------
// The assistant of the Data page: which models can be chosen, and one question
// about a file's columns. Nothing is written here but the audit line.
// ---------------------------------------------------------------------------

const errorEnvelope = z.object({
  error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }),
});

async function requireUserId(req: { apiKey?: { id: string } | null; db: DbClient }): Promise<string> {
  if (!req.apiKey) throw new AppError("INVALID_API_KEY", "API key required.", 401);
  const userId = await resolveUserIdForApiKey(req.db, req.apiKey.id);
  if (!userId) throw NotFound("USER_NOT_FOUND", "User not found for API key.");
  return userId;
}

const dataAssistantRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/ontology/:env/data-assistant",
    {
      schema: {
        summary: "The models a person may choose from, by provider",
        description:
          "A provider is `ready` when an administrator gave the server its key and the names of the models allowed; `why` " +
          "names what is missing otherwise. No key is ever returned. `model` is the one used when nobody chose, null when no provider is ready.",
        tags: ["datasets"],
        params: z.object({ env: z.string().min(1) }),
        response: {
          200: z.object({
            model: z.string().nullable(),
            providers: z.array(
              z.object({
                id: z.string(),
                label: z.string(),
                ready: z.boolean(),
                why: z.string().nullable(),
                models: z.array(z.object({ id: z.string(), label: z.string() })),
              }),
            ),
          }),
          404: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      await resolveEnvironment(req.db, userId, req.params.env);
      return { model: defaultModel(), providers: providers() };
    },
  );

  app.post(
    "/ontology/:env/data-assistant/propose",
    {
      schema: {
        summary: "Ask a model how a file's columns should enter",
        description:
          "Takes a description of the columns, never the rows: name, kind, counts, the shape of a few values, and codes. A code " +
          "shared by fewer than five rows is not passed on, and a locked column is passed on by its name alone. `request` is what " +
          "the person asked for; null asks for a first reading. Returns proposed changes: nothing is applied or stored. The audit " +
          "log keeps who asked, which model, and how many columns and tokens, without the request or a column's name.",
        tags: ["datasets"],
        params: z.object({ env: z.string().min(1) }),
        body: z.object({
          model: z.string().min(1).max(200),
          columns: z.array(columnIn).min(1).max(150),
          request: z.string().trim().min(1).max(500).nullable(),
        }),
        response: {
          200: z.object({ changes: z.array(changeOut), cannot: z.string().nullable(), model: z.string() }),
          400: errorEnvelope,
          404: errorEnvelope,
          429: errorEnvelope,
          502: errorEnvelope,
          503: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const res = await propose(req.body);
      await recordAudit(req.db, {
        projectId: env.id,
        actorUserId: userId,
        action: "data_assistant.propose",
        resourceType: "model",
        metadata: {
          asked: req.body.model,
          model: res.model,
          columns: req.body.columns.length,
          changes: res.changes.length,
          inputTokens: res.inputTokens,
          outputTokens: res.outputTokens,
        },
      });
      return { changes: res.changes, cannot: res.cannot, model: res.model };
    },
  );
};

export default dataAssistantRoutes;
