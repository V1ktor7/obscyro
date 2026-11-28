// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../StudioShell", () => ({ useStudio: () => ({ hasKey: true, selectedEnv: "mtl" }) }));

import DataStudioView from "./DataStudioView";

const KEY = "obs_data_studio_v1:mtl";

/** A flow as a browser kept it while the "Feed simulator" input still existed. */
const SAVED_BEFORE = {
  name: "lab-interop-flow",
  nodes: [
    { id: "a", type: "feedSim", name: "Lab feed", x: 60, y: 80, config: { streamName: "", limit: "200" } },
    { id: "b", type: "text", name: "ED note", x: 60, y: 200, config: { text: "chest pain" } },
    { id: "c", type: "extractMap", name: "Extract + map", x: 380, y: 140, config: { language: "auto", acceptThreshold: "0.85" } },
  ],
  edges: [
    { id: "e1", source: "a", target: "c" },
    { id: "e2", source: "b", target: "c" },
  ],
};

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe("the Workspace, opening a flow saved before the Feed simulator node was removed", () => {
  it("opens, without the node that no longer exists, and says what went", () => {
    localStorage.setItem(KEY, JSON.stringify(SAVED_BEFORE));
    render(<DataStudioView onOpenLegacy={() => {}} />);

    // It used to fail here: a node of an unknown kind has nothing to be drawn with.
    expect(screen.getByText("ED note")).toBeTruthy();
    expect(screen.getByText("Extract + map")).toBeTruthy();
    expect(screen.queryByText("Lab feed")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe(
      "“Lab feed” was removed from this flow, with its links: the Studio no longer has that kind of node.",
    );
  });

  it("keeps the cleaned flow, so the notice is said once", async () => {
    localStorage.setItem(KEY, JSON.stringify(SAVED_BEFORE));
    const first = render(<DataStudioView onOpenLegacy={() => {}} />);
    await waitFor(
      () => {
        const kept = JSON.parse(localStorage.getItem(KEY)!) as typeof SAVED_BEFORE;
        expect(kept.nodes.map((n) => n.id)).toEqual(["b", "c"]);
        expect(kept.edges.map((e) => e.id)).toEqual(["e2"]);
      },
      { timeout: 2000 },
    );
    first.unmount();

    render(<DataStudioView onOpenLegacy={() => {}} />);
    expect(screen.getByText("ED note")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("lets the notice be dismissed", () => {
    localStorage.setItem(KEY, JSON.stringify(SAVED_BEFORE));
    render(<DataStudioView onOpenLegacy={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss notice" }));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("has nothing to say about a flow that lost nothing", () => {
    localStorage.setItem(KEY, JSON.stringify({ ...SAVED_BEFORE, nodes: SAVED_BEFORE.nodes.slice(1), edges: [SAVED_BEFORE.edges[1]] }));
    render(<DataStudioView onOpenLegacy={() => {}} />);
    expect(screen.getByText("ED note")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("no longer offers a Feed simulator input", () => {
    render(<DataStudioView onOpenLegacy={() => {}} />);
    // The other inputs are listed, so the list being read is the right one.
    fireEvent.click(screen.getByRole("button", { name: "Inputs" }));
    expect(screen.getByText("Dataset (CSV)")).toBeTruthy();
    expect(screen.getByText("Ontology source")).toBeTruthy();
    expect(screen.queryByText("Feed simulator")).toBeNull();

    fireEvent.change(screen.getByPlaceholderText("Search transforms…"), { target: { value: "simulator" } });
    expect(screen.getByText("No matching transforms.")).toBeTruthy();
  });
});
