import Anthropic from "@anthropic-ai/sdk";

import { ANALYST_MODELS, analystModelFrom } from "../lib/config.js";
import { AppError, BadRequest } from "../lib/errors.js";
import { withClaudeKey } from "./claude-key.js";

// ---------------------------------------------------------------------------
// The models a person may choose from, whoever makes them.
//
// A provider is offered when an administrator gave the server what it needs: a
// key, and the names of the models allowed. The names are a setting and not a
// list in the code for two reasons: providers rename their models more often
// than this file is read, and which model may see a hospital's columns is the
// institution's choice, not ours.
//
// A key never comes back to the browser: the screen only learns whether a
// provider is ready. The Claude key can be pasted in Admin (`claude-key.ts`);
// the others are variables of the server.
//
// Two ways of asking cover every provider here: Anthropic's own, and the chat
// completions format the others all answer to, a model run inside the
// hospital included. Both are asked for JSON that follows a schema.
// ---------------------------------------------------------------------------

export type ProviderId = "anthropic" | "openai" | "google" | "mistral" | "own";

export interface Provider {
  id: ProviderId;
  label: string;
  ready: boolean;
  /** What is missing, in words an administrator can act on; null when ready. */
  why: string | null;
  models: { id: string; label: string }[];
}

interface Compatible {
  id: Exclude<ProviderId, "anthropic">;
  label: string;
  /** Null for the institution's own model, whose address is a setting. */
  url: string | null;
  key: string;
  models: string;
}

const COMPATIBLE: Compatible[] = [
  { id: "openai", label: "OpenAI", url: "https://api.openai.com/v1", key: "OPENAI_API_KEY", models: "OPENAI_MODELS" },
  { id: "google", label: "Google", url: "https://generativelanguage.googleapis.com/v1beta/openai", key: "GEMINI_API_KEY", models: "GEMINI_MODELS" },
  { id: "mistral", label: "Mistral", url: "https://api.mistral.ai/v1", key: "MISTRAL_API_KEY", models: "MISTRAL_MODELS" },
  { id: "own", label: "Your own model", url: null, key: "OWN_MODEL_KEY", models: "OWN_MODELS" },
];

export type Env = Record<string, string | undefined>;
const read = (env: Env, name: string) => (env[name] ?? "").trim();
const names = (raw: string) => [...new Set(raw.split(",").map((s) => s.trim()).filter(Boolean))];

/** "claude-haiku-5-5" as a person says it: "Claude Haiku 5.5". */
const claudeLabel = (id: string) =>
  id.replace(/-(\d+)-(\d+)$/, " $1.$2").split(/[- ]/).map((w) => w[0]!.toUpperCase() + w.slice(1)).join(" ");

export function providers(env: Env = withClaudeKey()): Provider[] {
  const key = read(env, "ANTHROPIC_API_KEY");
  return [
    {
      id: "anthropic",
      label: "Anthropic",
      ready: key !== "",
      why: key ? null : "Needs a Claude key, pasted in Admin, under API keys.",
      models: ANALYST_MODELS.map((m) => ({ id: `anthropic/${m}`, label: claudeLabel(m) })),
    },
    ...COMPATIBLE.map((p): Provider => {
      const models = names(read(env, p.models));
      const missing = [
        ...(p.url === null ? (read(env, "OWN_MODEL_URL") ? [] : ["OWN_MODEL_URL"]) : read(env, p.key) ? [] : [p.key]),
        ...(models.length ? [] : [p.models]),
      ];
      return {
        id: p.id,
        label: p.label,
        ready: missing.length === 0,
        why: missing.length ? `Needs ${missing.join(" and ")} on the server.` : null,
        models: models.map((m) => ({ id: `${p.id}/${m}`, label: m })),
      };
    }),
  ];
}

/**
 * The model used when nobody chose one: the analyst's when Anthropic is ready,
 * else the first a ready provider allows. Null when none is ready.
 *
 * A mistyped `ANALYST_MODEL` is not replaced by the dearest model behind an
 * administrator's back: Anthropic is then left for a person to choose.
 */
export function defaultModel(env: Env = withClaudeKey()): string | null {
  const ready = providers(env).filter((p) => p.ready);
  const asked = analystModelFrom(env.ANALYST_MODEL);
  if (ready.some((p) => p.id === "anthropic") && asked.refused === null) return `anthropic/${asked.model}`;
  return ready.find((p) => p.id !== "anthropic")?.models[0]?.id ?? null;
}

export interface JsonAsk {
  system: string;
  user: string;
  /** What changes from one turn of a conversation to the next. Apart from `user`, which stays the same and is then billed once. */
  talk?: string;
  /** How long it may think; only Anthropic's models take it. */
  effort?: "low" | "medium";
  /** A strict JSON schema: every property required, nothing additional. */
  schema: { name: string; schema: Record<string, unknown> };
}
export interface JsonAnswer {
  data: unknown;
  model: string;
  inputTokens: number;
  outputTokens: number;
}

const TIMEOUT_MS = 60_000;
const failed = (says: string, status = 502) => new AppError("MODEL_FAILED", says, status);

function parse(text: string, label: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw failed(`${label} did not answer in the form it was asked for. Nothing changed.`);
  }
}

/** What went wrong at a provider, in words a person can act on. The provider's own message is never repeated: it can quote the request. */
function refusal(label: string, status: number | undefined): AppError {
  if (status === 401 || status === 403) return failed(`${label} refused the server's key. An administrator has to check it.`);
  if (status === 402) return failed(`The ${label} account has no credit left. An administrator has to add some.`);
  if (status === 404) return failed(`${label} does not know this model. An administrator has to check its name.`);
  if (status === 429) return failed(`${label} is being asked too much, or its account has no credit left. Try again in a minute.`, 429);
  if (status === undefined) return failed(`${label} could not be reached. Nothing changed.`);
  return failed(`${label} returned an error (${status}). Nothing changed.`);
}

/** Ask one model for JSON. Only a model of the list can be asked, and only when its provider is ready. */
export async function askForJson(id: string, ask: JsonAsk, env: Env = withClaudeKey(), http: typeof fetch = fetch): Promise<JsonAnswer> {
  const provider = providers(env).find((p) => p.models.some((m) => m.id === id));
  if (!provider) throw BadRequest("MODEL_UNKNOWN", "This model is not one this server may use.");
  if (!provider.ready) throw new AppError("MODEL_NOT_READY", provider.why ?? "This model is not ready.", 503);
  const model = id.slice(provider.id.length + 1);

  if (provider.id === "anthropic") {
    const client = new Anthropic({ apiKey: read(env, "ANTHROPIC_API_KEY"), timeout: TIMEOUT_MS, maxRetries: 1, fetch: http });
    try {
      const res = await client.messages.create({
        model,
        max_tokens: 8000,
        output_config: { effort: ask.effort ?? "low", format: { type: "json_schema", schema: ask.schema.schema } },
        system: ask.system,
        messages: [{ role: "user", content: ask.talk === undefined ? ask.user : [{ type: "text", text: ask.user, cache_control: { type: "ephemeral" } }, { type: "text", text: ask.talk }] }],
      });
      if (res.stop_reason === "refusal") throw failed("The model declined this request. Nothing changed.");
      if (res.stop_reason === "max_tokens") throw failed("The answer was too long for one reading. Nothing changed.");
      const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
      return { data: parse(text, provider.label), model: res.model, inputTokens: res.usage.input_tokens + (res.usage.cache_read_input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0), outputTokens: res.usage.output_tokens };
    } catch (err) {
      if (err instanceof Anthropic.APIError) throw refusal(provider.label, /credit balance/i.test(err.message) ? 402 : err.status);
      throw err;
    }
  }

  const how = COMPATIBLE.find((p) => p.id === provider.id)!;
  const base = (how.url ?? read(env, "OWN_MODEL_URL")).replace(/\/+$/, "");
  const key = read(env, how.key);
  let res: Response;
  try {
    res = await http(`${base}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: ask.system },
          { role: "user", content: ask.talk === undefined ? ask.user : `${ask.user}\n${ask.talk}` },
        ],
        response_format: { type: "json_schema", json_schema: { name: ask.schema.name, strict: true, schema: ask.schema.schema } },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      // A redirect could carry the key and the request to another address.
      redirect: "error",
    });
  } catch {
    throw refusal(provider.label, undefined);
  }
  if (!res.ok) throw refusal(provider.label, res.status);
  const body = (await res.json().catch(() => null)) as {
    model?: string;
    choices?: { message?: { content?: string | null; refusal?: string | null } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  } | null;
  const message = body?.choices?.[0]?.message;
  if (message?.refusal) throw failed("The model declined this request. Nothing changed.");
  return {
    data: parse(message?.content ?? "", provider.label),
    model: body?.model ?? model,
    inputTokens: body?.usage?.prompt_tokens ?? 0,
    outputTokens: body?.usage?.completion_tokens ?? 0,
  };
}
