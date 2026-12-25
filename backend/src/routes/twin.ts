import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { config } from "../lib/config.js";
import type { DbClient } from "../lib/db.js";
import { AppError, BadRequest, NotFound } from "../lib/errors.js";
import { startSseStream } from "../lib/sse.js";
import { NO_AHEAD_OUTCOME, aheadOutcomes, dismissAhead, type AheadOutcome } from "../services/alert-ahead.js";
import { readAlertFeed } from "../services/alert-feed.js";
import { ruleOutcomes } from "../services/signals.js";
import { EVERY_UNIT_HOURS_MAX, readEveryUnit, readUnitHistory, readUnitTrends } from "../services/twin-history.js";
import { recordAudit } from "../services/audit.js";
import { listFunctionTypes } from "../services/function-types.js";
import { checkFormulaRule, typesFor, watchables } from "../services/formula-rules.js";
import {
  assertEventMatchesWorld,
  createSimEvent,
  deleteSimEvent,
  getSimEvent,
  listSimEvents,
  updateSimEvent,
} from "../services/sim-events.js";
import {
  createSimPolicy,
  deleteSimPolicy,
  getSimPolicy,
  listSimPolicies,
  updateSimPolicy,
} from "../services/sim-policies.js";
import {
  createSimProfile,
  deleteSimProfile,
  listSimProfiles,
  updateSimProfile,
} from "../services/sim-profiles.js";
import { getDataset, previewRows } from "../services/datasets.js";
import {
  alignSeries,
  asDaily,
  compareSeries,
} from "../services/observed-series.js";
import { eventFromRows } from "../services/sim-event-from-rows.js";
import { spreadPayload } from "../services/spread-payload.js";
import { buildTwinExport } from "../services/twin-export.js";
import { priceListOf } from "../services/price-catalogue.js";
import { proxyToSimService } from "../services/ml-simulation.js";
import {
  deactivateTwinMetric,
  metricsForRollup,
  upsertTwinMetric,
} from "../services/twin-metrics.js";
import { resolveUserIdForApiKey } from "../services/login.js";
import { resolveEnvironment } from "../services/ontology.js";
import {
  ackAlert,
  createAlertRule,
  deleteAlertRule,
  getTwinNetwork,
  getTwinTreeSnapshot,
  listAlertRules,
  listOpenAlerts,
  rollupUnit,
  RULE_ACTIONS_MOST,
  describeTypes,
  seedTwinDemo,
  unitExchanges,
  updateAlertRule,
  type TwinAlertRuleRow,
  getUnitTree,
} from "../services/twin.js";
import { unitsOfKind } from "../services/twin-alert-scheduler.js";
import { CONFIDENCE, READINGS, USUAL_DAYS, USUAL_SIDES, habitFor, trialOf } from "../services/usual.js";

const errorEnvelope = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});

const usualBody = z.object({
  confidence: z.number().min(CONFIDENCE.min).max(CONFIDENCE.max),
  side: z.enum(USUAL_SIDES),
  readings: z.number().int().min(READINGS.min).max(READINGS.max),
});

const alertRuleBody = z.object({
  unitKind: z.string().nullable().optional(),
  metric: z.string().min(1),
  op: z.enum(["<", ">", ">=", "<=", "=="]),
  threshold: z.number(),
  severity: z.enum(["info", "warn", "critical"]),
  messageTemplate: z.string().min(1),
  recommendationTemplate: z.string().optional(),
  // What the rule looks at: the measure, a shown forecast, or both.
  asMeasured: z.boolean().optional(),
  aheadHours: z.number().int().min(1).max(336).nullable().optional(),
  // The action types to list when the rule raises an alert; null, every one that applies.
  actionKeys: z
    .array(z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/))
    .min(1)
    .max(RULE_ACTIONS_MOST)
    .nullable()
    .optional(),
  // Compare each unit with its own habit; null, with the threshold.
  usual: usualBody.nullable().optional(),
});

const LOOKS_AT =
  "A rule says what it looks at. `asMeasured` (true unless said otherwise): it opens an alert when the measure passes " +
  "the threshold. `aheadHours` (null unless said otherwise): it also looks at what a shown forecast model says of the " +
  "measure, and raises an alert ahead when the forecast's likely value passes the threshold at least that many hours " +
  "from now (1 to 336). An alert raised ahead is kept apart from the measured ones: see the alert feed. A rule looks " +
  "at one of the two at least; one that would look at neither is refused (400). A rule may also name the action " +
  "types to list when it raises an alert (`actionKeys`: keys of action types, in the order to list them, at most " +
  RULE_ACTIONS_MOST +
  "). Null, or left out when the rule is created: every action type that applies at the site is listed. A list " +
  "naming none is refused (400). The rule lists and applies nothing: `GET /forecasts/options` counts only the " +
  "types named when it is asked for them (`only`), and a person decides. " +
  "`usual` (null unless said otherwise) makes the rule compare each unit with its own habit in place of the threshold: " +
  "the mean and the spread of the same unit at the same hour over the 28 days before. `confidence` (90 to 99.9, never " +
  "100: no alert could then open) sets the two limits, read from the distances really observed and not from a normal " +
  "table; `side` says which one opens an alert (`high`, `low`, `both`); `readings` how many readings in a row past it " +
  "open the alert, and how many back near the mean close it. `op` and `threshold` stay: they colour the map, and the " +
  "side they point at counts only past them. An alert on the other side is `calm`: severity `info`, no signal. Such a " +
  "rule names a measure, and does not look ahead (400).";

const twinRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/ontology/:env/twin/tree",
    {
      schema: {
        summary: "OrgUnit tree with rollup metrics and alert severity",
        description:
          "With a scenario, the tree is what the network would be under that " +
          "scenario's edits — the same shape reality has, so the two can be " +
          "read side by side.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        querystring: z.object({
          scenarioId: z.string().uuid().optional(),
          atOffsetHours: z.coerce.number().int().min(0).optional(),
        }),
        response: { 200: z.record(z.unknown()), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const lens = req.query.scenarioId
        ? { scenarioId: req.query.scenarioId, atOffsetHours: req.query.atOffsetHours ?? 0 }
        : undefined;
      return getTwinTreeSnapshot(req.db, env.id, lens);
    },
  );

  app.get(
    "/ontology/:env/twin/network",
    {
      schema: {
        summary: "Network-level twin: places, what is in them, and the flows between",
        description:
          "Sites are instances of types the institution tagged physical — the tree's " +
          "roots only when nothing is tagged. Each carries the metrics of the units " +
          "placed in it, and `contributingUnits` says which ones, so a number can be " +
          "traced. Flows are link instances between two sites; a flow's lane is its " +
          "link type, with no classification step.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        response: { 200: z.record(z.unknown()), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      return getTwinNetwork(req.db, env.id);
    },
  );

  app.get(
    "/ontology/:env/twin/sim-export",
    {
      schema: {
        summary: "The twin as the simulation engine reads it",
        description:
          "Units become facilities, whatever is attached to them becomes capacity or " +
          "census according to the type's declared simulation role, and non-structural " +
          "relationships become routes. Nothing is matched on a name. `gaps` lists " +
          "what the ontology could not answer — routes with no throughput, " +
          "populations with no size, types with no role — so a result is never " +
          "read as if the model knew more than it does. With a scenario, this is " +
          "the network that scenario would produce, so an event can be tested " +
          "against a plan rather than only against today.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        querystring: z.object({
          scenarioId: z.string().uuid().optional(),
          atOffsetHours: z.coerce.number().int().min(0).optional(),
        }),
        response: { 200: z.record(z.unknown()), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const lens = req.query.scenarioId
        ? { scenarioId: req.query.scenarioId, atOffsetHours: req.query.atOffsetHours ?? 0 }
        : undefined;
      return { ...(await buildTwinExport(req.db, env.id, req.params.env, lens)) };
    },
  );

  const amountOut = z.object({ cents: z.number().int(), low: z.number().int(), high: z.number().int() });
  app.get(
    "/ontology/:env/twin/prices",
    {
      schema: {
        summary: "The price list the twin declares",
        description:
          "Every price row of the twin: the activity it prices, its mode and the days that " +
          "mode takes, what one unit costs to open and to keep open for a day, or the formula " +
          "that gives the cost, the sites it is for (none: the whole network), and its source. " +
          "A price is an object of the twin whose type binds the price mechanics; nothing is " +
          "recognised by its name and no amount is written in the API. Amounts are whole " +
          "cents, with their low and high ends, equal when the row declares no range. A row " +
          "with no source is a demo price (`demo`). `problems` lists the rows that could not " +
          "be read as a price, each with the reason: they are not used, and not silently " +
          "dropped. `types` is empty when the twin declares no price list. `formulas` says " +
          "what a cost formula can be written with: the functions it may call and the " +
          "quantities of the operation it may name. Read on the twin " +
          "as it stands: a scenario that changes a price is read by the analyst's `list_prices`.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        response: {
          200: z.object({
            types: z.array(z.string()),
            rows: z.array(
              z.object({
                id: z.string(),
                type: z.string(),
                activity: z.string(),
                mode: z.string(),
                leadDays: z.number().int(),
                perUnitOpened: amountOut.nullable(),
                perUnitDay: amountOut.nullable(),
                formula: z.string().nullable(),
                canName: z.array(z.object({ name: z.string(), value: z.number().nullable(), of: z.enum(["row", "operation"]) })),
                sites: z.array(z.object({ id: z.string(), name: z.string() })),
                source: z.string().nullable(),
                demo: z.boolean(),
              }),
            ),
            problems: z.array(z.string()),
            formulas: z.object({ functions: z.array(z.string()), operation: z.array(z.string()) }),
          }),
          404: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      return priceListOf(await buildTwinExport(req.db, env.id, req.params.env));
    },
  );

  /**
   * `effects` is passed through unvalidated on purpose.
   *
   * The shape belongs to the engine, which already checks it with pydantic and
   * refuses effects aimed at facilities, populations or routes the twin does
   * not contain. Restating that here in zod would create a second definition to
   * keep in agreement, and the copy is always the one that falls behind — a
   * fourth effect kind would then be rejected by the API that knows least
   * about it.
   */
  const simEventBody = z.object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(1000).default(""),
    horizon: z.number().int().min(1).max(1000).default(60),
    effects: z.array(z.record(z.unknown())).default([]),
    twinScenarioId: z.string().uuid().nullable().default(null),
  });

  const simEventOut = z.object({
    id: z.string().uuid(),
    name: z.string(),
    description: z.string(),
    horizon: z.number(),
    effects: z.array(z.record(z.unknown())),
    twinScenarioId: z.string().uuid().nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
  });

  app.get(
    "/ontology/:env/sim-catalogue",
    {
      schema: {
        summary: "What can be run, and what can be perturbed",
        description:
          "Proxied straight from the engine. `targets` is the list of addressable " +
          "quantities — capacity, route throughput, length of stay, mortality, what " +
          "a patient consumes, arrivals — each with the operations it accepts and " +
          "the dimensions it can be narrowed by. The composer builds its form from " +
          "this, so adding something perturbable in the engine makes it appear in " +
          "the UI with no front-end change.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        response: { 200: z.record(z.unknown()), 404: errorEnvelope, 503: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      await resolveEnvironment(req.db, userId, req.params.env);
      const base = config.simServiceUrl;
      if (!base) {
        throw new AppError(
          "SIM_UNAVAILABLE",
          "Simulation service is not configured. Set `SIM_SERVICE_URL`.",
          503,
        );
      }
      const res = await fetch(`${base.replace(/\/$/, "")}/events/catalogue`, {
        signal: AbortSignal.timeout(config.simServiceTimeoutMs),
      }).catch(() => null);
      if (!res || !res.ok) {
        throw new AppError("SIM_UNAVAILABLE", "Simulation service is unreachable.", 503);
      }
      return (await res.json()) as Record<string, unknown>;
    },
  );

  app.get(
    "/ontology/:env/sim-events",
    {
      schema: {
        summary: "Events composed for this organisation",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        response: {
          200: z.object({ events: z.array(simEventOut) }),
          404: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      return { events: await listSimEvents(req.db, env.id) };
    },
  );

  app.post(
    "/ontology/:env/sim-events",
    {
      schema: {
        summary: "Compose an event",
        description:
          "An event is a list of effects: demand changes somewhere, a resource " +
          "changes somewhere, a connection changes somewhere. Nothing tests whether " +
          "a change is bad — a capacity multiplier above 1 is a wing opening, and a " +
          "negative demand volume is a vaccination programme.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        body: simEventBody,
        response: { 201: simEventOut, 400: errorEnvelope, 409: errorEnvelope },
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const created = await createSimEvent(req.db, env.id, userId, req.body);
      await recordAudit(req.db, {
        actorUserId: userId,
        projectId: env.id,
        action: "sim.event.create",
        resourceType: "sim_event",
        resourceId: created.id,
        metadata: { name: created.name, effects: created.effects.length },
      });
      return reply.code(201).send(created);
    },
  );

  app.put(
    "/ontology/:env/sim-events/:id",
    {
      schema: {
        summary: "Replace a composed event",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1), id: z.string().uuid() }),
        body: simEventBody,
        response: { 200: simEventOut, 400: errorEnvelope, 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const updated = await updateSimEvent(req.db, env.id, req.params.id, req.body);
      await recordAudit(req.db, {
        actorUserId: userId,
        projectId: env.id,
        action: "sim.event.update",
        resourceType: "sim_event",
        resourceId: updated.id,
        metadata: { name: updated.name, effects: updated.effects.length },
      });
      return updated;
    },
  );

  app.delete(
    "/ontology/:env/sim-events/:id",
    {
      schema: {
        summary: "Delete a composed event",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1), id: z.string().uuid() }),
        response: { 200: z.object({ ok: z.literal(true) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      await deleteSimEvent(req.db, env.id, req.params.id);
      await recordAudit(req.db, {
        actorUserId: userId,
        projectId: env.id,
        action: "sim.event.delete",
        resourceType: "sim_event",
        resourceId: req.params.id,
        metadata: {},
      });
      return { ok: true as const };
    },
  );

  app.post(
    "/ontology/:env/twin/simulate",
    {
      schema: {
        summary: "Run responses against an event on the live twin",
        description:
          "The system comes from the ontology; the event is either a shipped template " +
          "from the engine's catalogue. Returns one row per policy, worst last, so " +
          "'doing nothing' can be read against the alternatives.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        body: z.object({
          /** A shipped template. Mutually exclusive with `eventId`. */
          template: z.string().min(1).optional(),
          /** An event composed here. Mutually exclusive with `scenario`. */
          eventId: z.string().uuid().optional(),
          /** Shipped responses, by name. */
          policies: z.array(z.string().min(1)).default([]),
          /**
           * Responses written here, sent whole.
           *
           * Passed through rather than validated field by field: the engine's
           * own model already checks the shape, and mirroring a typed condition
           * tree in zod would give two definitions of a response that drift
           * apart. What this route owes the caller is a clear failure, which the
           * engine's 422 already is.
           */
          customPolicies: z.array(z.record(z.unknown())).default([]),
          /** Responses stored here, by id. Resolved before the export. */
          policyIds: z.array(z.string().uuid()).default([]),
          seed: z.number().int().optional(),
          /** Sizes the ontology cannot supply. Empty runs a hollow model. */
          populationSizes: z.record(z.number().nonnegative()).default({}),
          routeCapacity: z.number().nonnegative().default(0),
          /**
           * What to call the patients already in the beds when the run starts.
           *
           * Left out, an occupied bed simply starts unavailable and stays that
           * way for the whole horizon — Sainte-Justine read full for 91 steps
           * because sixteen stretchers were occupied when the feed was read, not
           * because anything happened. Naming an acuity admits them as patients
           * instead, so they occupy a bed, leave, and free it. The second is
           * more realistic and needs an assumption about who they are, which is
           * the caller's to make.
           */
          censusAcuity: z.string().min(1).max(120).optional(),
          /**
           * How full each kind of unit usually is, as a share by activity.
           *
           * For a twin that marks no bed in use. Without it every hospital meets
           * the event empty, and a wave that overflowed the real network peaks
           * at a comfortable half. Held at every site for the whole run and read
           * as a floor: a site whose own units already show more in use keeps
           * its own figure. An assumption, so it is the caller's to state.
           */
          baselineOccupancy: z.record(z.number().min(0).max(1)).default({}),
          /**
           * Twin scenario to read the world through. Named `twinScenarioId`
           * rather than `scenarioId` because `scenario` above already means the
           * event, and two different things called scenario in one body is how
           * a caller ends up sending the wrong one.
           */
          twinScenarioId: z.string().uuid().optional(),
          atOffsetHours: z.number().int().min(0).optional(),
          /**
           * Which tables of the run to hand back alongside the ranking.
           *
           * Empty by default: a trajectory is far larger than the summary, and
           * a caller who only wants to know which response won should not pay
           * to move every step of it across the wire.
           */
          collect: z.array(z.enum(["steps", "facilities", "decisions"])).default([]),
        }),
        response: { 200: z.record(z.unknown()), 404: errorEnvelope, 503: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const lens = req.body.twinScenarioId
        ? {
            scenarioId: req.body.twinScenarioId,
            atOffsetHours: req.body.atOffsetHours ?? 0,
          }
        : undefined;
      if ((req.body.template === undefined) === (req.body.eventId === undefined)) {
        throw BadRequest(
          "PICK_ONE_EVENT",
          "Send exactly one of `template` (a shipped one) or `eventId` (an event " +
            "composed here).",
        );
      }

      // Resolved before the export so a mismatched event fails on its own terms
      // rather than as a wall of unknown ids from the engine.
      let event: Record<string, unknown> | null = null;
      if (req.body.eventId) {
        const row = await getSimEvent(req.db, env.id, req.body.eventId);
        assertEventMatchesWorld(row, lens?.scenarioId ?? null);
        event = {
          id: row.id,
          name: row.name,
          description: row.description,
          horizon: row.horizon,
          // `effects`, which is what the engine's model calls them. Sent as
          // `perturbations` it was dropped in silence: pydantic ignores an
          // unknown field, so every event composed here arrived carrying
          // nothing, every policy tied at zero, and the run reported a clean
          // result for a question it had never been asked.
          effects: row.effects,
        };
      }

      // Resolved before the export so a missing response fails on its own
      // terms rather than after a minute of building the world.
      const stored = await Promise.all(
        req.body.policyIds.map(async (id) => {
          const row = await getSimPolicy(req.db, env.id, id);
          return { id: row.id, name: row.name, rules: row.rules };
        }),
      );

      const system = await buildTwinExport(req.db, env.id, req.params.env, lens);
      return proxyToSimService("/events/compare", {
        system,
        template: req.body.template ?? null,
        event,
        policies: req.body.policies,
        custom_policies: [...stored, ...req.body.customPolicies],
        seed: req.body.seed ?? null,
        population_sizes: req.body.populationSizes,
        route_capacity: req.body.routeCapacity,
        census_acuity: req.body.censusAcuity ?? null,
        baseline_occupancy: req.body.baselineOccupancy,
        collect: req.body.collect,
      });
    },
  );

  app.post(
    "/ontology/:env/observed-series",
    {
      schema: {
        summary: "Put an imported observation series on a run's axis",
        description:
          "Reads a dataset and returns its values indexed by step, plus — when a " +
          "simulated series is sent alongside — how far apart the two peaks are and " +
          "how large the average gap is. A day the file did not report comes back as " +
          "null rather than zero, because a reporting gap and a quiet day are " +
          "different and only one of them is worth explaining.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        body: z.object({
          datasetId: z.string().uuid(),
          when: z.string().min(1).max(120),
          value: z.string().min(1).max(120),
          origin: z.string().trim().min(4).max(40),
          horizon: z.number().int().min(1).max(2000),
          /** Read a cumulative column as what happened each step. */
          cumulative: z.boolean().default(false),
          /**
           * The run, for comparison. Left out, the series comes back alone.
           *
           * `null` for a step the run did not report, same as the observed side.
           */
          simulated: z.array(z.number().nullable()).max(2000).optional(),
        }),
        response: { 200: z.record(z.unknown()), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const ds = await getDataset(req.db, req.body.datasetId);
      if (ds.projectId !== env.id) {
        throw NotFound("DATASET_NOT_FOUND", "That dataset is not in this environment.");
      }
      const rows = await previewRows(req.db, ds.id, config.rollupInstanceCap);
      const raw = alignSeries(rows, {
        when: req.body.when,
        value: req.body.value,
        origin: req.body.origin,
        horizon: req.body.horizon,
      });
      const series = req.body.cumulative ? asDaily(raw) : raw;
      return {
        dataset: { id: ds.id, name: ds.name },
        series,
        reported: series.filter((v) => v !== null).length,
        fit: req.body.simulated ? compareSeries(req.body.simulated, series) : null,
      };
    },
  );

  app.post(
    "/ontology/:env/sim-events/from-dataset",
    {
      schema: {
        summary: "Build an event from an observed time series already imported",
        description:
          "Reads a dataset in this environment and writes each dated row as arrivals " +
          "on that step. The shortest honest path from a published file to a run: a " +
          "ministry says what happened, the engine already knows how to queue, serve " +
          "and count it, and nothing between them needs inventing. Uses flat arrival " +
          "counts rather than a rate per thousand, so no catchment size has to be " +
          "supplied that the file does not carry.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        body: z.object({
          datasetId: z.string().uuid(),
          name: z.string().trim().min(1).max(120),
          /** Column holding the date. */
          when: z.string().min(1).max(120),
          /** Column holding the count of arrivals. */
          count: z.string().min(1).max(120),
          /** The severity these arrivals present with, as the care model names it. */
          acuity: z.string().min(1).max(120),
          /** The catchment they arrive in, as the export names it. */
          population: z.string().min(1).max(200),
          /**
           * The date step 0 is. Left out, the earliest row in the file.
           *
           * Worth passing whenever two events will be compared: a file that
           * happens to start three days late shifts its whole wave, and the
           * comparison is then three days out with nothing on screen saying so.
           */
          origin: z.string().trim().max(40).optional(),
          twinScenarioId: z.string().uuid().nullable().default(null),
        }),
        response: { 200: z.record(z.unknown()), 400: errorEnvelope, 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const ds = await getDataset(req.db, req.body.datasetId);
      if (ds.projectId !== env.id) {
        throw NotFound("DATASET_NOT_FOUND", "That dataset is not in this environment.");
      }
      // The whole table, not a preview: an event built from the first fifty
      // rows would be a fifty-day wave nobody asked for, and it would look
      // exactly like a real one.
      const rows = await previewRows(req.db, ds.id, config.rollupInstanceCap);
      const built = eventFromRows(rows, {
        when: req.body.when,
        count: req.body.count,
        acuity: req.body.acuity,
        population: req.body.population,
        origin: req.body.origin,
      });
      if (built.effects.length === 0) {
        throw BadRequest(
          "NO_ARRIVALS",
          `No row in "${ds.name}" carried both a date and a count above zero, so the ` +
            `event would perturb nothing. Check the two column names.`,
        );
      }
      const row = await createSimEvent(req.db, env.id, userId, {
        name: req.body.name,
        description:
          `Observed: ${built.total.toLocaleString("en-CA")} arrivals between ${built.first} ` +
          `and ${built.last}, from "${ds.name}"` +
          (built.skipped > 0
            ? `. ${built.skipped} row(s) with no date or no usable count.`
            : "."),
        horizon: built.horizon,
        effects: built.effects,
        twinScenarioId: req.body.twinScenarioId,
      });
      await recordAudit(req.db, {
        actorUserId: userId,
        projectId: env.id,
        action: "sim.event.create",
        resourceType: "sim_event",
        resourceId: row.id,
        metadata: { name: row.name, effects: built.effects.length, from: "dataset", datasetId: ds.id },
      });
      return { event: row, skipped: built.skipped, total: built.total };
    },
  );

  app.post(
    "/ontology/:env/twin/spread",
    {
      schema: {
        summary: "Run the spreading process the twin declared",
        description:
          "Reads the transitions declared as ontology instances and integrates them " +
          "forward, one catchment at a time. Returns the run written as an event, so " +
          "what comes back is composable with everything else: it can be saved, " +
          "replayed, branched, and ranked against responses by `/twin/simulate`. " +
          "Nothing is seeded on the caller's behalf — a wave starts where the author " +
          "says it started.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        body: z.object({
          /**
           * Units in each state, per catchment: `{ "pop:<uuid>": { "malade": 5 } }`.
           *
           * Keyed by the export's population ids rather than by object ids,
           * because that is what comes back in `states` and what the map draws
           * — one vocabulary across the round trip, so nobody has to map
           * between two of them at the point they are reading a result.
           */
          seeds: z.record(z.record(z.number().finite().nonnegative())).default({}),
          horizon: z.number().int().min(1).max(1000).default(91),
          /**
           * Named couplings, scaled over windows.
           *
           * This is what a structural measure *is* here: closing a school is a
           * factor of zero on the layer the school is, and the counterfactual is
           * built rather than inferred. Fitted against the observed curve the
           * same question had no answer at all — the closure fell on the same
           * day as the holidays.
           */
          changes: z
            .array(
              z.object({
                layer: z.string().min(1).max(120),
                factor: z.number().finite().min(0),
                fromStep: z.number().int().min(0).default(0),
                /** Null runs to the end. A window that closes puts it back. */
                toStep: z.number().int().min(0).nullable().default(null),
                /**
                 * The catchments, by export population id, whose residents the
                 * measure covers. Left out, it covers every catchment.
                 */
                populations: z.array(z.string().min(1).max(200)).min(1).max(5000).optional(),
              }),
            )
            .default([]),
          /**
           * Keep the run as a composed event under this name.
           *
           * The seam, taken: the effects the model produced are `demand.incidence`
           * like any other, so saved once they arrive in the replay, the branch
           * and the ranking with no further translation. Left out, the run is
           * returned and not kept, which is what exploring looks like.
           */
          saveAs: z.string().trim().min(1).max(120).optional(),
          /**
           * Read the declaration back without integrating it.
           *
           * What a seeding form asks before it can be filled in: which states
           * exist, which couplings a measure can name, and what the catchments
           * are called. Cheap — the export still has to be built, but nothing
           * is integrated.
           */
          probe: z.boolean().default(false),
          twinScenarioId: z.string().uuid().optional(),
          atOffsetHours: z.number().int().min(0).optional(),
        }),
        response: { 200: z.record(z.unknown()), 404: errorEnvelope, 503: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const lens = req.body.twinScenarioId
        ? { scenarioId: req.body.twinScenarioId, atOffsetHours: req.body.atOffsetHours ?? 0 }
        : undefined;
      const system = await buildTwinExport(req.db, env.id, req.params.env, lens);
      const out = await proxyToSimService<{
        event: { effects: unknown[]; horizon?: number };
        states: unknown[];
        vocabulary: Record<string, string[]>;
        gaps: unknown[];
      }>("/events/spread", spreadPayload(system, req.body));

      let saved: { id: string; name: string } | null = null;
      // A probe produced no effects, so there is nothing to keep. Saving it
      // would create an event that runs and changes nothing.
      if (req.body.saveAs && !req.body.probe) {
        const row = await createSimEvent(req.db, env.id, userId, {
          name: req.body.saveAs,
          description:
            `Produced by the declared spreading model over ${req.body.horizon} steps` +
            (req.body.changes.length
              ? `, with ${req.body.changes.length} measure(s) on its couplings.`
              : "."),
          horizon: req.body.horizon,
          // Passed through whole. The engine wrote them as `demand.incidence`
          // precisely so nothing here has to understand them, and a route that
          // reshaped them would be a second opinion about a format it does not
          // own.
          effects: out.event.effects as Array<Record<string, unknown>>,
          twinScenarioId: req.body.twinScenarioId ?? null,
        });
        saved = { id: row.id, name: row.name };
        await recordAudit(req.db, {
          actorUserId: userId,
          projectId: env.id,
          action: "sim.event.create",
          resourceType: "sim_event",
          resourceId: row.id,
          metadata: { name: row.name, effects: out.event.effects.length, from: "spread" },
        });
      }

      return { ...out, saved };
    },
  );

  app.get(
    "/ontology/:env/twin/units/:id",
    {
      schema: {
        summary: "Full unit metrics, open alerts, and recommendations",
        description:
          "One unit, read alone. `metrics` is its roll-up: every measure the organisation defined, counted over " +
          "everything under the unit. `metrics.freshnessSeconds` is the age of the unit's reading as a whole, the " +
          "oldest of its sources; `metrics.valueAges` gives, for each measure that has a value here, the age of " +
          "what that measure reads, with what the age rests on; a value that describes a day and not the moment " +
          "of its reading says so there (`period`), and its age is then that of the reading that published it. " +
          "`metrics.withheld` says why a measure that has something to read here gives no value: several averages " +
          "that are not averaged again, or a source that published no figure. `trends.changes` gives, for each " +
          "measure with a value, the reading kept before the one shown and the value now minus that reading's " +
          "(`delta`, null when there is no earlier reading or when it had no value); `trends.means` gives, for a " +
          "value that describes a day, the mean of one value a day over at most 30 days kept, with the number of " +
          "days it is made of. `trends` is null when the history could not be read: the rest still stands. " +
          "`typeNotes` is the description the organisation wrote for each object type under the unit, which is " +
          "where a source, its licence and its limits are said. `alerts` are the unit's open alerts, each with " +
          "when its value was true (`observedAt`) and what that age rests on (`observedBasis`), counted on what " +
          "the alert's measure reads. `at` is the server's clock: ages are counted from it. `exchanges` names the " +
          "links to other units that are not the hierarchy. Reads only. Aggregate values about a unit, never " +
          "about a person.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1), id: z.string().uuid() }),
        response: { 200: z.record(z.unknown()), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const metrics = await rollupUnit(req.db, env.id, req.params.id);
      const alerts = await listOpenAlerts(req.db, env.id, req.params.id, {
        limit: config.listMaxLimit,
      });
      const exchanges = await unitExchanges(req.db, env.id, req.params.id);
      const now = new Date();
      // What was kept is read beside the unit, and never instead of it: a
      // history that cannot be read takes nothing away from the reading now.
      const trends = await readUnitTrends(req.db, env.id, req.params.id, metrics, now).catch((err: unknown) => {
        req.log.warn({ err, unitId: req.params.id }, "unit trends could not be read");
        return null;
      });
      const typeNotes = await describeTypes(req.db, env.id, Object.keys(metrics.instanceCountByType));
      return {
        // The server's clock: the age of an alert's value is counted from it,
        // not from the browser's.
        at: now.toISOString(),
        metrics,
        trends,
        typeNotes,
        alerts,
        exchanges,
        recommendations: alerts.map((a) => a.recommendation).filter(Boolean),
      };
    },
  );

  app.get(
    "/ontology/:env/twin/units/:id/history",
    {
      schema: {
        summary: "The readings kept for one measure of a unit",
        description:
          "What the twin wrote down for `metric` at this unit over the last `hours` (48 by default, 90 days at most), " +
          "oldest first. A reading is a value, when it was true according to its source (`observedAt`, null when the " +
          "source does not say, with `observedBasis` saying what that time rests on) and when it was written here " +
          "(`recordedAt`). The twin is read every `everySeconds` and only changes are kept: a new value, or the same " +
          "value read at a new time. A reading whose `value` is null says the measure had no value from then on: a " +
          "gap is not a zero. The reading in force when the window opens is listed first, when there is one. " +
          "`since` is when the first reading of this measure at this unit was kept, in the whole history: nothing " +
          "is known of before, and an empty list with `since` null means nothing was ever kept, not that nothing " +
          "changed. `cut` is true when the window held more readings than the list. Only the measures the " +
          "organisation defined are kept, and only from reality, never through a scenario. Reads only. Aggregate " +
          "values about a unit, never about a person.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1), id: z.string().uuid() }),
        querystring: z.object({
          metric: z.string().min(1).max(200),
          hours: z.coerce.number().int().min(1).max(24 * 90).default(48),
        }),
        response: { 200: z.record(z.unknown()), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      return { ...(await readUnitHistory(req.db, env.id, req.params.id, req.query.metric, req.query.hours)) };
    },
  );

  app.get(
    "/ontology/:env/twin/readings",
    {
      schema: {
        summary: "The readings kept for one measure at every unit",
        description:
          "What the twin kept of `metric` at each unit over the last `hours` (72 by default, " +
          `${EVERY_UNIT_HOURS_MAX} at most): what a map needs to be drawn as it was at any moment of the window. ` +
          "Each entry of `units` gives, oldest first, `t`, the minutes from `from` to when the value was true (from " +
          "the time its source published, or when it was written here when the source does not say), and `v`, the " +
          "value, in lists of the same length. A value holds until the next one; a null says the measure had none from then on, which is " +
          "not a zero. The reading in force when the window opens comes first, at a negative minute. A unit that " +
          "is absent was never read. `caughtUpTo` is the time of the last reading of the window that was caught " +
          "up afterwards from a kept copy of its source: the twin did not show those at the time. Only from " +
          "reality, never through a scenario. Reads only. Aggregate values about a unit, never about a person.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        querystring: z.object({
          metric: z.string().min(1).max(200),
          hours: z.coerce.number().int().min(1).max(EVERY_UNIT_HOURS_MAX).default(72),
        }),
        response: {
          200: z.object({
            at: z.string(),
            metric: z.string(),
            hours: z.number(),
            from: z.string(),
            units: z.array(z.object({ unit: z.string(), t: z.array(z.number()), v: z.array(z.number().nullable()) })),
            caughtUpTo: z.string().nullable(),
          }),
          404: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const { nodes } = await getUnitTree(req.db, env.id);
      return readEveryUnit(req.db, env.id, nodes.map((n) => n.id), req.query.metric, req.query.hours);
    },
  );

  app.get(
    "/ontology/:env/twin/alerts",
    {
      schema: {
        summary: "List open twin alerts (paginated)",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        querystring: z.object({
          unitId: z.string().uuid().optional(),
          limit: z.coerce.number().int().min(1).max(config.listMaxLimit).optional(),
          offset: z.coerce.number().int().min(0).optional(),
        }),
        response: { 200: z.object({ alerts: z.array(z.record(z.unknown())) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const alerts = await listOpenAlerts(req.db, env.id, req.query.unitId, {
        limit: req.query.limit,
        offset: req.query.offset,
      });
      return {
        alerts: alerts.map((a) => ({
          ...a,
          createdAt: a.createdAt.toISOString(),
          ackedAt: a.ackedAt?.toISOString() ?? null,
        })),
      };
    },
  );

  app.get(
    "/ontology/:env/alerts/feed",
    {
      schema: {
        summary: "The project's open alerts, for every screen at once",
        description:
          "The one reading every page makes of the open alerts, in place of a clock per page. Each alert carries " +
          "its unit and the unit's name, its severity, metric, value and message, when it opened (`openedAt`), when " +
          "its value was true according to the source (`observedAt`, null when the source does not say), what " +
          "that age rests on (`observedBasis`: `observed`, `partial` when it is only a floor, or the reason it is " +
          "unknown). That age is the age of the alert's own value: it is counted on the sources its measure " +
          "reads, not on everything under its unit. Also when the " +
          "data that opened it was written here (`writtenAt`), and the signal it raised (`signalId`). Worst first, " +
          "then newest. `counts` holds every open alert by severity and `omitted` how many are beyond the list. " +
          "`signals` says how many signals are open and when one last changed, which is enough for the response " +
          "board to know it must reload. `evaluation` says when alerts were last evaluated and how often they are, " +
          "so a screen can tell \"nothing is wrong\" from \"nobody has checked\". `at` is the server's clock: ages " +
          "are counted from it. Reads only; alerts are opened and closed by the evaluator. Aggregate values about " +
          "units, never about a person. `ahead` lists the open alerts raised ahead, the nearest crossing first: a " +
          "rule that looks ahead, and a shown forecast model whose likely value passes its threshold. Each carries " +
          "the start of the first step past the threshold (`crossesAt`) and the length of that step (`step`), what " +
          "the model gave for it (`low`, `likely`, `high`), which model and when its forecast was made (`model`, " +
          "`issuedAt`), the rule's threshold and operator, a message that starts with \"Forecast:\", when the alert " +
          "opened and how many hours of notice it gave then (`noticeHours`). They are a forecast, not a measure: " +
          "they are never in `alerts` nor in `counts`, raise no signal, and end when the measure itself passes the " +
          "threshold, when the forecast no longer does, or when the model stops being shown. For a rule that compares " +
          "each unit with its own habit, `usual` gives the unit's usual level at this hour and how far the value is from " +
          "it, in spreads (`z`); `calm` is true when the value is unusual on the side the rule does not worry about.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        response: {
          200: z.object({
            at: z.string(),
            alerts: z.array(
              z.object({
                id: z.string(),
                unitId: z.string(),
                unitName: z.string(),
                severity: z.enum(["info", "warn", "critical"]),
                metric: z.string(),
                value: z.number(),
                message: z.string(),
                openedAt: z.string(),
                observedAt: z.string().nullable(),
                observedBasis: z
                  .enum(["observed", "undeclared", "unreadable", "zone-unknown", "partial", "empty"])
                  .nullable(),
                writtenAt: z.string().nullable(),
                signalId: z.string().nullable(),
                usual: z.object({ value: z.number(), z: z.number() }).nullable(),
                calm: z.boolean(),
              }),
            ),
            counts: z.object({ critical: z.number(), warn: z.number(), info: z.number() }),
            omitted: z.number(),
            ahead: z.array(
              z.object({
                id: z.string(),
                unitId: z.string(),
                unitName: z.string(),
                severity: z.enum(["info", "warn", "critical"]),
                metric: z.string(),
                formula: z.string().nullable(),
                op: z.string(),
                threshold: z.number(),
                crossesAt: z.string(),
                step: z.enum(["hour", "day"]),
                low: z.number(),
                likely: z.number(),
                high: z.number(),
                model: z.object({ key: z.string(), label: z.string() }),
                issuedAt: z.string(),
                message: z.string(),
                recommendation: z.string(),
                openedAt: z.string(),
                noticeHours: z.number(),
              }),
            ),
            signals: z.object({ open: z.number(), changedAt: z.string().nullable() }),
            evaluation: z.object({ lastAt: z.string().nullable(), lastMs: z.number().nullable(), everyMs: z.number().nullable() }),
          }),
          404: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      return readAlertFeed(req.db, env.id);
    },
  );

  app.get(
    "/ontology/:env/twin/stream",
    {
      schema: {
        summary: "SSE stream of twin tree rollups and alerts (~5s)",
        description:
          "Server-Sent Events: the tree at once, then again on each recompute, with `: ping` comments " +
          "in between so a proxy keeps the connection. Sent with the API's CORS headers, so a page on an " +
          "allowed origin can read it. An error before the stream starts is an ordinary JSON error.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        // With a scenario the stream shows the world under that scenario's
        // edits, recomputed on the same cadence as reality.
        querystring: z.object({
          scenarioId: z.string().uuid().optional(),
          atOffsetHours: z.coerce.number().int().min(0).optional(),
        }),
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const lens = req.query.scenarioId
        ? { scenarioId: req.query.scenarioId, atOffsetHours: req.query.atOffsetHours ?? 0 }
        : undefined;

      return startSseStream(req, reply, {
        name: "twin",
        intervalMs: config.twinSseIntervalMs,
        produce: () => getTwinTreeSnapshot(req.db, env.id, lens),
      });
    },
  );

  // --- metric definitions ----------------------------------------------------
  //
  // What the twin displays, and what an alert rule can threshold on, is an
  // organization's own list rather than a fixed one. Occupancy is a seeded row
  // like any other: rename the type it counts, change the status it looks for,
  // or redefine it as admitted patients over beds, and the map, the alerts and
  // the scenarios all follow.

  const metricSelector = z.object({
    ofType: z.string().max(200).nullable().optional(),
    // Select by declared role instead of by name, which is how a metric counts
    // capacity across an ontology whose types it has never seen.
    ofRole: z.enum(["space", "staff", "stuff", "systems", "demand"]).nullable().optional(),
    inUse: z.boolean().optional(),
    where: z
      .array(z.object({ property: z.string().min(1).max(200), equals: z.string().max(500) }))
      .optional(),
    agg: z.enum(["count", "sum", "mean", "min", "max", "only"]),
    property: z.string().max(200).nullable().optional(),
  });

  const simPolicyBody = z.object({
    name: z.string().trim().min(1).max(200),
    description: z.string().max(4000).default(""),
    // Passed through: the engine's own model checks the shape, and mirroring a
    // typed condition tree in zod would give two definitions of a response that
    // drift apart.
    rules: z.array(z.record(z.unknown())).default([]),
  });

  const simPolicyOut = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
    rules: z.array(z.record(z.unknown())),
    createdAt: z.string(),
    updatedAt: z.string(),
  });

  app.get(
    "/ontology/:env/sim-policies",
    {
      schema: {
        summary: "Responses written by this organisation",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        response: { 200: z.object({ policies: z.array(simPolicyOut) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      return { policies: await listSimPolicies(req.db, env.id) };
    },
  );

  app.post(
    "/ontology/:env/sim-policies",
    {
      schema: {
        summary: "Write a response",
        description:
          "A response is a list of rules: when this reading crosses that line, do " +
          "this, after this delay, at this cost. Nothing here decides whether a rule " +
          "is wise — transferring patients and closing schools are the same object " +
          "with different actions.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        body: simPolicyBody,
        response: { 201: simPolicyOut, 400: errorEnvelope, 409: errorEnvelope },
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const created = await createSimPolicy(req.db, env.id, userId, req.body);
      await recordAudit(req.db, {
        actorUserId: userId,
        projectId: env.id,
        action: "sim.policy.create",
        resourceType: "sim_policy",
        resourceId: created.id,
        metadata: { name: created.name, rules: created.rules.length },
      });
      return reply.code(201).send(created);
    },
  );

  app.put(
    "/ontology/:env/sim-policies/:id",
    {
      schema: {
        summary: "Replace a written response",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1), id: z.string().uuid() }),
        body: simPolicyBody,
        response: { 200: simPolicyOut, 400: errorEnvelope, 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const updated = await updateSimPolicy(req.db, env.id, req.params.id, req.body);
      await recordAudit(req.db, {
        actorUserId: userId,
        projectId: env.id,
        action: "sim.policy.update",
        resourceType: "sim_policy",
        resourceId: updated.id,
        metadata: { name: updated.name, rules: updated.rules.length },
      });
      return updated;
    },
  );

  app.delete(
    "/ontology/:env/sim-policies/:id",
    {
      schema: {
        summary: "Delete a written response",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1), id: z.string().uuid() }),
        response: { 200: z.object({ ok: z.literal(true) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      await deleteSimPolicy(req.db, env.id, req.params.id);
      await recordAudit(req.db, {
        actorUserId: userId,
        projectId: env.id,
        action: "sim.policy.delete",
        resourceType: "sim_policy",
        resourceId: req.params.id,
        metadata: {},
      });
      return { ok: true as const };
    },
  );

  // --- profiles ---------------------------------------------------------
  //
  // A profile is a reusable bundle of changes the Studio drops into an event:
  // a series per 1,000 residents, an exposure and its published effect, or
  // changes kept from another event. The engine never reads one; only the
  // effects it produces, once they are in an event.

  const simProfileBody = z.object({
    name: z.string().trim().min(1).max(200),
    description: z.string().max(4000).default(""),
    body: z.record(z.unknown()),
  });

  const simProfileOut = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
    body: z.record(z.unknown()),
    createdAt: z.string(),
    updatedAt: z.string(),
  });

  app.get(
    "/ontology/:env/sim-profiles",
    {
      schema: {
        summary: "Profiles saved by this organisation",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        response: { 200: z.object({ profiles: z.array(simProfileOut) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      return { profiles: await listSimProfiles(req.db, env.id) };
    },
  );

  app.post(
    "/ontology/:env/sim-profiles",
    {
      schema: {
        summary: "Save a profile",
        description:
          "A profile stores nothing of the twin it was made in, so it can be used on " +
          "any network: a series is a rate per 1,000 residents, an exposure a " +
          "coefficient and its values.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        body: simProfileBody,
        response: { 201: simProfileOut, 400: errorEnvelope, 409: errorEnvelope },
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const created = await createSimProfile(req.db, env.id, userId, req.body);
      await recordAudit(req.db, {
        actorUserId: userId,
        projectId: env.id,
        action: "sim.profile.create",
        resourceType: "sim_profile",
        resourceId: created.id,
        metadata: { name: created.name, kind: String(created.body.kind ?? "") },
      });
      return reply.code(201).send(created);
    },
  );

  app.put(
    "/ontology/:env/sim-profiles/:id",
    {
      schema: {
        summary: "Replace a saved profile",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1), id: z.string().uuid() }),
        body: simProfileBody,
        response: { 200: simProfileOut, 400: errorEnvelope, 404: errorEnvelope, 409: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const updated = await updateSimProfile(req.db, env.id, req.params.id, req.body);
      await recordAudit(req.db, {
        actorUserId: userId,
        projectId: env.id,
        action: "sim.profile.update",
        resourceType: "sim_profile",
        resourceId: updated.id,
        metadata: { name: updated.name, kind: String(updated.body.kind ?? "") },
      });
      return updated;
    },
  );

  app.delete(
    "/ontology/:env/sim-profiles/:id",
    {
      schema: {
        summary: "Delete a saved profile",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1), id: z.string().uuid() }),
        response: { 200: z.object({ ok: z.literal(true) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      await deleteSimProfile(req.db, env.id, req.params.id);
      await recordAudit(req.db, {
        actorUserId: userId,
        projectId: env.id,
        action: "sim.profile.delete",
        resourceType: "sim_profile",
        resourceId: req.params.id,
        metadata: {},
      });
      return { ok: true as const };
    },
  );

  const metricOut = z.object({
    id: z.string(),
    organizationId: z.string(),
    key: z.string(),
    label: z.string(),
    objectType: z.string(),
    unit: z.enum(["percent", "ratio", "count", "number", "hours"]),
    numerator: metricSelector,
    denominator: metricSelector.nullish(),
    /** The property saying what the reading is about — a pollutant, an assay. */
    qualifiedBy: z.string().nullish(),
    active: z.boolean(),
  });

  app.get(
    "/ontology/:env/twin/metrics",
    {
      schema: {
        summary: "Metric definitions this organization displays on the twin",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        response: { 200: z.object({ metrics: z.array(metricOut) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      return { metrics: await metricsForRollup(req.db, env.organizationId) };
    },
  );

  app.put(
    "/ontology/:env/twin/metrics/:key",
    {
      schema: {
        summary: "Define or redefine a twin metric",
        description:
          "A measure is one aggregate over the objects under a unit, divided by a second one for a percentage or a " +
          "ratio. `unit` says how its value is written: `hours` is a duration held in decimal hours and written in " +
          "hours and minutes. The aggregate `only` gives the value of the one object that carries it and no value " +
          "when several do: it is for a figure that is already an average when it arrives, which must not be " +
          "averaged again under a unit that holds several.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1), key: z.string().min(1).max(64) }),
        body: z.object({
          label: z.string().min(1).max(200),
          objectType: z.string().min(1).max(200).default("OrgUnit"),
          unit: z.enum(["percent", "ratio", "count", "number", "hours"]),
          numerator: metricSelector,
          denominator: metricSelector.nullable().optional(),
          qualifiedBy: z.string().trim().max(64).nullable().optional(),
        }),
        response: { 200: metricOut, 400: errorEnvelope, 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const metric = await upsertTwinMetric(req.db, env.organizationId, {
        key: req.params.key,
        label: req.body.label,
        objectType: req.body.objectType,
        unit: req.body.unit,
        numerator: req.body.numerator,
        denominator: req.body.denominator ?? null,
        qualifiedBy: req.body.qualifiedBy ?? null,
      });
      await recordAudit(req.db, {
        projectId: env.id,
        actorUserId: userId,
        action: "twin_metric.upsert",
        resourceType: "twin_metric",
        resourceId: metric.id,
        metadata: { key: metric.key, unit: metric.unit },
      });
      return metric;
    },
  );

  app.delete(
    "/ontology/:env/twin/metrics/:key",
    {
      schema: {
        summary: "Retire a twin metric",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1), key: z.string().min(1).max(64) }),
        response: { 200: z.object({ ok: z.literal(true) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const gone = await deactivateTwinMetric(req.db, env.organizationId, req.params.key);
      if (!gone) throw NotFound("METRIC_NOT_FOUND", "No active metric by that key.");
      await recordAudit(req.db, {
        projectId: env.id,
        actorUserId: userId,
        action: "twin_metric.retire",
        resourceType: "twin_metric",
        resourceId: req.params.key,
        metadata: { key: req.params.key },
      });
      return { ok: true as const };
    },
  );

  app.post(
    "/ontology/:env/twin/alert-rules",
    {
      schema: {
        summary: "Create a twin alert rule",
        description: LOOKS_AT,
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        body: alertRuleBody,
        response: { 201: z.record(z.unknown()), 400: errorEnvelope, 404: errorEnvelope },
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      checkFormulaRule({ metric: req.body.metric, asMeasured: req.body.asMeasured ?? true, aheadHours: req.body.aheadHours ?? null }, await typesFor(req.db, env.id, [req.body]));
      const rule = await createAlertRule(req.db, env.id, userId, env.organizationId, req.body);
      return reply.code(201).send(serializeAlertRule(rule));
    },
  );

  app.get(
    "/ontology/:env/twin/alert-rules",
    {
      schema: {
        summary: "List twin alert rules",
        description:
          "The project's alert rules, each with what became of the signals it raised (`signals`): how many it raised, " +
          "how many are open, how many are closed, and among the closed how many a person dismissed as false positives " +
          "(`falsePositives`) and how many were closed in a batch after their alert cleared on its own (`clearedOnOwn`). " +
          "The counts are of signals, not of alerts: an alert on a measure no signal type claims raises none. A rule " +
          "that raised no signal has zeros. Each rule also says what it looks at (`asMeasured`, `aheadHours`); an " +
          "alert raised ahead raises no signal and is in none of these counts. `actionKeys` are the action types the " +
          "rule lists when it raises an alert, null when it lists every one that applies. What became of the alerts a " +
          "rule raised ahead is counted apart (`ahead`): how many it raised, how many are open, how many a person " +
          "dismissed while the forecast still passed the threshold, how many ended, and why those ended (`endedAs`): " +
          "the measure passed the threshold itself (`measured`), the forecast no longer passed it (`cleared`), no shown " +
          "model forecast the measure any more (`notShown`), or the rule stopped looking ahead or covering the unit " +
          "(`rule`). `cleared` is not a false alarm: nothing says whether the forecast was wrong or whether something " +
          "was done in time. A rule that raised none ahead has zeros. `formulas` are the formulas of the project a rule " +
          "may watch in place of a measure, by the key to give as `metric`: the result of a formula (`fn:`), the people " +
          "short on a shift (`short:`) or the quantity left of a stock (`left:`). `looks` says how: one that rests on a " +
          "forecast is watched ahead only, one that reads measures alone as measured only.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        response: { 200: z.object({ rules: z.array(z.record(z.unknown())), formulas: z.array(z.object({ metric: z.string(), label: z.string(), looks: z.enum(["ahead", "measured"]) })) }) },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const [rules, outcomes, raisedAhead, { types }] = await Promise.all([listAlertRules(req.db, env.id), ruleOutcomes(req.db, env.id), aheadOutcomes(req.db, env.id), listFunctionTypes(req.db, env.id)]);
      const byRule = new Map(outcomes.map((o) => [o.ruleId, o]));
      const aheadByRule = new Map(raisedAhead.map((o) => [o.ruleId, o]));
      return {
        rules: rules.map((r) => {
          const o = byRule.get(r.id);
          return {
            ...serializeAlertRule(r),
            signals: {
              raised: o?.raised ?? 0,
              open: o?.open ?? 0,
              closed: o?.closed ?? 0,
              falsePositives: o?.falsePositives ?? 0,
              clearedOnOwn: o?.clearedOnOwn ?? 0,
            },
            ahead: aheadSaid(aheadByRule.get(r.id)),
          };
        }),
        formulas: watchables(types),
      };
    },
  );

  app.post(
    "/ontology/:env/twin/alert-rules/trial",
    {
      schema: {
        summary: "Try an alert rule on the days that were",
        description:
          `What a rule would have raised over the last ${USUAL_DAYS} days, without saving it: the new alerts a day, how ` +
          "many were open at once on average, and what would be open now, by side. It is the same walk as the one that " +
          "raises alerts. For a rule that compares with the habit, `usual` also gives the two limits, the highest " +
          "confidence the readings allow (`most`) and how the readings were spread: their number in each fifth of a " +
          "spread, from -5 to 5. `enough` is false when too little of the past was kept to say. It writes nothing.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        body: z.object({
          metric: z.string().min(1).max(200),
          unitKind: z.string().nullable().optional(),
          op: z.enum(["<", ">", ">=", "<=", "=="]),
          threshold: z.number(),
          usual: usualBody.nullable().optional(),
        }),
        response: {
          200: z.object({
            enough: z.boolean(),
            days: z.number(),
            units: z.number(),
            readings: z.number(),
            newPerDay: z.number(),
            openAtOnce: z.number(),
            openNow: z.object({ high: z.number(), low: z.number() }),
            usual: z
              .object({ limits: z.object({ low: z.number(), high: z.number() }), most: z.number(), spread: z.array(z.number()) })
              .nullable(),
          }),
          400: errorEnvelope,
          404: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const { metric, op, threshold } = req.body;
      const kind = req.body.unitKind || null;
      const { nodes } = await getUnitTree(req.db, env.id);
      const units = unitsOfKind(new Map(nodes.map((n) => [n.id, n.kind])), kind);
      return trialOf(await habitFor(req.db, env.id, metric, kind, units), { op, threshold, usual: req.body.usual ?? null });
    },
  );

  app.patch(
    "/ontology/:env/twin/alert-rules/:id",
    {
      schema: {
        summary: "Update a twin alert rule",
        description:
          LOOKS_AT +
          " Only what is sent changes. `aheadHours: null` stops the rule from looking ahead, and the alerts it raised " +
          "ahead end at the next evaluation. What the rule looks at is checked on what it becomes, not on the part sent. " +
          "`unitKind: null` makes the rule apply to every kind of unit again, and `actionKeys: null` makes it list " +
          "every action type again.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1), id: z.string().uuid() }),
        body: alertRuleBody.partial(),
        response: { 200: z.record(z.unknown()), 400: errorEnvelope, 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const was = (await listAlertRules(req.db, env.id)).find((r) => r.id === req.params.id);
      if (was) {
        const next = { metric: req.body.metric ?? was.metric, asMeasured: req.body.asMeasured ?? was.asMeasured, aheadHours: req.body.aheadHours === undefined ? was.aheadHours : req.body.aheadHours };
        checkFormulaRule(next, await typesFor(req.db, env.id, [next]));
      }
      return serializeAlertRule(await updateAlertRule(req.db, env.id, req.params.id, req.body));
    },
  );

  app.delete(
    "/ontology/:env/twin/alert-rules/:id",
    {
      schema: {
        summary: "Delete a twin alert rule",
        description:
          "Deletes the rule. The measured alerts it already opened stay where they are. The alerts it raised ahead " +
          "go with it: a forecast alert stands only while a rule stands behind it.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1), id: z.string().uuid() }),
        response: { 200: z.object({ ok: z.literal(true) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      await deleteAlertRule(req.db, env.id, req.params.id);
      return { ok: true as const };
    },
  );

  app.patch(
    "/ontology/:env/twin/alerts/:id",
    {
      schema: {
        summary: "Acknowledge a twin alert",
        description:
          "Says an open alert was seen. It leaves the list of open alerts and stays on file as acknowledged for as " +
          "long as its condition holds: evaluations refresh it instead of opening another, so the same unit and rule " +
          "raise no new alert, no new signal and no new announcement. A rule that fires at a higher severity than the " +
          "one acknowledged opens a new alert. When the condition stops, the evaluator resolves the alert. Only an " +
          "open alert changes state: acknowledging one already acknowledged, or one that has cleared, changes nothing.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1), id: z.string().uuid() }),
        body: z.object({ status: z.literal("ack") }),
        response: { 200: z.object({ ok: z.literal(true) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      await ackAlert(req.db, env.id, req.params.id);
      return { ok: true as const };
    },
  );

  app.patch(
    "/ontology/:env/twin/alerts-ahead/:id",
    {
      schema: {
        summary: "Dismiss an alert raised ahead",
        description:
          "Says an open alert raised ahead was seen. It leaves the feed's `ahead` list and stays on file as dismissed " +
          "for as long as the forecast passes the threshold: the evaluator refreshes it instead of opening another. " +
          "It says nothing of the measure: if the threshold is then crossed for real, the measured alert of the same " +
          "rule opens as it would have. Only an open alert changes state (`dismissed: false` otherwise). A person " +
          "does this; nothing dismisses an alert on its own.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1), id: z.string().uuid() }),
        body: z.object({ status: z.literal("dismissed") }),
        response: { 200: z.object({ ok: z.literal(true), dismissed: z.boolean() }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const { dismissed } = await dismissAhead(req.db, env.id, req.params.id);
      if (dismissed) {
        await recordAudit(req.db, {
          projectId: env.id,
          actorUserId: userId,
          action: "twin_alert_ahead.dismiss",
          resourceType: "twin_alert_ahead",
          resourceId: req.params.id,
          metadata: {},
        });
      }
      return { ok: true as const, dismissed };
    },
  );

  app.post(
    "/ontology/:env/twin/seed-demo",
    {
      schema: {
        summary: "Opt-in DEMO ONLY: seed CHUM twin skeleton (demo OrgUnits + instances). The live twin otherwise builds from real ontology data.",
        tags: ["twin"],
        params: z.object({ env: z.string().min(1) }),
        response: {
          200: z.object({ unitCount: z.number(), instanceCount: z.number() }),
          404: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      return seedTwinDemo(req.db, env.id, userId, env.organizationId);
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

/** What became of the alerts a rule raised ahead, as the API gives it: zeros for a rule that raised none. */
function aheadSaid(o: AheadOutcome | undefined): Omit<AheadOutcome, "ruleId"> {
  if (!o) return { ...NO_AHEAD_OUTCOME, endedAs: { ...NO_AHEAD_OUTCOME.endedAs } };
  return { raised: o.raised, open: o.open, dismissed: o.dismissed, ended: o.ended, endedAs: { ...o.endedAs } };
}

function serializeAlertRule(rule: TwinAlertRuleRow): Record<string, unknown> {
  return {
    id: rule.id,
    environmentId: rule.environmentId,
    unitKind: rule.unitKind,
    metric: rule.metric,
    op: rule.op,
    threshold: rule.threshold,
    severity: rule.severity,
    messageTemplate: rule.messageTemplate,
    recommendationTemplate: rule.recommendationTemplate,
    asMeasured: rule.asMeasured,
    aheadHours: rule.aheadHours,
    actionKeys: rule.actionKeys,
    usual: rule.usual ?? null,
  };
}

export default twinRoutes;
