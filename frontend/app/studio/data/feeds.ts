/**
 * What each dataset feeds in the ontology.
 *
 * Two things carry rows to an object type: a dataset mapped straight onto it,
 * and a pipeline that reads the dataset and writes objects, sometimes by way of
 * another dataset. A pipeline that is paused, or was never run, carries nothing.
 */

import type { Datasource } from "../connectivity-api";
import type { Pipeline } from "../pipelines-api";

export function feedsOf(
  datasources: readonly Pick<Datasource, "datasetId" | "objectTypeName">[],
  pipelines: readonly Pick<Pipeline, "status" | "lastRunAt" | "nodes" | "edges">[],
): Map<string, string[]> {
  // Every step a row takes: from a dataset or a node, to a node, a dataset or a type.
  const steps = new Map<string, string[]>();
  const add = (from: string, to: string) => steps.set(from, [...(steps.get(from) ?? []), to]);
  const datasets = new Set<string>();
  for (const s of datasources) {
    datasets.add(s.datasetId);
    add(`d:${s.datasetId}`, `t:${s.objectTypeName}`);
  }
  pipelines.forEach((p, i) => {
    if (p.status !== "live" && !(p.status === "draft" && p.lastRunAt)) return;
    for (const e of p.edges) add(`n:${i}:${e.from}`, `n:${i}:${e.to}`);
    for (const n of p.nodes) {
      const id = n.config.datasetId;
      if (n.kind === "dataset_input" && id) {
        datasets.add(String(id));
        add(`d:${id}`, `n:${i}:${n.id}`);
      }
      if (n.kind === "dataset_output" && id) add(`n:${i}:${n.id}`, `d:${id}`);
      if (n.kind === "object_output" && n.config.objectTypeName) add(`n:${i}:${n.id}`, `t:${n.config.objectTypeName}`);
    }
  });
  const out = new Map<string, string[]>();
  datasets.forEach((id) => {
    const seen = new Set<string>();
    const types: string[] = [];
    const todo = [`d:${id}`];
    while (todo.length) {
      const at = todo.shift()!;
      if (seen.has(at)) continue;
      seen.add(at);
      if (at.startsWith("t:")) types.push(at.slice(2));
      todo.push(...(steps.get(at) ?? []));
    }
    if (types.length) out.set(id, types);
  });
  return out;
}

/** "Feeds Bed, Hospital and 2 more", or that nothing is, or that it could not be read. */
export function feedsText(feeds: Map<string, string[]> | null, id: string): string {
  if (!feeds) return "What it feeds could not be read";
  const t = feeds.get(id);
  if (!t) return "Not linked to the ontology";
  return `Feeds ${t.slice(0, 2).join(", ")}${t.length > 2 ? ` and ${t.length - 2} more` : ""}`;
}
