/**
 * Shared hierarchy helpers for the Twin Command canvas (tree + treemap modes).
 * The twin snapshot is a proper parent/child forest, so we render it as a
 * hierarchy (containment or dendrogram) instead of a free graph.
 */

import {
  BedDouble,
  Building2,
  FlaskConical,
  Hospital,
  Layers,
  type LucideIcon,
} from "lucide-react";

import type { TwinTreeSnapshot, TwinUnitNode } from "@/lib/platform-api";
import { kindIconName, type TwinKindIcon } from "../twin-ui";

const KIND_ICONS: Record<TwinKindIcon, LucideIcon> = {
  Building2,
  Hospital,
  FlaskConical,
  BedDouble,
  Layers,
};

/** Lucide icon for an OrgUnit kind — the same vocabulary the rest of Studio uses. */
export function kindIcon(kind: string): LucideIcon {
  return KIND_ICONS[kindIconName(kind)];
}

export interface TreeNode {
  node: TwinUnitNode;
  children: TreeNode[];
  /** Sum of leaf sizes in this subtree (min 1). Drives treemap area. */
  weight: number;
  depth: number;
}

/** Best available "size" for a unit — beds, then patients, then linked count. */
export function unitSize(node: TwinUnitNode): number {
  const bed = node.metrics.instanceCountByType["Bed"] ?? 0;
  const patient = node.metrics.instanceCountByType["Patient"] ?? 0;
  const linked = node.metrics.linkedInstanceCount ?? 0;
  return Math.max(bed, patient, linked, 1);
}

/** Build the forest from a snapshot's parent links (falling back to edges). */
export function buildForest(snapshot: TwinTreeSnapshot): TreeNode[] {
  const byId = new Map(snapshot.nodes.map((n) => [n.id, n]));
  const childrenOf = new Map<string, TwinUnitNode[]>();

  // Prefer explicit parentId; fall back to edges (from = parent, to = child).
  const parentAssigned = new Set<string>();
  for (const n of snapshot.nodes) {
    if (n.parentId && byId.has(n.parentId)) {
      (childrenOf.get(n.parentId) ?? childrenOf.set(n.parentId, []).get(n.parentId)!).push(n);
      parentAssigned.add(n.id);
    }
  }
  for (const e of snapshot.edges) {
    if (parentAssigned.has(e.toId)) continue;
    if (!byId.has(e.fromId) || !byId.has(e.toId)) continue;
    (childrenOf.get(e.fromId) ?? childrenOf.set(e.fromId, []).get(e.fromId)!).push(byId.get(e.toId)!);
    parentAssigned.add(e.toId);
  }

  const seen = new Set<string>();
  function build(node: TwinUnitNode, depth: number): TreeNode {
    seen.add(node.id);
    const kids = (childrenOf.get(node.id) ?? [])
      .filter((c) => !seen.has(c.id))
      .map((c) => build(c, depth + 1));
    const weight = kids.length > 0 ? kids.reduce((s, k) => s + k.weight, 0) : unitSize(node);
    return { node, children: kids, weight: Math.max(weight, 1), depth };
  }

  const rootIds = snapshot.roots.length > 0
    ? snapshot.roots.filter((id) => byId.has(id))
    : snapshot.nodes.filter((n) => !parentAssigned.has(n.id)).map((n) => n.id);

  const roots = rootIds
    .filter((id) => !seen.has(id))
    .map((id) => build(byId.get(id)!, 0));

  // Any nodes not reached (cycles / orphans) become their own roots.
  for (const n of snapshot.nodes) {
    if (!seen.has(n.id)) roots.push(build(n, 0));
  }
  return roots;
}

export interface OccTone {
  bg: string;
  text: string;
  bar: string;
  border: string;
}

const TONE_OK: OccTone = { bg: "#122c1a", text: "#8fe09b", bar: "#4fcb5c", border: "#245430" };
const TONE_WARN: OccTone = { bg: "#30200e", text: "#f9c98f", bar: "#f5a04a", border: "#684418" };
const TONE_CRIT: OccTone = { bg: "#3e1815", text: "#ff8a80", bar: "#ff4a3d", border: "#742a24" };
const TONE_NONE: OccTone = { bg: "#1e2421", text: "#c9d0cb", bar: "#78807b", border: "#2c322f" };
const TONE_INFO: OccTone = { bg: "#262b28", text: "#a8c7e6", bar: "#8caac8", border: "#454d48" };

/** Color a unit by occupancy: green <80, amber 80–95, red ≥95, neutral if none. */
export function occTone(node: TwinUnitNode): OccTone {
  const occ = node.metrics.occupancyPct;
  if (occ == null) {
    // Support units (labs, pharmacy, radiology) with no occupancy → accent tint.
    return /lab|pharmac|radiolog|imaging|diagnostic/i.test(node.kind) ? TONE_INFO : TONE_NONE;
  }
  if (occ >= 95) return TONE_CRIT;
  if (occ >= 80) return TONE_WARN;
  return TONE_OK;
}

/** Depth-first leaf-first flatten (used to lay out the tree left-to-right). */
export function flattenLeaves(roots: TreeNode[]): TreeNode[] {
  const out: TreeNode[] = [];
  const walk = (t: TreeNode) => {
    if (t.children.length === 0) out.push(t);
    else t.children.forEach(walk);
  };
  roots.forEach(walk);
  return out;
}
