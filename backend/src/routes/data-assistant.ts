import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import type { DbClient } from "../lib/db.js";
import { AppError, BadRequest, NotFound } from "../lib/errors.js";
import { streamLines } from "../lib/ndjson.js";
import { defaultModel, providers } from "../services/ai-models.js";
import { recordAudit } from "../services/audit.js";
import { runAgent, type AgentEvent } from "../services/data-agent.js";
import { changeOut, columnIn, propose } from "../services/data-assistant.js";
import { connect, disconnect, MAX_SOURCES, planSchema, testPlans, type Connected, type Part, type Plan } from "../services/data-plan.js";
import { findSources } from "../services/data-find.js";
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
const partsIn = z.array(z.object({ datasetId: z.string().uuid(), plan: planSchema })).max(MAX_SOURCES).refine((l) => new Set(l.map((p) => p.datasetId)).size === l.length, "One plan for each source.");
/** One after the other: a reading goes through every row. */
async function partsOf(db: DbClient, projectId: string, given: { datasetId: string; plan: Plan }[]): Promise<Part[]> {
  const parts: Part[] = [];
  for (const p of given) parts.push({ source: await sourceOf(db, projectId, p.datasetId), plan: p.plan });
  return parts;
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
  shared: z.number(),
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
        summary: "Ask the data agent how one or several connected sources enter the ontology",
        description:
          "Streams one JSON line per event: `status`, `step` (what the software read or tested), `plan` (a plan for each source it is about, with its test on every row), `open` (a page to show in a tab, from a closed list), " +
          "then `done`, or `failed`. The model is shown counts, how values are written, and codes shared by at least five rows; a column that " +
          "identifies a person reaches it by name alone. Nothing is written but the audit line: a plan enters only through `/data-agent/connect`.",
        tags: ["datasets"],
        params: z.object({ env: z.string().min(1) }),
        body: z.object({
          /** The source the conversation is about, then those added to it. */
          datasetIds: z.array(z.string().uuid()).min(1).max(MAX_SOURCES).refine((l) => new Set(l).size === l.length, "Each source once."),
          model: z.string().min(1).max(200),
          request: z.string().trim().min(1).max(1000).nullable(),
          before: z.array(z.string().max(1000)).max(20).default([]),
          parts: partsIn.default([]),
        }),
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const { datasetIds, ...input } = req.body;
      for (const id of datasetIds) if ((await getDataset(req.db, id)).projectId !== env.id) throw NotFound("DATASET_NOT_FOUND", "Dataset not found.");
      return streamLines<AgentEvent>(reply, async (write, gone) => {
        try {
          write({ type: "status", message: datasetIds.length > 1 ? "Reading the sources" : "Reading the source" });
          const sources: Source[] = [];
          for (const id of datasetIds) sources.push(await sourceOf(req.db, env.id, id));
          const use = await runAgent(req.db, env, sources, input, write, gone);
          await recordAudit(req.db, {
            projectId: env.id,
            actorUserId: userId,
            action: "data_agent.ask",
            resourceType: "dataset",
            resourceId: datasetIds[0]!,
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
    "/ontology/:env/data-agent/find",
    {
      schema: {
        summary: "Find which sources a sentence is about",
        description:
          "For a request typed without naming a source. Returns up to six sources of the project, the main one first, or a page to open, or neither with a sentence that says what is missing. " +
          "The model is given the names of the sources, their folders, columns and types, and no value. Writes nothing but the audit line, which does not keep the request.",
        tags: ["datasets"],
        params: z.object({ env: z.string().min(1) }),
        body: z.object({ model: z.string().min(1).max(200), request: z.string().trim().min(1).max(1000) }),
        response: {
          200: z.object({ datasetIds: z.array(z.string()), open: z.object({ page: z.string(), object: z.string().nullable() }).nullable(), say: z.string().nullable() }),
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
      const { use, ...found } = await findSources(req.db, env, req.body);
      await recordAudit(req.db, {
        projectId: env.id,
        actorUserId: userId,
        action: "data_agent.find",
        resourceType: "model",
        metadata: { asked: req.body.model, ...use, found: found.datasetIds.length, opened: found.open?.page ?? null },
      });
      return found;
    },
  );

  app.post(
    "/ontology/:env/data-agent/test",
    {
      schema: {
        summary: "Try the plans of one or several sources on every row",
        description: "Each plan is tried as if the others had entered, so a source can link to what another brings. Counts what each would write, what would not be read, and what would not link. `problems` is empty when it can be connected. Writes nothing and asks no model.",
        tags: ["datasets"],
        params: z.object({ env: z.string().min(1) }),
        body: z.object({ parts: partsIn }),
        response: { 200: z.object({ reports: z.array(reportOut) }), 400: errorEnvelope, 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      return { reports: await testPlans(req.db, env, await partsOf(req.db, env.id, req.body.parts)) };
    },
  );

  app.post(
    "/ontology/:env/data-agent/connect",
    {
      schema: {
        summary: "Connect one or several sources to the ontology by confirmed plans",
        description:
          "Tests the plans again, makes the types and the links they name when they are missing, and writes the objects through one pipeline per source that then " +
          "follows the source. Streams `status` while it writes, then `connected` or `failed`. When one of several fails, those that entered are taken back if everything they wrote was new; else the message says which entered.",
        tags: ["datasets"],
        params: z.object({ env: z.string().min(1) }),
        body: z.object({ parts: partsIn }),
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const given = req.body.parts;
      if (!given.length) throw BadRequest("NOTHING_TO_CONNECT", "There is no plan to connect.");
      for (const p of given) if ((await getDataset(req.db, p.datasetId)).projectId !== env.id) throw NotFound("DATASET_NOT_FOUND", "Dataset not found.");
      return streamLines<{ type: "status"; message: string } | ({ type: "connected" } & Connected) | { type: "failed"; message: string }>(reply, async (write) => {
        try {
          write({ type: "status", message: "Connecting" });
          const made = await connect(req.db, env, await partsOf(req.db, env.id, given), userId, (at, of) => { if (of > 1) write({ type: "status", message: `Connecting ${at} of ${of}` }); });
          await recordAudit(req.db, {
            projectId: env.id,
            actorUserId: userId,
            action: "data_agent.connect",
            resourceType: "pipeline",
            resourceId: made.pipelineId,
            metadata: { types: [...new Set(given.map((p) => p.plan.type))], sources: given.length, objects: made.objects, linked: made.linked },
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
          "Removes the pipeline and those connected in the same click, and the types with their objects when they exist only because of them. Refused, with nothing removed, when the type was " +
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
