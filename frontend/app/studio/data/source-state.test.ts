import { describe, expect, it } from "vitest";

import { hostOf, howOften, outputsOf, stepsOf, troubleOf } from "./source-state";

const node = (id: string, kind: string, config: object = {}) => ({ id, kind, name: id, x: 0, y: 0, config }) as never;

describe("what the tab of a source says", () => {
  it("how often it is read", () => {
    const of = (intervalSeconds: number | null, mode = "snapshot", status = "active") => howOften({ intervalSeconds, mode: mode as never, status });
    expect([of(300), of(60), of(3600), of(21600), of(86400), of(null), of(null, "stream"), of(300, "snapshot", "paused")]).toEqual(["Every 5 min", "Every minute", "Every hour", "Every 6 h", "Every day", "When you run it", "As it arrives", "Paused"]);
  });
  it("the steps in order, and all of them even in a loop", () => {
    expect(stepsOf({ nodes: [node("c", "x"), node("a", "x"), node("b", "x")], edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }] }).map((n) => n.id)).toEqual(["a", "b", "c"]);
    expect(stepsOf({ nodes: [node("a", "x"), node("b", "x")], edges: [{ from: "a", to: "b" }, { from: "b", to: "a" }] })).toHaveLength(2);
  });
  it("what the steps write", () => {
    expect(outputsOf({ nodes: [node("o", "object_output", { objectTypeName: "Bed" }), node("d", "dataset_output", { datasetId: "1" }), node("e", "object_output")] }, () => "Clean beds")).toEqual(["Bed", "Clean beds"]);
  });
  it("the host of an address, never what follows it", () => {
    expect(hostOf({ config: { url: "https://u:p@a.org/x?token=1" } })).toBe("a.org");
    expect(hostOf({ config: {} })).toBeNull();
  });
  it("what went wrong, but not of steps that were paused", () => {
    const p = (status: string) => [{ name: "Beds", status, lastStatus: "failed", lastError: null, nodes: [node("i", "dataset_input", { datasetId: "1" })], edges: [] }] as never;
    expect(troubleOf("1", [], p("live"))).toBe("Beds: the last run failed.");
    expect(troubleOf("1", [], p("paused"))).toBeNull();
    expect(troubleOf("2", null, p("live"))).toBeNull();
  });
});
