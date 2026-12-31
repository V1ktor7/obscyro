/**
 * The data agent: how a connected source enters the ontology.
 *
 * What comes back is a plan and its test on every row, both made by the
 * server. This file holds what the page does with them, away from the screen:
 * which changes a person has to look at, and what a plan becomes when one of
 * them is refused or corrected by hand.
 */

import { API_BASE, apiFetch, getStoredKey } from "@/lib/auth";

export type Kind = "text" | "number" | "date";
export interface Plan {
  type: string;
  description: string;
  key: string[];
  newest: string | null;
  fields: { column: string; property: string; kind: Kind }[];
  links: { column: string; link: string; type: string; property: string }[];
}
export interface Report {
  rows: number;
  kept: number;
  newest: string | null;
  objects: number;
  isNew: boolean;
  updates: number;
  duplicates: number;
  duplicateExample: Record<string, unknown>[];
  fields: { property: string; filled: number; blank: number; unreadable: number; unreadableAs: string[]; isNew: boolean }[];
  links: { link: string; type: string; values: number; matched: number; missing: string[] }[];
  sample: Record<string, unknown>[];
  problems: string[];
}
export interface Step {
  title: string;
  ok: boolean;
  detail: string[];
}
export interface Connected {
  pipelineId: string;
  objects: number;
  linked: number;
  undoable: boolean;
  /** The type its objects are in, when it is known. */
  type?: string;
}
/** A page the agent puts in a tab: it shows it, and changes nothing in it. */
export interface Opening {
  page: string;
  /** The object type it opens on. */
  object: string | null;
}
export type AgentEvent =
  | { type: "status"; message: string }
  | { type: "step"; step: Step }
  | { type: "plan"; plan: Plan; report: Report }
  | ({ type: "open" } & Opening)
  | { type: "done"; say: string | null; plan: Plan | null; report: Report | null; model: string }
  | { type: "failed"; message: string };

const at = (env: string, what: string) => `/v1/ontology/${encodeURIComponent(env)}/data-agent/${what}`;

/** Read a response one JSON line at a time. A line cut between two pieces waits for its end. */
export async function readLines<E>(body: ReadableStream<Uint8Array>, onLine: (line: E) => void): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let held = "";
  const take = (line: string) => {
    if (!line.trim()) return;
    const read = JSON.parse(line) as { type?: string };
    if (read.type !== "ping") onLine(read as E);
  };
  for (;;) {
    const { done, value } = await reader.read();
    held += decoder.decode(value, { stream: !done });
    const lines = held.split("\n");
    held = done ? "" : lines.pop()!;
    lines.forEach(take);
    if (done) return;
  }
}

async function stream<E>(path: string, body: unknown, onLine: (line: E) => void, signal?: AbortSignal): Promise<void> {
  const key = getStoredKey();
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const said = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(said?.error?.message ?? `The server answered ${res.status}.`);
  }
  await readLines(res.body, onLine);
}

export function askAgent(env: string, body: { datasetId: string; model: string; request: string | null; before: string[]; plan: Plan | null }, onLine: (e: AgentEvent) => void, signal?: AbortSignal): Promise<void> {
  return stream(at(env, "ask"), body, onLine, signal);
}
export function testPlan(env: string, datasetId: string, plan: Plan): Promise<Report> {
  return apiFetch(at(env, "test"), { method: "POST", body: { datasetId, plan } });
}
export async function connectPlan(env: string, datasetId: string, plan: Plan): Promise<Connected> {
  let made: Connected | null = null;
  let why = "The connection was cut before the end. Open the source again to see where it stands.";
  await stream<{ type: string; message?: string } & Partial<Connected>>(at(env, "connect"), { datasetId, plan }, (e) => {
    if (e.type === "connected") made = { pipelineId: e.pipelineId!, objects: e.objects!, linked: e.linked!, undoable: e.undoable! };
    if (e.type === "failed") why = e.message!;
  });
  if (!made) throw new Error(why);
  return made;
}
export function disconnectPlan(env: string, pipelineId: string): Promise<{ type: string; objects: number }> {
  return apiFetch(at(env, "disconnect"), { method: "POST", body: { pipelineId } });
}

// ---------------------------------------------------------------------------
// What a person looks at.
// ---------------------------------------------------------------------------

export interface Change {
  /** `type`, `fields`, `newest`, or `link` and the name of the link. */
  id: string;
  title: string;
  /** What it adds, in a word or two. */
  adds: string;
}

/** What connecting would change, a line each: a line is undone alone, or read in full. */
export function changesOf(plan: Plan, report: Report): Change[] {
  const n = (x: number) => x.toLocaleString("en-CA");
  return [
    { id: "type", title: report.isNew ? `New type ${plan.type}` : `Into ${plan.type}`, adds: `+${n(report.objects - report.updates)} object${report.objects - report.updates === 1 ? "" : "s"}` },
    ...plan.links.map((l) => ({ id: `link ${l.link}`, title: `Linked to ${l.type}`, adds: `+${n(report.links.find((x) => x.link === l.link)?.matched ?? 0)} found` })),
    { id: "fields", title: `${plan.fields.length} column${plan.fields.length === 1 ? "" : "s"} mapped`, adds: `+${plan.fields.length}` },
    ...(plan.newest ? [{ id: "newest", title: `Newest ${plan.newest} only`, adds: `${n(report.kept)} of ${n(report.rows)} rows` }] : []),
  ];
}

/** The plan without one of its changes; null when nothing is left to propose. */
export function without(plan: Plan, id: string): Plan | null {
  if (id === "newest") return { ...plan, newest: null };
  if (id.startsWith("link ")) return { ...plan, links: plan.links.filter((l) => `link ${l.link}` !== id) };
  return null;
}

export function rename(plan: Plan, from: string, to: string): Plan {
  const name = (p: string) => (p === from ? to : p);
  return { ...plan, key: plan.key.map(name), fields: plan.fields.map((f) => ({ ...f, property: name(f.property) })) };
}
export const leaveOut = (plan: Plan, property: string): Plan => ({ ...plan, key: plan.key.filter((k) => k !== property), fields: plan.fields.filter((f) => f.property !== property) });
/** A column put back by hand: named after itself, and text until a person says otherwise. */
export function bringIn(plan: Plan, column: string, kind: Kind): Plan {
  const base = column.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^[_\d]+|_+$/g, "") || "column";
  let property = base;
  for (let i = 2; plan.fields.some((f) => f.property === property); i++) property = `${base}_${i}`;
  return { ...plan, fields: [...plan.fields, { column, property, kind }] };
}

export type Entry = { k: "me"; text: string } | { k: "say"; text: string } | { k: "step"; step: Step } | { k: "open"; open: Opening } | { k: "plan" };
export interface Talk {
  log: Entry[];
  plan: Plan | null;
  report: Report | null;
  busy: string | null;
  connected: Connected | null;
  /** Where each answer can be taken back to. */
  past: { plan: Plan | null; report: Report | null; log: Entry[] }[];
}
export const NEW_TALK: Talk = { log: [], plan: null, report: null, busy: null, connected: null, past: [] };

export const remember = (t: Talk): Talk => ({ ...t, past: [...t.past.slice(-19), { plan: t.plan, report: t.report, log: t.log }] });
export const restore = (t: Talk): Talk => {
  const last = t.past.at(-1);
  return last ? { ...t, ...last, past: t.past.slice(0, -1) } : t;
};
/** The results stay under the last thing done to them: one place, moved down as the talk goes on. */
const showPlan = (log: Entry[]): Entry[] => [...log.filter((e) => e.k !== "plan"), { k: "plan" }];

/** One line of the agent, added to what is on screen. */
export function heard(t: Talk, e: AgentEvent): Talk {
  if (e.type === "status") return { ...t, busy: e.message };
  if (e.type === "step") {
    const under = t.log.at(-1)?.k === "plan";
    const step: Entry = { k: "step", step: e.step };
    return { ...t, log: under ? [...t.log.slice(0, -1), step, { k: "plan" }] : [...t.log, step] };
  }
  if (e.type === "plan") return { ...t, plan: e.plan, report: e.report, connected: null, log: showPlan(t.log) };
  if (e.type === "open") return { ...t, log: [...t.log, { k: "open", open: { page: e.page, object: e.object } }] };
  if (e.type === "failed") return { ...t, busy: null, log: [...t.log, { k: "say", text: e.message }] };
  const stuck = e.report?.problems.length ? "This plan does not hold yet. Tell me what to change, or correct it by hand." : null;
  // What was opened says enough by itself.
  if (!e.say && t.log.at(-1)?.k === "open") return { ...t, busy: null };
  const say = e.say ?? stuck ?? (e.plan ? "Ready to review." : "I found nothing to propose.");
  return { ...t, busy: null, log: [...t.log, { k: "say", text: say }] };
}
