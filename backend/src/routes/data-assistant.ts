import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import type { DbClient } from "../lib/db.js";
import { AppError, NotFound } from "../lib/errors.js";
import { streamLines } from "../lib/ndjson.js";
import { defaultModel, providers } from "../services/ai-models.js";
import { recordAudit } from "../services/audit.js";
import { runAgent, type AgentEvent } from "../services/data-agent.js";
import { changeOut, columnIn, propose } from "../services/data-assistant.js";
import { connect, disconnect, planSchema, testPlan, type Connected } from "../services/data-plan.js";
import { readSourceOnce, type Source } from "../services/data-profile.js";
import { getDataset } from "../services/datasets.js";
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

/** A source of this project, read; another project's is not found. */
async function sourceOf(db: DbClient, projectId: string, datasetId: string): Promise<Source> {
  if ((await getDataset(db, datasetId)).projectId !== projectId) throw NotFound("DATASET_NOT_FOUND", "Dataset not found.");
  return readSourceOnce(db, datasetId);
}
/** A refusal of ours in its own words; anything else says only that it failed. */
const inWords = (err: unknown) => (err instanceof AppError ? err.message : "Something went wrong on the server. Nothing more was written.");

const reportOut = z.object({
  rows: z.number(),
  kept: z.number(),
  newest: z.string().nullable(),
  objects: z.number(),
  isNew: z.boolean(),
  updates: z.number(),
  duplicates: z.number(),
  duplicateExample: z.array(z.record(z.unknown())),
  fields: z.array(z.object({ property: z.string(), filled: z.number(), blank: z.number(), unreadable: z.number(), unreadableAs: z.array(z.string()), isNew: z.boolean() })),
  links: z.array(z.object({ link: z.string(), type: z.string(), values: z.number(), matched: z.number(), missing: z.array(z.string()) })),
  sample: z.array(z.record(z.unknown())),
  problems: z.array(z.string()),
});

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

  app.post(
    "/ontology/:env/data-agent/ask",
    {
      schema: {
        summary: "Ask the data agent how a connected source enters the ontology",
        description:
          "Streams one JSON line per event: `status`, `step` (what the software read or tested), `plan` (a proposal with its test on every row), `open` (a page to show in a tab, from a closed list), " +
          "then `done`, or `failed`. The model is shown counts, how values are written, and codes shared by at least five rows; a column that " +
          "identifies a person reaches it by name alone. Nothing is written but the audit line: a plan enters only through `/data-agent/connect`.",
        tags: ["datasets"],
        params: z.object({ env: z.string().min(1) }),
        body: z.object({
          datasetId: z.string().uuid(),
          model: z.string().min(1).max(200),
          request: z.string().trim().min(1).max(1000).nullable(),
          before: z.array(z.string().max(1000)).max(20).default([]),
          plan: planSchema.nullable().default(null),
        }),
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const { datasetId, ...input } = req.body;
      if ((await getDataset(req.db, datasetId)).projectId !== env.id) throw NotFound("DATASET_NOT_FOUND", "Dataset not found.");
      return streamLines<AgentEvent>(reply, async (write, gone) => {
        try {
          write({ type: "status", message: "Reading the source" });
          const use = await runAgent(req.db, env, await sourceOf(req.db, env.id, datasetId), input, write, gone);
          await recordAudit(req.db, {
            projectId: env.id,
            actorUserId: userId,
            action: "data_agent.ask",
            resourceType: "dataset",
            resourceId: datasetId,
            metadata: { asked: input.model, ...use },
          });
        } catch (err) {
          if (!(err instanceof AppError)) req.log.error({ err }, "data agent failed");
          write({ type: "failed", message: inWords(err) });
        }
      });
    },
  );

  app.post(
    "/ontology/:env/data-agent/test",
    {
      schema: {
        summary: "Try a plan on every row of its source",
        description: "Counts what the plan would write, what would not be read, and what would not link. `problems` is empty when it can be connected. Writes nothing and asks no model.",
        tags: ["datasets"],
        params: z.object({ env: z.string().min(1) }),
        body: z.object({ datasetId: z.string().uuid(), plan: planSchema }),
        response: { 200: reportOut, 400: errorEnvelope, 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      return testPlan(req.db, env, await sourceOf(req.db, env.id, req.body.datasetId), req.body.plan);
    },
  );

  app.post(
    "/ontology/:env/data-agent/connect",
    {
      schema: {
        summary: "Connect a source to the ontology by a confirmed plan",
        description:
          "Tests the plan again, makes the type and the links it names when they are missing, and writes the objects through a pipeline that then " +
          "follows the source. Streams `status` while it writes, then `connected` or `failed`. A failure before the first run ends leaves no new type behind.",
        tags: ["datasets"],
        params: z.object({ env: z.string().min(1) }),
        body: z.object({ datasetId: z.string().uuid(), plan: planSchema }),
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const { datasetId, plan } = req.body;
      if ((await getDataset(req.db, datasetId)).projectId !== env.id) throw NotFound("DATASET_NOT_FOUND", "Dataset not found.");
      return streamLines<{ type: "status"; message: string } | ({ type: "connected" } & Connected) | { type: "failed"; message: string }>(reply, async (write) => {
        try {
          write({ type: "status", message: "Connecting" });
          const made = await connect(req.db, env, await sourceOf(req.db, env.id, datasetId), plan, userId);
          await recordAudit(req.db, {
            projectId: env.id,
            actorUserId: userId,
            action: "data_agent.connect",
            resourceType: "pipeline",
            resourceId: made.pipelineId,
            metadata: { type: plan.type, objects: made.objects, linked: made.linked },
          });
          write({ type: "connected", ...made });
        } catch (err) {
          if (!(err instanceof AppError)) req.log.error({ err }, "data agent connect failed");
          write({ type: "failed", message: inWords(err) });
        }
      });
    },
  );

  app.post(
    "/ontology/:env/data-agent/disconnect",
    {
      schema: {
        summary: "Take a connection back",
        description:
          "Removes the pipeline, and the type with its objects when they exist only because of it. Refused, with nothing removed, when the type was " +
          "there before or something else writes it. The source keeps its rows.",
        tags: ["datasets"],
        params: z.object({ env: z.string().min(1) }),
        body: z.object({ pipelineId: z.string().uuid() }),
        response: { 200: z.object({ type: z.string(), objects: z.number() }), 404: errorEnvelope, 409: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const gone = await disconnect(req.db, env, req.body.pipelineId);
      await recordAudit(req.db, {
        projectId: env.id,
        actorUserId: userId,
        action: "data_agent.disconnect",
        resourceType: "pipeline",
        resourceId: req.body.pipelineId,
        metadata: { ...gone },
      });
      return gone;
    },
  );
};

export default dataAssistantRoutes;
