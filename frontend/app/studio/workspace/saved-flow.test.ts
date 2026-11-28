import { describe, expect, it } from "vitest";

import { droppedNotice, keepKnownNodes } from "./saved-flow";

const KNOWN = new Set(["text", "extractMap", "saveOntology"]);

const node = (id: string, type: string, name?: string) => ({ id, type, name, x: 0, y: 0, config: {} });
const edge = (source: string, target: string) => ({ id: `${source}-${target}`, source, target });

describe("a flow saved before a kind of node was removed", () => {
  const nodes = [node("a", "text", "ED note"), node("b", "feedSim", "Lab feed"), node("c", "extractMap", "Extract"), node("d", "saveOntology", "Save")];
  const edges = [edge("a", "c"), edge("b", "c"), edge("c", "d")];

  it("keeps the nodes the Studio still has, in their order", () => {
    expect(keepKnownNodes(nodes, edges, KNOWN).nodes.map((n) => n.id)).toEqual(["a", "c", "d"]);
  });

  it("drops the links that touched the node that is gone, and no other", () => {
    expect(keepKnownNodes(nodes, edges, KNOWN).edges.map((e) => e.id)).toEqual(["a-c", "c-d"]);
  });

  it("hands back the name of what went, so the screen can say it", () => {
    const kept = keepKnownNodes(nodes, edges, KNOWN);
    expect(kept.dropped).toEqual(["Lab feed"]);
    expect(droppedNotice(kept.dropped)).toBe(
      "“Lab feed” was removed from this flow, with its links: the Studio no longer has that kind of node.",
    );
  });

  it("names a node by its kind when it had no name", () => {
    expect(keepKnownNodes([node("b", "feedSim"), node("e", "feedSim", "  ")], [], KNOWN).dropped).toEqual(["feedSim", "feedSim"]);
  });

  it("says several went, when several did", () => {
    expect(droppedNotice(["Lab feed", "ADT feed"])).toBe(
      "“Lab feed”, “ADT feed” were removed from this flow, with their links: the Studio no longer has those kinds of node.",
    );
  });
});

describe("a flow with nothing to remove", () => {
  it("comes back whole, and the screen has nothing to say", () => {
    const nodes = [node("a", "text"), node("c", "extractMap")];
    const edges = [edge("a", "c")];
    const kept = keepKnownNodes(nodes, edges, KNOWN);
    expect(kept.nodes).toEqual(nodes);
    expect(kept.edges).toEqual(edges);
    expect(kept.dropped).toEqual([]);
    expect(droppedNotice(kept.dropped)).toBeNull();
  });

  it("drops a link left pointing at a node the flow never had", () => {
    expect(keepKnownNodes([node("a", "text")], [edge("a", "ghost")], KNOWN).edges).toEqual([]);
  });

  it("reads a damaged save as an empty flow rather than failing", () => {
    expect(keepKnownNodes(null, undefined, KNOWN)).toEqual({ nodes: [], edges: [], dropped: [] });
    expect(keepKnownNodes("nope" as never, {} as never, KNOWN)).toEqual({ nodes: [], edges: [], dropped: [] });
  });
});
