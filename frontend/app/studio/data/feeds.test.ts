import { describe, expect, it } from "vitest";

import { feedsOf, feedsText } from "./feeds";

const node = (id: string, kind: string, config: object) => ({ id, kind, config, name: id, x: 0, y: 0 }) as never;
const pipe = (nodes: never[], edges: [string, string][], over: object = {}) => ({ status: "live" as const, lastRunAt: null, nodes, edges: edges.map(([from, to]) => ({ from, to })), ...over });
const toType = (dataset: string, type: string, over: object = {}) =>
  pipe([node("a", "dataset_input", { datasetId: dataset }), node("f", "filter", {}), node("o", "object_output", { objectTypeName: type })], [["a", "f"], ["f", "o"]], over);

describe("what a dataset feeds", () => {
  it("follows a mapping, a pipeline, and a pipeline by way of another dataset", () => {
    const first = pipe([node("a", "dataset_input", { datasetId: "raw" }), node("o", "dataset_output", { datasetId: "clean" })], [["a", "o"]]);
    const f = feedsOf([{ datasetId: "beds", objectTypeName: "Bed" }], [first, toType("clean", "Emergency room")]);
    expect([f.get("beds"), f.get("raw"), f.get("clean")]).toEqual([["Bed"], ["Emergency room"], ["Emergency room"]]);
  });

  it("keeps two branches of one pipeline apart, and ends on a loop", () => {
    const two = pipe(
      [node("a", "dataset_input", { datasetId: "x" }), node("b", "dataset_input", { datasetId: "y" }), node("o", "object_output", { objectTypeName: "Bed" }), node("p", "object_output", { objectTypeName: "Air station" })],
      [["a", "o"], ["b", "p"]],
    );
    const loop = pipe([node("a", "dataset_input", { datasetId: "x" }), node("o", "dataset_output", { datasetId: "x" })], [["a", "o"]]);
    const f = feedsOf([], [two, loop]);
    expect([f.get("x"), f.get("y")]).toEqual([["Bed"], ["Air station"]]);
  });

  it("does not count a pipeline that is paused or was never run", () => {
    expect(feedsOf([], [toType("x", "Bed", { status: "paused" }), toType("y", "Bed", { status: "draft" })]).size).toBe(0);
    expect(feedsOf([], [toType("x", "Bed", { status: "draft", lastRunAt: "2026-12-01" })]).get("x")).toEqual(["Bed"]);
  });

  it("says an unread list is unread, not that nothing is linked", () => {
    expect(feedsText(null, "x")).toBe("What it feeds could not be read");
    expect(feedsText(new Map(), "x")).toBe("Not linked to the ontology");
    expect(feedsText(new Map([["x", ["A", "B", "C"]]]), "x")).toBe("Feeds A, B and 1 more");
  });
});
