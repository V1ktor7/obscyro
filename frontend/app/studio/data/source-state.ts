/**
 * How a source arrives and what it becomes, away from the screen.
 *
 * A source is filled by a sync (an address read on a schedule, or one that
 * receives), by a pipeline that writes into it, or by a file. What it becomes
 * is what the pipelines that read it write.
 */

import type { Source, Sync } from "../connectivity-api";
import type { Pipeline, PipelineNode } from "../pipelines-api";

export type Dir = "dataset_input" | "dataset_output";

/** The pipelines that read a source, or that write into it. */
export const pipelinesOf = (pipelines: readonly Pipeline[], datasetId: string, dir: Dir): Pipeline[] =>
  pipelines.filter((p) => p.nodes.some((n) => n.kind === dir && n.config.datasetId === datasetId));

/** The steps in the order a row takes them. A step in a loop, or tied to nothing, keeps its place at the end. */
export function stepsOf(p: Pick<Pipeline, "nodes" | "edges">): PipelineNode[] {
  const left = [...p.nodes];
  const out: PipelineNode[] = [];
  const done = new Set<string>();
  while (left.length) {
    const i = left.findIndex((n) => p.edges.every((e) => e.to !== n.id || done.has(e.from)));
    const [next] = left.splice(Math.max(i, 0), 1);
    done.add(next!.id);
    out.push(next!);
  }
  return out;
}

/** What a pipeline writes: the object types, and the sources it fills. */
export function outputsOf(p: Pick<Pipeline, "nodes">, nameOf: (datasetId: string) => string | undefined): string[] {
  const names = p.nodes.flatMap((n) => {
    const to = n.kind === "object_output" ? n.config.objectTypeName : n.kind === "dataset_output" ? (nameOf(String(n.config.datasetId ?? "")) ?? n.name) : null;
    return typeof to === "string" && to ? [to] : [];
  });
  return Array.from(new Set(names));
}

/** "Every 5 min", "Every hour", "Every 6 h", "Every day", "As it arrives". */
export function howOften(s: Pick<Sync, "mode" | "intervalSeconds" | "status">): string {
  if (s.status === "paused") return "Paused";
  if (s.mode === "stream") return "As it arrives";
  const sec = s.intervalSeconds;
  if (!sec) return "When you run it";
  if (sec < 60) return `Every ${sec} s`;
  const [n, unit] = sec < 3600 ? [Math.round(sec / 60), "min"] : sec < 86_400 ? [Math.round(sec / 3600), "h"] : [Math.round(sec / 86_400), "days"];
  return n === 1 ? `Every ${{ min: "minute", h: "hour", days: "day" }[unit as "min" | "h" | "days"]}` : `Every ${n} ${unit}`;
}

/** Where a source is read, without what an address may carry in its query. */
export function hostOf(source: Pick<Source, "config"> | undefined): string | null {
  try {
    return new URL(String(source?.config.url)).host || null;
  } catch {
    return null;
  }
}

/** What went wrong the last time this source was read or written into the ontology; null when nothing did. */
export function troubleOf(datasetId: string, syncs: readonly Sync[] | null, pipelines: readonly Pipeline[]): string | null {
  const sync = syncs?.find((s) => s.datasetId === datasetId && s.consecutiveFailures > 0);
  if (sync) return sync.lastError ?? "The last read failed.";
  const p = pipelinesOf(pipelines, datasetId, "dataset_input").find((x) => x.status !== "paused" && x.lastStatus === "failed");
  return p ? (p.lastError ?? `${p.name}: the last run failed.`) : null;
}

/** A pipeline started by hand from a source: its first step is there, and the rest is for the person to add. */
export const firstStep = (dataset: { id: string; name: string }): PipelineNode => ({ id: "source", kind: "dataset_input", name: dataset.name, x: 40, y: 60, config: { datasetId: dataset.id } });
