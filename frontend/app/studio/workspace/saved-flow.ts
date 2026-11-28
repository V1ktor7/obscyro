/**
 * A flow as the browser kept it, read back safely.
 *
 * The Workspace keeps its flow in the browser, per project, and draws each
 * node from the kind it names. A kind of node that the Studio no longer has
 * (the "Feed simulator" input was removed) would have no drawing, and the
 * page would fail on a flow saved before. So a flow is read through this: the
 * nodes of a kind that no longer exists are left out, with the links that
 * touched them, and their names are handed back so the screen can say what
 * went and why, instead of a flow that silently lost a step.
 */

export interface KeptFlow<N, E> {
  nodes: N[];
  edges: E[];
  /** The names of the nodes left out, in the order they were saved. */
  dropped: string[];
}

export function keepKnownNodes<
  N extends { id: string; type: string; name?: string },
  E extends { source: string; target: string },
>(nodes: readonly N[] | null | undefined, edges: readonly E[] | null | undefined, known: ReadonlySet<string>): KeptFlow<N, E> {
  const all = Array.isArray(nodes) ? nodes : [];
  const kept = all.filter((n) => n && known.has(n.type));
  const ids = new Set(kept.map((n) => n.id));
  return {
    nodes: kept,
    // A link to a node that is gone leads nowhere: it goes with it.
    edges: (Array.isArray(edges) ? edges : []).filter((e) => e && ids.has(e.source) && ids.has(e.target)),
    dropped: all.filter((n) => n && !known.has(n.type)).map((n) => (n.name && n.name.trim()) || n.type),
  };
}

/** What the screen says when a saved flow lost nodes on the way in. Null when it lost none. */
export function droppedNotice(dropped: readonly string[]): string | null {
  if (dropped.length === 0) return null;
  const names = dropped.map((n) => `“${n}”`).join(", ");
  return dropped.length === 1
    ? `${names} was removed from this flow, with its links: the Studio no longer has that kind of node.`
    : `${names} were removed from this flow, with their links: the Studio no longer has those kinds of node.`;
}
