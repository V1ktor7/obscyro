import type { DbClient } from "../lib/db.js";
import { BadRequest, NotFound } from "../lib/errors.js";
import { proxyToNlp } from "../lib/nlp.js";
import {
  buildMapProperties,
  coerceValue,
  decide,
  readPath,
  type MappingRule,
} from "./channel-runner.js";
import { addReference, loadTableVersion, previewRows } from "./datasets.js";
import { newestOf as newestValue, newestRows } from "./data-profile.js";
import {
  findInstanceIdByKey,
  type KeyLookup,
  getOrCreateLinkType,
  insertLinkInstance,
  upsertInstanceByIdentity,
  type PropertyDef,
} from "./ontology.js";

// ---------------------------------------------------------------------------
// Pipeline execution.
//
// A pipeline is a DAG of nodes. Each node takes rows and returns rows; the
// executor walks the graph in dependency order and keeps per-node counts so the
// canvas can say where rows were lost. Losing rows silently is the failure this
// whole design is meant to make visible — a linear step list could report a
// final count and nothing else.
//
// Nodes are a fixed catalogue rather than user code. An escape hatch that runs
// arbitrary expressions over PHI is a security surface, and it removes the
// pressure to build the node someone actually needed.
// ---------------------------------------------------------------------------

export type Row = Record<string, unknown>;

/**
 * The single list of node kinds. The route's zod enum is built from this rather
 * than repeating it — a schema that silently disagrees with the type accepts a
 * node the executor cannot run, or rejects one it can.
 */
export const NODE_KINDS = [
  "dataset_input",
  "filter",
  "select",
  "derive",
  "cast",
  "expand",
  "join",
  "latest",
  "text_field",
  "extract_snomed",
  "validate_confidence",
  "object_output",
  "dataset_output",
] as const;

export type NodeKind = (typeof NODE_KINDS)[number];

export interface PipelineNode {
  id: string;
  kind: NodeKind;
  name: string;
  x: number;
  y: number;
  config: Record<string, unknown>;
}

/** toPort distinguishes the two inputs of a join; single-input nodes omit it. */
export interface PipelineEdge {
  from: string;
  to: string;
  toPort?: "left" | "right";
}

export interface Pipeline {
  id: string;
  projectId: string;
  name: string;
  slug: string;
  description: string | null;
  nodes: PipelineNode[];
  edges: PipelineEdge[];
  status: "draft" | "live" | "paused";
  lastRunAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
}

export interface NodeStat {
  in: number;
  out: number;
  dropped: number;
  ms: number;
  /**
   * Rows this node produced beyond the run's ceiling and therefore did not
   * pass on. Present only when it happened, so a small result and a truncated
   * one cannot be mistaken for each other.
   */
  truncated?: number;
  /** Links created, on an object output that has link rules. */
  linked?: number;
  /**
   * Instances an output declared complete removed because this run did not
   * write them. See `retireDecision`.
   */
  retired?: number;
  /** Why an output declared complete removed nothing, when it had candidates. */
  retireRefused?: string;
  /** Rows whose link target could not be found — reported, never silent. */
  unresolved?: number;
  /**
   * Link keys that matched more than one instance, counted once per key.
   *
   * The oldest match wins, which is arbitrary. Two OrgUnits named
   * `HND Emergency` — one under a hospital, one under a regional tree — meant
   * an import attached every bed to whichever was created first, and the run
   * reported complete success. Counting the misses and not the collisions made
   * a mis-linked import indistinguishable from a clean one.
   */
  ambiguous?: number;
  ambiguousKeys?: string[];
  error?: string;
}

/**
 * Attach a new instance to an existing one.
 *
 * A property holding "6 Ouest — médecine" is a string; a link to the OrgUnit of
 * that name is a graph edge, and only the second one makes the twin count the
 * patient. This is the rule that turns the first into the second.
 */
export interface LinkRule {
  /** Link type name, e.g. "located_in". Created if it does not exist. */
  linkType: string;
  /** Object type to search, e.g. "OrgUnit". */
  targetType: string;
  /** Column on the row holding the value to match. */
  fromColumn: string;
  /** Property on the target instance to match it against, e.g. "name". */
  targetProperty: string;
  /** "out" = the new instance is the source of the link. Default "out". */
  direction?: "out" | "in";
}

export interface RunResult {
  runId: string | null;
  status: "succeeded" | "failed";
  rowsIn: number;
  rowsOut: number;
  nodeStats: Record<string, NodeStat>;
  /** Sample rows per node, populated in preview mode only. */
  samples: Record<string, Row[]>;
  /**
   * What would stop a run, reported by preview too.
   *
   * Validation used to happen only on a run, so a pipeline could preview
   * perfectly — rows in, rows out, links made — and then refuse to execute.
   * The preview is where people decide the thing works; it has to say the same
   * thing the run will.
   */
  issues: ValidationIssue[];
  error: string | null;
}

const PREVIEW_ROWS = 25;
// Enough for the whole of a national weekly aggregate — the federal wastewater
// file is 61 098 rows and was being cut to 50 000 before a single filter ran.
// The cut is not the danger on its own; the danger is that it happened in
// silence, so a run could serve last month's figures the day the current week
// fell past the ceiling and nothing would say so.
export const MAX_ROWS = 150_000;

export interface NodeMeta {
  kind: NodeKind;
  label: string;
  category: "Input" | "Clean" | "Shape" | "Combine" | "Clinical" | "Output";
  description: string;
  inputs: number;
  outputs: number;
}

/**
 * The palette. Kept in the backend for the same reason the connector catalogue
 * is: it is the one place that can honestly say what actually runs.
 */
export const NODE_CATALOGUE: NodeMeta[] = [
  {
    kind: "dataset_input",
    label: "Dataset",
    category: "Input",
    description: "Read a table or stream.",
    inputs: 0,
    outputs: 1,
  },
  {
    kind: "cast",
    label: "Cast / clean",
    category: "Clean",
    description: "Convert types, trim whitespace, fill blanks.",
    inputs: 1,
    outputs: 1,
  },
  {
    kind: "filter",
    label: "Filter",
    category: "Shape",
    description: "Keep only rows matching a rule.",
    inputs: 1,
    outputs: 1,
  },
  {
    kind: "select",
    label: "Select columns",
    category: "Shape",
    description: "Keep, drop or rename columns.",
    inputs: 1,
    outputs: 1,
  },
  {
    kind: "derive",
    label: "Derive column",
    category: "Shape",
    description: "Compute a new field from existing ones.",
    inputs: 1,
    outputs: 1,
  },
  {
    kind: "expand",
    label: "Expand a count",
    category: "Shape",
    description: "One row per unit of a counted quantity.",
    inputs: 1,
    outputs: 1,
  },
  {
    kind: "join",
    label: "Join",
    category: "Combine",
    description: "Combine two inputs on a key.",
    inputs: 2,
    outputs: 1,
  },
  {
    kind: "text_field",
    label: "Text field",
    category: "Clinical",
    description: "Pull the free text out of a column, following a path into JSON if needed.",
    inputs: 1,
    outputs: 1,
  },
  {
    kind: "extract_snomed",
    label: "Extract → SNOMED",
    category: "Clinical",
    description: "Find clinical concepts in free text. One note becomes one row per concept.",
    inputs: 1,
    outputs: 1,
  },
  {
    kind: "validate_confidence",
    label: "Validate",
    category: "Clinical",
    description: "Route low-confidence rows to review, and drop duplicates.",
    inputs: 1,
    outputs: 1,
  },
  {
    kind: "object_output",
    label: "Object type",
    category: "Output",
    description: "Upsert rows into the ontology.",
    inputs: 1,
    outputs: 0,
  },
  {
    kind: "dataset_output",
    label: "Dataset",
    category: "Output",
    description: "Write a derived table.",
    inputs: 1,
    outputs: 0,
  },
];

// --- graph ------------------------------------------------------------------

/** Nodes in dependency order. Throws on a cycle rather than looping. */
export function topoSort(nodes: PipelineNode[], edges: PipelineEdge[]): PipelineNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const indegree = new Map(nodes.map((n) => [n.id, 0]));
  const outgoing = new Map<string, string[]>();
  for (const e of edges) {
    if (!byId.has(e.from) || !byId.has(e.to)) continue;
    indegree.set(e.to, (indegree.get(e.to) ?? 0) + 1);
    outgoing.set(e.from, [...(outgoing.get(e.from) ?? []), e.to]);
  }
  const queue = nodes.filter((n) => (indegree.get(n.id) ?? 0) === 0).map((n) => n.id);
  const order: PipelineNode[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    order.push(byId.get(id)!);
    for (const next of outgoing.get(id) ?? []) {
      const d = (indegree.get(next) ?? 1) - 1;
      indegree.set(next, d);
      if (d === 0) queue.push(next);
    }
  }
  if (order.length !== nodes.length) {
    throw BadRequest("PIPELINE_CYCLE", "This pipeline has a cycle — rows would never stop moving.");
  }
  return order;
}

export interface ValidationIssue {
  nodeId: string | null;
  message: string;
}

/**
 * Problems worth blocking a run for. Reported all at once: fixing one at a time
 * because the executor stopped at the first is the slowest possible loop.
 */
export function validate(p: Pick<Pipeline, "nodes" | "edges">): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const inputsOf = new Map<string, PipelineEdge[]>();
  for (const e of p.edges) {
    inputsOf.set(e.to, [...(inputsOf.get(e.to) ?? []), e]);
  }

  if (p.nodes.length === 0) {
    issues.push({ nodeId: null, message: "The pipeline is empty." });
  }
  if (!p.nodes.some((n) => n.kind === "dataset_input")) {
    issues.push({ nodeId: null, message: "Add an input — a pipeline needs somewhere to read from." });
  }
  if (!p.nodes.some((n) => n.kind === "object_output" || n.kind === "dataset_output")) {
    issues.push({
      nodeId: null,
      message: "Add an output — otherwise the rows are computed and thrown away.",
    });
  }

  for (const n of p.nodes) {
    const ins = inputsOf.get(n.id) ?? [];
    if (n.kind === "dataset_input") {
      if (!n.config.datasetId) issues.push({ nodeId: n.id, message: "Pick a dataset to read." });
      if (ins.length > 0) issues.push({ nodeId: n.id, message: "An input node cannot have an input." });
      continue;
    }
    if (ins.length === 0) {
      issues.push({ nodeId: n.id, message: "Nothing feeds this node." });
      continue;
    }
    if (n.kind === "join") {
      const ports = new Set(ins.map((e) => e.toPort ?? "left"));
      if (ins.length !== 2 || ports.size !== 2) {
        issues.push({ nodeId: n.id, message: "A join needs exactly one left and one right input." });
      }
      if (!n.config.leftKey || !n.config.rightKey) {
        issues.push({ nodeId: n.id, message: "A join needs a key column on each side." });
      }
    } else if (n.kind === "cast") {
      if (ins.length > 1) {
        issues.push({ nodeId: n.id, message: "This node takes a single input." });
      }
      // A cast node reads `casts`. Configured under any other name it converts
      // nothing, drops nothing, and reports success — the rows arrive at the
      // object writer exactly as they left the source, and the only sign is a
      // type coercion failing somewhere further down that nobody connects back
      // to here. Say it at validation instead.
      const casts = Array.isArray(n.config.casts) ? (n.config.casts as unknown[]) : [];
      const trim = Array.isArray(n.config.trim) ? (n.config.trim as unknown[]) : [];
      const fill = Object.keys((n.config.fillNulls ?? {}) as object);
      if (casts.length === 0 && trim.length === 0 && fill.length === 0) {
        issues.push({
          nodeId: n.id,
          message: "This cast converts nothing. Its rules belong under `casts`.",
        });
      }
    } else if (n.kind === "derive") {
      if (ins.length > 1) {
        issues.push({ nodeId: n.id, message: "This node takes a single input." });
      }
      // `applyDerive` returns its rows untouched when `as` is empty: no column,
      // no error, a run that reports success. The same silence as a cast
      // configured under the wrong key, and it costs the same — a column
      // everything downstream reads as simply absent from the source.
      if (!String(n.config.as ?? "").trim()) {
        issues.push({
          nodeId: n.id,
          message: "Name the column this writes, otherwise the value is computed and dropped.",
        });
      }
      const op = String(n.config.op ?? "constant");
      const cols = Array.isArray(n.config.columns) ? (n.config.columns as unknown[]) : [];
      if (op === "format") {
        // `format` names its columns inside the template, so the check below
        // would reject every correct one. The template itself is static
        // config, which means a malformed one can be read here rather than
        // discovered as a column of nulls three nodes downstream.
        const template = String(n.config.template ?? "");
        if (!template) {
          issues.push({ nodeId: n.id, message: "Write the template this fills in." });
        } else {
          const read = templateParts(template);
          if (!read.ok) {
            issues.push({ nodeId: n.id, message: read.message });
          } else if (read.columns.length === 0) {
            issues.push({
              nodeId: n.id,
              message:
                "This template names no column, so every row would get the same text. A constant says that more plainly.",
            });
          }
        }
      } else if (op !== "constant" && cols.length === 0) {
        issues.push({
          nodeId: n.id,
          message: `"${op}" reads columns, and none are named — every row would get the same empty value.`,
        });
      }
    } else if (n.kind === "latest") {
      if (ins.length > 1) {
        issues.push({ nodeId: n.id, message: "This node takes a single input." });
      }
      // Caught here rather than at run time: a `latest` with no key silently
      // becomes a pass-through, and the series it was meant to reduce arrives
      // whole at the object writer.
      const keys = Array.isArray(n.config.keys) ? (n.config.keys as unknown[]) : [];
      if (keys.length === 0 || !n.config.orderBy) {
        issues.push({
          nodeId: n.id,
          message: "Keeping the latest row needs key columns and the column that orders them.",
        });
      }
    } else if (ins.length > 1) {
      issues.push({ nodeId: n.id, message: "This node takes a single input." });
    }
    if (n.kind === "expand" && !n.config.countColumn) {
      issues.push({
        nodeId: n.id,
        message: "Name the column holding the count, otherwise every row passes through as one.",
      });
    }
    if (n.kind === "object_output") {
      const ident = n.config.identityProperties;
      if (!Array.isArray(ident) || ident.length === 0) {
        issues.push({
          nodeId: n.id,
          message:
            "Pick at least one property as the key, otherwise every run duplicates the rows instead of updating them.",
        });
      }
    }
    if (n.kind === "dataset_output" && !n.config.datasetId) {
      issues.push({ nodeId: n.id, message: "Pick a dataset to write to." });
    }
    if (n.kind === "object_output") {
      // A half-filled link rule is worse than none: it looks configured on the
      // canvas and silently links nothing.
      for (const r of (n.config.linkRules ?? []) as LinkRule[]) {
        const missing = (["linkType", "targetType", "fromColumn", "targetProperty"] as const).filter(
          (k) => !r?.[k],
        );
        if (missing.length > 0) {
          issues.push({
            nodeId: n.id,
            message: `A link rule is incomplete — missing ${missing.join(", ")}.`,
          });
        }
      }
    }
    if (n.kind === "text_field" && !n.config.column) {
      issues.push({ nodeId: n.id, message: "Pick the column that holds the text." });
    }
    if (n.kind === "extract_snomed" && !process.env.NLP_SERVICE_URL) {
      issues.push({
        nodeId: n.id,
        message: "Extraction needs NLP_SERVICE_URL configured — this node cannot run without it.",
      });
    }
  }

  // Sending free text straight to the ontology writes the note, not the
  // concepts in it; the extraction has to sit between them.
  const extracts = p.nodes.filter((n) => n.kind === "extract_snomed");
  for (const e of extracts) {
    const reaches = (from: string, seen = new Set<string>()): boolean => {
      if (seen.has(from)) return false;
      seen.add(from);
      return p.edges
        .filter((x) => x.from === from)
        .some((x) => {
          const next = p.nodes.find((n) => n.id === x.to);
          return next?.kind === "object_output" || reaches(x.to, seen);
        });
    };
    if (!reaches(e.id)) {
      issues.push({
        nodeId: e.id,
        message: "Extracted concepts do not reach an output — they are computed and discarded.",
      });
    }
  }
  return issues;
}

// --- transforms -------------------------------------------------------------

function compare(a: unknown, op: string, b: unknown): boolean {
  if (op === "is_null") return a === null || a === undefined || a === "";
  if (op === "not_null") return !(a === null || a === undefined || a === "");
  if (a === null || a === undefined) return false;
  const bothNumeric = !Number.isNaN(Number(a)) && !Number.isNaN(Number(b)) && b !== "";
  const x = bothNumeric ? Number(a) : String(a).toLowerCase();
  const y = bothNumeric ? Number(b) : String(b).toLowerCase();
  switch (op) {
    case "eq":
      return x === y;
    case "ne":
      return x !== y;
    case "gt":
      return x > y;
    case "gte":
      return x >= y;
    case "lt":
      return x < y;
    case "lte":
      return x <= y;
    case "contains":
      return String(a).toLowerCase().includes(String(b).toLowerCase());
    default:
      return false;
  }
}

/**
 * One row per entity: the most recent, and only that one.
 *
 * Sources publish series, not snapshots. Montreal's air quality file carries a
 * row per station per hour of the day; the federal wastewater aggregate carries
 * three hundred weeks per site and measure. Everything downstream — an object
 * keyed by station, a metric, a threshold — wants the current reading, and
 * until now the only way to get one was to write every row and let the last
 * one in file order win. That works exactly as long as the publisher keeps
 * sorting the file the way it happens to sort it today.
 *
 * Two rules make the result trustworthy rather than merely plausible:
 *
 *   comparison   a column whose every value reads as a number is compared as
 *                numbers, everything else as text. Mixing the two is what
 *                makes hour "11" sort below hour "9", and an off-by-one-hour
 *                reading is the kind of wrong that never announces itself.
 *
 *   absence      a row that carries a readable order value always beats one
 *                that does not, but a key whose rows *all* lack it still keeps
 *                one. An entity must never vanish because its timestamp is
 *                missing — that would turn a reporting gap into a hospital
 *                that does not exist.
 *
 * Ties are resolved by input order, deterministically, because two rows the
 * declared order cannot separate have to resolve the same way on every run.
 */
export function applyLatest(rows: Row[], cfg: Record<string, unknown>): Row[] {
  const keys = (Array.isArray(cfg.keys) ? (cfg.keys as unknown[]) : [])
    .map((k) => String(k))
    .filter((k) => k.length > 0);
  const orderBy = String(cfg.orderBy ?? "").trim();
  // Misconfigured, this node would pass the whole series through — the exact
  // failure it exists to prevent, and a silent one. Refuse instead.
  if (keys.length === 0 || !orderBy) {
    throw BadRequest(
      "LATEST_INCOMPLETE",
      "Keeping the latest row needs at least one key column and the column that orders them.",
    );
  }

  const missing = (v: unknown) => v === null || v === undefined || v === "";
  // Decided once over the whole column, not per pair: a column that is numeric
  // apart from one stray value must not silently switch comparison halfway.
  const numeric = rows.every((r) => missing(r[orderBy]) || !Number.isNaN(Number(r[orderBy])));

  const newer = (a: unknown, b: unknown): boolean => {
    const am = missing(a);
    const bm = missing(b);
    if (am) return false;
    if (bm) return true;
    if (numeric) return Number(a) > Number(b);
    return String(a) > String(b);
  };

  const best = new Map<string, Row>();
  const seen: string[] = [];
  for (const r of rows) {
    // A missing key part is its own value, so two entities are never merged
    // just because one of them is unlabelled.
    const k = keys
      .map((c) => (r[c] === null || r[c] === undefined ? " " : String(r[c])))
      .join("");
    const held = best.get(k);
    if (!held) {
      best.set(k, r);
      seen.push(k);
    } else if (newer(r[orderBy], held[orderBy])) {
      best.set(k, r);
    }
  }
  return seen.map((k) => best.get(k)!);
}

export function applyFilter(rows: Row[], cfg: Record<string, unknown>): Row[] {
  const col = String(cfg.column ?? "");
  const op = String(cfg.op ?? "eq");
  const value = cfg.value;
  if (!col) return rows;
  return rows.filter((r) => compare(r[col], op, value));
}

/**
 * One row per unit of a counted quantity.
 *
 * Every capacity register in the world publishes a count — "this installation
 * is licensed for 30 permanent beds" — and the twin reasons about units, because
 * a bed is either free or holding someone and a number cannot be either. The
 * gap between the two has to be closed somewhere, and doing it in a spreadsheet
 * before upload means the file that arrives is no longer the file the ministry
 * published. So it is closed here, where the reshaping is visible on the canvas
 * and re-runs when the register does.
 *
 * Each output row carries its own index, because the rows are otherwise
 * identical and an upsert keyed on the source columns would collapse thirty
 * beds back into one.
 */
export function applyExpand(
  rows: Row[],
  cfg: Record<string, unknown>,
): { rows: Row[]; dropped: number; issue: string | null } {
  const col = String(cfg.countColumn ?? "");
  const indexAs = String(cfg.indexColumn ?? "unit_index");
  // A ceiling on one row, not on the run: a register that says 4 000 000 is a
  // misread column, and expanding it would take the whole run down rather than
  // naming the row that was wrong.
  const perRow = Number(cfg.maxPerRow ?? 5000);
  if (!col) return { rows, dropped: 0, issue: null };

  const out: Row[] = [];
  let dropped = 0;
  let worst = 0;
  let worstAt: string | null = null;
  for (const r of rows) {
    const raw = r[col];
    const n = Math.floor(Number(raw));
    // Not a number, zero, or negative: no units to make. Dropped rather than
    // passed through as one, because passing it through would silently turn a
    // blank capacity into a single bed.
    if (!Number.isFinite(n) || n <= 0) {
      dropped++;
      continue;
    }
    if (n > perRow) {
      if (n > worst) {
        worst = n;
        worstAt = String(r[String(cfg.labelColumn ?? "")] ?? "");
      }
      dropped++;
      continue;
    }
    for (let i = 1; i <= n; i++) out.push({ ...r, [indexAs]: i });
  }
  const issue =
    worst > 0
      ? `A row asks for ${worst.toLocaleString("en-CA")} units${worstAt ? ` (${worstAt})` : ""}, ` +
        `past the ${perRow.toLocaleString("en-CA")} allowed per row. Check the column is the ` +
        `count and not an amount, or raise the ceiling.`
      : null;
  return { rows: out, dropped, issue };
}

export function applySelect(rows: Row[], cfg: Record<string, unknown>): Row[] {
  const keep = Array.isArray(cfg.keep) ? (cfg.keep as string[]) : null;
  const drop = new Set(Array.isArray(cfg.drop) ? (cfg.drop as string[]) : []);
  const rename = (cfg.rename ?? {}) as Record<string, string>;
  return rows.map((r) => {
    const out: Row = {};
    for (const [k, v] of Object.entries(r)) {
      if (drop.has(k)) continue;
      if (keep && keep.length > 0 && !keep.includes(k)) continue;
      out[rename[k] ?? k] = v;
    }
    return out;
  });
}

/**
 * One piece of a template: literal text, or a column with an optional width.
 */
export type TemplatePart = { text: string } | { column: string; pad: number };

export type TemplateRead =
  | { ok: true; parts: TemplatePart[]; columns: string[] }
  | { ok: false; message: string };

/**
 * Read a template like `{date}T{heure:02}:00`.
 *
 * Written for a real shape: the RSQA publishes the day in one column and the
 * hour in another, as 9 rather than "09". Nothing in the ontology could carry
 * that as an observation stamp — the parser wants two digits — so eight air
 * quality stations reported an unknown reading age, and a figure taken nine
 * hours ago was painted exactly like one taken ten minutes ago.
 *
 * `{{` and `}}` write a literal brace. `:0N` pads on the left with zeros to
 * width N, which is the only spec there is; anything else is refused here
 * rather than ignored, because ignoring it produces `2026-09-14T9:00`, a
 * string the stamp parser rejects — and the failure then surfaces as "reading
 * age unknown" with nothing pointing back at the template.
 */
export function templateParts(template: string): TemplateRead {
  const parts: TemplatePart[] = [];
  const columns: string[] = [];
  let text = "";
  const flush = () => {
    if (text) parts.push({ text });
    text = "";
  };

  for (let i = 0; i < template.length; i++) {
    const c = template[i];
    if (c === "{" && template[i + 1] === "{") {
      text += "{";
      i++;
      continue;
    }
    if (c === "}" && template[i + 1] === "}") {
      text += "}";
      i++;
      continue;
    }
    if (c === "}") {
      return {
        ok: false,
        message: `A "}" at position ${i + 1} closes nothing — write "}}" for a literal brace.`,
      };
    }
    if (c !== "{") {
      text += c;
      continue;
    }
    const end = template.indexOf("}", i + 1);
    if (end === -1) {
      return { ok: false, message: `A "{" at position ${i + 1} is never closed.` };
    }
    const body = template.slice(i + 1, end);
    i = end;
    const colon = body.indexOf(":");
    const column = (colon === -1 ? body : body.slice(0, colon)).trim();
    const spec = colon === -1 ? "" : body.slice(colon + 1).trim();
    if (!column) {
      return { ok: false, message: `An empty placeholder "{${body}}" names no column.` };
    }
    let pad = 0;
    if (spec) {
      // `:02` reads like %02d on purpose. It is the one spec, so an
      // unrecognised one is a mistake rather than a feature nobody wrote yet.
      const m = /^0(\d+)$/.exec(spec);
      const width = m ? Number(m[1]) : 0;
      if (!m || width < 1 || width > 20) {
        return {
          ok: false,
          message: `"{${body}}" — "${spec}" is not a width. Write ":02" to pad with zeros to two characters.`,
        };
      }
      pad = width;
    }
    flush();
    parts.push({ column, pad });
    if (!columns.includes(column)) columns.push(column);
  }
  flush();
  return { ok: true, parts, columns };
}

/**
 * Fill a template from one row, or write nothing.
 *
 * Strict where `concat` is lenient, and the difference is the point. `concat`
 * joins things that happen to sit together, so a missing one leaves a shorter
 * string. A template composes a single value out of parts — a timestamp, an
 * identifier — and a value with a hole in it is not a shorter value. Padding
 * an absent hour would write "00" and publish a midnight reading nobody took.
 */
export function renderTemplate(parts: TemplatePart[], row: Row): string | null {
  let out = "";
  for (const part of parts) {
    if ("text" in part) {
      out += part.text;
      continue;
    }
    const raw = row[part.column];
    // Absent, not falsy: hour 0 is midnight and has to survive this.
    if (raw === null || raw === undefined) return null;
    const v = String(raw);
    if (v.trim() === "") return null;
    out += part.pad > 0 ? v.padStart(part.pad, "0") : v;
  }
  return out;
}

function datePart(value: unknown, part: string): unknown {
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return null;
  switch (part) {
    case "year":
      return d.getUTCFullYear();
    case "month":
      return d.getUTCMonth() + 1;
    case "day":
      return d.getUTCDate();
    case "hour":
      return d.getUTCHours();
    case "date":
      return d.toISOString().slice(0, 10);
    default:
      return null;
  }
}

/**
 * A fixed set of derivations rather than an expression language. The dropdown
 * covers what pipelines actually need; a parser would be a mini-compiler and an
 * injection surface for the sake of the cases it does not cover yet.
 */
export function applyDerive(rows: Row[], cfg: Record<string, unknown>): Row[] {
  const as = String(cfg.as ?? "").trim();
  const op = String(cfg.op ?? "constant");
  if (!as) return rows;
  const cols = Array.isArray(cfg.columns) ? (cfg.columns as string[]) : [];
  const sep = String(cfg.separator ?? "");
  const literal = cfg.value;
  // Read once for the whole file rather than per row. A template that cannot
  // be read writes nothing, and validation refuses it before a run gets here.
  const tmpl = op === "format" ? templateParts(String(cfg.template ?? "")) : null;

  return rows.map((r) => {
    let v: unknown = null;
    switch (op) {
      case "constant":
        v = literal ?? null;
        break;
      case "concat":
        v = cols.map((c) => (r[c] === null || r[c] === undefined ? "" : String(r[c]))).join(sep);
        break;
      case "format":
        v = tmpl && tmpl.ok ? renderTemplate(tmpl.parts, r) : null;
        break;
      case "coalesce":
        v = cols.map((c) => r[c]).find((x) => x !== null && x !== undefined && x !== "") ?? null;
        break;
      case "date_part":
        v = datePart(r[cols[0] ?? ""], String(cfg.part ?? "date"));
        break;
      case "arithmetic": {
        const a = Number(r[cols[0] ?? ""]);
        const b = cols[1] ? Number(r[cols[1]]) : Number(literal);
        if (Number.isNaN(a) || Number.isNaN(b)) {
          v = null;
          break;
        }
        const arith = String(cfg.arith ?? "add");
        v =
          arith === "add" ? a + b
          : arith === "subtract" ? a - b
          : arith === "multiply" ? a * b
          : arith === "divide" ? (b === 0 ? null : a / b)
          // Whichever of the two is larger, or smaller. A register that
          // publishes both a licensed figure and an observed one needs this to
          // say what a service actually holds today, and without it the only
          // way to get there is to compute the column in a spreadsheet before
          // upload — which makes the file that arrives no longer the file that
          // was published.
          : arith === "max" ? Math.max(a, b)
          : arith === "min" ? Math.min(a, b)
          : null;
        break;
      }
      case "conditional":
        v = compare(r[cols[0] ?? ""], String(cfg.compareOp ?? "eq"), cfg.compareTo)
          ? (cfg.thenValue ?? null)
          : (cfg.elseValue ?? null);
        break;
      default:
        v = null;
    }
    return { ...r, [as]: v };
  });
}

interface CastRule {
  column: string;
  to: "string" | "number" | "boolean" | "date";
}

/**
 * Casting is where rows legitimately die: a value that will not become a number
 * is a real problem, not a formatting quirk. onError decides whether that costs
 * the field or the row, and either way the count is reported.
 */
export function applyCast(rows: Row[], cfg: Record<string, unknown>): { rows: Row[]; dropped: number } {
  const casts = (Array.isArray(cfg.casts) ? cfg.casts : []) as CastRule[];
  const trim = new Set(Array.isArray(cfg.trim) ? (cfg.trim as string[]) : []);
  const fill = (cfg.fillNulls ?? {}) as Record<string, unknown>;
  const onError = String(cfg.onError ?? "null");

  const out: Row[] = [];
  let dropped = 0;
  for (const r of rows) {
    const next: Row = { ...r };
    let fatal = false;
    for (const c of trim) {
      if (typeof next[c] === "string") next[c] = (next[c] as string).trim();
    }
    for (const [k, v] of Object.entries(fill)) {
      if (next[k] === null || next[k] === undefined || next[k] === "") next[k] = v;
    }
    for (const c of casts) {
      if (!c?.column) continue;
      const { value, issue } = coerceValue(next[c.column], c.to, c.column);
      if (issue && onError === "drop_row") {
        fatal = true;
        break;
      }
      next[c.column] = issue ? null : value;
    }
    if (fatal) dropped++;
    else out.push(next);
  }
  return { rows: out, dropped };
}

export function applyJoin(
  left: Row[],
  right: Row[],
  cfg: Record<string, unknown>,
): Row[] {
  const lk = String(cfg.leftKey ?? "");
  const rk = String(cfg.rightKey ?? "");
  const kind = String(cfg.kind ?? "inner");
  const prefix = String(cfg.rightPrefix ?? "");
  const index = new Map<string, Row[]>();
  for (const r of right) {
    const k = String(r[rk] ?? "");
    index.set(k, [...(index.get(k) ?? []), r]);
  }
  const out: Row[] = [];
  for (const l of left) {
    const matches = index.get(String(l[lk] ?? ""));
    if (!matches || matches.length === 0) {
      if (kind === "left") out.push({ ...l });
      continue;
    }
    for (const m of matches) {
      const merged: Row = { ...l };
      for (const [k, v] of Object.entries(m)) {
        // A right-side column with the same name as a left-side one would
        // overwrite it and read as data loss later, so collisions are renamed
        // rather than resolved silently.
        const key = prefix ? `${prefix}${k}` : k in l && k !== rk ? `${k}_right` : k;
        merged[key] = v;
      }
      out.push(merged);
    }
  }
  return out;
}

// --- clinical text nodes ----------------------------------------------------
//
// These three carried the channel's actual value. Splitting them out of the
// linear runner is what lets any dataset feed them, and what lets the concepts
// they produce be filtered, joined and mapped like any other rows.

interface NlpConcept {
  span: string;
  candidates: Array<{ code: string; display: string; cosine: number }>;
  code: string | null;
  cosine: number;
  concept_confidence: number;
  status: "resolved" | "flag" | "unresolved";
}

interface NlpAxis {
  value: string;
  confidence: number;
}

interface NlpContext {
  span: string;
  context: {
    assertion: NlpAxis | null;
    subject: NlpAxis | null;
    temporality: NlpAxis | null;
    certainty: NlpAxis | null;
    role: NlpAxis | null;
  };
  context_confidence: number;
  readable_note: string;
}

/**
 * Pull the free text out of a row. A column may hold plain text or a JSON blob
 * the useful part is buried in, so a dot path is accepted for the second case.
 */
export function applyTextField(
  rows: Row[],
  cfg: Record<string, unknown>,
): { rows: Row[]; dropped: number } {
  const from = String(cfg.column ?? "");
  const path = String(cfg.fieldPath ?? "").trim();
  const as = String(cfg.as ?? "text");
  if (!from) return { rows, dropped: 0 };

  const out: Row[] = [];
  let dropped = 0;
  for (const r of rows) {
    let text = r[from];
    if (path) {
      const source =
        typeof text === "string" ? safeJson(text) : (text as Record<string, unknown> | null);
      if (source) text = readPath(source, path);
    }
    // A row with no text cannot be extracted from; dropping it here and
    // counting it beats sending empty strings to the model.
    if (typeof text !== "string" || text.trim() === "") {
      dropped++;
      continue;
    }
    out.push({ ...r, [as]: text });
  }
  return { rows: out, dropped };
}

function safeJson(s: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(s);
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Extract SNOMED concepts from a text column.
 *
 * This node fans out: one note produces one row per concept found. Row counts
 * going up here is correct, not a bug — and a note that yields nothing is
 * counted as dropped rather than vanishing, which is the failure the channel
 * version reported only in aggregate.
 */
export async function applyExtractSnomed(
  rows: Row[],
  cfg: Record<string, unknown>,
): Promise<{ rows: Row[]; dropped: number }> {
  const textCol = String(cfg.textColumn ?? "text");
  const language = String(cfg.language ?? "auto");
  const threshold = Number(cfg.acceptThreshold ?? 0.85);
  const withContexts = cfg.withContexts !== false;

  const out: Row[] = [];
  let dropped = 0;

  for (const r of rows) {
    const text = r[textCol];
    if (typeof text !== "string" || text.trim() === "") {
      dropped++;
      continue;
    }

    const { concepts } = await proxyToNlp<{ concepts: NlpConcept[] }>("/extract/concepts", {
      text,
      language,
    });
    if (concepts.length === 0) {
      dropped++;
      continue;
    }

    let contexts: NlpContext[] = [];
    if (withContexts) {
      contexts = (
        await proxyToNlp<{ contexts: NlpContext[] }>("/extract/contexts", {
          text,
          language,
          concepts: concepts.map((c) => ({ span: c.span, code: c.code })),
        })
      ).contexts;
    }
    const ctxBySpan = new Map(contexts.map((c) => [c.span, c]));

    for (const c of concepts) {
      const ctx = ctxBySpan.get(c.span);
      const assertion = ctx?.context.assertion?.value ?? "affirmed";
      const certainty = ctx?.context.certainty?.value ?? "confirmed";
      const contextConfidence = ctx?.context_confidence ?? 0;
      // The source row is carried through so downstream nodes can still see
      // the patient, encounter and timestamp the concept came from.
      out.push({
        ...r,
        span: c.span,
        code: c.code,
        display: c.candidates[0]?.display ?? null,
        assertion,
        certainty,
        subject: ctx?.context.subject?.value ?? null,
        temporality: ctx?.context.temporality?.value ?? null,
        conceptConfidence: c.concept_confidence,
        contextConfidence,
        readableNote: ctx?.readable_note ?? "",
        decision: decide(c.status, contextConfidence, assertion, certainty, threshold),
      });
    }
  }
  return { rows: out, dropped };
}

/**
 * Route rows by confidence and drop duplicates.
 *
 * "review" writes to the shared review queue rather than discarding: a
 * low-confidence clinical finding that silently disappears is the worst
 * outcome available, worse than a false positive somebody can reject.
 */
export async function applyValidate(
  db: DbClient,
  pipeline: Pipeline,
  node: PipelineNode,
  rows: Row[],
  preview: boolean,
): Promise<{ rows: Row[]; dropped: number; queued: number }> {
  const cfg = node.config;
  const min = Number(cfg.minConfidence ?? 0);
  const onLow = String(cfg.onLow ?? "flag");
  const dedupeOn = (Array.isArray(cfg.dedupeOn) ? cfg.dedupeOn : []) as string[];

  const seen = new Set<string>();
  const out: Row[] = [];
  let dropped = 0;
  let queued = 0;

  for (const r of rows) {
    if (dedupeOn.length > 0) {
      const key = dedupeOn.map((c) => String(r[c] ?? "")).join(" ");
      if (seen.has(key)) {
        dropped++;
        continue;
      }
      seen.add(key);
    }

    const confidence = Number(r.contextConfidence ?? r.conceptConfidence ?? 1);
    const low = Number.isFinite(confidence) && confidence < min;
    if (!low) {
      out.push(r);
      continue;
    }

    if (onLow === "drop") {
      dropped++;
    } else if (onLow === "review") {
      dropped++;
      queued++;
      if (!preview) {
        await db
          .query(
            `INSERT INTO app.review_item
                    (pipeline_id, node_id, project_id, span, code, display,
                     decision, confidence, payload)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
            [
              pipeline.id,
              node.id,
              pipeline.projectId,
              String(r.span ?? ""),
              r.code ?? null,
              r.display ?? null,
              r.decision === "escalate" ? "escalate" : "flag",
              confidence,
              JSON.stringify({ row: r, nodeName: node.name }),
            ],
          )
          .catch(() => undefined);
      }
    } else {
      out.push({ ...r, decision: "flag" });
    }
  }
  return { rows: out, dropped, queued };
}

// --- execution --------------------------------------------------------------

export interface RunOptions {
  /** Compute everything but write nothing, and keep samples for the canvas. */
  preview?: boolean;
  limit?: number;
  trigger?: "manual" | "preview" | "stream" | "schedule";
  /**
   * Where a dataset input reads its rows, in place of the dataset's latest
   * copy. A catch-up hands an older copy this way (D12). Preview only: a run
   * that writes always reads what the dataset holds now.
   */
  readInput?: (datasetId: string, limit: number) => Promise<Row[]>;
  /**
   * Handed the rows that reach each object output, in place of writing them.
   * With it, a preview does not look at the ontology at all: no type is
   * resolved, no link type is looked up or made. Preview only.
   */
  onObjectRows?: (node: PipelineNode, rows: Row[]) => void;
}

export async function execute(
  db: DbClient,
  pipeline: Pipeline,
  opts: RunOptions = {},
): Promise<RunResult> {
  const preview = opts.preview === true;
  const limit = Math.min(opts.limit ?? (preview ? PREVIEW_ROWS : MAX_ROWS), MAX_ROWS);

  const issues = validate(pipeline);
  if (issues.length > 0 && !preview) {
    throw BadRequest("PIPELINE_INVALID", issues.map((i) => i.message).join(" "));
  }

  const order = topoSort(pipeline.nodes, pipeline.edges);
  const produced = new Map<string, Row[]>();
  const nodeStats: Record<string, NodeStat> = {};
  const samples: Record<string, Row[]> = {};

  const inputsOf = (id: string) => pipeline.edges.filter((e) => e.to === id);
  let rowsIn = 0;
  let rowsOut = 0;

  let runId: string | null = null;
  if (!preview) {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO app.pipeline_run (pipeline_id, trigger) VALUES ($1, $2) RETURNING id`,
      [pipeline.id, opts.trigger ?? "manual"],
    );
    runId = rows[0]!.id;
  }

  try {
    for (const node of order) {
      const started = Date.now();
      const ins = inputsOf(node.id);
      const inRows = ins.flatMap((e) => produced.get(e.from) ?? []);
      let out: Row[] = [];
      let dropped = 0;
      let linkCounts: {
        linked: number;
        unresolved: number;
        ambiguous: number;
        ambiguousKeys: string[];
      } | null = null;

      switch (node.kind) {
        case "dataset_input": {
          const datasetId = String(node.config.datasetId);
          // A source that keeps every past extraction enters by its newest one
          // alone: found again at each run, never a date written in the graph.
          const newestOf = String(node.config.newestOf ?? "");
          if (preview && opts.readInput) {
            out = await opts.readInput(datasetId, limit);
            if (newestOf) {
              const last = newestValue(out.map((r) => (r[newestOf] === null || r[newestOf] === undefined ? null : String(r[newestOf]))));
              out = out.filter((r) => last !== null && String(r[newestOf]) === last);
            }
          } else out = newestOf ? await newestRows(db, datasetId, newestOf, limit) : ((await previewRows(db, datasetId, limit)) as Row[]);
          rowsIn += out.length;
          break;
        }
        case "latest":
          out = applyLatest(inRows, node.config);
          break;
        case "filter":
          out = applyFilter(inRows, node.config);
          dropped = inRows.length - out.length;
          break;
        case "select":
          out = applySelect(inRows, node.config);
          break;
        case "derive":
          out = applyDerive(inRows, node.config);
          break;
        case "cast": {
          const r = applyCast(inRows, node.config);
          out = r.rows;
          dropped = r.dropped;
          break;
        }
        case "expand": {
          const r = applyExpand(inRows, node.config);
          out = r.rows;
          dropped = r.dropped;
          if (r.issue) issues.push({ nodeId: node.id, message: r.issue });
          break;
        }
        case "text_field": {
          const r = applyTextField(inRows, node.config);
          out = r.rows;
          dropped = r.dropped;
          break;
        }
        case "extract_snomed": {
          const r = await applyExtractSnomed(inRows, node.config);
          out = r.rows;
          dropped = r.dropped;
          break;
        }
        case "validate_confidence": {
          const r = await applyValidate(db, pipeline, node, inRows, preview);
          out = r.rows;
          dropped = r.dropped;
          break;
        }
        case "join": {
          const left = ins.find((e) => (e.toPort ?? "left") === "left");
          const right = ins.find((e) => e.toPort === "right");
          out = applyJoin(
            left ? (produced.get(left.from) ?? []) : [],
            right ? (produced.get(right.from) ?? []) : [],
            node.config,
          );
          break;
        }
        case "dataset_output": {
          out = inRows;
          if (!preview && out.length > 0) {
            await loadTableVersion(db, String(node.config.datasetId), out, {
              note: `pipeline ${pipeline.slug}`,
            });
          }
          rowsOut += out.length;
          break;
        }
        case "object_output": {
          if (preview && opts.onObjectRows) {
            opts.onObjectRows(node, inRows);
            out = inRows;
            break;
          }
          // A run cut at the ceiling anywhere upstream is not the complete set,
          // and an output that retires what it did not write has to know.
          const truncatedUpstream = Object.values(nodeStats).some((st) => (st.truncated ?? 0) > 0);
          const r = await writeObjects(db, pipeline, node, inRows, preview, truncatedUpstream);
          out = inRows;
          dropped = r.skipped;
          rowsOut += r.written;
          linkCounts = {
            linked: r.linked,
            unresolved: r.unresolved,
            ambiguous: r.ambiguous,
            ambiguousKeys: r.ambiguousKeys,
            ...(r.retired !== undefined ? { retired: r.retired } : {}),
            ...(r.retireRefused ? { retireRefused: r.retireRefused } : {}),
          };
          if (r.retireRefused) issues.push({ nodeId: node.id, message: r.retireRefused });
          break;
        }
      }

      // Counted, never dropped in silence: a reader has to be able to tell a
      // small result from a truncated one.
      const overflow = Math.max(0, out.length - limit);
      if (overflow > 0) out = out.slice(0, limit);
      produced.set(node.id, out);
      nodeStats[node.id] = {
        in: node.kind === "dataset_input" ? 0 : inRows.length,
        out: out.length,
        dropped,
        ms: Date.now() - started,
        ...(overflow > 0 ? { truncated: overflow } : {}),
        ...(linkCounts ?? {}),
      };
      if (preview) samples[node.id] = out.slice(0, 5);
    }
  } catch (err) {
    const message = (err as Error).message;
    if (runId) await finishRun(db, runId, pipeline.id, "failed", rowsIn, rowsOut, nodeStats, message);
    return { runId, status: "failed", rowsIn, rowsOut, nodeStats, samples, issues, error: message };
  }

  if (runId) await finishRun(db, runId, pipeline.id, "succeeded", rowsIn, rowsOut, nodeStats, null);
  return { runId, status: "succeeded", rowsIn, rowsOut, nodeStats, samples, issues, error: null };
}

/**
 * Whether an object output declared complete may remove what it did not write.
 *
 * The MSSS publishes, every hour, how many stretchers each emergency room has
 * in service, and a pipeline turns the count into one instance per stretcher.
 * Writing only ever adds, so a room that went from 54 stretchers to 50 kept the
 * last four, frozen in their state from an hour before. Every hour after that,
 * each room climbs towards the most stretchers it has ever had, and the
 * simulation starts from capacity that is not there.
 *
 * The refusals are the part that matters. This same pipeline died once by
 * writing nothing: the source renamed its columns, every row fell through a
 * filter, the run reported success. Retiring on that run would have emptied the
 * type and reported success a second time. So a run may retire only when it is
 * plainly the whole current set: it wrote something, it wrote every row it was
 * given, nothing upstream was cut at the ceiling, and it is not about to remove
 * half of what exists. A feed that changes does not lose half of itself in an
 * hour; a truncated file does.
 *
 * And a run is complete only for the parents it speaks about. Fourteen
 * emergency rooms — the CHUM, Sainte-Justine, the Montreal Heart Institute
 * among them — publish "pas d'information disponible" for an hour a week and
 * figures the rest of the time. A room missing from one hour's file has not
 * lost its stretchers; the ministry has lost its reading. So when an output
 * links its rows to a parent, only the parents this run linked to have their
 * unwritten instances retired, and every other parent is left exactly as it
 * was. Without that, the CHUM would leave the simulation for an hour every week.
 */
export const RETIRE_MAX_SHARE = 0.5;

export function retireDecision(input: {
  written: number;
  skipped: number;
  unwritten: number;
  truncated: boolean;
}): { retire: true } | { retire: false; reason: string | null } {
  const { written, skipped, unwritten, truncated } = input;
  if (unwritten <= 0) return { retire: false, reason: null };
  if (written <= 0) {
    return {
      retire: false,
      reason:
        `This run wrote nothing, which is a broken source rather than an empty one. ` +
        `None of the ${unwritten} existing instances were removed.`,
    };
  }
  if (skipped > 0) {
    return {
      retire: false,
      reason:
        `${skipped} row(s) could not be written, and their instances cannot be told apart ` +
        `from ones that stopped existing. Nothing was removed.`,
    };
  }
  if (truncated) {
    return {
      retire: false,
      reason: `Rows were truncated upstream, so this run is not the complete set. Nothing was removed.`,
    };
  }
  const share = unwritten / (written + unwritten);
  if (share > RETIRE_MAX_SHARE) {
    return {
      retire: false,
      reason:
        `This run would remove ${unwritten} of ${written + unwritten} instances ` +
        `(${Math.round(share * 100)}%). A feed that changes does not lose that much at once; ` +
        `a truncated file does. Nothing was removed.`,
    };
  }
  return { retire: true };
}

async function writeObjects(
  db: DbClient,
  pipeline: Pipeline,
  node: PipelineNode,
  rows: Row[],
  preview: boolean,
  /** True when some node upstream cut rows at the run's ceiling. */
  truncatedUpstream = false,
): Promise<{
  written: number;
  skipped: number;
  linked: number;
  unresolved: number;
  /** Link keys that matched more than one instance; the oldest was taken. */
  ambiguous: number;
  ambiguousKeys: string[];
  retired?: number;
  retireRefused?: string;
}> {
  const typeName = String(node.config.objectTypeName ?? "");
  const identity = (node.config.identityProperties ?? []) as string[];
  const mapping = (node.config.columnMapping ?? []) as MappingRule[];
  const linkRules = ((node.config.linkRules ?? []) as LinkRule[]).filter(
    (r) => r?.linkType && r.targetType && r.fromColumn && r.targetProperty,
  );
  if (!typeName || identity.length === 0) {
    return {
      written: 0,
      skipped: rows.length,
      linked: 0,
      unresolved: 0,
      ambiguous: 0,
      ambiguousKeys: [],
    };
  }

  const t = await db.query<{ id: string; property_schema: PropertyDef[] }>(
    `SELECT t.id, t.property_schema
       FROM app.ontology_object_types t
       JOIN app.project p ON p.organization_id = t.organization_id
      WHERE p.id = $1 AND t.name = $2`,
    [pipeline.projectId, typeName],
  );
  const objectTypeId = t.rows[0]?.id;
  if (!objectTypeId) throw NotFound("TYPE_NOT_FOUND", `Object type "${typeName}" not found.`);
  const schema = t.rows[0]?.property_schema ?? [];
  const rules = mapping.filter((r) => r.from && r.to);

  // Resolve each rule's target type and link type once rather than per row.
  // A file of 100 patients all on six wards would otherwise do 200 lookups
  // for six answers.
  const resolved: {
    rule: LinkRule;
    targetTypeId: string;
    linkTypeId: string;
    cache: Map<string, KeyLookup>;
  }[] = [];
  for (const rule of linkRules) {
    const tt = await db.query<{ id: string }>(
      `SELECT t.id FROM app.ontology_object_types t
         JOIN app.project p ON p.organization_id = t.organization_id
        WHERE p.id = $1 AND t.name = $2`,
      [pipeline.projectId, rule.targetType],
    );
    const targetTypeId = tt.rows[0]?.id;
    if (!targetTypeId) {
      throw NotFound("TYPE_NOT_FOUND", `Link target type "${rule.targetType}" not found.`);
    }
    const out = (rule.direction ?? "out") === "out";
    const wantFrom = out ? objectTypeId : targetTypeId;
    const wantTo = out ? targetTypeId : objectTypeId;
    const linkTypeId = await getOrCreateLinkType(
      db,
      pipeline.projectId,
      rule.linkType,
      wantFrom,
      wantTo,
      "many_to_one",
    );

    // getOrCreateLinkType returns an existing type by name without checking its
    // endpoints, so a rule naming `located_in` — declared Patient → OrgUnit —
    // while writing Beds got a link type it could not use. The insert then
    // failed on a database constraint, and the message the user read was
    // "from_instance object_type_id … does not match link_type from_type_id …".
    // Say what is wrong and what to do instead.
    const { rows: ltRows } = await db.query<{
      from_name: string;
      to_name: string;
    }>(
      `SELECT ft.name AS from_name, tt.name AS to_name
         FROM app.ontology_link_types lt
         JOIN app.ontology_object_types ft ON ft.id = lt.from_type_id
         JOIN app.ontology_object_types tt ON tt.id = lt.to_type_id
        WHERE lt.id = $1`,
      [linkTypeId],
    );
    const declared = ltRows[0];
    const { rows: wantRows } = await db.query<{ id: string; name: string }>(
      `SELECT id, name FROM app.ontology_object_types WHERE id = ANY($1::uuid[])`,
      [[wantFrom, wantTo]],
    );
    const nameOf = new Map(wantRows.map((r) => [r.id, r.name]));
    const wantFromName = nameOf.get(wantFrom) ?? "?";
    const wantToName = nameOf.get(wantTo) ?? "?";
    if (declared && (declared.from_name !== wantFromName || declared.to_name !== wantToName)) {
      throw BadRequest(
        "LINK_TYPE_MISMATCH",
        `Link type "${rule.linkType}" connects ${declared.from_name} → ${declared.to_name}, ` +
          `but this rule links ${wantFromName} → ${wantToName}. ` +
          `Use a link type declared for ${wantFromName} → ${wantToName}, or name a new one and it will be created.`,
      );
    }
    resolved.push({ rule, targetTypeId, linkTypeId, cache: new Map<string, KeyLookup>() });
  }

  let written = 0;
  let skipped = 0;
  let linked = 0;
  let unresolved = 0;
  let ambiguous = 0;
  const ambiguousKeys = new Set<string>();
  const writtenIds = new Set<string>();
  // The parents this run spoke about, on the first link rule. Retirement is
  // confined to them: a parent missing from this run is silent, not empty.
  const touchedParents = new Set<string>();

  for (const row of rows) {
    const { properties, issues, missingRequired } = buildMapProperties(row, rules, schema);
    if (issues.length > 0 || missingRequired.length > 0) {
      skipped++;
      continue;
    }

    let instanceId: string | null = null;
    if (!preview) {
      const up = await upsertInstanceByIdentity(db, objectTypeId, identity, properties, {
        source: "pipeline",
        pipelineId: pipeline.id,
        nodeId: node.id,
      });
      instanceId = up.id;
      writtenIds.add(up.id);
    }
    written++;

    for (const r of resolved) {
      const raw = row[r.rule.fromColumn];
      if (raw === null || raw === undefined || String(raw).trim() === "") {
        unresolved++;
        continue;
      }
      const key = String(raw).trim();

      let hit = r.cache.get(key);
      if (hit === undefined) {
        hit = await findInstanceIdByKey(db, r.targetTypeId, r.rule.targetProperty, key);
        r.cache.set(key, hit);
        // Counted once per distinct key, not once per row: a column of 24 beds
        // all naming the same duplicated ward is one modelling problem, not 24.
        if (hit.ambiguous) {
          ambiguous++;
          ambiguousKeys.add(`${r.rule.targetType}.${r.rule.targetProperty}=${key}`);
        }
      }
      const targetId = hit.id;
      // A patient on a ward the ontology has never heard of is a real finding,
      // not a row to drop. The instance stands; the miss is counted.
      if (!targetId) {
        unresolved++;
        continue;
      }
      if (r === resolved[0]) touchedParents.add(targetId);
      if (!preview && instanceId) {
        const out = (r.rule.direction ?? "out") === "out";
        await insertLinkInstance(
          db,
          r.linkTypeId,
          out ? instanceId : targetId,
          out ? targetId : instanceId,
          { source: "pipeline", pipelineId: pipeline.id, nodeId: node.id },
        );
      }
      linked++;
    }
  }
  const base = {
    written,
    skipped,
    linked,
    unresolved,
    ambiguous,
    ambiguousKeys: Array.from(ambiguousKeys),
  };
  if (preview || node.config.retireUnwritten !== true) return base;

  // Distinct instances, not rows: two rows upserting one identity are one
  // instance written, and counting them twice would understate the share a
  // retirement removes.
  const ids = Array.from(writtenIds);
  // A run that wrote nothing touched no parent, so the scoped count below is
  // zero and nothing could be removed — correctly. But it would also say
  // nothing, and a silent empty run is exactly how this pipeline died the first
  // time: a renamed column, every row filtered out, "succeeded". So the empty
  // case counts the whole type, and refuses out loud when there was anything
  // to lose.
  if (ids.length === 0) {
    const { rows: all } = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM app.ontology_object_instances WHERE object_type_id = $1`,
      [objectTypeId],
    );
    const empty = retireDecision({
      written: 0,
      skipped,
      unwritten: all[0]?.n ?? 0,
      truncated: truncatedUpstream,
    });
    return !empty.retire && empty.reason ? { ...base, retired: 0, retireRefused: empty.reason } : base;
  }
  // With a link rule, only instances hanging off a parent this run linked to are
  // candidates. Without one there is no parent to confine to, and the output is
  // complete for the whole type — a registry, not a per-room feed.
  const parentRule = resolved[0];
  let scope = parentRule
    ? (parentRule.rule.direction ?? "out") === "out"
      ? `AND EXISTS (SELECT 1 FROM app.ontology_link_instances li
                      WHERE li.link_type_id = $3 AND li.from_instance_id = o.id
                        AND li.to_instance_id = ANY($4::uuid[]))`
      : `AND EXISTS (SELECT 1 FROM app.ontology_link_instances li
                      WHERE li.link_type_id = $3 AND li.to_instance_id = o.id
                        AND li.from_instance_id = ANY($4::uuid[]))`
    : "";
  const scopeArgs: unknown[] = parentRule ? [parentRule.linkTypeId, Array.from(touchedParents)] : [];
  // An output that answers only for itself never removes what another pipeline wrote.
  if (node.config.retireOwnOnly === true) {
    scopeArgs.push(pipeline.id);
    scope += ` AND o.provenance->>'pipelineId' = $${scopeArgs.length + 2}`;
  }
  const { rows: cnt } = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM app.ontology_object_instances o
      WHERE o.object_type_id = $1 AND NOT (o.id = ANY($2::uuid[])) ${scope}`,
    [objectTypeId, ids, ...scopeArgs],
  );
  const decision = retireDecision({
    written: ids.length,
    skipped,
    unwritten: cnt[0]?.n ?? 0,
    truncated: truncatedUpstream,
  });
  if (!decision.retire) {
    return decision.reason ? { ...base, retired: 0, retireRefused: decision.reason } : base;
  }
  // Their links go with them: link instances cascade on delete.
  const del = await db.query(
    `DELETE FROM app.ontology_object_instances o
      WHERE o.object_type_id = $1 AND NOT (o.id = ANY($2::uuid[])) ${scope}`,
    [objectTypeId, ids, ...scopeArgs],
  );
  return { ...base, retired: del.rowCount ?? 0 };
}

async function finishRun(
  db: DbClient,
  runId: string,
  pipelineId: string,
  status: "succeeded" | "failed",
  rowsIn: number,
  rowsOut: number,
  nodeStats: Record<string, NodeStat>,
  error: string | null,
): Promise<void> {
  await db
    .query(
      `UPDATE app.pipeline_run
          SET status = $2, rows_in = $3, rows_out = $4, node_stats = $5::jsonb,
              error = $6, finished_at = now()
        WHERE id = $1`,
      [runId, status, rowsIn, rowsOut, JSON.stringify(nodeStats), error],
    )
    .catch(() => undefined);
  await db
    .query(
      `UPDATE app.pipeline
          SET last_run_at = now(), last_status = $2, last_error = $3, updated_at = now()
        WHERE id = $1`,
      [pipelineId, status, error],
    )
    .catch(() => undefined);
}

// --- persistence ------------------------------------------------------------

interface PipelineDbRow {
  id: string;
  project_id: string;
  name: string;
  slug: string;
  description: string | null;
  nodes: PipelineNode[];
  edges: PipelineEdge[];
  status: "draft" | "live" | "paused";
  last_run_at: Date | null;
  last_status: string | null;
  last_error: string | null;
}

const P_SELECT = `
  SELECT id, project_id, name, slug, description, nodes, edges, status,
         last_run_at, last_status, last_error
    FROM app.pipeline`;

function outRow(r: PipelineDbRow): Pipeline {
  return {
    id: r.id,
    projectId: r.project_id,
    name: r.name,
    slug: r.slug,
    description: r.description,
    nodes: r.nodes ?? [],
    edges: r.edges ?? [],
    status: r.status,
    lastRunAt: r.last_run_at ? r.last_run_at.toISOString() : null,
    lastStatus: r.last_status,
    lastError: r.last_error,
  };
}

export async function listPipelines(db: DbClient, projectId: string): Promise<Pipeline[]> {
  const { rows } = await db.query<PipelineDbRow>(
    `${P_SELECT} WHERE project_id = $1 ORDER BY created_at ASC`,
    [projectId],
  );
  return rows.map(outRow);
}

export async function getPipeline(db: DbClient, id: string): Promise<Pipeline> {
  const { rows } = await db.query<PipelineDbRow>(`${P_SELECT} WHERE id = $1`, [id]);
  if (!rows[0]) throw NotFound("PIPELINE_NOT_FOUND", "Pipeline not found.");
  return outRow(rows[0]);
}

export async function createPipeline(
  db: DbClient,
  input: { projectId: string; name: string; slug: string; description?: string | null; createdBy?: string | null },
): Promise<Pipeline> {
  const { rows } = await db.query<PipelineDbRow>(
    `INSERT INTO app.pipeline (project_id, name, slug, description, created_by)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (project_id, slug) DO UPDATE SET name = EXCLUDED.name, updated_at = now()
     RETURNING id, project_id, name, slug, description, nodes, edges, status,
               last_run_at, last_status, last_error`,
    [input.projectId, input.name, input.slug, input.description ?? null, input.createdBy ?? null],
  );
  return outRow(rows[0]!);
}

/**
 * Save the graph. Lineage edges are rewritten from the pipeline's inputs and
 * outputs on every save, so the read-only graph stays a by-product of what was
 * actually built rather than something to maintain separately.
 */
export async function savePipeline(
  db: DbClient,
  id: string,
  patch: { name?: string; nodes?: PipelineNode[]; edges?: PipelineEdge[]; status?: string },
): Promise<Pipeline> {
  const { rows } = await db.query<PipelineDbRow>(
    `UPDATE app.pipeline
        SET name = COALESCE($2, name),
            nodes = COALESCE($3::jsonb, nodes),
            edges = COALESCE($4::jsonb, edges),
            status = COALESCE($5, status),
            updated_at = now()
      WHERE id = $1
      RETURNING id, project_id, name, slug, description, nodes, edges, status,
                last_run_at, last_status, last_error`,
    [
      id,
      patch.name ?? null,
      patch.nodes ? JSON.stringify(patch.nodes) : null,
      patch.edges ? JSON.stringify(patch.edges) : null,
      patch.status ?? null,
    ],
  );
  if (!rows[0]) throw NotFound("PIPELINE_NOT_FOUND", "Pipeline not found.");
  const p = outRow(rows[0]);
  await syncLineage(db, p);
  return p;
}

async function syncLineage(db: DbClient, p: Pipeline): Promise<void> {
  const inputs = p.nodes.filter((n) => n.kind === "dataset_input" && n.config.datasetId);
  const outputs = p.nodes.filter((n) => n.kind === "dataset_output" && n.config.datasetId);
  for (const i of inputs) {
    for (const o of outputs) {
      await addReference(db, {
        fromType: "dataset",
        fromId: String(i.config.datasetId),
        toType: "dataset",
        toId: String(o.config.datasetId),
        kind: "derives",
      }).catch(() => undefined);
    }
  }
}

export async function deletePipeline(db: DbClient, id: string): Promise<void> {
  await db.query(`DELETE FROM app.pipeline WHERE id = $1`, [id]);
}

export interface PipelineRunRow {
  id: string;
  status: string;
  trigger: string;
  rowsIn: number;
  rowsOut: number;
  nodeStats: Record<string, NodeStat>;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

// ---------------------------------------------------------------------------
// Live pipelines
//
// A pipeline marked live re-runs when rows land on its input stream, so the
// ontology — and the twin's SSE reading it — move without anyone pressing a
// button. That was the missing half: the twin already streams every few
// seconds, it was just faithfully pushing data nothing had changed.
//
// This is a scheduler rather than a hook on appendToStream deliberately. The
// append happens inside the webhook request, and hospital integration engines
// retry on timeout — running a whole pipeline there would turn a slow model
// call into duplicate inbound messages.
// ---------------------------------------------------------------------------

const PIPELINE_TICK_MS = 5_000;
const PIPELINE_BATCH = 3;
let pipelineSchedulerStarted = false;

/** Live pipelines whose stream input has rows newer than their last run. */
export async function findDuePipelines(db: DbClient, limit = PIPELINE_BATCH): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT DISTINCT p.id, p.last_run_at
       FROM app.pipeline p
       JOIN LATERAL jsonb_array_elements(p.nodes) AS n ON TRUE
       JOIN app.dataset d
         ON d.id = (n->'config'->>'datasetId')::uuid
      WHERE p.status = 'live'
        AND n->>'kind' = 'dataset_input'
        -- Guard the cast: a half-configured node holds '' or a name, and
        -- ::uuid on that aborts the whole query rather than skipping the row.
        AND n->'config'->>'datasetId' ~ '^[0-9a-fA-F-]{36}$'
        -- Data that arrived from outside: a stream somebody pushed into, or a
        -- table an active sync pulls on a schedule. Those are the two ways the
        -- world changes without anyone here pressing anything.
        --
        -- Not simply "any table": a dataset_output writes tables too, so
        -- widening this to every table would let two live pipelines feed each
        -- other and re-trigger forever. The stream test had been acting as an
        -- accidental cycle guard, and naming the real condition keeps that
        -- guarantee instead of relying on it.
        AND (
          d.kind = 'stream'
          OR EXISTS (
            SELECT 1 FROM app.sync sy
             WHERE sy.dataset_id = d.id AND sy.status = 'active'
          )
        )
        AND d.last_written_at IS NOT NULL
        AND (p.last_run_at IS NULL OR d.last_written_at > p.last_run_at)
      ORDER BY p.last_run_at ASC NULLS FIRST
      LIMIT $1`,
    [limit],
  );
  return rows.map((r) => r.id);
}

export function startPipelineScheduler(
  pool: { query: DbClient["query"] },
  log: { info: (o: unknown, m?: string) => void; warn: (o: unknown, m?: string) => void },
): void {
  if (pipelineSchedulerStarted || process.env.PIPELINE_SCHEDULER_DISABLED === "1") return;
  pipelineSchedulerStarted = true;
  log.info({ tickMs: PIPELINE_TICK_MS }, "pipeline scheduler started");

  setInterval(() => {
    void (async () => {
      const db = pool as DbClient;
      try {
        for (const id of await findDuePipelines(db)) {
          // One failure must not stop the others: a live pipeline that errors
          // records the error on itself and the rest keep moving.
          try {
            const p = await getPipeline(db, id);
            await execute(db, p, { trigger: "stream" });
          } catch (err) {
            log.warn({ err, pipelineId: id }, "live pipeline run failed");
          }
        }
      } catch (err) {
        log.warn({ err }, "pipeline scheduler tick failed");
      }
    })();
  }, PIPELINE_TICK_MS).unref?.();
}

export async function listRuns(db: DbClient, pipelineId: string, limit = 20): Promise<PipelineRunRow[]> {
  const { rows } = await db.query<{
    id: string;
    status: string;
    trigger: string;
    rows_in: number;
    rows_out: number;
    node_stats: Record<string, NodeStat>;
    error: string | null;
    started_at: Date;
    finished_at: Date | null;
  }>(
    `SELECT id, status, trigger, rows_in, rows_out, node_stats, error, started_at, finished_at
       FROM app.pipeline_run WHERE pipeline_id = $1 ORDER BY started_at DESC LIMIT $2`,
    [pipelineId, limit],
  );
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    trigger: r.trigger,
    rowsIn: r.rows_in,
    rowsOut: r.rows_out,
    nodeStats: r.node_stats ?? {},
    error: r.error,
    startedAt: r.started_at.toISOString(),
    finishedAt: r.finished_at ? r.finished_at.toISOString() : null,
  }));
}
