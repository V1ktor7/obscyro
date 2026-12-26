import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import type { DbClient } from "../lib/db.js";
import { AppError, BadRequest, NotFound } from "../lib/errors.js";
import { PAST_PLAN_HOURS, momentBehind } from "../services/past-reads.js";
import { readStruck, struckReadable } from "../services/event-types.js";
import { clockNamed } from "../lib/zone.js";
import { recordAudit } from "../services/audit.js";
import { listActionTypes } from "../services/action-types.js";
import { FORECAST_DECISIONS_LISTED, draftForecastDecision, insertForecastDecision, closeForecastDecision, listForecastDecisions, type ForecastDecision } from "../services/forecast-decisions.js";
import { countOnForecast, placedOn, receiversOf } from "../services/forecast-count.js";
import { followsOf } from "../services/forecast-follows.js";
import { formulaByUnit, watchedOf } from "../services/formula-rules.js";
import { AROUND_MOST, aroundOf } from "../services/forecast-around.js";
import { ONLY_MOST, optionsOf, readOnly, unitsAround, type Receiver } from "../services/forecast-options.js";
import { PAST_DAYS, PAST_DAYS_MAX, REPLAY_UNITS_MAX, forecastPast, networkReplay } from "../services/forecast-past.js";
import { SCENARIO_ACTIONS_MOST, SCENARIO_SETS_MOST, SETS_TEXT, readSets, setsReadable, scenarioOf } from "../services/forecast-scenario.js";
import { KEPT_SCENARIOS_LISTED, draftKeptScenario, keepScenario, listKeptScenarios, removeKeptScenario, type KeptScenario } from "../services/kept-scenarios.js";
import { functionReads } from "../services/function-reads.js";
import { listFunctionTypes } from "../services/function-types.js";
import { BACKTEST_DAYS, BACKTEST_DAYS_MAX, backtestModel, getModel, importModel, listModels, modelDraft, modelOffer, removeModel, verifyModel } from "../services/forecast-models.js";
import { DISPLAY_MIN_STEPS, DISPLAY_WINDOW_DAYS, MAP_FORECAST_DAYS, TRIAL_AFTER_MINUTES, TRIAL_LATE_MINUTES, TRIAL_RHYTHMS, computeStanding, nextRunAt, runTrial, setTrial, shownForecasts, shownForecastsOfMetric } from "../services/forecast-trial.js";
import { resolveUserIdForApiKey } from "../services/login.js";
import { resolveEnvironment } from "../services/ontology.js";
import type { PlacedUnit } from "../services/investigation.js";
import { getTwinNetwork, getUnitTree, metricValue } from "../services/twin.js";
import { listTwinMetrics } from "../services/twin-metrics.js";

// ---------------------------------------------------------------------------
// Imported forecasting models: plugged in, checked, replayed on the past.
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

const key = z.string().regex(/^[a-z][a-z0-9_]{2,47}$/);
const record = z.record(z.unknown());
const asRecord = (v: unknown) => v as Record<string, unknown>;

const forecastModelRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/ontology/:env/forecast-models",
    {
      schema: {
        summary: "The forecasting models imported into the project, and what can be imported",
        description:
          "An imported model is one that was trained somewhere else and is plugged into the project: it is shown the " +
          "history the platform keeps and gives back a forecast. `models` lists them with where each one comes from " +
          "(`source`: `reference`, the built-in rule “the same hour a week before”; `service`, an open model served " +
          "by the model service; `endpoint`, an address that speaks the contract), what it forecasts (`metric`, a " +
          "measure of the twin, for `units` or for every unit that carries it), what it is shown (`step`, " +
          "`historySteps`, `horizonSteps`, `companions`, `holdHours`), its `state` (imported, verified, tried, " +
          "on_trial), its last replay on the past (`backtest`) and its last failure (`lastError`). `offer` says what " +
          "a model can be given: the measures that have readings, the series declared on datasets with their " +
          "entities, what the calendar knows ahead, and what the model service serves: `offer.service.models` " +
          "lists each open model by the `name` an imported model gives as `serviceModel`, with where its weights " +
          "come from (`source`, `revision`), its `licence`, what its range means (`range`) and whether it is " +
          "`ready`, `loading` or `failed`. The list is asked of the service each time. Without the service, or when " +
          "it cannot be reached (`reachable`), everything works with the reference, and `offer.service.says` says " +
          "so. No key is ever listed: " +
          "`endpointKeyEnv` is the name of an environment variable, not its value. Reads only.",
        tags: ["forecast-models"],
        params: z.object({ env: z.string().min(1) }),
        response: { 200: z.object({ models: z.array(record), offer: record }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const [models, offer] = await Promise.all([listModels(req.db, env.id), modelOffer(req.db, env)]);
      return { models: models.map(asRecord), offer: asRecord(offer) };
    },
  );

  app.post(
    "/ontology/:env/forecast-models",
    {
      schema: {
        summary: "Import a forecasting model",
        description:
          "Plugs a model into the project. `source` says where it comes from: `reference` (nothing else to give), " +
          "`service` (with `serviceModel`, the name of one of the open models the model service serves) or `endpoint` (with " +
          "`endpointUrl`, an https address that speaks the contract, and optionally `endpointKeyEnv`). A key is " +
          "never sent here: `endpointKeyEnv` is the NAME of an environment variable an administrator set on the API, " +
          "and it has to start with MODEL_KEY_. `metric` is a measure of the twin; `units` narrows it to some units. " +
          "`step` is hour or day, `historySteps` how much history the model is shown, `horizonSteps` how far it " +
          "forecasts, `minHistoryDays` the history a unit needs to be sent at all (14 by default), `holdHours` how " +
          "long a value holds when its source goes quiet. `companions` are series shown beside the target: `past` " +
          "(a measure of the twin at the same unit, `twin:<measure>`, or one `entity` of a declared series) or " +
          "`known` (the calendar, `calendar:hour` or `calendar:weekday`, which needs `timeZone`). Everything named " +
          "has to be something the project keeps. The model starts as `imported`: nothing was sent anywhere yet. " +
          "Refused with what to correct. Kept in the audit log.",
        tags: ["forecast-models"],
        params: z.object({ env: z.string().min(1) }),
        body: modelDraft,
        response: { 201: z.object({ model: record }), 400: errorEnvelope, 404: errorEnvelope },
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const model = await importModel(req.db, env, userId, req.body);
      await recordAudit(req.db, {
        actorUserId: userId,
        projectId: env.id,
        action: "forecast_model.import",
        resourceType: "forecast_model",
        resourceId: model.key,
        metadata: { label: model.label, source: model.source, metric: model.metric },
      });
      return reply.code(201).send({ model: asRecord(model) });
    },
  );

  app.delete(
    "/ontology/:env/forecast-models/:key",
    {
      schema: {
        summary: "Remove an imported model",
        description: "Removes the model from the project, with its last replay. The series it was shown are not touched. Kept in the audit log.",
        tags: ["forecast-models"],
        params: z.object({ env: z.string().min(1), key }),
        response: { 204: z.null(), 404: errorEnvelope },
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      await removeModel(req.db, env.id, req.params.key);
      await recordAudit(req.db, { actorUserId: userId, projectId: env.id, action: "forecast_model.remove", resourceType: "forecast_model", resourceId: req.params.key, metadata: {} });
      return reply.code(204).send(null);
    },
  );

  app.post(
    "/ontology/:env/forecast-models/:key/verify",
    {
      schema: {
        summary: "Check a model's contract on a sample",
        description:
          "Sends the model a sample, three units as they stand now, and checks what comes back against the contract " +
          "(version 1). The model receives, for each series, its history on a regular grid with its gaps, its " +
          "companion series, the step and the horizon, under opaque labels: never a unit's name or identifier. It " +
          "must give back, for each series and each step of the horizon, a low, a likely and a high value, and " +
          "nothing else. An answer is refused with its reason: a version it does not speak, a series missing or " +
          "unknown, a number of values that is not the horizon, a range out of order, a value the measure cannot " +
          "take. `verification.sent` says what left this server and to where (`to`, `series`, `history`, `horizon`, " +
          "`companions`, `bytes`); `leftOut` lists the units that were not sent, each with its reason (a history " +
          "shorter than the model asks for); `sample` shows the first steps of one forecast. A model that keeps the " +
          "contract becomes `verified`. For the reference nothing leaves the server. Kept in the audit log.",
        tags: ["forecast-models"],
        params: z.object({ env: z.string().min(1), key }),
        response: { 200: z.object({ model: record, verification: record }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const model = await getModel(req.db, env.id, req.params.key);
      const out = await verifyModel(req.db, env, model);
      await recordAudit(req.db, {
        actorUserId: userId,
        projectId: env.id,
        action: "forecast_model.verify",
        resourceType: "forecast_model",
        resourceId: model.key,
        metadata: { ok: out.verification.ok, to: out.verification.sent.to, series: out.verification.sent.series, bytes: out.verification.sent.bytes },
      });
      return { model: asRecord(out.model), verification: asRecord(out.verification) };
    },
  );

  app.post(
    "/ontology/:env/forecast-models/:key/backtest",
    {
      schema: {
        summary: "Replay a model on the last days",
        description:
          `Replays the model over the last \`days\` days (${BACKTEST_DAYS} by default, ${BACKTEST_DAYS_MAX} at most): one origin a day, at ` +
          "the hour of the last whole step. At each origin the model is sent only what was known at that instant " +
          "(the “as known at” read of the kept series), and its forecast is held against what was measured since, " +
          "beside two rules over the very same steps. `backtest.overall` gives the mean absolute error of the " +
          "model (`model`), of “the same hour a week before” (`reference`) and of “the last value holds” (`held`), " +
          "in the measure's own unit, the number of steps compared (`n`: only steps where the model, both rules " +
          "and the measure all have a value) and the share of measures that fell inside the model's range " +
          "(`inside`); `byHorizon` gives the same for each step of the horizon, and `origins` for each origin. " +
          "`verdict` says whether the model does strictly better than the better of the two rules. " +
          "Nothing is trained, and nothing is kept as a forecast: this is a trial run on the past. A model that " +
          "cannot be reached or breaks the contract stops the replay there (`stopped`) and is not counted as tried; " +
          "a replay that runs past two minutes stops and says how far it got (`partial`). Kept in the audit log.",
        tags: ["forecast-models"],
        params: z.object({ env: z.string().min(1), key }),
        body: z.object({ days: z.number().int().min(1).max(BACKTEST_DAYS_MAX).optional() }).default({}),
        response: { 200: z.object({ model: record, backtest: record }), 400: errorEnvelope, 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const model = await getModel(req.db, env.id, req.params.key);
      const out = await backtestModel(req.db, env, model, { days: req.body.days });
      await recordAudit(req.db, {
        actorUserId: userId,
        projectId: env.id,
        action: "forecast_model.backtest",
        resourceType: "forecast_model",
        resourceId: model.key,
        metadata: { days: out.backtest.days, origins: out.backtest.origins.length, n: out.backtest.overall.n, partial: out.backtest.partial },
      });
      return { model: asRecord(out.model), backtest: asRecord(out.backtest) };
    },
  );

  app.post(
    "/ontology/:env/forecast-models/:key/trial",
    {
      schema: {
        summary: "Put a model on trial, or take it off",
        description:
          "On trial, a model runs at fixed hours and each of its forecasts is frozen: written once, with when it was " +
          "made and what the model said of itself, and never modified afterwards (the database refuses any update of " +
          "a frozen forecast). What the two rules said at the same instant, “the same hour a week before” and “the " +
          "last value holds”, is frozen beside it. `on: true` puts the model on trial; it has to have been replayed " +
          `on the past first. \`everyHours\` is its rhythm (${TRIAL_RHYTHMS.join(", ")}; 6 by default): origins are counted from midnight UTC, ` +
          `and a run happens ${TRIAL_AFTER_MINUTES} minutes after its origin, once the hour's data has arrived. A forecast is never made ` +
          `late: past ${TRIAL_LATE_MINUTES} minutes after an origin it is not made at all, since it would have seen the start of its own ` +
          "horizon; `run.missed` says so, and `nextRunAt` says when the next one is due. `on: false` takes the model " +
          "off trial: what it forecast stays frozen, and it makes no more. `standing` is what the display rule says " +
          `of the model now: its frozen forecasts of the last ${DISPLAY_WINDOW_DAYS} days held against what the twin measured since, the ` +
          `three errors over the same steps, and \`shown\`, true only when the model is on trial, at least ${DISPLAY_MIN_STEPS} of its steps ` +
          "have been measured and its error is strictly under the better of the two rules. The reference is never " +
          "shown as a forecast. Kept in the audit log.",
        tags: ["forecast-models"],
        params: z.object({ env: z.string().min(1), key }),
        body: z.object({ on: z.boolean(), everyHours: z.number().int().min(1).max(24).optional() }),
        response: { 200: z.object({ model: record, run: record.nullable(), standing: record, nextRunAt: z.string().nullable() }), 400: errorEnvelope, 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const before = await getModel(req.db, env.id, req.params.key);
      let model = await setTrial(req.db, env, before, req.body.on, req.body.everyHours);
      // On trial at once: the forecast for the origin that is due is made now, when it can still be made honestly.
      const run = req.body.on ? await runTrial(req.db, env, model) : null;
      const standing = await computeStanding(req.db, env, model);
      model = await getModel(req.db, env.id, req.params.key);
      await recordAudit(req.db, {
        actorUserId: userId,
        projectId: env.id,
        action: req.body.on ? "forecast_model.trial_on" : "forecast_model.trial_off",
        resourceType: "forecast_model",
        resourceId: model.key,
        metadata: { everyHours: model.trialEveryHours, frozen: run?.frozen ?? 0 },
      });
      return {
        model: asRecord(model),
        run: run ? asRecord(run) : null,
        standing: asRecord(standing),
        nextRunAt: req.body.on ? nextRunAt(new Date(), model.step, model.trialEveryHours).toISOString() : null,
      };
    },
  );

  app.get(
    "/ontology/:env/forecasts",
    {
      schema: {
        summary: "The forecasts a screen may show for a unit",
        description:
          "For the unit `unit`, the latest frozen forecast of each model the display rule lets through, and nothing " +
          "for any other. A forecast is not a measurement: each one says which model made it (`model`), when " +
          "(`issuedAt`), for which instant (`origin` is the start of the first step; `low`, `likely` and `high` have " +
          "one value per step after it), what its record is (`record.overall`: the model's error beside the two " +
          "rules' over the last days, and `record.why`, the sentence of the rule) and what it was made from " +
          "(`shown`: how many steps of the measure's history the model was shown, and its companion series, each " +
          "`past` or `known` ahead). A model that is not on trial, has " +
          "too few of its forecasts measured, or does not do strictly better than the better of the two rules gives " +
          "nothing here, and neither does the reference: an empty list means no model has earned its place, not " +
          "that nothing is expected to change. Reads only. Aggregate values about a unit, never about a person.",
        tags: ["forecast-models"],
        params: z.object({ env: z.string().min(1) }),
        querystring: z.object({ unit: z.string().uuid() }),
        response: { 200: z.object({ forecasts: z.array(record) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      return { forecasts: (await shownForecasts(req.db, env, req.query.unit)).map(asRecord) };
    },
  );

  app.get(
    "/ontology/:env/forecasts/by-unit",
    {
      schema: {
        summary: "The forecasts a screen may show for a measure, every unit at once",
        description:
          "For the measure `metric`, the latest frozen forecast of each unit, from the models the display rule lets " +
          "through and from no other. It is what lets a map be painted at an hour ahead instead of at the last " +
          "reading. Each entry names its `unit`, the `model` that made it (`key`, `label`), the `step`, the start " +
          "of the first step forecast (`origin`), when it was made (`issuedAt`), and one value per step in `low`, " +
          "`likely` and `high`. The rule is the one of `/forecasts`: a model that is not on trial, has too few of " +
          "its forecasts measured, or does not do strictly better than the better of the two rules gives nothing " +
          "for any unit, and neither does the reference. When two shown models forecast one unit, the one " +
          "imported first is kept. A forecast older than " +
          `${MAP_FORECAST_DAYS} days is not returned: it has no step left ahead. A unit that is absent has no ` +
          "forecast a screen may show: it is not forecast to stay as it is. The record of a model and what it was " +
          "shown are not repeated here: `/forecasts` gives them for one unit. `metric` may also be a formula of the " +
          "project, by the key an alert rule watches it with (`formulas` of `/twin/alert-rules`): `fn:`, `short:` or " +
          "`left:`. One that rests on a forecast comes back in `forecasts`, computed hour by hour on the forecast of " +
          "the model named, with a `note` when it rests on an example of what a hospital has; one that reads measures " +
          "alone comes back in `values`, its value now at each unit. `assumes` says the numbers it takes for granted. " +
          "A formula that was removed or switched off gives nothing. Reads only. Aggregate values about " +
          "a unit, never about a person.",
        tags: ["forecast-models"],
        params: z.object({ env: z.string().min(1) }),
        querystring: z.object({ metric: z.string().trim().min(1).max(200) }),
        response: {
          200: z.object({ metric: z.string(), forecasts: z.array(record), values: z.array(z.object({ unit: z.string(), value: z.number() })).optional(), assumes: z.array(z.string()).optional() }),
          404: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const { metric } = req.query;
      if (watchedOf(metric)) {
        const f = await formulaByUnit(req.db, env.id, metric);
        return { metric, ...f, forecasts: f.forecasts.map(asRecord) };
      }
      return { metric, forecasts: (await shownForecastsOfMetric(req.db, env, metric)).map(asRecord) };
    },
  );

  app.get(
    "/ontology/:env/forecasts/past",
    {
      schema: {
        summary: "What a shown model forecast for a unit, held against what was measured since",
        description:
          "A model on trial forecasts the same hour several times, from closer each time. This holds one forecast " +
          "against the reading for every step (an hour; a day for a model that forecasts by the day) of the last " +
          `\`days\` days (${PAST_DAYS} by default, ${PAST_DAYS_MAX} at most) at the unit \`unit\`, for the model \`model\` (its key). ` +
          "The rule is the same for every step: the latest forecast the model froze at least `lead` hours before " +
          "that step is kept, and its low, likely and high values for that step are held against what the twin " +
          "measured for it. `lead` is counted from a forecast's origin, the end of the history the model was shown " +
          "to make it. It is a whole number of the model's steps, given in hours (a multiple of 24 for a model " +
          "that forecasts by the day), and it stays under the model's horizon. With a model that runs every 6 h " +
          "and a lead of 24, the forecast kept for an hour was made 24 to 29 h before it. `past` names the `model` " +
          "(`key`, `label`), the `metric`, the measure's `unit`, the `step`, the lead in steps (`leadSteps`), how " +
          "often the model runs on trial in hours (`everyHours`), and the window: `from` is the start of its first " +
          "step, `to` the end of its last one, which is the start of the step running now (that step is left out: " +
          "it has not been measured whole). Then one value per step, oldest first, in arrays of the same length: " +
          "`measured`, what the twin measured, read the way the model's score reads it (a reading is in force until " +
          "the next one, and for `holdHours` hours at most; when `holdHours` is null, until the next one, however " +
          "late it comes: a step measured that way is a reading carried forward, and it counts); `low`, `likely` and " +
          "`high`, the forecast kept; `madeBefore`, how many steps before the step that forecast was made; `gap`, " +
          "likely minus measured, above zero when the model forecast too high; `gapShare`, that gap as a share of " +
          "what was measured, where the measure is above zero. `origins` counts the distinct forecasts the kept " +
          "values come from. `summary` gives the figures over the window, counted only on the steps where the " +
          "forecast kept and the measure both have a value (`n`): how many readings fell `inside` the range, " +
          "`above` it and `below` it (the three add up to `n`), `inside` as a share of `n` (`insideShare`), the mean " +
          "of the gap without its sign (`meanGap`), " +
          "the mean of what was measured over the same steps (`meanMeasured`), the first as a share of the second " +
          "(`gapShare`, null when that mean is not above zero), the mean of the signed gap (`bias`, above zero " +
          "when the model forecast too high on average), and the step where the gap was `widest` (`at`, " +
          "`measured`, `likely`, the signed `gap` and its `share` of what was measured). A step with no forecast, " +
          "or with no reading in force, is left out and never filled in: it is null in the arrays, and it does not count in " +
          "`summary`. That is so when no forecast was frozen far enough ahead of the step, when none reaches it, " +
          "and when the forecast kept has a value missing for it: an older forecast is never put in its place. " +
          "`past` is null when the display rule does not let the model through (the rule of `/forecasts`: not on " +
          "trial, too few of its forecasts measured, not strictly better than the better of the two rules, or the " +
          "reference itself): a model that has not earned its place gives a screen nothing, of the past as of " +
          "what is ahead. A lead that is not a whole number of steps, or that reaches the model's horizon, is " +
          "refused (`PAST_REFUSED`, with the reason). Every figure is computed from frozen forecasts and the " +
          "twin's readings, none by a language model. Nothing is written. Aggregate values about a unit, never " +
          "about a person.",
        tags: ["forecast-models"],
        params: z.object({ env: z.string().min(1) }),
        querystring: z.object({
          unit: z.string().uuid(),
          model: key,
          lead: z.coerce.number().int().min(1).max(8064),
          days: z.coerce.number().int().min(1).max(PAST_DAYS_MAX).optional(),
        }),
        response: { 200: z.object({ past: record.nullable() }), 400: errorEnvelope, 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const model = await getModel(req.db, env.id, req.query.model);
      const past = await forecastPast(req.db, env, model, req.query.unit, { leadHours: req.query.lead, days: req.query.days });
      return { past: past ? asRecord(past) : null };
    },
  );

  app.get(
    "/ontology/:env/forecasts/replay",
    {
      schema: {
        summary: "What a shown model saw coming across the network: the crossings of a threshold, and how many it had announced",
        description:
          "The replay a site's card makes for one unit, summed over every unit the model forecasts. `metric` names " +
          "the measure; the model is the first one the display rule shows for it (the rule of `/forecasts`). `op` and " +
          "`threshold` are the threshold replayed: the page gives the ones of the project's alert rule on that " +
          "measure. Each unit is read exactly as `/forecasts/past` reads it (same `lead`, in hours, same window of " +
          `\`days\` days, ${PAST_DAYS} by default, ${PAST_DAYS_MAX} at most), then replayed step by step. A crossing is a step read ` +
          "past the threshold right after a step read on the other side of it: it needs both sides read. It is " +
          "`announced` when the forecast kept for that very step had its likely value past the threshold; " +
          "`unforecast` counts the crossings no forecast was kept for, which are not judged (so `announced` is out " +
          "of `crossings` minus `unforecast`). `notHappened` is the opposite error: the forecast kept passed the " +
          "threshold right after a step where it had not, and the reading for that step did not. `replay` names " +
          "the `model`, the `metric`, the `step`, the lead in steps (`leadSteps`), the window (`from`, `to`), the " +
          "`rule` replayed, and counts: `units`, the units the model froze a forecast for that the window can " +
          "draw on (a unit with no forecast is not in the tally: nothing could have been announced there); " +
          "`unitsRead`, those with a reading; `unitsCrossed`, those that passed the threshold at least once; " +
          "`unitsAlwaysPast`, those past it at every step read, which have no crossing to see coming; then the " +
          `four sums. One tally reads ${REPLAY_UNITS_MAX} units at most: \`capped\` says when more had forecasts, and the figures ` +
          "then cover the first of them only. `replay` is null when no model is shown for the measure. A lead " +
          "that is not a whole number of steps, or that reaches the model's horizon, is refused (`PAST_REFUSED`). " +
          "Every figure is counted from frozen forecasts and the twin's readings, none by a language model. It " +
          "says what was seen coming over a past window, not what will be. Nothing is written. Aggregate values " +
          "about units, never about a person.",
        tags: ["forecast-models"],
        params: z.object({ env: z.string().min(1) }),
        querystring: z.object({
          metric: z.string().min(1).max(120),
          lead: z.coerce.number().int().min(1).max(8064),
          days: z.coerce.number().int().min(1).max(PAST_DAYS_MAX).optional(),
          op: z.enum(["<", ">", ">=", "<=", "=="]),
          threshold: z.coerce.number().finite(),
        }),
        response: { 200: z.object({ replay: record.nullable() }), 400: errorEnvelope, 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const model = (await listModels(req.db, env.id)).find(
        (m) => m.metric === req.query.metric && m.state === "on_trial" && m.source !== "reference" && (m.standing as { shown?: unknown } | null)?.shown === true,
      );
      if (!model) return { replay: null };
      const replay = await networkReplay(req.db, env, model, { op: req.query.op, threshold: req.query.threshold }, { leadHours: req.query.lead, days: req.query.days });
      return { replay: replay ? asRecord(replay) : null };
    },
  );

  app.get(
    "/ontology/:env/forecasts/follows",
    {
      schema: {
        summary: "What follows from a forecast, at a unit and an instant",
        description:
          "A model forecasts one measure. What follows from it (patients beyond the stretchers, nurses needed) is " +
          "not forecast by any model: it is computed by the formulas the project declared as function types, from " +
          "the forecast and from what the twin reads. This runs every active formula that has a name reading the " +
          "measure `metric` ahead, at the unit `unit` and for the instant `at`, and returns one entry per formula, " +
          "in the order of the project's list: its `key` and `label`, the `value` with the likely forecast, `low` " +
          "and `high` with the two ends of the range the model gave (the formula evaluated at each end), what each " +
          "name stood for (`restsOn`: `measured`, a reading of the twin; `forecast`, a shown model's value for " +
          "that instant; `assumed`, a number the project declared with what it stands for; `read`, counted over " +
          "the twin's objects), what was assumed in the institution's words (`assumed`, empty when nothing was), " +
          "and the `formula`. A formula that cannot be run has no figure: `value` is null and `problem` says why " +
          "(no model is shown for the measure at this unit, the forecast does not reach the instant, a reading is " +
          "missing, or the formula asks for an input a screen cannot give). Every figure here is a forecast, not a " +
          "measurement, and none comes from a language model. Reads only. Aggregate values about a unit, never " +
          "about a person.",
        tags: ["forecast-models"],
        params: z.object({ env: z.string().min(1) }),
        querystring: z.object({ unit: z.string().uuid(), metric: z.string().trim().min(1).max(200), at: z.string().datetime() }),
        response: {
          200: z.object({ unit: z.object({ id: z.string(), name: z.string() }), metric: z.string(), at: z.string(), follows: z.array(record) }),
          404: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const reads = functionReads(req.db, env);
      const unit = (await reads.units()).find((u) => u.id === req.query.unit);
      if (!unit) throw NotFound("UNIT_NOT_FOUND", "That unit is not in this project.");
      const { types } = await listFunctionTypes(req.db, env.id);
      const follows = await followsOf(types, unit, req.query.metric, new Date(req.query.at), reads);
      return { unit, metric: req.query.metric, at: req.query.at, follows: follows.map(asRecord) };
    },
  );

  app.get(
    "/ontology/:env/forecasts/options",
    {
      schema: {
        summary: "What each action type would change on a forecast, at a unit and an instant",
        description:
          "A project declares what its establishment can do (action types). This counts each of them on the " +
          "forecast of the measure `metric` at the unit `unit`, for the instant `at`. It is a count, not a run and " +
          "not a forecast of its own: nothing is simulated, and no language model takes part. An action type that " +
          "has a size (capacity, a transfer, a release) names the measure of a site that size is counted in " +
          "(`bounds.measure`): units are added to it, patients are taken from it. The change reaches the forecast " +
          "measure through the twin's own definitions: a measure that is one aggregate over another is made again " +
          "from its two parts, what it is counted over being read as the twin reads it now, since nothing forecasts " +
          "it. `before` is the forecast at that instant as the model gave it (`value`, `low`, `high`) with what " +
          "follows from it (`follows`, as `GET /forecasts/follows` computes it). `options` lists every action " +
          "type that is on and applies at the unit (bounded to no site, or to the unit, one above it or one under " +
          "it; `site`, optional, is the site a map shows for that unit when it is another object of the twin: a " +
          "type bounded to it, or to one above or under it, applies too), in the order of the project's list: its " +
          "`key`, `name`, `effect`, `leadHours`, `approver`, whether " +
          "it would be ready at `at` if it were decided now (`inTime`; null when it declares no delay), its " +
          "`size` here with what it is counted in (`sizeUnit`), where the size comes from (`sizedBy`: the function " +
          "of the project that gave it, run at this unit and instant, in whole units, kept within the type's bounds; " +
          "null: the most its bounds declare, which is then listed in `assumed`), the measure it changes and by " +
          "how much (`changes`), for a transfer the unit it is counted to (`to`: `id`, `name`, `km` in a " +
          "straight line, the `room` counted there and whether on its forecast or its last reading, `roomOn`; " +
          "null for anything else), the forecast measure with the change (`after`: `value`, `low`, `high`, the " +
          "count made at the likely value and at both ends of the model's range), each formula that follows the " +
          "forecast run again on the changed values (`follows`), and what the figures assume, in words " +
          "(`assumed`). An action type that cannot be counted has no figure and says why in `problem`: it names " +
          "no measure, the measure it names is not what the forecast measure is counted from, it has no size, its " +
          "function cannot be read here, it is a transfer and no unit near has room, or it is something only a " +
          "run can apply or the twin does not hold. A transfer goes somewhere: it is counted to the nearest of the " +
          AROUND_MOST +
          " units around that report the measure (as `GET /forecasts/around` reads them) which the type may send " +
          "to (`bounds.to`) and which has room for at least one at `at`. Its size is read there when a function " +
          "gives it, since a transfer is sized where patients arrive, and is never more than the room counted " +
          "there: past it, the size is that room and `sizedBy` is null. Both the unit and that room are listed in " +
          "`assumed`: nothing says the patients would go there. Two transfers never count the same room: one " +
          "listed after another is counted on the room the first leaves. `together` counts at once every option that has a figure and " +
          "would be ready in time (`of`, their keys), and is null when fewer than two are. Options are not " +
          "ranked. When no model is shown for the measure at the unit, or its forecast gives no value for the " +
          "instant, `before` is null, `options` is empty and `problem` says so. Every figure here is a count on " +
          "a forecast, not a measurement. `sets`, optional, names scenarios: sets of action keys a person chose, " +
          "keys separated by commas and sets by `|` (`a,b|a,b,c`; at most " +
          SCENARIO_SETS_MOST +
          " sets of " +
          SCENARIO_ACTIONS_MOST +
          " actions; an empty set is a scenario with no action yet). `scenarios` answers them in the same order, " +
          "and is empty when `sets` is absent. Each counts its actions at once, as `together` does: `of` are " +
          "the actions counted (each has a figure and would be ready by `at` if it were decided now), `left` " +
          "those asked for and left out, each with `why` (no figure, no declared delay, too late, not in the " +
          "list), `after` the forecast measure at `at` with them (null when none is counted: the scenario is " +
          "then the forecast itself), `follows` and `assumed` as above, and `steps` the forecast ahead step " +
          "by step (`at`, `before` as the model gave it, `after` with the actions `ready` by the start of " +
          "that step: an action changes nothing before it can be ready). Scenarios are not ranked and not kept. " +
          "`only`, optional, names action types by key, separated by commas (at most " +
          ONLY_MOST +
          "): `options` then lists those and no other, in the order of the project's list, and `together` counts " +
          "among them alone. It is how the action types an alert rule names (`actionKeys`) are the ones listed when " +
          "that rule raised the alert. The figure of an action is the same with or without `only`: every type is " +
          "still counted, so a transfer left out of the list still leaves less room to the next one. A key that " +
          "names no action type applying at the unit lists nothing; an absent or empty `only` lists every action " +
          "type that applies. " +
          "`zone`, optional, is the clock shifts are read on (an IANA name): with it, `supplies` gives what will " +
          "be missing at the unit as `/supplies` gives it, without its hours, and each scenario carries its own. " +
          "`asOf`, optional, is a moment behind now: the actions are then counted as if they were decided at that " +
          `moment, and what was measured over the ${PAST_PLAN_HOURS} hours after it takes the place of the forecast (`+
          "`before` and every `before` of a step are then readings, with no range). It says what would have come of a " +
          "plan, which is an estimate: the plan did not happen, and what was really done then is already in what was " +
          "measured. Objects and datasets are not kept over time and are read as they stand today; `supplies` is " +
          "empty. " +
          "`events`, optional, sets events on the forecast first, as `GET /forecasts/with-events` does: `before` is then " +
          "the forecast they strike, and every action is counted on what they leave. " +
          "Reads only. Aggregate values about a unit, never about a person.",
        tags: ["forecast-models"],
        params: z.object({ env: z.string().min(1) }),
        querystring: z.object({
          unit: z.string().uuid(),
          metric: z.string().trim().min(1).max(200),
          at: z.string().datetime(),
          site: z.string().uuid().optional(),
          zone: z.string().trim().min(1).max(64).optional(),
          asOf: z.string().datetime().optional(),
          events: z.string().max(800).refine(struckReadable, "An event is its type, how much, and when: type:amount@from or type:amount@from~until, in minutes.").optional(),
          sets: z
            .string()
            .max(4000)
            .regex(SETS_TEXT)
            .refine(setsReadable, "An action is its key, then where it is placed in minutes: key, key@from or key@from~until.")
            .refine((s) => readSets(s).length <= SCENARIO_SETS_MOST && readSets(s).every((set) => set.length <= SCENARIO_ACTIONS_MOST), "Too many scenarios, or too many actions in one.")
            .optional(),
          only: z
            .string()
            .max(2000)
            .regex(/^[a-z0-9,-]*$/)
            .refine((s) => readOnly(s).length <= ONLY_MOST, "Too many action types named.")
            .optional(),
        }),
        response: {
          200: z.object({
            unit: z.object({ id: z.string(), name: z.string() }),
            metric: z.string(),
            at: z.string(),
            before: record.nullable(),
            options: z.array(record),
            together: record.nullable(),
            scenarios: z.array(record),
            supplies: z.array(record),
            problem: z.string().nullable(),
          }),
          404: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const asOf = momentBehind(req.query.asOf);
      const counted = await countOnForecast({
        db: req.db,
        env,
        asOf,
        unitId: req.query.unit,
        site: req.query.site ?? null,
        metric: req.query.metric,
        at: new Date(req.query.at),
        only: readOnly(req.query.only),
        sets: readSets(req.query.sets),
        events: readStruck(req.query.events),
        zone: req.query.zone ? clockNamed(req.query.zone) : undefined,
      });
      if (!counted) throw NotFound("UNIT_NOT_FOUND", "That unit is not in this project.");
      const { unit, options: out, scenarios } = counted;
      return {
        unit,
        metric: req.query.metric,
        at: req.query.at,
        before: out.before ? asRecord(out.before) : null,
        options: out.options.map(asRecord),
        together: out.together ? asRecord(out.together) : null,
        scenarios: scenarios.map(asRecord),
        supplies: counted.supplies.map(asRecord),
        problem: out.problem,
      };
    },
  );

  app.get(
    "/ontology/:env/forecasts/around",
    {
      schema: {
        summary: "Around a unit at the hour of a forecast: the nearest units that report the measure, and the room each has",
        description:
          "A forecast says a unit will be past what it holds at an instant. This reads where there is room at " +
          "that instant (`at`; left out, it is asked about now, and then no forecast is read: room is counted " +
          "on the readings). For the unit `unit` (`here`) and for the " +
          AROUND_MOST +
          " units nearest to it that report the measure `metric` (`units`, nearest first), it gives: `km`, the " +
          "distance in a straight line between their places on the network map (null for the unit itself); " +
          "`now`, the measure as the twin reads it (`value`, `ageSeconds`); `ahead`, what a shown model " +
          "forecasts for the instant `at` (`value`, `low`, `high`, `model`, `issuedAt`; null when no shown " +
          "model forecasts it there, or not for that instant); `over`, what the measure is counted over as the " +
          "twin reads it now (`value`, and `label`, the measure that reads it when the twin defines one); and " +
          "`room`, the whole units left before what the measure is counted over is full, counted on the " +
          "forecast for the instant when there is one and on the last reading otherwise (`roomOn`: " +
          "`forecast` or `measured`). Room is never under zero. It has no figure, and `why` says so, when " +
          "the measure is one count and not a share of anything, when the twin does not define it, or when " +
          "nothing reads what it is counted over. A unit is placed as the network map places it: a site that " +
          "counts one unit is that unit's place. `placed` is false when the unit has no place: its neighbours " +
          "cannot be named, and `units` is empty. `withRoom` counts the neighbours with room for at least " +
          "one. It is a count on readings and on frozen forecasts: no language model takes part, nothing is " +
          "simulated, a distance is not a travel time, what a measure is counted over is not forecast, and " +
          "the order is a reading order, not a recommendation. Reads only. Aggregate values about a unit, " +
          "never about a person.",
        tags: ["forecast-models"],
        params: z.object({ env: z.string().min(1) }),
        querystring: z.object({ unit: z.string().uuid(), metric: z.string().trim().min(1).max(200), at: z.string().datetime().optional() }),
        response: {
          200: z.object({
            unit: z.object({ id: z.string(), name: z.string() }),
            metric: z.string(),
            at: z.string().nullable(),
            here: record,
            placed: z.boolean(),
            units: z.array(record),
            withRoom: z.number(),
          }),
          404: errorEnvelope,
        },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const reads = functionReads(req.db, env);
      const [tree, network, defs] = await Promise.all([getUnitTree(req.db, env.id), getTwinNetwork(req.db, env.id), listTwinMetrics(req.db, env.organizationId)]);
      const node = tree.nodes.find((n) => n.id === req.query.unit);
      if (!node) throw NotFound("UNIT_NOT_FOUND", "That unit is not in this project.");
      const unit = { id: node.id, name: node.name };
      const { placed } = placedOn(network, req.query.metric);
      const out = await aroundOf({ unit, metric: req.query.metric, at: req.query.at ? new Date(req.query.at) : null, defs, placed, reads });
      return { unit, metric: req.query.metric, at: req.query.at ?? null, here: asRecord(out.here), placed: out.placed, units: out.units.map(asRecord), withRoom: out.withRoom };
    },
  );

  app.post(
    "/ontology/:env/forecasts/decisions",
    {
      schema: {
        summary: "Record a decision taken on a forecast: the action a person retained before a forecast peak",
        description:
          "Records that the person asking retained one of the project's action types for a unit, on the forecast " +
          "of a measure at an instant, usually its peak. The body names the unit, the measure, the instant, the " +
          "action type by its key, and `issuedAt`, the time the forecast on the person's screen was made. Every " +
          "figure of the record is counted again by the server, as `GET /forecasts/options` counts it: the " +
          "forecast as the model gave it with what follows from it (`counted.before`), and the action with its " +
          "size, where the size comes from, what is assumed, the forecast measure with it and what follows with it " +
          "(`counted.option`). The caller sends no figure. It is refused when the model has forecast again since " +
          "(409: the figures on screen are no longer those the server would keep), when the step of the forecast " +
          "is over, when the action could not be counted, when it declares no delay, when it would not be ready " +
          "by that instant if it were decided now, or when that action is already recorded for that instant on " +
          "that forecast (409: the same action on a forecast made since is a new decision, and is accepted). " +
          "`from` and `until`, optional, are when the action was placed: in place from one, stopped at the other. Sooner " +
          "than its delay allows, it is recorded from when it can be ready (`startsAt`); not in place at the instant, it " +
          "is refused. `site`, optional, is the site a map shows for the unit, as in " +
          "`/forecasts/options`. Nothing was run: this is not a decision on a tested option (`/decisions`). A " +
          "decision is never edited, only closed, and nothing is triggered in the establishment's systems.",
        tags: ["forecast-models"],
        params: z.object({ env: z.string().min(1) }),
        body: z.object({
          unit: z.string().uuid(),
          metric: z.string().trim().min(1).max(200),
          at: z.string().datetime(),
          site: z.string().uuid().optional(),
          action: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
          issuedAt: z.string().datetime(),
          from: z.string().datetime().nullable().default(null),
          until: z.string().datetime().nullable().default(null),
          note: z.string().trim().max(1000).nullable().default(null),
        }),
        response: { 201: z.custom<ForecastDecision>((v) => typeof v === "object" && v !== null), 400: errorEnvelope, 404: errorEnvelope, 409: errorEnvelope },
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const reads = functionReads(req.db, env);
      const [tree, actions, functions, defs] = await Promise.all([
        getUnitTree(req.db, env.id),
        listActionTypes(req.db, env.id),
        listFunctionTypes(req.db, env.id).then((r) => r.types),
        listTwinMetrics(req.db, env.organizationId),
      ]);
      const node = tree.nodes.find((n) => n.id === req.body.unit);
      if (!node) throw NotFound("UNIT_NOT_FOUND", "That unit is not in this project.");
      const unit = { id: node.id, name: node.name };
      const around = unitsAround(tree.nodes, unit.id);
      if (req.body.site) for (const id of unitsAround(tree.nodes, req.body.site)) around.add(id);
      const at = new Date(req.body.at);
      const now = new Date();
      // The same count the page showed, made again: what is kept is what the server finds, not what a browser says it saw.
      const [options, forecast] = await Promise.all([
        optionsOf({ actions, functions, defs, unit, around, metric: req.body.metric, at, reads, receivers: receiversOf({ db: req.db, environmentId: env.id, nodes: tree.nodes, defs, unit, metric: req.body.metric, at, reads }), now }),
        reads.forecast(unit.id, req.body.metric),
      ]);
      const draft = draftForecastDecision({ options, forecast, action: req.body.action, seen: req.body.issuedAt, at, now, from: req.body.from ? new Date(req.body.from) : null, until: req.body.until ? new Date(req.body.until) : null });
      const def = defs.find((d) => d.key === req.body.metric);
      const decision = await insertForecastDecision(req.db, {
        projectId: env.id,
        userId,
        unit,
        metric: { key: req.body.metric, label: def?.label ?? req.body.metric, unit: def?.unit ?? "number" },
        note: req.body.note || null,
        draft,
      });
      await recordAudit(req.db, {
        actorUserId: userId,
        projectId: env.id,
        action: "forecast_decision.record",
        resourceType: "forecast_decision",
        resourceId: decision.id,
        metadata: { unit: unit.id, metric: req.body.metric, action: draft.action.key, aimedAt: draft.aimedAt },
      });
      return reply.code(201).send(decision);
    },
  );

  app.get(
    "/ontology/:env/forecasts/decisions",
    {
      schema: {
        summary: "The decisions taken on the forecasts of a unit, most recent first",
        description:
          "Each decision carries the unit, the measure, the instant it was taken for, the forecast it was counted " +
          "on, the action retained with its delay and who can approve it, what the server counted when it was " +
          "recorded (`counted`), who recorded it and when, and `readyAt`, the decision plus the action's delay. " +
          "`measured` is what the twin held of the measure when the instant came: the reading in force then and " +
          "the time it was written down. It is null until the instant has come and when nothing was kept. What " +
          "was measured is set beside what was expected and never subtracted from it: a change measured after a " +
          "decision is not its effect. The latest " +
          FORECAST_DECISIONS_LISTED +
          " are listed.",
        tags: ["forecast-models"],
        params: z.object({ env: z.string().min(1) }),
        querystring: z.object({ unit: z.string().uuid() }),
        response: { 200: z.object({ decisions: z.array(z.custom<ForecastDecision>((v) => typeof v === "object" && v !== null)) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      return { decisions: await listForecastDecisions(req.db, env.id, req.query.unit) };
    },
  );

  app.post(
    "/ontology/:env/forecasts/decisions/:id/close",
    {
      schema: {
        summary: "Close a decision taken on a forecast: it is no longer followed",
        description:
          "Says that the person asking has read what was measured and that the decision is over. It stays in " +
          "`GET /forecasts/decisions` with `closedAt`, and a page no longer puts it in front. What it recorded " +
          "(the forecast, the action, the figures, who decided) is not changed, and closing one already closed " +
          "changes nothing. Nothing is triggered in the establishment's systems.",
        tags: ["forecast-models"],
        params: z.object({ env: z.string().min(1), id: z.string().uuid() }),
        body: z.object({}).nullish(),
        response: { 200: z.custom<ForecastDecision>((v) => typeof v === "object" && v !== null), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const closed = await closeForecastDecision(req.db, env.id, req.params.id, userId);
      await recordAudit(req.db, {
        actorUserId: userId,
        projectId: env.id,
        action: "forecast_decision.close",
        resourceType: "forecast_decision",
        resourceId: closed.id,
        metadata: { unit: closed.unit.id, metric: closed.metric.key, action: closed.action.key },
      });
      return closed;
    },
  );

  const keptScenario = z.custom<KeptScenario>((v) => typeof v === "object" && v !== null);

  app.post(
    "/ontology/:env/forecasts/scenarios",
    {
      schema: {
        summary: "Keep a scenario: the actions a person set against a forecast peak, to find them again",
        description:
          "Keeps, for a unit and a measure, the list of action types a person built in Scenario mode. The body " +
          "names the unit, the measure and the action types by their key, in the order they were added. What is " +
          "kept is that list, with the names of the day, and no figure: a kept scenario is not a result. Opening " +
          "it has it counted again on the forecast of the moment (`GET /forecasts/options` with `sets`). It is " +
          "not a decision (`/forecasts/decisions`): nothing was retained. The same actions kept again for the " +
          "same unit and measure give back the scenario already kept, with 200 in place of 201. Refused when the " +
          "list is empty (a scenario with no action is the forecast itself), holds more than " +
          SCENARIO_ACTIONS_MOST +
          " actions, or names a key that is not an action type of the project (400), and when the unit is not in " +
          "the project (404). Aggregated data only.",
        tags: ["forecast-models"],
        params: z.object({ env: z.string().min(1) }),
        body: z.object({
          unit: z.string().uuid(),
          metric: z.string().min(1).max(200),
          actions: z.array(z.string().min(1).max(200)).min(1).max(SCENARIO_ACTIONS_MOST * 2),
        }),
        response: { 200: keptScenario, 201: keptScenario, 400: errorEnvelope, 404: errorEnvelope },
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const [tree, types, defs] = await Promise.all([getUnitTree(req.db, env.id), listActionTypes(req.db, env.id), listTwinMetrics(req.db, env.organizationId)]);
      const node = tree.nodes.find((n) => n.id === req.body.unit);
      if (!node) throw NotFound("UNIT_NOT_FOUND", "That unit is not in this project.");
      const actions = draftKeptScenario(req.body.actions, types);
      const { scenario, created } = await keepScenario(req.db, {
        projectId: env.id,
        userId,
        unit: { id: node.id, name: node.name },
        metric: { key: req.body.metric, label: defs.find((d) => d.key === req.body.metric)?.label ?? req.body.metric },
        actions,
      });
      if (created) {
        await recordAudit(req.db, {
          actorUserId: userId,
          projectId: env.id,
          action: "forecast_scenario.keep",
          resourceType: "forecast_scenario",
          resourceId: scenario.id,
          metadata: { unit: node.id, metric: req.body.metric, actions: actions.map((a) => a.key) },
        });
      }
      return reply.code(created ? 201 : 200).send(scenario);
    },
  );

  app.get(
    "/ontology/:env/forecasts/scenarios",
    {
      schema: {
        summary: "The scenarios kept for a unit on a measure, most recent first",
        description:
          "Each kept scenario carries the unit, the measure, its actions in the order they were added, with the " +
          "name each had when it was kept, who kept it and when. It carries no figure: the page that opens one " +
          "asks for it to be counted on the forecast of the moment. An action type removed or renamed since stays " +
          "listed under the name it had. The latest " +
          KEPT_SCENARIOS_LISTED +
          " are listed.",
        tags: ["forecast-models"],
        params: z.object({ env: z.string().min(1) }),
        querystring: z.object({ unit: z.string().uuid(), metric: z.string().min(1).max(200) }),
        response: { 200: z.object({ scenarios: z.array(keptScenario) }), 404: errorEnvelope },
      },
    },
    async (req) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      return { scenarios: await listKeptScenarios(req.db, env.id, req.query.unit, req.query.metric) };
    },
  );

  app.delete(
    "/ontology/:env/forecasts/scenarios/:id",
    {
      schema: {
        summary: "Remove a kept scenario",
        description:
          "Removes one kept scenario of the project. Nothing else goes with it: a kept scenario is a list of " +
          "actions, and the decisions recorded by applying it are separate records that stay. 404 when the " +
          "project keeps no scenario by that identifier.",
        tags: ["forecast-models"],
        params: z.object({ env: z.string().min(1), id: z.string().uuid() }),
        response: { 204: z.null(), 404: errorEnvelope },
      },
    },
    async (req, reply) => {
      const userId = await requireUserId(req);
      const env = await resolveEnvironment(req.db, userId, req.params.env);
      const was = await removeKeptScenario(req.db, env.id, req.params.id);
      if (!was) throw NotFound("SCENARIO_NOT_FOUND", "This project keeps no scenario by that identifier.");
      await recordAudit(req.db, { actorUserId: userId, projectId: env.id, action: "forecast_scenario.remove", resourceType: "forecast_scenario", resourceId: req.params.id, metadata: { unit: was.unitId, metric: was.metric } });
      return reply.code(204).send(null);
    },
  );
};

export default forecastModelRoutes;
