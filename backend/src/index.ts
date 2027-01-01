import "dotenv/config";

import cors, { type FastifyCorsOptions } from "@fastify/cors";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import Fastify, { type FastifyRequest } from "fastify";
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";

import authEnforce from "./plugins/auth-enforce.js";
import authIdentify from "./plugins/auth-identify.js";
import errorHandler from "./plugins/error-handler.js";
import pgPlugin from "./plugins/pg.js";
import rateLimitPlugin from "./plugins/rate-limit.js";
import requestLog from "./plugins/request-log.js";
import usagePlugin from "./plugins/usage.js";
import { pool } from "./db/pool.js";
import { startClaudeKey } from "./services/claude-key.js";
import { startChannelJobWorker } from "./services/channel-jobs.js";
import { startSyncScheduler } from "./services/connectivity.js";
import { runAlertBridge, startAlertBridge } from "./services/alert-bridge.js";
import { startRetests } from "./services/response-retest.js";
import { simServiceEngine } from "./services/scenario-run.js";
import { startPipelineScheduler } from "./services/pipeline.js";
import { startForecastLoopScheduler } from "./services/forecast-loops.js";
import { startTwinAlertScheduler } from "./services/twin-alert-scheduler.js";
import { startTwinHistory } from "./services/twin-history.js";
import { startForecastTrials } from "./services/forecast-trial.js";
import authRoutes from "./routes/auth.js";
import batchRoutes from "./routes/batch.js";
import channelsRoutes, { reviewRoutes } from "./routes/channels.js";
import conceptsRoutes from "./routes/concepts.js";
import adminRoutes from "./routes/admin.js";
import claudeKeyRoutes from "./routes/claude-key.js";
import desktopAppRoutes from "./routes/desktop-app.js";
import datasetRoutes from "./routes/datasets.js";
import connectivityRoutes from "./routes/connectivity.js";
import lineageRoutes from "./routes/lineage.js";
import pipelineRoutes from "./routes/pipelines.js";
import scenarioOverrideRoutes from "./routes/scenario-overrides.js";
import geoRoutes from "./routes/geo.js";
import signalRoutes from "./routes/signals.js";
import homeRoutes from "./routes/home.js";
import disambiguateRoutes from "./routes/disambiguate.js";
import extractRoutes from "./routes/extract.js";
import dataQualityRoutes from "./routes/data-quality.js";
import healthRoutes from "./routes/health.js";
import hierarchyRoutes from "./routes/hierarchy.js";
import ingestRoutes from "./routes/ingest.js";
import labModelRoutes from "./routes/lab-models.js";
import forecastLoopRoutes from "./routes/forecast-loops.js";
import actionTypeRoutes from "./routes/action-types.js";
import functionTypeRoutes from "./routes/function-types.js";
import seriesRoutes from "./routes/series.js";
import analysisViewRoutes from "./routes/analysis-views.js";
import forecastModelRoutes from "./routes/forecast-models.js";
import analystRoutes from "./routes/analyst.js";
import dataAssistantRoutes from "./routes/data-assistant.js";
import situationRoutes from "./routes/situation.js";
import preparedRoutes from "./routes/prepared-responses.js";
import decisionRoutes from "./routes/decisions.js";
import pastActionRoutes from "./routes/past-actions.js";
import supplyRoutes from "./routes/supplies.js";
import eventTypeRoutes from "./routes/event-types.js";
import healthEventRoutes from "./routes/health-events.js";
import liveRoutes from "./routes/live.js";
import normalizeRoutes from "./routes/normalize.js";
import onboardRoutes from "./routes/onboard.js";
import ontologyRoutes from "./routes/ontology.js";
import sourceRoutes from "./routes/source.js";
import twinRoutes from "./routes/twin.js";
import twinSimRoutes from "./routes/twin-sim.js";
import twinLayerRoutes from "./routes/twin-layers.js";
import synonymsRoutes from "./routes/synonyms.js";
import translateRoutes from "./routes/translate.js";

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "0.0.0.0";
const isDev = process.env.NODE_ENV !== "production";

const corsOrigins = (process.env.CORS_ORIGINS ?? "http://localhost:3000,https://obscyro.vercel.app")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const app = Fastify({
  // Trust the Railway/Vercel edge proxy so req.ip reflects the real client,
  // which the webhook IP allowlist relies on.
  trustProxy: true,
  logger: {
    level: isDev ? "debug" : "info",
    transport: isDev
      ? {
          target: "pino-pretty",
          options: { translateTime: "HH:MM:ss Z", colorize: true },
        }
      : undefined,
  },
}).withTypeProvider<ZodTypeProvider>();

app.setValidatorCompiler(validatorCompiler);
app.setSerializerCompiler(serializerCompiler);

// Capture any non-JSON inbound body (e.g. webhook pushes of text/xml/binary) as
// a raw buffer so the webhook receiver can preserve it faithfully instead of
// dropping it. JSON keeps Fastify's default parser.
app.addContentTypeParser("*", { parseAs: "buffer" }, (_req, payload, done) => {
  done(null, payload);
});

// Path-aware CORS. The dashboard API keeps the strict origin allowlist (with
// credentials), while public webhook routes reflect any origin so browser-based
// senders can reach them and preflight succeeds. Per-webhook origin policy is
// still enforced inside the webhook handler (returns 403 on disallowed origin).
await app.register(cors, () => (req: FastifyRequest, callback: (err: Error | null, options: FastifyCorsOptions) => void) => {
  if (req.url.startsWith("/v1/webhooks/")) {
    callback(null, {
      origin: true,
      credentials: false,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"],
    });
    return;
  }
  callback(null, { origin: corsOrigins, credentials: true });
});

await app.register(swagger, {
  openapi: {
    openapi: "3.1.0",
    info: {
      title: "Obscyro API",
      description: "Healthcare semantic interoperability API",
      version: "0.1.0",
    },
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "obs_live_...",
          description:
            "Obscyro API key. Mint one with `npm run create-key`. Send as `Authorization: Bearer obs_live_...`.",
        },
      },
    },
    security: [{ bearerAuth: [] }],
    tags: [
      { name: "health", description: "Liveness and readiness probes" },
      { name: "concepts", description: "Concept lookup, synonyms, hierarchy" },
      { name: "hierarchy", description: "Parents, children, ancestors, descendants" },
      { name: "normalize", description: "Text → SNOMED matching" },
      { name: "translate", description: "Cross-terminology mappings" },
      { name: "extract", description: "Clinical concept and context extraction" },
      { name: "auth", description: "Platform login and API key management" },
      { name: "ingest", description: "REST and webhook data intake" },
      { name: "source", description: "Configurable HTTP request (server-side egress)" },
      { name: "ontology", description: "Object types and instances" },
      { name: "onboard", description: "Accounts, created by whoever may, and account context" },
      { name: "twin", description: "Live digital twin OrgUnit tree, rollups, and alerts" },
      { name: "twin-simulation", description: "Twin-clone scenario simulation (isolated copies)" },
      { name: "live-analysis", description: "Live metrics and instance scoring" },
      { name: "data-quality", description: "Layered data-quality flags and scans" },
    ],
  },
  transform: jsonSchemaTransform,
});

await app.register(swaggerUi, { routePrefix: "/documentation" });

await app.register(pgPlugin);
await app.register(errorHandler);
await app.register(requestLog);

await app.register(authIdentify);
await app.register(rateLimitPlugin);
await app.register(authEnforce);
await app.register(usagePlugin);

await app.register(healthRoutes);
await app.register(authRoutes, { prefix: "/v1" });
await app.register(onboardRoutes, { prefix: "/v1" });
await app.register(ingestRoutes, { prefix: "/v1" });
await app.register(sourceRoutes, { prefix: "/v1" });
await app.register(ontologyRoutes, { prefix: "/v1" });
await app.register(channelsRoutes, { prefix: "/v1" });
await app.register(reviewRoutes, { prefix: "/v1" });
await app.register(adminRoutes, { prefix: "/v1" });
await app.register(claudeKeyRoutes, { prefix: "/v1" });
await app.register(desktopAppRoutes, { prefix: "/v1" });
await app.register(labModelRoutes, { prefix: "/v1" });
await app.register(forecastLoopRoutes, { prefix: "/v1" });
await app.register(analystRoutes, { prefix: "/v1" });
await app.register(dataAssistantRoutes, { prefix: "/v1" });
await app.register(actionTypeRoutes, { prefix: "/v1" });
await app.register(functionTypeRoutes, { prefix: "/v1" });
await app.register(seriesRoutes, { prefix: "/v1" });
await app.register(analysisViewRoutes, { prefix: "/v1" });
await app.register(forecastModelRoutes, { prefix: "/v1" });
await app.register(situationRoutes, { prefix: "/v1" });
await app.register(preparedRoutes, { prefix: "/v1" });
await app.register(decisionRoutes, { prefix: "/v1" });
await app.register(pastActionRoutes, { prefix: "/v1" });
await app.register(supplyRoutes, { prefix: "/v1" });
await app.register(eventTypeRoutes, { prefix: "/v1" });
await app.register(healthEventRoutes, { prefix: "/v1" });
await app.register(datasetRoutes, { prefix: "/v1" });
await app.register(homeRoutes, { prefix: "/v1" });
await app.register(connectivityRoutes, { prefix: "/v1" });
await app.register(lineageRoutes, { prefix: "/v1" });
await app.register(pipelineRoutes, { prefix: "/v1" });
await app.register(scenarioOverrideRoutes, { prefix: "/v1" });
await app.register(geoRoutes, { prefix: "/v1" });
await app.register(signalRoutes, { prefix: "/v1" });
await app.register(conceptsRoutes, { prefix: "/v1" });
await app.register(synonymsRoutes, { prefix: "/v1" });
await app.register(hierarchyRoutes, { prefix: "/v1" });
await app.register(normalizeRoutes, { prefix: "/v1" });
await app.register(batchRoutes, { prefix: "/v1" });
await app.register(translateRoutes, { prefix: "/v1" });
await app.register(disambiguateRoutes, { prefix: "/v1" });
await app.register(extractRoutes, { prefix: "/v1" });
await app.register(twinRoutes, { prefix: "/v1" });
await app.register(twinSimRoutes, { prefix: "/v1" });
await app.register(twinLayerRoutes, { prefix: "/v1" });
await app.register(liveRoutes, { prefix: "/v1" });
await app.register(dataQualityRoutes, { prefix: "/v1" });

await startClaudeKey(pool, app.log);

try {
  await app.listen({ port, host });
startSyncScheduler(pool, app.log);
startPipelineScheduler(pool, app.log);
startForecastLoopScheduler(pool, app.log);
// An evaluation that opens or closes an alert runs the bridge at once, so the
// signal does not wait for the bridge's own clock; that clock stays as the net.
startTwinAlertScheduler(pool, app.log, () => runAlertBridge(pool as unknown as Parameters<typeof runAlertBridge>[0]));
startAlertBridge(pool, app.log);
// The twin writes down what it measures, every few minutes: without it, it can only say "now".
startTwinHistory(pool, app.log);
startForecastTrials(pool, app.log);
// A signal that opens has the responses prepared for its kind tested again, one run at a time per project.
void startRetests(pool, simServiceEngine, app.log);
  startChannelJobWorker(pool, app.log);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
