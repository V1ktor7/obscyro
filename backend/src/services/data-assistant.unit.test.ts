import assert from "node:assert/strict";
import { test } from "node:test";

import Fastify from "fastify";
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from "fastify-type-provider-zod";

import dataAssistantRoutes from "../routes/data-assistant.js";
import { askForJson, defaultModel, providers, type JsonAsk } from "./ai-models.js";
import { hold, propose, shown, type ColumnIn } from "./data-assistant.js";

const col = (over: Partial<ColumnIn> & { name: string }): ColumnIn => ({
  kind: "code", rows: 50, filled: 50, distinct: 3, shapes: [], codes: [], locked: false, state: "in", label: over.name, role: "category", group: null, means: [], ...over,
});
const ask: JsonAsk = { system: "s", user: "u", schema: { name: "mapping", schema: { type: "object" } } };

test("a provider is ready with its key and its models, and says what is missing otherwise", () => {
  const list = providers({ OPENAI_API_KEY: "k", OPENAI_MODELS: "a, b ,a", MISTRAL_API_KEY: "k", OWN_MODEL_URL: "http://gpu/v1", OWN_MODELS: "open" });
  const of = (id: string) => list.find((p) => p.id === id)!;
  assert.deepEqual(of("openai").models.map((m) => m.id), ["openai/a", "openai/b"]);
  assert.equal(of("openai").ready, true);
  assert.equal(of("own").ready, true, "a model inside the hospital may need no key");
  assert.match(of("mistral").why!, /MISTRAL_MODELS/);
  assert.match(of("google").why!, /GEMINI_API_KEY and GEMINI_MODELS/);
  assert.match(of("anthropic").why!, /Needs a Claude key/);
  assert.equal(JSON.stringify(list).includes('"k"'), false, "no key in what the screen reads");
});

test("the default is the analyst's model, never the dearest one behind a slip", () => {
  assert.equal(defaultModel({ ANTHROPIC_API_KEY: "k", ANALYST_MODEL: "claude-haiku-5-5" }), "anthropic/claude-haiku-5-5");
  assert.equal(defaultModel({ ANTHROPIC_API_KEY: "k", ANALYST_MODEL: "claude-haiku" }), null);
  assert.equal(defaultModel({ OPENAI_API_KEY: "k", OPENAI_MODELS: "a" }), "openai/a");
  assert.equal(defaultModel({}), null);
});

test("only a listed model of a ready provider is asked", async () => {
  const never = (async () => assert.fail("no call")) as unknown as typeof fetch;
  await assert.rejects(askForJson("openai/other", ask, { OPENAI_API_KEY: "k", OPENAI_MODELS: "a" }, never), /not one this server may use/);
  await assert.rejects(askForJson("anthropic/claude-haiku-5-5", ask, {}, never), /Needs a Claude key/);
});

test("the chat completions format: address, key, schema, and what comes back", async () => {
  let sent: { url: string; init: RequestInit } | null = null;
  const http = (async (url: string, init: RequestInit) => {
    sent = { url, init };
    return new Response(JSON.stringify({ model: "a-1", choices: [{ message: { content: '{"ok":1}' } }], usage: { prompt_tokens: 7, completion_tokens: 2 } }));
  }) as unknown as typeof fetch;
  const res = await askForJson("mistral/a", ask, { MISTRAL_API_KEY: "k", MISTRAL_MODELS: "a" }, http);
  assert.deepEqual(res, { data: { ok: 1 }, model: "a-1", inputTokens: 7, outputTokens: 2 });
  assert.equal(sent!.url, "https://api.mistral.ai/v1/chat/completions");
  assert.equal((sent!.init.headers as Record<string, string>).authorization, "Bearer k");
  assert.equal(JSON.parse(sent!.init.body as string).response_format.json_schema.strict, true);
});

test("a provider's error is said in our words, without its message", async () => {
  const http = (async () => new Response("secret detail", { status: 401 })) as unknown as typeof fetch;
  await assert.rejects(askForJson("openai/a", ask, { OPENAI_API_KEY: "k", OPENAI_MODELS: "a" }, http), (e: Error) => /refused the server's key/.test(e.message) && !e.message.includes("secret"));
});

test("Anthropic is asked for the same JSON", async () => {
  let body: Record<string, unknown> = {};
  const http = (async (_: unknown, init: RequestInit) => {
    body = JSON.parse(init.body as string);
    return new Response(
      JSON.stringify({ id: "m", type: "message", role: "assistant", model: "claude-haiku-5-5", stop_reason: "end_turn", stop_sequence: null, content: [{ type: "text", text: '{"ok":1}' }], usage: { input_tokens: 5, output_tokens: 1 } }),
      { headers: { "content-type": "application/json" } },
    );
  }) as unknown as typeof fetch;
  const res = await askForJson("anthropic/claude-haiku-5-5", ask, { ANTHROPIC_API_KEY: "k" }, http);
  assert.deepEqual(res.data, { ok: 1 });
  assert.equal((body.output_config as { format: { type: string } }).format.type, "json_schema");
});

test("what a model is shown: shapes, shared codes, and a locked column by its name alone", () => {
  const s = JSON.stringify(shown(col({ name: "motif", shapes: ["Tremblay 514"], codes: [{ code: "CH", rows: 9 }, { code: "Gagnon", rows: 1 }], means: [{ code: "Gagnon", means: "x" }] })));
  assert.match(s, /Xxxxxxxx 000/);
  assert.match(s, /"CH"/);
  assert.equal(/Tremblay|514|Gagnon/.test(s), false);
  assert.deepEqual(shown(col({ name: "nom", locked: true, shapes: ["Marie"], codes: [{ code: "Marie", rows: 9 }] })), { column: "nom", locked: true });
});

test("an answer is held against the columns: invented, locked, impossible or unknown is dropped", () => {
  const columns = [
    col({ name: "dx", codes: [{ code: "IRA", rows: 9 }, { code: "ZZ", rows: 2 }] }),
    col({ name: "nom", locked: true }),
    col({ name: "arrivee", kind: "date", role: "when", group: "day" }),
    col({ name: "statut", state: "out" }),
  ];
  const set = { action: "set", label: null, role: null, group: null, means: [] };
  const got = hold(
    {
      cannot: null,
      changes: [
        { ...set, column: "dx", label: " Diagnosis ", role: "number", group: "day", means: [{ code: "IRA", means: "Respiratory infection" }, { code: "ZZ", means: "x" }, { code: "nope", means: "x" }] },
        { ...set, column: "nom", action: "put_back" },
        { ...set, column: "ghost", label: "Ghost" },
        { ...set, column: "arrivee", group: "month" },
        { ...set, column: "statut", action: "leave_out" },
        { column: "statut" },
      ],
    },
    columns,
  );
  assert.deepEqual(got.changes, [
    { column: "dx", action: "set", label: "Diagnosis", role: null, group: null, means: [{ code: "IRA", means: "Respiratory infection" }] },
    { column: "arrivee", action: "set", label: null, role: null, group: "month", means: [] },
  ]);
  assert.match(hold("nonsense", columns).cannot!, /could not be read/);
});

test("the person's request reaches the model, and its usage comes back", async () => {
  const res = await propose({ model: "own/a", columns: [col({ name: "dx" })], request: "leave out dx" }, async (model, a) => {
    assert.equal(model, "own/a");
    assert.equal(JSON.parse(a.user).request, "leave out dx");
    return { data: { cannot: null, changes: [{ column: "dx", action: "leave_out", label: null, role: null, group: null, means: [] }] }, model: "a", inputTokens: 1, outputTokens: 2 };
  });
  assert.equal(res.changes[0]!.action, "leave_out");
  assert.equal(res.outputTokens, 2);
});

test("the routes compile, refuse a bad body, and stop at the door without a key", async () => {
  const app = Fastify().withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorateRequest("apiKey", null);
  // The API's error envelope, which these routes declare.
  app.setErrorHandler((err: { statusCode?: number; message: string }, _req, reply) => reply.code(err.statusCode ?? 500).send({ error: { code: "E", message: err.message } }));
  await app.register(dataAssistantRoutes, { prefix: "/v1" });
  await app.ready();
  const post = (payload: object) => app.inject({ method: "POST", url: "/v1/ontology/mtl/data-assistant/propose", payload });
  assert.equal((await post({ model: "a", columns: [], request: null })).statusCode, 400);
  assert.equal((await post({ model: "a", columns: [col({ name: "dx" })], request: null })).statusCode, 401);
  assert.equal((await app.inject({ method: "GET", url: "/v1/ontology/mtl/data-assistant" })).statusCode, 401);
  await app.close();
});
