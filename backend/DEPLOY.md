# Obscyro backend — production deploy runbook

## Services (Railway recommended)

1. **Postgres** — provision a Railway Postgres plugin; copy `DATABASE_URL`.
2. **Backend** (this folder) — deploy with `backend/Dockerfile` + `railway.json`.
3. **NLP service** (`nlp-service/`) — deploy separately; set `NLP_SERVICE_URL` on the backend.
4. **Simulation service** (`simulation-service/`) — deploy separately; set `SIM_SERVICE_URL` on the backend. Optional: when unset, the ML `/simulate` route falls back to the in-process mechanistic SEIR baseline.
5. **Model service** (`model-service/`) — deploy separately; set `MODEL_SERVICE_URL` on the backend. Optional: when unset, imported forecasting models run on the built-in reference only, and the Studio says so. See [Model service](#model-service) below.

## Backend environment variables

| Variable | Example |
|----------|---------|
| `DATABASE_URL` | `postgresql://...` from Railway Postgres |
| `PORT` | `4000` |
| `HOST` | `0.0.0.0` |
| `NLP_SERVICE_URL` | `https://your-nlp.up.railway.app` |
| `SIM_SERVICE_URL` | `https://your-sim.up.railway.app` (optional; falls back to in-process mechanistic SEIR when unset) |
| `PUBLIC_API_URL` | `https://your-api.up.railway.app` (used in webhook URLs) |
| `CORS_ORIGINS` | `https://obscyro.vercel.app,https://obscyro.com` |
| `ANTHROPIC_API_KEY` | Claude API key (optional). A key pasted in the Studio (Admin, API keys) is used instead, at once and without a restart; it is kept encrypted with a secret derived from the password in `DATABASE_URL`, so paste it again if that password changes. The analyst (the Analyst panel of the Network page, and the Analyst button of the other pages) reads the twin through it. Unset: the analyst is off and says so; nothing else depends on it. The Investigate tab of that panel searches the web through the same key: it needs no variable of its own, but web search must be allowed for the organisation in the Claude Console (it is by default), and it is billed per search on top of tokens. See `docs/analyst.md` |
| `ANALYST_MODEL` | Optional. The Claude model the analyst runs on: `claude-opus-5-5` (the default when unset), `claude-sonnet-5-5` or `claude-haiku-5-5`, which cost less per question. Any other value switches the analyst off, and it says which value it was given: it never falls back on another model. The whole set of reference questions has passed on `claude-haiku-5-5`; `claude-sonnet-5-5` has never been replayed, so replay them before relying on it. Read at start-up: restart the service after changing it. See `docs/analyst.md` |
| `OPENAI_API_KEY` + `OPENAI_MODELS` | Optional. OpenAI models a person may choose on the Data page: the key, and the names of the models allowed, separated by commas. Both are needed. Read when a question is asked; Railway restarts the service when they change |
| `GEMINI_API_KEY` + `GEMINI_MODELS` | The same, for Google |
| `MISTRAL_API_KEY` + `MISTRAL_MODELS` | The same, for Mistral |
| `OWN_MODEL_URL` + `OWN_MODELS` | A model the institution runs itself, behind the chat completions format: its address up to `/v1` and the names allowed. `OWN_MODEL_KEY` only if it asks for a key |

### Optional feature tunables (safe defaults; override only to tune)

| Variable | Default | Purpose |
|----------|---------|---------|
| `TWIN_SSE_INTERVAL_MS` | `5000` | Live twin SSE recompute cadence |
| `METRICS_SSE_INTERVAL_MS` | `5000` | Live metrics SSE recompute cadence |
| `SSE_HEARTBEAT_MS` | `15000` | SSE keep-alive heartbeat cadence |
| `SSE_RETRY_MS` | `3000` | Client reconnect backoff hint (`retry:`) |
| `LIST_DEFAULT_LIMIT` | `100` | Default page size for list endpoints |
| `LIST_MAX_LIMIT` | `500` | Hard ceiling for list page size |
| `ROLLUP_INSTANCE_CAP` | `50000` | Max rows loaded for rollups/clones/scans |
| `TWIN_HISTORY_DISABLED` | _(unset)_ | Set to `1` to stop writing down each unit's measures every five minutes (`app.twin_reading`). What was kept stays; the history stops growing |
| `SIM_MAX_RUNS` | `200` | Monte-Carlo simulation run ceiling |
| `SIM_SERVICE_URL` | _(unset)_ | Hybrid ML simulation-service base URL; falls back to mechanistic SEIR when unset |
| `SIM_SERVICE_TIMEOUT_MS` | `300000` | Upstream timeout for simulation-service calls |
| `MODEL_SERVICE_URL` | _(unset)_ | Base URL of the model service (`model-service/`), which serves open forecasting models behind the forecast contract, each under its own name. On Railway, its private address: `http://<service-name>.railway.internal:8080`. When unset, imported models run on the built-in reference only, and the Studio says so |
| `MODEL_TIMEOUT_MS` | `60000` | How long one forecast asked of a model may take, served or hosted elsewhere |
| `FORECAST_TRIALS_DISABLED` | _(unset)_ | Set to `1` to stop the clock that runs the imported models on trial every five minutes. Forecasts already frozen (`app.forecast_issued`) stay; no new one is made |
| `MODEL_KEY_<NAME>` | _(unset)_ | The key of a model hosted at an outside address. An imported model names the variable (`MODEL_KEY_ACME`), never the key; no other variable of the server can be sent to a model. Set by an administrator |
| `SIM_DEFAULT_GRAPH` | _(unset)_ | Optional default model-DAG JSON for ML `/simulate` |
| `DQ_ANOMALY_ENABLED` | `true` | Enable L6 statistical anomaly layer |
| `DQ_IQR_K` | `3.0` | Tukey IQR fence multiplier (L6) |
| `DQ_ZSCORE_THRESHOLD` | `5.0` | Robust z-score threshold (L6) |
| `DQ_ANOMALY_MIN_SAMPLE` | `12` | Min same-type samples before L6 runs |

> Migrations: run `npm run migrate` after deploy to apply `019_production_hardening.sql`
> (twin alert de-duplication index, incremental-scan cursor table, score-spec default
> column, and hot-query indexes).

## Model service

`model-service/` serves open forecasting models that are already trained (first one: Chronos-2, under the name `chronos-2`). It is a service of its own: it has no database, is given no database address, and is only ever called by the backend.

Creating it is an administrator's gesture, done once:

1. Add a service to the Railway project, connected to this repository, branch `main`, with **root directory `model-service`**. Leave the config file path and the Dockerfile path empty: the `railway.json` and the `Dockerfile` of the folder are found on their own.
2. Set its variables (table below). `PORT=8080` is the only one it needs.
3. **Do not give it a public domain.** The backend reaches it on the private network, and nothing else should.
4. On the backend service, set `MODEL_SERVICE_URL=http://<service-name>.railway.internal:8080`, then redeploy the backend.

The service is rebuilt only when a file under `model-service/` changes (`watchPatterns` in its `railway.json`): a push that touches nothing there leaves it running. Without that, every push restarted it, and a forecast asked at that moment was lost.

The first build fetches the weights of every model of `model-service/models.json` (about 480 MB for Chronos-2) and bakes them into the image; a container that starts fetches nothing. The service needs about 2 GB of memory with Chronos-2 loaded. Its health check (`/health`) answers 503 until every model is loaded, so a deploy that cannot forecast does not replace one that can.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | _(set by the host)_ | The port the service listens on. Set it to `8080` on Railway, so that the private address above is stable |
| `MODEL_THREADS` | `4` | Processor threads a model computes with. A container sees every processor of its host but is given a few: raise it only to the number of processors the service really has |
| `MODEL_DIR` | `/models` in the image | Where the weights are kept. Set by the image; there is no reason to change it on the host |

It takes no key and no secret. To add a model, see `model-service/README.md`.

## Frontend (Vercel)

Set `NEXT_PUBLIC_API_URL` to the backend public URL (same as `PUBLIC_API_URL`).

## First-time database setup (fresh SNOMED import)

Run from a machine with network access to production Postgres and the RF2 files in `backend/data/snomed/`:

```bash
cd backend
cp .env.example .env   # set DATABASE_URL to production

npm run migrate
# Migrations 001–009 including auth, ingestion, ontology

# Full SNOMED RF2 import (hours, ~multi-GB)
npm run import:snomed

npm run build:tc
```

## Embeddings (NLP service)

Point `nlp-service/.env` at the same `DATABASE_URL`, then:

```bash
cd nlp-service
pip install -r requirements.txt
python scripts/populate_embeddings.py --language en --drop-index --create-index
```

Full INT descriptions take hours. `/v1/extract/concepts` requires populated `snomed.description_embeddings`.

## Studio account

Migration `007_auth_login_keys.sql` seeds:

- Email: `victormorency7@gmail.com`
- Access code: `Normalize120$` (change via SQL `crypt()` after deploy)

Sign in at `/sign-in`, then **Create API key** from the platform (full secret shown once).

## Verify

```bash
curl https://your-api/health
curl https://your-api/v1/health
curl -X POST https://your-api/v1/login \
  -H "Content-Type: application/json" \
  -d '{"email":"victormorency7@gmail.com","code":"Normalize120$"}'
```
