// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ds = vi.hoisted(() => ({ listDatasets: vi.fn(), createDataset: vi.fn(), loadRows: vi.fn(), getDataset: vi.fn(), deleteDataset: vi.fn() }));
vi.mock("../datasets-api", () => ds);
const con = vi.hoisted(() => ({ listDatasources: vi.fn() }));
vi.mock("../connectivity-api", () => con);
const pipes = vi.hoisted(() => ({ listPipelines: vi.fn() }));
vi.mock("../pipelines-api", () => pipes);
const plat = vi.hoisted(() => ({ listEnvTypes: vi.fn() }));
vi.mock("@/lib/platform-api", () => plat);
const ai = vi.hoisted(() => ({ fetchModels: vi.fn() }));
vi.mock("./data-assistant-api", async (orig) => ({ ...(await orig<typeof import("./data-assistant-api")>()), ...ai }));
const agent = vi.hoisted(() => ({ askAgent: vi.fn(), testPlan: vi.fn(), connectPlan: vi.fn(), disconnectPlan: vi.fn() }));
vi.mock("./data-agent-api", async (orig) => ({ ...(await orig<typeof import("./data-agent-api")>()), ...agent }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../StudioShell", () => ({ useStudio: () => ({ hasKey: true, selectedEnv: "mtl" }) }));

import DataView from "./DataView";
import { bringIn, changesOf, leaveOut, readLines, rename, without, type AgentEvent, type Plan, type Report } from "./data-agent-api";

const plan: Plan = {
  type: "Capacity", description: "", key: ["site", "unit"], newest: "month",
  fields: [{ column: "code_site", property: "site", kind: "text" }, { column: "unit", property: "unit", kind: "text" }, { column: "beds", property: "beds", kind: "number" }],
  links: [{ column: "code_site", link: "belongs_to", type: "Installation", property: "code" }],
};
const report: Report = {
  rows: 200, kept: 100, newest: "2026-12", objects: 100, isNew: true, updates: 0, duplicates: 0, duplicateExample: [],
  fields: [{ property: "site", filled: 100, blank: 0, unreadable: 0, unreadableAs: [], isNew: true }, { property: "unit", filled: 100, blank: 0, unreadable: 0, unreadableAs: [], isNew: true }, { property: "beds", filled: 90, blank: 0, unreadable: 10, unreadableAs: ["n.a."], isNew: true }],
  links: [{ link: "belongs_to", type: "Installation", values: 20, matched: 19, missing: ["99"] }],
  sample: [], problems: [],
};
const answers = (...events: AgentEvent[]) => agent.askAgent.mockImplementation(async (_e: string, _b: unknown, on: (e: AgentEvent) => void) => events.forEach(on));
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const review = () => within(screen.getByRole("group", { name: "Review" }));

beforeEach(() => {
  window.localStorage.clear();
  ds.listDatasets.mockResolvedValue({ datasets: [{ id: "d1234567-x", name: "Permits", kind: "table", columnSchema: ["month", "code_site", "unit", "beds", "owner"].map((name) => ({ name, type: name === "beds" ? "number" : "string", nullable: false })), rowCount: 200, retentionDays: 30, description: null, lastWrittenAt: new Date().toISOString() }] });
  con.listDatasources.mockResolvedValue({ datasources: [] });
  pipes.listPipelines.mockResolvedValue({ pipelines: [] });
  plat.listEnvTypes.mockResolvedValue({ types: [{ name: "Installation" }], linkTypes: [] });
  ds.getDataset.mockResolvedValue({ preview: [{ month: "2026-11", code_site: "s-old" }, { month: "2026-12", code_site: "s-new" }], references: { upstream: [], downstream: [] } });
  ai.fetchModels.mockResolvedValue({ model: "anthropic/h", providers: [{ id: "anthropic", label: "Anthropic", ready: true, why: null, models: [{ id: "anthropic/h", label: "Haiku" }] }] });
  agent.testPlan.mockResolvedValue(report);
  answers({ type: "step", step: { title: "site: 9 duplicates", ok: false, detail: ["200 rows"] } }, { type: "plan", plan, report }, { type: "done", say: "One row is a capacity.", plan, report, model: "h" });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const open = async () => {
  render(<DataView />);
  fireEvent.click(await screen.findByRole("button", { name: /Permits/ }));
  await screen.findByText("s-new");
};
const proposed = async () => {
  await open();
  press("Find what this source is, and connect it");
  await screen.findByText("One row is a capacity.");
};

describe("a source and its agent", () => {
  it("asks nothing until a person does, then shows what it did and what it proposes", async () => {
    await open();
    expect(agent.askAgent).not.toHaveBeenCalled();
    press("Find what this source is, and connect it");
    await screen.findByText("One row is a capacity.");
    expect(agent.askAgent.mock.calls[0]![1]).toMatchObject({ model: "anthropic/h", request: null, plan: null });
    expect(screen.getByText("site: 9 duplicates")).toBeTruthy();
    expect(screen.getByRole("button", { name: "New type Capacity" })).toBeTruthy();
    expect(screen.getByText("19")).toBeTruthy();
  });

  it("connects only once every change was kept", async () => {
    agent.connectPlan.mockResolvedValue({ pipelineId: "p", objects: 100, linked: 95, undoable: true });
    agent.disconnectPlan.mockResolvedValue({ type: "Capacity", objects: 100 });
    await proposed();
    for (let i = 0; i < 4; i++) {
      expect(screen.queryByRole("button", { name: "Connect" })).toBeNull();
      fireEvent.click(review().getByRole("button", { name: "Keep" }));
    }
    press("Connect");
    expect(await screen.findByText("Connected. 100 objects written, 95 links.")).toBeTruthy();
    expect(agent.connectPlan).toHaveBeenCalledWith("mtl", "d1234567-x", plan);
    press("Take back");
    expect(agent.disconnectPlan).not.toHaveBeenCalled();
    press("Remove");
    expect(await screen.findByText(/100 objects removed/)).toBeTruthy();
  });

  it("tries a change made by hand on every row, and Restore brings the plan back", async () => {
    await proposed();
    fireEvent.click(screen.getByRole("tab", { name: /Mapping/ }));
    press("Leave out beds");
    await waitFor(() => expect(agent.testPlan).toHaveBeenCalled());
    expect(agent.testPlan.mock.calls[0]![2].fields).toHaveLength(2);
    expect(await screen.findByRole("button", { name: "Bring in beds" })).toBeTruthy();
    press("Restore");
    expect(await screen.findByRole("button", { name: "Leave out beds" })).toBeTruthy();
  });

  it("a plan that does not hold cannot be connected", async () => {
    const bad = { ...report, problems: ["site cannot be the key: 9 duplicates."] };
    answers({ type: "plan", plan, report: bad }, { type: "done", say: null, plan, report: bad, model: "h" });
    await open();
    press("Find what this source is, and connect it");
    expect(await screen.findByText(/does not hold yet/)).toBeTruthy();
    press("Keep all");
    expect(screen.queryByRole("button", { name: "Connect" })).toBeNull();
    press(/cannot be the key/);
    expect(screen.getByRole("tab", { name: "Checks" }).getAttribute("aria-selected")).toBe("true");
  });

  it("sends the plan on the table with a request, and says when the answer was cut", async () => {
    await proposed();
    agent.askAgent.mockResolvedValue(undefined);
    fireEvent.change(screen.getByLabelText("Ask the agent"), { target: { value: "name it Resource" } });
    press("Ask");
    expect(await screen.findByText(/cut before its end/)).toBeTruthy();
    expect(agent.askAgent.mock.calls[1]![1]).toMatchObject({ request: "name it Resource", plan });
  });

  it("knows a source it connected before", async () => {
    pipes.listPipelines.mockResolvedValue({ pipelines: [{ id: "p", slug: "link-d1234567-capacity", status: "live", lastRunAt: "x", lastStatus: "succeeded", edges: [], nodes: [{ id: "o", kind: "object_output", config: { madeType: true } }] }] });
    await open();
    expect(await screen.findByText("Connected")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Take back" })).toBeTruthy();
  });
});

describe("a plan in the browser", () => {
  it("is changed one piece at a time", () => {
    expect(changesOf(plan, true).map((c) => c.id)).toEqual(["type", "link belongs_to", "fields", "newest"]);
    expect(without(plan, "link belongs_to")!.links).toEqual([]);
    expect(without(plan, "newest")!.newest).toBeNull();
    expect(without(plan, "type")).toBeNull();
    expect(rename(plan, "site", "place").key).toEqual(["place", "unit"]);
    expect(leaveOut(plan, "unit").key).toEqual(["site"]);
    expect(bringIn(plan, "Bêds", "text").fields.at(-1)!.property).toBe("beds_2");
  });

  it("has to be looked at again once a kept change was altered", () => {
    const mark = (p: Plan) => changesOf(p, true).find((c) => c.id === "fields")!.mark;
    expect(mark(plan)).not.toBe(mark(leaveOut(plan, "beds")));
  });

  it("reads lines however the network cuts them", async () => {
    const text = new TextEncoder().encode('{"type":"ping"}\n{"type":"status","message":"é"}\n{"type":"failed","message":"b"}');
    const got: AgentEvent[] = [];
    await readLines<AgentEvent>(new ReadableStream({ start(c) { text.forEach((b) => c.enqueue(Uint8Array.of(b))); c.close(); } }), (e) => got.push(e));
    expect(got).toEqual([{ type: "status", message: "é" }, { type: "failed", message: "b" }]);
  });
});
