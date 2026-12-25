import type { SourceRequest } from "../app/studio/source-schema";
import type {
  SanitizedWebhookConfig,
  WebhookConfig,
  WebhookMethod,
} from "../app/studio/webhook-schema";
import {
  API_BASE,
  apiFetch,
  getStoredKey,
  setSession,
  setStoredKey,
  type MeResult,
} from "./auth";
import type {
  Mechanic,
  PropertyBehaviour,
  PropertyDefinition,
  PropertyType,
} from "./property-schema";
import type { EventCapability } from "@/app/studio/events-api";

export interface LoginUser {
  id: string;
  email: string;
  name: string;
  company: string | null;
  useCase: string | null;
  createdAt: string;
}

export interface ApiKeySummary {
  id: string;
  prefix: string;
  name: string;
  plan: "free" | "starter" | "pro" | "enterprise";
  monthlyQuota: number;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface LoginResult {
  user: LoginUser;
  keys: ApiKeySummary[];
}

export async function login(email: string, code: string): Promise<LoginResult> {
  return apiFetch<LoginResult>("/v1/login", {
    method: "POST",
    body: { email, code },
  });
}

export async function mintKey(
  email: string,
  code: string,
  name: string,
): Promise<{ key: { id: string; rawKey: string; prefix: string; name: string } }> {
  return apiFetch("/v1/keys/mint", {
    method: "POST",
    body: { email, code, name },
  });
}

export async function createKey(
  name: string,
): Promise<{ key: { id: string; rawKey: string; prefix: string; name: string } }> {
  return apiFetch("/v1/keys", { method: "POST", body: { name } });
}

export async function listKeys(): Promise<{ keys: ApiKeySummary[] }> {
  return apiFetch("/v1/keys");
}

export async function revokeKey(id: string): Promise<{ ok: true }> {
  return apiFetch(`/v1/keys/${id}`, { method: "DELETE" });
}

/** If localStorage key prefix matches a server key, reuse it; else null. */
export function matchingStoredKey(keys: ApiKeySummary[]): ApiKeySummary | null {
  const stored = getStoredKey();
  if (!stored) return null;
  const prefix = stored.slice(0, 16);
  return keys.find((k) => stored.startsWith(k.prefix) || k.prefix.startsWith(prefix)) ?? null;
}

export function activateKey(rawKey: string): void {
  setStoredKey(rawKey);
  setSession();
}

// --- Extract / translate ---

export interface ConceptCandidate {
  code: string;
  display: string;
  cosine: number;
}

export interface ConceptOut {
  span: string;
  candidates: ConceptCandidate[];
  code: string | null;
  cosine: number;
  margin: number;
  concept_confidence: number;
  status: "resolved" | "flag" | "unresolved";
}

export interface AxisOut {
  value: string;
  confidence: number;
  trigger: string | null;
}

export interface ContextOut {
  code: string | null;
  span: string;
  context: {
    assertion: AxisOut | null;
    subject: AxisOut | null;
    temporality: AxisOut | null;
    certainty: AxisOut | null;
    role: AxisOut | null;
  };
  context_confidence: number;
  readable_note: string;
}

export type PipelineResult = {
  span: string;
  code: string | null;
  display: string;
  assertion: string;
  subject: string;
  certainty: string;
  decision: "accept" | "flag" | "escalate";
  readable_note?: string;
  translation?: string | null;
};

export async function extractConcepts(
  text: string,
  language = "auto",
): Promise<{ concepts: ConceptOut[] }> {
  return apiFetch("/v1/extract/concepts", {
    method: "POST",
    body: { text, language },
  });
}

export async function extractContexts(
  text: string,
  concepts: { span: string; code?: string | null }[],
  language = "auto",
): Promise<{ contexts: ContextOut[] }> {
  return apiFetch("/v1/extract/contexts", {
    method: "POST",
    body: { text, language, concepts },
  });
}

export async function translateCode(
  code: string,
  to: "icd10" | "icdo" | "ctv3" = "icd10",
): Promise<{ translations: { target: string }[] }> {
  return apiFetch("/v1/translate", {
    method: "POST",
    body: { code, from: "snomed", to, reverse: false },
  });
}

export function decide(
  status: string,
  destination: "research" | "problem_list",
  contextConfidence: number,
  assertion: string | null,
  certainty: string | null,
  acceptThreshold = 0.85,
): "accept" | "flag" | "escalate" {
  if (status === "flag" || status === "unresolved") return "escalate";
  if (destination === "problem_list") {
    if (assertion === "negated") return "accept";
    if (assertion === "uncertain" || certainty === "differential") return "escalate";
    if (contextConfidence < acceptThreshold) return "flag";
  }
  if (status === "resolved" && contextConfidence >= acceptThreshold) return "accept";
  if (assertion === "uncertain" || certainty === "differential") return "escalate";
  return "flag";
}

export async function runPipeline(opts: {
  text: string;
  language?: string;
  destination?: "research" | "problem_list";
  acceptThreshold?: number;
  targetSystem?: "icd10" | "icdo" | "ctv3";
}): Promise<PipelineResult[]> {
  const language = opts.language ?? "auto";
  const destination = opts.destination ?? "problem_list";
  const threshold = opts.acceptThreshold ?? 0.85;
  const targetSystem = opts.targetSystem ?? "icd10";

  const { concepts } = await extractConcepts(opts.text, language);
  if (!concepts.length) return [];

  const { contexts } = await extractContexts(
    opts.text,
    concepts.map((c) => ({ span: c.span, code: c.code })),
    language,
  );
  const ctxBySpan = new Map(contexts.map((c) => [c.span, c]));

  const results: PipelineResult[] = [];
  for (const concept of concepts) {
    const ctx = ctxBySpan.get(concept.span);
    const assertion = ctx?.context.assertion?.value ?? "affirmed";
    const subject = ctx?.context.subject?.value ?? "patient";
    const certainty = ctx?.context.certainty?.value ?? "confirmed";
    const contextConfidence = ctx?.context_confidence ?? 0;
    const display =
      concept.candidates[0]?.display ?? concept.span;
    const decision = decide(
      concept.status,
      destination,
      contextConfidence,
      assertion,
      certainty,
      threshold,
    );

    let translation: string | null = null;
    if (concept.code && concept.status === "resolved") {
      try {
        const mapped = await translateCode(concept.code, targetSystem);
        const first = mapped.translations[0] as { target?: string } | undefined;
        translation = first?.target ?? null;
      } catch {
        translation = null;
      }
    }

    results.push({
      span: concept.span,
      code: concept.code,
      display,
      assertion,
      subject,
      certainty,
      decision,
      readable_note: ctx?.readable_note,
      translation,
    });
  }
  return results;
}

// --- Ingest ---

export interface IngestSource {
  id: string;
  name: string;
  type: string;
  method: WebhookMethod;
  webhookUrl: string | null;
  webhookToken: string | null;
  config: SanitizedWebhookConfig;
  createdAt: string;
}

export async function createIngestSource(
  name: string,
  type: "rest" | "webhook",
  opts?: { method?: WebhookMethod; config?: WebhookConfig },
): Promise<{ source: IngestSource }> {
  return apiFetch("/v1/ingest/sources", {
    method: "POST",
    body: { name, type, method: opts?.method, config: opts?.config },
  });
}

export async function updateIngestSource(
  id: string,
  patch: { name?: string; method?: WebhookMethod; config?: WebhookConfig },
): Promise<{ source: IngestSource }> {
  return apiFetch(`/v1/ingest/sources/${id}`, { method: "PATCH", body: patch });
}

export async function testWebhook(
  id: string,
  payload?: unknown,
): Promise<{ eventId: string; receivedAt: string }> {
  return apiFetch(`/v1/ingest/sources/${id}/test`, {
    method: "POST",
    body: { payload },
  });
}

/** A source the caller created that belongs to no project. */
export interface UnattachedSource {
  id: string;
  name: string;
  type: string;
  projectId: string | null;
  createdAt: string;
}

export async function listUnattachedSources(): Promise<{ sources: UnattachedSource[] }> {
  return apiFetch("/v1/ingest/sources/unattached");
}

/** Refused with a 409 while a sync, a channel or a dataset still reads the source: the message names what. */
export async function deleteIngestSource(id: string): Promise<{ deleted: true; name: string; events: number }> {
  return apiFetch(`/v1/ingest/sources/${id}`, { method: "DELETE" });
}

export async function listIngestSources(): Promise<{ sources: IngestSource[] }> {
  return apiFetch("/v1/ingest/sources");
}

export async function listIngestEvents(sourceId?: string): Promise<{
  events: {
    id: string;
    sourceId: string | null;
    payload: unknown;
    contentType: string;
    status: string;
    receivedAt: string;
  }[];
}> {
  const q = sourceId ? `?sourceId=${sourceId}&limit=20` : "?limit=20";
  return apiFetch(`/v1/ingest/events${q}`);
}

export async function ingestPayload(
  payload: unknown,
  sourceId?: string,
): Promise<{ eventId: string; receivedAt: string }> {
  return apiFetch("/v1/ingest", {
    method: "POST",
    body: { payload, sourceId },
  });
}

// --- Source (configurable HTTP request, server-side egress) ---

export type { SourceRequest } from "../app/studio/source-schema";

export interface SourceFetchResult {
  status: number;
  statusText: string;
  ok: boolean;
  headers?: Record<string, string>;
  body: unknown;
  /** Deterministic string-leaf harvest of the body, for downstream NLP. */
  text: string;
  pages: number;
  contentType?: string;
}

export async function runSourceFetch(
  request: SourceRequest,
): Promise<SourceFetchResult> {
  return apiFetch("/v1/source/fetch", { method: "POST", body: request });
}

// --- Ontology ---

export interface ObjectTypeDef {
  id: string;
  name: string;
  description: string | null;
  properties: { key: string; type: string; label?: string }[];
  createdAt: string;
}

export async function listObjectTypes(): Promise<{ types: ObjectTypeDef[] }> {
  return apiFetch("/v1/ontology/types");
}

export async function createObjectType(body: {
  name: string;
  description?: string;
  properties: { key: string; type: string; label?: string }[];
}): Promise<{ id: string }> {
  return apiFetch("/v1/ontology/types", { method: "POST", body });
}

export async function listObjects(typeId?: string): Promise<{
  objects: {
    id: string;
    typeId: string;
    typeName: string;
    properties: Record<string, unknown>;
    sourceEventId: string | null;
    createdAt: string;
    updatedAt: string;
  }[];
}> {
  const q = typeId ? `?typeId=${typeId}&limit=50` : "?limit=50";
  return apiFetch(`/v1/ontology/objects${q}`);
}

export async function createObject(body: {
  typeId: string;
  properties: Record<string, unknown>;
  sourceEventId?: string | null;
}): Promise<{ id: string }> {
  return apiFetch("/v1/ontology/objects", { method: "POST", body });
}

// --- Health (real probe, never hardcoded) ---

export type HealthStatus = "ok" | "degraded" | "offline";

/** Probes the public readiness endpoint. Never throws: offline on any error. */
export async function getHealth(): Promise<HealthStatus> {
  try {
    const res = await fetch(`${API_BASE}/v1/health`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json().catch(() => null)) as { status?: string } | null;
      return data?.status === "degraded" ? "degraded" : "ok";
    }
    if (res.status === 503) return "degraded";
    return "offline";
  } catch {
    return "offline";
  }
}

// --- Environment-scoped ontology (migration 010) ---

export type EnvironmentType = "reference" | "entity" | "operations";

export interface EnvironmentSummary {
  id: string;
  name: string;
  slug: string;
  type: EnvironmentType;
  organizationId: string;
  organizationName: string;
  createdAt: string;
}

export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  role: "owner" | "member";
  createdAt: string;
}

// A property declaration carries what the simulation needs to compose an effect
// on it — unit, bounds, behaviour — so its shape and the rules that go with it
// live together in `property-schema.ts`. Re-exported because most callers reach
// for it through this module.
export type {
  Mechanic,
  PropertyBehaviour,
  PropertyBounds,
  PropertyDefinition,
  PropertyType,
} from "./property-schema";

export type LinkCardinality =
  | "one_to_one"
  | "one_to_many"
  | "many_to_one"
  | "many_to_many";

export type ObjectNature = "physical" | "conceptual";

/**
 * What a type constrains when an event hits — the four S's, plus the demand
 * that runs through them.
 *
 * Not derivable from : a ventilator and a patient record are both
 * physical, and a cyberattack ruins one while leaving the other alone. A type
 * with no role sits out of the simulation, which is the right answer for most
 * of an ontology.
 */
export type SimRole = "space" | "staff" | "stuff" | "systems" | "demand";

export interface EnvObjectType {
  id: string;
  name: string;
  description: string | null;
  nature: ObjectNature | null;
  simRole: SimRole | null;
  propertySchema: PropertyDefinition[];
  /** Which properties make its objects events (`events-api.ts`). Null or absent: they are not. */
  event?: EventCapability | null;
  createdAt: string;
}

/**
 * What a relationship does, as opposed to what it is called.
 *
 * The twin engine used to recognise three names written into the code. An
 * institution modelling « chapeaute » got an empty tree and zeroes, silently.
 * These three settings are what it reads instead.
 */
export interface LinkBehaviour {
  /** What flows along the link. `null` — the common case — is nothing. */
  aggregates: "metrics" | null;
  /** Which end receives. `A contains B` and `B part_of A` differ only here. */
  aggregateToward: "source" | "target" | null;
  /** Does the relation chain with itself. Only possible between equal types. */
  transitive: boolean;
}

export interface EnvLinkType extends LinkBehaviour {
  id: string;
  name: string;
  fromType: string;
  toType: string;
  cardinality: string;
}

export interface EnvInstance {
  id: string;
  typeId: string;
  typeName: string;
  properties: Record<string, unknown>;
  provenance: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface EnvLinkEdge {
  id: string;
  linkType: string;
  direction: "out" | "in";
  otherId: string;
  otherType: string;
  otherProperties: Record<string, unknown>;
}

export async function listOrganizations(): Promise<{ organizations: OrganizationSummary[] }> {
  return apiFetch("/v1/ontology/organizations");
}

export async function listEnvironments(): Promise<{ environments: EnvironmentSummary[] }> {
  return apiFetch("/v1/ontology/environments");
}

export async function createEnvironment(body: {
  name: string;
  slug?: string;
  type: EnvironmentType;
}): Promise<EnvironmentSummary> {
  return apiFetch("/v1/ontology/environments", { method: "POST", body });
}

/** Copy another environment's ontology (types, instances, links) into `env`. */
export async function importEnvironment(
  env: string,
  fromEnv: string,
): Promise<{ types: number; instances: number; linkTypes: number; links: number }> {
  return apiFetch(`/v1/ontology/${encodeURIComponent(env)}/import`, {
    method: "POST",
    body: { fromEnv },
  });
}

export async function listEnvTypes(
  env: string,
): Promise<{ types: EnvObjectType[]; linkTypes: EnvLinkType[] }> {
  return apiFetch(`/v1/ontology/${encodeURIComponent(env)}/types`);
}

export interface EnvTypeSummary {
  id: string;
  name: string;
  description: string | null;
  propertyCount: number;
  instanceCount: number;
  dependents: number;
  createdAt: string;
}

export interface OntologySummary {
  totals: {
    objectTypes: number;
    linkTypes: number;
    properties: number;
    instances: number;
    openFlags: number;
  };
  types: EnvTypeSummary[];
}

export async function getOntologySummary(env: string): Promise<OntologySummary> {
  return apiFetch(`/v1/ontology/${encodeURIComponent(env)}/summary`);
}

export async function getEnvType(env: string, name: string): Promise<EnvObjectType> {
  return apiFetch(`/v1/ontology/${encodeURIComponent(env)}/types/${encodeURIComponent(name)}`);
}

export async function listEnvObjects(
  env: string,
  opts?: { type?: string; where?: string; limit?: number },
): Promise<{ objects: EnvInstance[] }> {
  const qs = new URLSearchParams();
  if (opts?.type) qs.set("type", opts.type);
  if (opts?.where) qs.set("where", opts.where);
  if (opts?.limit) qs.set("limit", String(opts.limit));
  const q = qs.toString();
  return apiFetch(`/v1/ontology/${encodeURIComponent(env)}/objects${q ? `?${q}` : ""}`);
}

export async function getEnvObject(
  env: string,
  id: string,
): Promise<{ object: EnvInstance; links: EnvLinkEdge[] }> {
  return apiFetch(`/v1/ontology/${encodeURIComponent(env)}/objects/${id}`);
}

export async function createEnvObject(
  env: string,
  body: { type: string; properties: Record<string, unknown>; provenance?: Record<string, unknown> },
): Promise<{ id: string }> {
  return apiFetch(`/v1/ontology/${encodeURIComponent(env)}/objects`, { method: "POST", body });
}

export async function createEnvLink(
  env: string,
  body: {
    linkType: string;
    fromId: string;
    toId: string;
    provenance?: Record<string, unknown>;
  },
): Promise<{ id: string }> {
  return apiFetch(`/v1/ontology/${encodeURIComponent(env)}/links`, { method: "POST", body });
}

// --- Ontology Manager CRUD ---

export async function createEnvType(
  env: string,
  body: {
    name: string;
    description?: string;
    nature?: ObjectNature | null;
    simRole?: SimRole | null;
    propertySchema?: PropertyDefinition[];
  },
): Promise<EnvObjectType> {
  return apiFetch(`/v1/ontology/${encodeURIComponent(env)}/types`, { method: "POST", body });
}

export async function updateEnvType(
  env: string,
  name: string,
  body: {
    description?: string | null;
    nature?: ObjectNature | null;
    simRole?: SimRole | null;
    propertySchema?: PropertyDefinition[];
  },
): Promise<EnvObjectType> {
  return apiFetch(`/v1/ontology/${encodeURIComponent(env)}/types/${encodeURIComponent(name)}`, {
    method: "PATCH",
    body,
  });
}

export async function deleteEnvType(env: string, name: string): Promise<{ ok: true }> {
  return apiFetch(`/v1/ontology/${encodeURIComponent(env)}/types/${encodeURIComponent(name)}`, {
    method: "DELETE",
  });
}

export async function createEnvLinkType(
  env: string,
  body: {
    name: string;
    fromType: string;
    toType: string;
    cardinality?: LinkCardinality;
    behaviour?: LinkBehaviour;
  },
): Promise<EnvLinkType> {
  return apiFetch(`/v1/ontology/${encodeURIComponent(env)}/link-types`, { method: "POST", body });
}

/**
 * Change what an existing relationship does.
 *
 * Its own call rather than part of an edit form: declaring that a relationship
 * aggregates moves every number that depends on it, and it is recorded.
 */
export async function setLinkTypeBehaviour(
  env: string,
  name: string,
  behaviour: LinkBehaviour & { cardinality?: LinkCardinality },
): Promise<EnvLinkType> {
  return apiFetch(
    `/v1/ontology/${encodeURIComponent(env)}/link-types/${encodeURIComponent(name)}`,
    { method: "PATCH", body: behaviour },
  );
}

export async function deleteEnvLinkType(env: string, name: string): Promise<{ ok: true }> {
  return apiFetch(
    `/v1/ontology/${encodeURIComponent(env)}/link-types/${encodeURIComponent(name)}`,
    { method: "DELETE" },
  );
}

export async function updateEnvObject(
  env: string,
  id: string,
  body: { properties: Record<string, unknown> },
): Promise<{ ok: true }> {
  return apiFetch(`/v1/ontology/${encodeURIComponent(env)}/objects/${id}`, {
    method: "PATCH",
    body,
  });
}

export async function deleteEnvObject(env: string, id: string): Promise<{ ok: true }> {
  return apiFetch(`/v1/ontology/${encodeURIComponent(env)}/objects/${id}`, { method: "DELETE" });
}

export async function deleteEnvLink(env: string, id: string): Promise<{ ok: true }> {
  return apiFetch(`/v1/ontology/${encodeURIComponent(env)}/links/${id}`, { method: "DELETE" });
}

// --- Combined extract (+ optional persist into an environment) ---

export interface CombinedExtractResult {
  span: string;
  candidates: ConceptCandidate[];
  code: string | null;
  cosine: number;
  margin: number;
  concept_confidence: number;
  status: "resolved" | "flag" | "unresolved";
  context: ContextOut["context"];
  context_confidence: number;
  readable_note: string;
  decision: "accept" | "flag" | "escalate";
}

export interface PersistedSummary {
  environment: { id: string; slug: string; name: string };
  objectType: string;
  objectIds: string[];
  linkIds: string[];
  pipelineRunId: string;
  patient: { id: string; identifier: string; created: boolean } | null;
  linked: boolean;
  reason?: "no_patient_identifier";
}

export interface ExtractPersistResult {
  destination: "research" | "problem_list";
  results: CombinedExtractResult[];
  persisted?: PersistedSummary;
}

export async function extractAndPersist(opts: {
  text: string;
  language?: string;
  destination?: "research" | "problem_list";
  persist?: {
    environment: string;
    objectType?: string;
    patient?: { identifier?: string };
  };
}): Promise<ExtractPersistResult> {
  return apiFetch("/v1/extract", {
    method: "POST",
    body: {
      text: opts.text,
      language: opts.language ?? "auto",
      destination: opts.destination ?? "research",
      ...(opts.persist ? { persist: opts.persist } : {}),
    },
  });
}

/** SHA-256 hex digest (browser-safe). */
export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Map graph pipeline results + upstream concept/context rows to combined extract shape. */
export function pipelineResultsToCombined(
  results: PipelineResult[],
  contexts: ContextOut[],
  concepts: ConceptOut[],
): CombinedExtractResult[] {
  const ctxBySpan = new Map(contexts.map((c) => [c.span, c]));
  const conceptBySpan = new Map(concepts.map((c) => [c.span, c]));
  return results.map((r) => {
    const ctx = ctxBySpan.get(r.span);
    const concept = conceptBySpan.get(r.span);
    const candidates = concept?.candidates ?? [
      { code: r.code ?? "", display: r.display, cosine: 0 },
    ];
    return {
      span: r.span,
      candidates,
      code: r.code,
      cosine: concept?.cosine ?? 0,
      margin: concept?.margin ?? 0,
      concept_confidence: concept?.concept_confidence ?? 0,
      status: concept?.status ?? "resolved",
      context: ctx?.context ?? {
        assertion: { value: r.assertion, confidence: 0.9, trigger: null },
        subject: { value: r.subject, confidence: 0.9, trigger: null },
        temporality: null,
        certainty: { value: r.certainty, confidence: 0.9, trigger: null },
        role: null,
      },
      context_confidence: ctx?.context_confidence ?? 0,
      readable_note: r.readable_note ?? ctx?.readable_note ?? r.display,
      decision: r.decision,
    };
  });
}

/** Persist graph/decision results without re-running NLP. */
export async function persistGraphResults(opts: {
  inputHash: string;
  results: CombinedExtractResult[];
  persist: {
    environment: string;
    objectType?: string;
    patient?: { identifier?: string };
  };
}): Promise<{ persisted: PersistedSummary }> {
  return apiFetch("/v1/extract/persist", {
    method: "POST",
    body: {
      inputHash: opts.inputHash,
      results: opts.results,
      persist: {
        objectType: opts.persist.objectType ?? "ClinicalFinding",
        environment: opts.persist.environment,
        ...(opts.persist.patient ? { patient: opts.persist.patient } : {}),
      },
    },
  });
}

// --- Digital twin (live + clone simulation) ---

export type TwinAlertSeverity = "info" | "warn" | "critical";

export interface TwinUnitMetrics {
  unitId: string;
  instanceCountByType: Record<string, number>;
  /** Every metric the organization has defined, by key. */
  values: Record<string, number | null>;
  /**
   * What each number is about, when the measure declares it: the pollutant
   * behind an air index, the target of a wastewater assay. Absent for the
   * measures that are about exactly one thing.
   */
  qualifiers?: Record<string, string[]>;
  /** `values.occupancy`, kept for callers that name it directly. */
  occupancyPct: number | null;
  numericMeans: Record<string, number>;
  /**
   * Age of the reading, from the timestamp the source published — never from
   * when the row was written. Null when that is not knowable, and
   * `freshnessBasis` says which reason applies.
   */
  freshnessSeconds: number | null;
  freshnessBasis: FreshnessBasis;
  /**
   * How old each measure's value is, counted on what that measure reads, for
   * the measures that have a value here. `freshnessSeconds` is the age of the
   * unit as a whole, the oldest of all its sources: it can be older than the
   * age of one of its values. Absent from an API that does not date measures
   * yet.
   */
  valueAges?: Record<string, TwinValueAge>;
  /**
   * Why a measure that has something to read here gives no value: `several`
   * values that are each an average and are not averaged again, or `blank`,
   * a source that published no figure. Absent for a measure with a value, or
   * with nothing to read.
   */
  withheld?: Record<string, { reason: "several" | "blank"; count: number }>;
  /** How long ago the row was last written. Answers "did the sync run". */
  fetchedAgeSeconds: number | null;
  linkedInstanceCount: number;
}

/** Where a freshness figure came from, or why there is none. */
export type FreshnessBasis =
  | "observed"
  | "undeclared"
  | "unreadable"
  | "zone-unknown"
  /** Several sources feed this unit, or this measure; not all published a readable time. */
  | "partial"
  | "empty";

/** `hours` is a duration held in decimal hours, written in hours and minutes. */
export type TwinMetricUnit = "percent" | "ratio" | "count" | "number" | "hours";

/**
 * How old a measure's value is. `period` is set when the value describes a
 * stretch of time and not the moment of its reading: it is then a figure of the
 * day before, and `seconds` is the age of the reading that published it.
 */
export interface TwinValueAge {
  seconds: number | null;
  basis: FreshnessBasis;
  period?: "previous_day";
  zone?: string | null;
}

/** The reading kept before the one shown, and how far the value moved since. */
export interface TwinMeasureChange {
  /** Null when no earlier reading was kept. Its `value` is null when the measure had none then. */
  previous: { value: number | null; at: string; atIs: "observed" | "recorded" } | null;
  /** The value now minus that reading's; null when there is nothing to subtract from. */
  delta: number | null;
}

/** The mean of one value a day, over the days kept. */
export interface TwinDailyMean {
  mean: number;
  days: number;
  from: string;
  to: string;
  window: number;
}

export interface TwinUnitTrends {
  at: string;
  changes: Record<string, TwinMeasureChange>;
  means: Record<string, TwinDailyMean>;
}

export interface TwinMetricSelector {
  ofType?: string | null;
  /** Declared role, so a metric can count capacity without knowing its name. */
  ofRole?: "space" | "staff" | "stuff" | "systems" | "demand" | null;
  /** Keep only units of capacity already spoken for. */
  inUse?: boolean;
  where?: { property: string; equals: string }[];
  agg: "count" | "sum" | "mean" | "min" | "max" | "only";
  property?: string | null;
}

/**
 * What the twin displays, defined by the institution rather than the engine.
 *
 * Occupancy is a seeded row like any other: rename the type it counts, change
 * the status it looks for, or redefine it as admitted patients over beds, and
 * the map, the alert rules and the scenarios all follow.
 */
export interface TwinMetric {
  id: string;
  organizationId: string;
  key: string;
  label: string;
  objectType: string;
  unit: TwinMetricUnit;
  numerator: TwinMetricSelector;
  denominator?: TwinMetricSelector | null;
  /**
   * The property on the instances this measure reads that says what the number
   * is about. Not a second measure: an air index of 7 driven by fine particles
   * and one of 14 driven by ozone are comparable as indices and are not the
   * same thing to act on.
   */
  qualifiedBy?: string | null;
  active: boolean;
}

export type TwinAlertOp = "<" | ">" | ">=" | "<=" | "==";

/**
 * A rule that compares each unit with its own habit, in place of one number
 * for all: the mean and the spread of the unit at the same hour, over the 28
 * days before.
 */
export interface UsualRule {
  /** In percent, 90 to 99.9: how sure to be that a reading is not chance. Never 100, at which nothing could open. */
  confidence: number;
  side: "high" | "low" | "both";
  /** How many readings in a row past the limit open an alert. */
  readings: number;
}

/**
 * A threshold on a metric.
 *
 * `metric` is a metric definition's **key**, not its label — an alert rule and
 * the twin have to be naming the same thing for either to mean anything.
 */
export interface TwinAlertRule {
  id: string;
  environmentId: string;
  unitKind: string | null;
  metric: string;
  op: TwinAlertOp;
  threshold: number;
  severity: TwinAlertSeverity;
  messageTemplate: string;
  recommendationTemplate: string;
  /** The rule looks at the measure itself. Absent from an older server: it does. */
  asMeasured?: boolean;
  /**
   * The rule also looks at what a shown forecast model says, and raises an
   * alert ahead when the crossing is forecast at least this many hours away.
   * Null or absent: it does not look ahead.
   */
  aheadHours?: number | null;
  /**
   * The action types to list when this rule raises an alert, by key. Null or
   * absent: every action type that applies at the site. The rule lists; it
   * applies nothing.
   */
  actionKeys?: string[] | null;
  /**
   * Compare each unit with its own habit. Null or absent: with the threshold.
   * `op` and `threshold` stay either way: they colour the map, and the side
   * they point at counts only past them.
   */
  usual?: UsualRule | null;
  /** What became of the signals this rule raised. Absent from an answer that does not count them. */
  signals?: { raised: number; open: number; closed: number; falsePositives: number; clearedOnOwn: number };
  /**
   * What became of the alerts this rule raised ahead, counted apart from its
   * signals: forecasts, never measures. Absent from an answer that does not
   * count them.
   */
  ahead?: RuleAhead | null;
}

/**
 * The alerts a rule raised ahead, each in one state: open, dismissed by a
 * person while the forecast still passes the threshold, or ended. `endedAs`
 * says why the ended ones ended; `cleared` (the forecast no longer passed the
 * threshold) is not a false alarm, since nothing says whether the forecast was
 * wrong or whether something was done in time.
 */
export interface RuleAhead {
  raised: number;
  open: number;
  dismissed: number;
  ended: number;
  endedAs: { measured: number; cleared: number; notShown: number; rule: number };
}

export interface TwinAlertRuleInput {
  unitKind?: string | null;
  metric: string;
  op: TwinAlertOp;
  threshold: number;
  severity: TwinAlertSeverity;
  messageTemplate: string;
  recommendationTemplate?: string;
  asMeasured?: boolean;
  /** Null stops the rule from looking ahead. */
  aheadHours?: number | null;
  /** Null lists every action type that applies. */
  actionKeys?: string[] | null;
  /** Null compares with the threshold. */
  usual?: UsualRule | null;
}

/** What a rule would have raised over the last days, had it been there. */
export interface RuleTrial {
  /** False when too little of the past was kept to say. */
  enough: boolean;
  days: number;
  units: number;
  readings: number;
  newPerDay: number;
  /** How many were open at once, on average. */
  openAtOnce: number;
  openNow: { high: number; low: number };
  /** For a rule that compares with the habit: its two limits in spreads, the highest confidence the readings allow, and how the readings were spread. */
  usual: { limits: { low: number; high: number }; most: number; spread: number[] } | null;
}

/** A formula of the project a rule may watch in place of a measure: by `metric`, ahead when it rests on a forecast, as measured when it reads measures alone. */
export interface WatchedFormula {
  metric: string;
  label: string;
  looks: "ahead" | "measured";
}

export async function listTwinAlertRules(env: string): Promise<{ rules: TwinAlertRule[]; formulas?: WatchedFormula[] }> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/twin/alert-rules`);
}

export async function createTwinAlertRule(
  env: string,
  body: TwinAlertRuleInput,
): Promise<TwinAlertRule> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/twin/alert-rules`, { method: "POST", body });
}

export async function updateTwinAlertRule(
  env: string,
  id: string,
  body: Partial<TwinAlertRuleInput>,
): Promise<TwinAlertRule> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/twin/alert-rules/${id}`, {
    method: "PATCH",
    body,
  });
}

/** Try a rule on the days that were. It writes nothing. */
export async function tryTwinAlertRule(
  env: string,
  body: Pick<TwinAlertRuleInput, "metric" | "unitKind" | "op" | "threshold" | "usual">,
): Promise<RuleTrial> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/twin/alert-rules/trial`, { method: "POST", body });
}

export async function deleteTwinAlertRule(env: string, id: string): Promise<{ ok: true }> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/twin/alert-rules/${id}`, { method: "DELETE" });
}

export async function listTwinMetrics(env: string): Promise<{ metrics: TwinMetric[] }> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/twin/metrics`);
}

export async function saveTwinMetric(
  env: string,
  key: string,
  body: {
    label: string;
    objectType?: string;
    unit: TwinMetricUnit;
    numerator: TwinMetricSelector;
    denominator?: TwinMetricSelector | null;
    qualifiedBy?: string | null;
  },
): Promise<TwinMetric> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/twin/metrics/${encodeURIComponent(key)}`, {
    method: "PUT",
    body,
  });
}

export async function retireTwinMetric(env: string, key: string): Promise<{ ok: true }> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/twin/metrics/${encodeURIComponent(key)}`, {
    method: "DELETE",
  });
}

export interface TwinUnitNode {
  id: string;
  name: string;
  kind: string;
  code: string;
  parentId: string | null;
  metrics: TwinUnitMetrics;
  worstAlertSeverity: TwinAlertSeverity | null;
  openAlertCount: number;
}

export interface TwinTreeEdge {
  fromId: string;
  toId: string;
}

export interface TwinTreeSnapshot {
  computedAt: string;
  nodes: TwinUnitNode[];
  edges: TwinTreeEdge[];
  roots: string[];
}

export interface TwinAlert {
  id: string;
  environmentId?: string;
  unitInstanceId: string;
  ruleId: string | null;
  severity: TwinAlertSeverity;
  metric: string;
  value: number;
  message: string;
  recommendation: string;
  /**
   * `resolved` is written by the background evaluator when a condition stops
   * firing. The list endpoints only ever return open alerts, so it should not
   * arrive here — it is named so the two ends agree on what the states are.
   */
  status: "open" | "ack" | "resolved";
  /** When the value was true, from the timestamp the source published; null when it does not say. */
  observedAt?: string | null;
  /** What that age rests on, counted on what the alert's measure reads. */
  observedBasis?: FreshnessBasis | null;
  /** When the data that opened the alert was written here. */
  writtenAt?: string | null;
  /** The unit's usual level at this hour, and how many spreads the value is from it. Null for a rule with a fixed number. */
  usual?: { value: number; z: number } | null;
  /** Unusual on the side the rule does not worry about: a site quieter than usual. It is no emergency. */
  calm?: boolean;
  createdAt?: string;
  ackedAt?: string | null;
}

/**
 * A link this unit has with another unit, other than the hierarchy.
 *
 * The tree draws `contains` and nothing else, so a transfer route or a data
 * feed between two units has no line on it. They are named here instead:
 * overlaying them would turn a readable hierarchy into a hairball.
 */
export interface TwinUnitExchange {
  linkType: string;
  direction: "out" | "in";
  otherUnitId: string;
  otherUnitName: string;
  count: number;
}

export interface TwinUnitDetail {
  /** The server's clock when this was read: the age of an alert's value is counted from it. */
  at?: string;
  metrics: TwinUnitMetrics;
  /** What was kept of the unit's measures. Null when the history could not be read; absent from an older API. */
  trends?: TwinUnitTrends | null;
  /** What the organisation wrote about each object type under the unit: a source, its licence, its limits. */
  typeNotes?: Record<string, string>;
  alerts: TwinAlert[];
  exchanges: TwinUnitExchange[];
  recommendations: string[];
}

export interface OutbreakParams {
  beta?: number;
  r0?: number;
  incubationDays?: number;
  infectiousDays?: number;
  indexNodeIds?: string[];
  isolationCapacity?: number;
  runs?: number;
  horizonDays?: number;
  containThreshold?: number;
}

export interface DailyTrajectory {
  day: number;
  S: number;
  E: number;
  I: number;
  R: number;
  isolationDemand: number;
}

export interface OutbreakSummary {
  peakInfected: number;
  peakIsolationDemand: number;
  attackRate: number;
  daysToContain: number | null;
  hcwInfections: number;
}

export interface AlertTimelineEvent {
  day: number;
  unitInstanceId: string;
  ruleId: string | null;
  metric: string;
  value: number;
  severity: TwinAlertSeverity;
  message: string;
}

export interface CloneResult {
  scenarioId: string;
  instanceCount: number;
  linkCount: number;
}

export interface ScenarioSummary {
  id: string;
  name: string;
  rootUnitInstanceId: string | null;
  createdAt: string;
}

export interface ScenarioRunSummary {
  id: string;
  status: string;
  seed: string;
  runs: number;
  createdAt: string;
  finishedAt: string | null;
}

export interface ScenarioDetail {
  id: string;
  environmentId: string;
  name: string;
  params: Record<string, unknown>;
  rootUnitInstanceId: string | null;
  instanceCount: number;
  linkCount: number;
  createdAt: string;
  runs: ScenarioRunSummary[];
}

export interface RunResult {
  runId: string;
  summary: OutbreakSummary;
  trajectories: {
    p5: DailyTrajectory[];
    p50: DailyTrajectory[];
    p95: DailyTrajectory[];
  };
  alertTimeline: AlertTimelineEvent[];
}

export interface RunDetail {
  id: string;
  status: string;
  seed: string;
  params: Record<string, unknown>;
  runs: number;
  summary: OutbreakSummary | null;
  trajectories: RunResult["trajectories"] | null;
  alertTimeline: AlertTimelineEvent[] | null;
  createdAt: string;
  finishedAt: string | null;
}

function encEnv(env: string): string {
  return encodeURIComponent(env);
}

/**
 * The twin's tree, optionally as it would be under a scenario.
 *
 * The same shape either way, which is the point: reality and a proposal can be
 * read side by side and subtracted.
 */
export async function fetchTwinTree(
  env: string,
  lens?: { scenarioId?: string; atOffsetHours?: number },
): Promise<TwinTreeSnapshot> {
  const qs = new URLSearchParams();
  if (lens?.scenarioId) qs.set("scenarioId", lens.scenarioId);
  if (lens?.atOffsetHours) qs.set("atOffsetHours", String(lens.atOffsetHours));
  const q = qs.toString();
  return apiFetch(`/v1/ontology/${encEnv(env)}/twin/tree${q ? `?${q}` : ""}`);
}

export interface TwinNetworkSite extends TwinUnitNode {
  /**
   * The object type this site is an instance of.
   *
   * Distinct from `kind`, which is the instance's own `kind` property
   * ("hospital", "ward"). Deciding which link types may connect two sites
   * needs the type, not the property.
   */
  objectType: string | null;
  /**
   * True when the site's numbers are its own reading rather than the reading of
   * whatever stands on it — a sensor, not a building. The two mean different
   * things and the map draws them differently: an index measured at a street
   * corner is not the state of a service.
   */
  selfMeasured?: boolean;
  latitude: number | null;
  longitude: number | null;
  /**
   * The units this site's numbers are made of — only the topmost ones, since a
   * ward inside a hospital placed at the same site is already in its subtree.
   * Present so a figure can be traced instead of trusted.
   */
  contributingUnits: { id: string; name: string }[];
}

export interface TwinNetworkFlow {
  id: string;
  linkType: string;
  fromId: string;
  toId: string;
}

/** One map layer per ontology link type that runs between two sites. */
export interface TwinNetworkLayer {
  linkType: string;
  count: number;
}

export interface TwinNetworkSnapshot {
  computedAt: string;
  sites: TwinNetworkSite[];
  flows: TwinNetworkFlow[];
  layers: TwinNetworkLayer[];
  /**
   * Sites past the map's ceiling.
   *
   * Counted rather than dropped in silence: a reader has to be able to tell a
   * small network from a truncated one, and the old cap of 500 would have shown
   * a third of the provincial registry with nothing on screen to say so.
   */
  sitesOmitted?: number;
}

export async function fetchTwinNetwork(env: string): Promise<TwinNetworkSnapshot> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/twin/network`);
}

export async function fetchTwinUnit(
  env: string,
  unitId: string,
): Promise<TwinUnitDetail> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/twin/units/${unitId}`);
}

/** One reading the twin kept: a value, when it was true, and when it was written down. */
export interface TwinReading {
  /** Null when the measure had no value from then on: a gap, not a zero. */
  value: number | null;
  /** When the value was true, from the timestamp its source published; null when the source does not say. */
  observedAt: string | null;
  observedBasis: FreshnessBasis | null;
  /** When it was written down. For a reading caught up, when the copy it comes from was taken. */
  recordedAt: string;
  /** Present, and true, on a reading caught up afterwards from a kept copy of its source: the twin did not show it at the time. */
  replayed?: true;
}

/** The readings kept for one measure of one unit, over a window. */
export interface TwinUnitHistory {
  /** The server's clock when this was read. */
  at: string;
  unitId: string;
  metric: string;
  hours: number;
  /** When the first reading of this measure at this unit was kept, in the whole history. Null when none ever was. */
  since: string | null;
  /** True when that first reading was caught up from a kept copy rather than taken by the twin. */
  sinceCaughtUp?: boolean;
  /** Oldest first. The reading in force when the window opens comes first, when there is one. */
  readings: TwinReading[];
  /** True when the window held more readings than the list. */
  cut: boolean;
  /** How often the twin is read for its history, in seconds. */
  everySeconds: number;
}

/**
 * What the twin wrote down for one measure of a unit. Only the measures the
 * organisation defined are kept, and only from the day the history started.
 */
export async function fetchTwinUnitHistory(
  env: string,
  unitId: string,
  metric: string,
  hours = 48,
): Promise<TwinUnitHistory> {
  const qs = new URLSearchParams({ metric, hours: String(hours) });
  return apiFetch(`/v1/ontology/${encEnv(env)}/twin/units/${unitId}/history?${qs.toString()}`);
}

/** One measure at every unit over a window: `t` in minutes from `from`, `v` the value from then on, null for none. */
export interface TwinReadings {
  at: string;
  metric: string;
  hours: number;
  from: string;
  units: { unit: string; t: number[]; v: (number | null)[] }[];
  /** The time of the last reading that was caught up from a kept copy of its source. */
  caughtUpTo: string | null;
}

/** What the twin kept of a measure at every unit: what a map is drawn from at a moment behind now. */
export async function fetchTwinReadings(env: string, metric: string, hours: number): Promise<TwinReadings> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/twin/readings?${new URLSearchParams({ metric, hours: String(hours) }).toString()}`);
}

/** An amount in whole cents, with its low and high ends. Without a declared range the three are the same. */
export interface TwinPriceAmount {
  cents: number;
  low: number;
  high: number;
}

/** One row of the price list the twin declares. */
export interface TwinPriceRow {
  id: string;
  /** The type the row is an instance of, as the organisation named it. */
  type: string;
  /** The activity whose units it prices. */
  activity: string;
  mode: string;
  /** Days the mode takes before the units are available. */
  leadDays: number;
  perUnitOpened: TwinPriceAmount | null;
  perUnitDay: TwinPriceAmount | null;
  /** A formula for the cost in cents, in place of the amounts. */
  formula: string | null;
  /** What the formula may name: the row's own numbers, then the quantities of the operation. */
  canName: { name: string; value: number | null; of: "row" | "operation" }[];
  /** The sites the row prices. Empty: the whole network. */
  sites: { id: string; name: string }[];
  source: string | null;
  /** True when the row names no source. */
  demo: boolean;
}

export interface TwinPriceList {
  /** The types whose properties are bound to the price mechanics. Empty: no price list is declared. */
  types: string[];
  rows: TwinPriceRow[];
  /** Rows that could not be read as a price, each with the reason. They are not used. */
  problems: string[];
  /** What a cost formula can be written with: the functions it may call, and the quantities of the operation it may name. */
  formulas: { functions: string[]; operation: string[] };
}

/** The price list the twin declares, on the twin as it stands. */
export async function fetchTwinPrices(env: string): Promise<TwinPriceList> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/twin/prices`);
}

export async function listTwinAlerts(
  env: string,
  opts?: { unitId?: string; limit?: number; offset?: number },
): Promise<{ alerts: TwinAlert[] }> {
  const qs = new URLSearchParams();
  if (opts?.unitId) qs.set("unitId", opts.unitId);
  if (opts?.limit != null) qs.set("limit", String(opts.limit));
  if (opts?.offset != null) qs.set("offset", String(opts.offset));
  const q = qs.toString();
  return apiFetch(`/v1/ontology/${encEnv(env)}/twin/alerts${q ? `?${q}` : ""}`);
}

/** One open alert, as the feed every page reads gives it. */
export interface FeedAlert {
  id: string;
  unitId: string;
  /** The unit's name as the twin gives it. */
  unitName: string;
  severity: TwinAlertSeverity;
  metric: string;
  value: number;
  message: string;
  /** When an evaluation first saw the threshold crossed. */
  openedAt: string;
  /** When the value was true, from the timestamp the source published; null when it does not say. */
  observedAt: string | null;
  /**
   * What that age rests on, counted on what the alert's measure reads and not
   * on everything under its unit. `partial` means it is a floor: one of the
   * sources the measure reads published no time. The others say why there is
   * no age.
   */
  observedBasis?: FreshnessBasis | null;
  /** When the data that opened the alert was written here; null when that was not kept. */
  writtenAt: string | null;
  /** The signal this alert raised, when a signal type claims its metric. */
  signalId: string | null;
  /** The unit's usual level at this hour, and how many spreads the value is from it. Null for a rule with a fixed number. */
  usual?: { value: number; z: number } | null;
  /** Unusual on the side the rule does not worry about: it raises no signal, and is never announced. */
  calm?: boolean;
}

/**
 * An alert raised ahead: a shown model forecasts that a measure will pass the
 * threshold of a rule. A forecast, not a measure: it is never among the open
 * alerts nor in their counts.
 */
export interface FeedAhead {
  id: string;
  /** The rule that raised it: it says which action types to list. Absent from an older server. */
  ruleId?: string | null;
  unitId: string;
  unitName: string;
  severity: TwinAlertSeverity;
  metric: string;
  /** The formula's name, when the rule watches a formula and not a measure. */
  formula?: string | null;
  op: TwinAlertOp;
  threshold: number;
  /** The start of the first step whose likely value passes the threshold. */
  crossesAt: string;
  step: "hour" | "day";
  /** What the model gave for that step. */
  low: number;
  likely: number;
  high: number;
  /** Which model said so, and when that forecast was made. */
  model: { key: string; label: string };
  issuedAt: string;
  /** The rule's message filled with the forecast value. It starts with "Forecast:". */
  message: string;
  recommendation: string;
  openedAt: string;
  /** How far ahead the crossing was when the alert opened, in hours. */
  noticeHours: number;
}

export interface AlertFeed {
  /** The server's clock when this was read: ages are counted from it, not from this computer's. */
  at: string;
  /** Worst first, then newest. */
  alerts: FeedAlert[];
  /** Every open alert by severity; the list may be shorter. */
  counts: Record<TwinAlertSeverity, number>;
  /** Open alerts beyond the list's limit. */
  omitted: number;
  /** The open alerts raised ahead, the nearest crossing first. Absent from an older server. */
  ahead?: FeedAhead[];
  /** Enough to know the response board changed. */
  signals: { open: number; changedAt: string | null };
  /** When alerts were last evaluated on the server, and how often they are. */
  evaluation: { lastAt: string | null; lastMs: number | null; everyMs: number | null };
}

/** The project's open alerts: the one reading every page makes of them. */
export async function fetchAlertFeed(env: string, signal?: AbortSignal): Promise<AlertFeed> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/alerts/feed`, { signal });
}

export async function ackTwinAlert(
  env: string,
  alertId: string,
): Promise<{ ok: true }> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/twin/alerts/${alertId}`, {
    method: "PATCH",
    body: { status: "ack" },
  });
}

/** Say an alert raised ahead was seen. It says nothing of the measure: a real crossing still opens its alert. */
export async function dismissAheadAlert(env: string, alertId: string): Promise<{ ok: true; dismissed: boolean }> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/twin/alerts-ahead/${alertId}`, {
    method: "PATCH",
    body: { status: "dismissed" },
  });
}

export async function seedTwinDemo(
  env: string,
): Promise<{ unitCount: number; instanceCount: number }> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/twin/seed-demo`, {
    method: "POST",
    body: {},
  });
}

export async function cloneTwinUnit(
  env: string,
  unitId: string,
  name: string,
): Promise<CloneResult> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/twin/units/${unitId}/clone`, {
    method: "POST",
    body: { name },
  });
}

export async function listScenarios(
  env: string,
): Promise<{ scenarios: ScenarioSummary[] }> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/scenarios`);
}

export async function getScenario(
  env: string,
  scenarioId: string,
): Promise<ScenarioDetail> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/scenarios/${scenarioId}`);
}

export async function injectScenario(
  env: string,
  scenarioId: string,
  body: {
    instances?: Array<{
      objectTypeName: string;
      properties: Record<string, unknown>;
      sourceInstanceId?: string | null;
    }>;
    paramOverrides?: Record<string, unknown>;
  },
): Promise<{ instanceIds: string[] }> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/scenarios/${scenarioId}/inject`, {
    method: "POST",
    body,
  });
}

export async function runScenario(
  env: string,
  scenarioId: string,
  body?: { params?: OutbreakParams; runs?: number; seed?: number },
): Promise<RunResult> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/scenarios/${scenarioId}/run`, {
    method: "POST",
    body: body ?? {},
  });
}

export async function getScenarioRun(
  env: string,
  scenarioId: string,
  runId: string,
): Promise<RunDetail> {
  return apiFetch(
    `/v1/ontology/${encEnv(env)}/scenarios/${scenarioId}/runs/${runId}`,
  );
}

// ---------------------------------------------------------------------------
// Hybrid ML simulation (model DAG via the simulation-service)
// ---------------------------------------------------------------------------

export interface MlQuantileBands {
  p10: DailyTrajectory[];
  p50: DailyTrajectory[];
  p90: DailyTrajectory[];
}

export interface MlModelInfo {
  type: string;
  id?: string | null;
  version?: string | null;
  fallback: boolean;
  fallback_reason?: string | null;
}

export interface MlBaselineError {
  rmse: number;
  mae: number;
  peakAbsError: number;
}

export interface MlFeatureImportance {
  feature: string;
  importance: number;
}

export interface MlGraphTraceEntry {
  node: string;
  type: string;
  status: string;
  detail?: string | null;
}

export interface MlIntervention {
  kind: "none" | "close_unit" | "add_isolation_beds";
  unitId?: string | null;
  beds?: number | null;
}

export interface MlSimResult {
  runId: string;
  seed: string;
  engine: "ml";
  usedFallback: boolean;
  model: MlModelInfo;
  horizonDays: number;
  summary: OutbreakSummary;
  quantiles: MlQuantileBands;
  baseline: MlQuantileBands;
  mlBaselineError: MlBaselineError;
  featureImportances: MlFeatureImportance[];
  predictedWritten: number;
  graphTrace: MlGraphTraceEntry[];
}

export interface SimulationModel {
  id: string;
  environmentId: string | null;
  modelType: string;
  name: string;
  version: string;
  datasetVersion: string | null;
  status: string;
  metrics: Record<string, unknown>;
  artifactUri: string | null;
  isActive: boolean;
  createdAt: string;
}

export async function runMlSimulation(
  env: string,
  scenarioId: string,
  body?: {
    params?: OutbreakParams;
    seed?: number;
    graphSpec?: {
      nodes: Array<{ id: string; type: string; inputs?: string[]; params?: Record<string, unknown> }>;
      output?: string;
    };
    intervention?: MlIntervention;
    model?: { id?: string | null; version?: string | null };
  },
): Promise<MlSimResult> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/scenarios/${scenarioId}/simulate`, {
    method: "POST",
    body: body ?? {},
  });
}

export async function listSimulationModels(
  env: string,
): Promise<{ models: SimulationModel[] }> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/simulation-models`);
}

export async function trainSimulationModel(
  env: string,
  name: string,
  body?: {
    modelType?: string;
    version?: string;
    seed?: number;
    datasetKind?: "synthetic" | "history";
    samples?: number;
    epochs?: number;
  },
): Promise<{
  modelId: string;
  modelType: string;
  name: string;
  version: string;
  status: string;
  seed: number;
  datasetKind: string;
  artifactUri: string | null;
  metrics: Record<string, unknown>;
}> {
  return apiFetch(
    `/v1/ontology/${encEnv(env)}/simulation-models/${encodeURIComponent(name)}/train`,
    { method: "POST", body: body ?? {} },
  );
}

/** Parse SSE buffer into JSON payloads from `data:` lines. */
export function parseSseJsonEvents<T>(buffer: string): {
  events: T[];
  remainder: string;
} {
  const events: T[] = [];
  const parts = buffer.split("\n\n");
  const remainder = parts.pop() ?? "";

  for (const part of parts) {
    for (const line of part.split("\n")) {
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload) continue;
      try {
        events.push(JSON.parse(payload) as T);
      } catch {
        /* ignore malformed */
      }
    }
  }

  return { events, remainder };
}

/**
 * Subscribe to the live twin SSE stream with automatic reconnection and
 * exponential backoff. `onError` is only invoked after `maxRetries` consecutive
 * failures, at which point the caller should fall back to polling. A successful
 * connection resets the backoff counter.
 */
export function subscribeTwinStream(
  env: string,
  onData: (snapshot: TwinTreeSnapshot) => void,
  onError: () => void,
  opts?: { maxRetries?: number; scenarioId?: string; atOffsetHours?: number },
): () => void {
  const controller = new AbortController();
  const token = getStoredKey();
  // With a scenario the stream shows the world under that scenario's edits,
  // recomputed on the same cadence as reality.
  const qs = new URLSearchParams();
  if (opts?.scenarioId) qs.set("scenarioId", opts.scenarioId);
  if (opts?.atOffsetHours != null) qs.set("atOffsetHours", String(opts.atOffsetHours));
  const query = qs.toString();
  const url =
    `${API_BASE}/v1/ontology/${encEnv(env)}/twin/stream` + (query ? `?${query}` : "");
  const maxRetries = opts?.maxRetries ?? 5;
  let stopped = false;

  const sleep = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      const id = setTimeout(resolve, ms);
      controller.signal.addEventListener("abort", () => {
        clearTimeout(id);
        resolve();
      });
    });

  void (async () => {
    let attempt = 0;
    while (!stopped) {
      try {
        const res = await fetch(url, {
          headers: {
            Accept: "text/event-stream",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) throw new Error(`stream status ${res.status}`);

        attempt = 0; // healthy connection — reset backoff
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const { events, remainder } = parseSseJsonEvents<TwinTreeSnapshot>(buffer);
          buffer = remainder;
          for (const evt of events) onData(evt);
        }
        // Stream closed cleanly by the server; loop to reconnect.
      } catch (err) {
        if (stopped || (err as Error).name === "AbortError") return;
      }

      attempt += 1;
      if (attempt > maxRetries) {
        onError();
        return;
      }
      // Exponential backoff capped at 30s.
      await sleep(Math.min(30_000, 1_000 * 2 ** (attempt - 1)));
    }
  })();

  return () => {
    stopped = true;
    controller.abort();
  };
}

// ---------------------------------------------------------------------------
// Shapes
//
// A polygon fits in an ordinary JSONB property already. What does not fit is
// "which of these catchment areas overlap", "what is nearest to here", "who is
// covered by nobody" — those are queries, and they need PostGIS.
//
// Every one of these degrades rather than throws when the extension is absent:
// `capability` says so, and the lists come back empty. The deployment this was
// written against does not have PostGIS, so that path is the normal one, not
// the edge case.
// ---------------------------------------------------------------------------

/** Loosely typed on purpose: PostGIS validates shapes far better than we can. */
export interface GeoJsonGeometry {
  type: string;
  coordinates?: unknown;
}

export interface GeoCapability {
  available: boolean;
  reason: string | null;
}

export interface InstanceShape {
  instanceId: string;
  instanceName: string;
  objectType: string;
  kind: string;
  geometry: GeoJsonGeometry;
  /** Square metres. Zero for points and lines. */
  areaM2: number;
  /**
   * The instance's declared properties. The map reads its colour and its tags
   * from here rather than from a palette in the client, so an institution
   * recolours its territories by editing the ontology.
   */
  properties?: Record<string, unknown>;
}

export interface ShapeOverlap {
  aId: string;
  aName: string;
  bId: string;
  bName: string;
  sharedM2: number;
  /** Share of the *smaller* of the two, 0–1 — the asymmetry is the point. */
  sharedOfSmaller: number;
}

export interface NearestShape {
  instanceId: string;
  name: string;
  objectType: string;
  metres: number;
}

export interface UncoveredSite {
  instanceId: string;
  name: string;
  objectType: string;
}

export async function fetchGeoCapability(env: string): Promise<GeoCapability> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/geo/capability`);
}

export async function listGeoShapes(env: string): Promise<{ shapes: InstanceShape[] }> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/geo/shapes`);
}

export async function saveGeoShape(
  env: string,
  instanceId: string,
  body: { kind: string; geometry: GeoJsonGeometry },
): Promise<InstanceShape> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/geo/shapes/${instanceId}`, {
    method: "PUT",
    body,
  });
}

export async function deleteGeoShape(
  env: string,
  instanceId: string,
): Promise<{ deleted: boolean }> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/geo/shapes/${instanceId}`, {
    method: "DELETE",
  });
}

export async function listGeoOverlaps(
  env: string,
  kind?: string,
): Promise<{ overlaps: ShapeOverlap[] }> {
  const q = kind ? `?kind=${encodeURIComponent(kind)}` : "";
  return apiFetch(`/v1/ontology/${encEnv(env)}/geo/overlaps${q}`);
}

export async function fetchGeoNearest(
  env: string,
  longitude: number,
  latitude: number,
  limit?: number,
): Promise<{ nearest: NearestShape[] }> {
  const qs = new URLSearchParams({ lng: String(longitude), lat: String(latitude) });
  if (limit) qs.set("limit", String(limit));
  return apiFetch(`/v1/ontology/${encEnv(env)}/geo/nearest?${qs.toString()}`);
}

export async function listGeoUncovered(
  env: string,
  kind?: string,
): Promise<{ uncovered: UncoveredSite[] }> {
  const q = kind ? `?kind=${encodeURIComponent(kind)}` : "";
  return apiFetch(`/v1/ontology/${encEnv(env)}/geo/uncovered${q}`);
}

// --- Event simulation -------------------------------------------------------

/** A fact the ontology could not supply, and what the export did instead. */
export interface SimGap {
  code:
    | "TYPE_WITHOUT_ROLE"
    | "NO_CARE_MODEL"
    | "ROUTE_WITHOUT_CAPACITY"
    | "POPULATION_WITHOUT_SIZE"
    | "FACILITY_WITHOUT_RESOURCES"
    | "PROPERTY_WITHOUT_BEHAVIOUR";
  message: string;
  subjects: string[];
}

/**
 * Something about how the twin is built that changes how a figure of the
 * export reads, without anything being missing: a unit that holds no capacity
 * of its own because it stands in its sub-units. Never listed among the gaps.
 */
export interface SimStructureNote {
  code: "CAPACITY_IN_SUBUNITS";
  message: string;
  subjects: string[];
}

export interface SimExportResource {
  id: string;
  category: SimRole;
  quantity: number;
  capacity: number;
  enables: string[];
}

export interface SimExportFacility {
  id: string;
  name: string;
  location: [number, number] | null;
  resources: Record<string, SimExportResource>;
  census: Record<string, number>;
}

export interface SimExport {
  environment: string;
  /** The twin scenario this was read under, or null for the live twin. */
  scenario_id: string | null;
  generated_at: string;
  facilities: SimExportFacility[];
  /**
   * Every instance that plays a role, with its properties intact.
   *
   * The `resources` and `census` on each facility are a *view* of these,
   * computed by the exporter from the same array. An effect that edits a
   * property is what changes a capacity, so the objects are what the composer
   * offers to target.
   */
  objects: SimObjectInstance[];
  /**
   * What the institution declared its types carry.
   *
   * This is the composer's vocabulary. It replaced a catalogue of quantities the
   * engine had invented — a length of stay, a mortality rate, an arrival rate —
   * which were one hospital's concepts shipped to every institution. A type with
   * no role travels too: "this declares no role, so nothing it represents enters
   * the simulation" is a better answer than the type being absent.
   */
  object_types: SimObjectType[];
  object_rules: { unavailable_keys: string[]; unavailable_values: string[] };
  populations: { id: string; name: string; size: number; served_by: string[] }[];
  edges: { source: string; target: string; kind: string; capacity: number; via: string }[];
  gaps: SimGap[];
  /** What the shape of the tree makes of the figures above. Nothing here is missing. */
  structure: SimStructureNote[];
}

/** One table of what actually happened during a run. */
export interface SimDataset {
  name: string;
  label: string;
  description: string;
  columns: string[];
  rows: Array<Array<string | number | boolean | null>>;
}

export interface SimComparison {
  /**
   * The event that was run, echoed back by the engine.
   *
   * Named `event`, because that is what the engine sends. It was declared here
   * as `scenario` with a `perturbations` list, and neither exists on the wire —
   * so the first run that ever reached the results card threw on
   * `result.scenario.name` and took the page down with it. Nothing caught it
   * because nothing had ever got that far: the proxy was cutting every run off
   * at sixty seconds first.
   *
   * The third time this session that the platform and the engine disagreed on a
   * field name in silence. `runReportProblem` below is the check that stops the
   * fourth from being invisible.
   */
  event: { id: string; name: string; description?: string; effects?: unknown[] };
  rows: Array<Record<string, string | number>>;
  facilities: number;
  horizon: number;
  activities: string[];
  weights: Record<string, number>;
  /**
   * How the rows were ordered: the counts in priority order, the gap below
   * which two rows are level, and the count that put the first row first.
   * Absent from an engine older than the ranking on counts.
   */
  ranking?: { by: string[]; tie_below: number; decided_by: string | null };
  /** Present only when the run was asked to collect them. */
  datasets?: SimDataset[];
}

/**
 * What is missing from a run report, named, or null when it is whole.
 *
 * A contract check at the seam rather than a type assertion, because the type
 * is a claim about the wire and the wire is written by another service in
 * another language. Twice this session a field was renamed on one side and
 * dropped in silence on the other; the failure was a blank page the second
 * time and a run that reported success while doing nothing the first.
 */
export function runReportProblem(result: SimComparison | null | undefined): string | null {
  if (!result) return "The run returned nothing.";
  if (!result.event || typeof result.event.name !== "string") {
    return "The run came back without the event it ran, so the engine and this page disagree about the shape of a result.";
  }
  if (!Array.isArray(result.rows)) return "The run came back with no ranking.";
  if (typeof result.horizon !== "number") return "The run came back without a horizon.";
  return null;
}

/**
 * The twin exactly as the engine reads it, gaps included.
 *
 * `twinScenarioId` reads through a scenario's proposed edits instead of the
 * live twin, which is what lets an event be tested against a plan — build the
 * wing, then flood the district — rather than only against today.
 */
export async function fetchSimExport(
  env: string,
  twinScenarioId?: string,
): Promise<SimExport> {
  const q = twinScenarioId ? `?scenarioId=${encodeURIComponent(twinScenarioId)}` : "";
  return apiFetch(`/v1/ontology/${encEnv(env)}/twin/sim-export${q}`);
}

/**
 * An event, as a list of effects.
 *
 * There are no effect *kinds* here, and that is the design. The engine used to
 * ship three classes — demand, capacity, connectivity — and a fourth was needed
 * the moment anyone modelled a disease that lingers rather than one that
 * spreads. Instead, an effect names a quantity from the engine's catalogue, and
 * the composer builds its form from that catalogue: adding something
 * perturbable server-side makes it appear here with no change to this file.
 *
 * Nothing says "crisis". A capacity multiplier above 1 opens a wing, and a
 * negative demand volume is a vaccination programme — the engine never tests
 * whether a change is good, and neither does this type.
 */
export type ProfileShape = "step" | "ramp" | "pulse" | "gaussian";
export type EffectOp = "multiply" | "add" | "set";
export type SelectorDimension =
  | "facility"
  | "category"
  | "activity"
  | "acuity"
  | "population"
  | "route"
  | "object_type";

export interface TemporalProfile {
  start: number;
  end: number | null;
  shape: ProfileShape;
  peak: number;
  peak_tick?: number | null;
}

/**
 * One addressable quantity, as the engine describes it.
 *
 * `compose` is reported but never offered as a choice: it is a property of what
 * the quantity is, and letting an author pick it is how a multiplier ends up
 * compounding every step until the network reads as destroyed.
 */
export interface SimTarget {
  path: string;
  label: string;
  help: string;
  selector: SelectorDimension[];
  ops: EffectOp[];
  compose: "baseline" | "accumulate";
  minimum: number | null;
  maximum: number | null;
  unit: string;
}

export interface SimEffect {
  id: string;
  target: string;
  /** Dimension -> chosen values. Missing or empty means every value of it. */
  select: Partial<Record<SelectorDimension, string[]>>;
  op: EffectOp;
  /**
   * Text is allowed on `object.property` only, because that target writes the
   * ontology's own vocabulary — "contaminated", "sick" — and forcing those
   * through a number was the limit that made a whole class of event unwritable.
   */
  value: number | string;
  /** Which property to change. `object.property` only. */
  property_key?: string | null;
  /** How many matching objects this reaches: all, a fraction, or a count. */
  reach?: number | null;
  /**
   * Where the effect starts on the map, how far it carries and how fast
   * (simulation-service/app/events/geo.py). Only on targets that name a
   * facility or a route; the engine refuses it elsewhere.
   */
  spatial?: SimSpatial | null;
  profile: TemporalProfile;
  /**
   * What the event builder needs to reopen a helper (an exposure, a profile)
   * that produced this effect. The engine ignores it; the platform stores it
   * with the effect.
   */
  builder?: BuilderTag;
}

export interface SimSpatial {
  /** Latitude, longitude. */
  epicentre: [number, number];
  radius_km: number | null;
  falloff: "none" | "linear" | "steep";
  speed_km_per_step: number | null;
}

/** Marks the effects one builder helper produced, and carries its inputs on the first. */
export interface BuilderTag {
  group: string;
  kind: "exposure" | "profile";
  inputs?: Record<string, unknown>;
}

/**
 * One property, as the institution declared it — the shape the export ships.
 *
 * Flatter than `PropertyDefinition`: bounds arrive as `min`/`max` rather than a
 * nested object, because this crosses a language boundary and the Python side
 * reads it field by field.
 */
export interface SimPropertyDef {
  key: string;
  type: PropertyType;
  label: string | null;
  unit: string | null;
  min: number | null;
  max: number | null;
  /** Null means nobody has said, which the composer reports rather than fills. */
  behaviour: PropertyBehaviour | null;
  /** What the engine reads this value as, or null for plain data. */
  mechanic: Mechanic | null;
}

export interface SimObjectType {
  name: string;
  role: SimRole | null;
  properties: SimPropertyDef[];
}

/** One instance from the ontology, as the export now carries it. */
export interface SimObjectInstance {
  id: string;
  type: string;
  /**
   * Null for an instance that carries no simulation role but still travels — a
   * care protocol is not space, staff, stuff or systems, and it crosses because
   * its properties feed the engine's mechanics.
   *
   * This was `SimRole` after the export started emitting nulls, which is a lie
   * a type erasure lets through: nothing crashes, and `ROLE_LABEL[o.role]`
   * quietly reads undefined.
   */
  role: SimRole | null;
  properties: Record<string, unknown>;
  at: string | null;
}

export interface SimCatalogue {
  templates: string[];
  policies: string[];
  targets: SimTarget[];
}

export async function fetchSimCatalogue(env: string): Promise<SimCatalogue> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/sim-catalogue`);
}

export interface SimEvent {
  id: string;
  name: string;
  description: string;
  horizon: number;
  effects: SimEffect[];
  twinScenarioId: string | null;
  createdAt: string;
  updatedAt: string;
}

export async function listSimEvents(
  env: string,
): Promise<{ events: SimEvent[] }> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/sim-events`);
}

export async function saveSimEvent(
  env: string,
  body: {
    name: string;
    description?: string;
    horizon: number;
    effects: SimEffect[];
    twinScenarioId: string | null;
  },
  id?: string,
): Promise<SimEvent> {
  const path = `/v1/ontology/${encEnv(env)}/sim-events${id ? `/${id}` : ""}`;
  return apiFetch(path, { method: id ? "PUT" : "POST", body });
}

export interface SimPolicy {
  id: string;
  name: string;
  description: string;
  rules: Record<string, unknown>[];
  createdAt: string;
  updatedAt: string;
}

export async function listSimPolicies(env: string): Promise<{ policies: SimPolicy[] }> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/sim-policies`);
}

export async function saveSimPolicy(
  env: string,
  body: { name: string; description: string; rules: Record<string, unknown>[] },
  id?: string,
): Promise<SimPolicy> {
  const path = `/v1/ontology/${encEnv(env)}/sim-policies${id ? `/${id}` : ""}`;
  return apiFetch(path, { method: id ? "PUT" : "POST", body });
}

export async function deleteSimPolicy(env: string, id: string): Promise<{ ok: true }> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/sim-policies/${id}`, { method: "DELETE" });
}

export async function deleteSimEvent(env: string, id: string): Promise<{ ok: true }> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/sim-events/${id}`, { method: "DELETE" });
}

/** A profile the organisation saved: a series, an exposure, or changes kept from an event. */
export interface SimProfileRecord {
  id: string;
  name: string;
  description: string;
  body: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export async function listSimProfiles(env: string): Promise<{ profiles: SimProfileRecord[] }> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/sim-profiles`);
}

export async function saveSimProfile(
  env: string,
  body: { name: string; description?: string; body: Record<string, unknown> },
  id?: string,
): Promise<SimProfileRecord> {
  const path = `/v1/ontology/${encEnv(env)}/sim-profiles${id ? `/${id}` : ""}`;
  return apiFetch(path, { method: id ? "PUT" : "POST", body });
}

export async function deleteSimProfile(env: string, id: string): Promise<{ ok: true }> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/sim-profiles/${id}`, { method: "DELETE" });
}

export async function runSimulation(
  env: string,
  body: {
    /** A shipped template. Mutually exclusive with `eventId`. */
    template?: string;
    /** An event composed here. Mutually exclusive with `scenario`. */
    eventId?: string;
    policies: string[];
    /** Responses written here rather than shipped with the engine. */
    customPolicies?: Record<string, unknown>[];
    /** Responses saved here, by id. */
    policyIds?: string[];
    seed?: number;
    populationSizes?: Record<string, number>;
    routeCapacity?: number;
    /** What to call the patients already in the beds when the run starts. */
    censusAcuity?: string;
    /** How full each kind of unit usually is, as a share by activity. Held for the whole run. */
    baselineOccupancy?: Record<string, number>;
    twinScenarioId?: string;
    /** Which tables of the run to bring back. Empty means the ranking only. */
    collect?: Array<"steps" | "facilities" | "decisions">;
  },
): Promise<SimComparison> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/twin/simulate`, {
    method: "POST",
    body,
  });
}

/** One step of one catchment, as the spreading model left it. */
export interface SpreadState {
  tick: number;
  population: string;
  states: Record<string, number>;
  incidence: Record<string, number>;
}

export interface SpreadResult {
  /** The run written as an event: effects the rest of the engine already reads. */
  event: { id: string; name: string; description: string; horizon: number; effects: unknown[] };
  states: SpreadState[];
  /**
   * Every state and coupling the declaration names.
   *
   * Read by the seed panel rather than typed by the reader: a state misspelled
   * by one letter seeds nothing, the run comes back empty, and nothing on
   * screen says why.
   */
  vocabulary: { states: string[]; couplings: string[] };
  /** The catchments, named: a run reports ids and a form has to show names. */
  populations: { id: string; name: string; size: number; couples: Record<string, number> }[];
  gaps: { code: string; message: string; subjects?: string[] }[];
  /** Set when `saveAs` was sent: the composed event the run was kept as. */
  saved: { id: string; name: string } | null;
}

export async function runSpread(
  env: string,
  body: {
    /** Units per state per catchment, keyed by the export's population ids. */
    seeds: Record<string, Record<string, number>>;
    horizon?: number;
    changes?: {
      layer: string;
      factor: number;
      fromStep?: number;
      toStep?: number | null;
      /** Export population ids whose residents it covers. Left out: every catchment. */
      populations?: string[];
    }[];
    /** Keep the run as a composed event under this name. */
    saveAs?: string;
    /** Read the declaration back — states, couplings, catchments — without running. */
    probe?: boolean;
    twinScenarioId?: string;
  },
): Promise<SpreadResult> {
  return apiFetch(`/v1/ontology/${encEnv(env)}/twin/spread`, { method: "POST", body });
}

export type { MeResult };
