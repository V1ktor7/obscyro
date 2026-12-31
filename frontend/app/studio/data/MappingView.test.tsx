// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ds = vi.hoisted(() => ({ listDatasets: vi.fn(), createDataset: vi.fn(), loadRows: vi.fn(), getDataset: vi.fn(), deleteDataset: vi.fn() }));
vi.mock("../datasets-api", async (orig) => ({ ...(await orig<typeof import("../datasets-api")>()), ...ds }));
const con = vi.hoisted(() => ({ listDatasources: vi.fn() }));
vi.mock("../connectivity-api", () => con);
const pipes = vi.hoisted(() => ({ listPipelines: vi.fn() }));
vi.mock("../pipelines-api", () => pipes);
const ai = vi.hoisted(() => ({ fetchModels: vi.fn() }));
vi.mock("./data-assistant-api", async (orig) => ({ ...(await orig<typeof import("./data-assistant-api")>()), ...ai }));
const agent = vi.hoisted(() => ({ askAgent: vi.fn(), testPlan: vi.fn(), connectPlan: vi.fn(), disconnectPlan: vi.fn() }));
vi.mock("./data-agent-api", async (orig) => ({ ...(await orig<typeof import("./data-agent-api")>()), ...agent }));
const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => { const router = { push }; const params = new URLSearchParams(); return { useRouter: () => router, usePathname: () => "/studio/data", useSearchParams: () => params }; });
vi.mock("../AlertBanner", () => ({ AlertPill: () => null }));
vi.mock("../StudioShell", () => ({ useStudio: () => ({ hasKey: true, selectedEnv: "mtl", environments: [{ slug: "mtl", name: "Montreal" }], fullScreen: false, setFullScreen: vi.fn(), bumpOntology: vi.fn(), setSelectedEnv: vi.fn(), refreshEnvironments: vi.fn() }) }));

import Workspace from "./Workspace";
import { bringIn, changesOf, heard, leaveOut, NEW_TALK, readLines, rename, without, type AgentEvent, type Plan, type Report } from "./data-agent-api";
import { forgetTalks } from "./use-talks";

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
const changes = () => within(screen.getByRole("region", { name: "Ontology changes" }));

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  forgetTalks();
  ds.listDatasets.mockResolvedValue({ datasets: [{ id: "d1234567-x", name: "Permits", kind: "table", columnSchema: ["month", "code_site", "unit", "beds", "owner"].map((name) => ({ name, type: name === "beds" ? "number" : "string", nullable: false })), rowCount: 200, retentionDays: 30, description: null, lastWrittenAt: new Date().toISOString() }] });
  con.listDatasources.mockResolvedValue({ datasources: [] });
  pipes.listPipelines.mockResolvedValue({ pipelines: [] });
  ds.getDataset.mockResolvedValue({ preview: [{ month: "2026-11", code_site: "s-old" }, { month: "2026-12", code_site: "s-new" }], references: { upstream: [], downstream: [] } });
  ai.fetchModels.mockResolvedValue({ model: "anthropic/h", providers: [{ id: "anthropic", label: "Anthropic", ready: true, why: null, models: [{ id: "anthropic/h", label: "Haiku" }] }] });
  agent.testPlan.mockResolvedValue(report);
  answers({ type: "step", step: { title: "site: 9 duplicates", ok: false, detail: ["200 rows"] } }, { type: "plan", plan, report }, { type: "done", say: "One row is a capacity.", plan, report, model: "h" });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const open = async () => {
  render(<Workspace />);
  fireEvent.click(within(await screen.findByRole("region", { name: "Not connected yet" })).getByRole("button", { name: /Permits/ }));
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
    expect(screen.getByText("19")).toBeTruthy();
    expect(changes().getByText("4 ontology changes")).toBeTruthy();
    fireEvent.click(changes().getByRole("button", { name: /^New type Capacity/ }));
    expect(changes().getByText("site + unit")).toBeTruthy();
  });

  it("enters the ontology on one click, and is taken back only once sure", async () => {
    agent.connectPlan.mockResolvedValue({ pipelineId: "p", objects: 100, linked: 95, undoable: true });
    agent.disconnectPlan.mockResolvedValue({ type: "Capacity", objects: 100 });
    await proposed();
    expect(agent.connectPlan).not.toHaveBeenCalled();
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
    expect((screen.getByRole("button", { name: "Connect" }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(screen.getByRole("region", { name: "Checks" })).getByText(/cannot be the key/)).toBeTruthy();
  });

  it("undoes one change alone, and brings the whole proposal back", async () => {
    await proposed();
    fireEvent.click(changes().getByRole("button", { name: "Undo Linked to Installation" }));
    await waitFor(() => expect(changes().getByText("3 ontology changes")).toBeTruthy());
    expect(agent.testPlan.mock.calls[0]![2].links).toEqual([]);
    fireEvent.click(changes().getByRole("button", { name: "Undo New type Capacity" }));
    expect(screen.queryByRole("region", { name: "Ontology changes" })).toBeNull();
    press("Restore");
    expect(changes().getByText("3 ontology changes")).toBeTruthy();
  });

  it("goes on while another tab is read, and is still there after the page was left", async () => {
    let on: (e: AgentEvent) => void = () => undefined;
    let end: () => void = () => undefined;
    agent.askAgent.mockImplementation((_e: string, _b: unknown, f: (e: AgentEvent) => void) => { on = f; return new Promise<void>((r) => { end = r; }); });
    await open();
    press("Find what this source is, and connect it");
    fireEvent.click(screen.getByRole("button", { name: "Live sources" }));
    expect(screen.getByRole("button", { name: "Permits, working" })).toBeTruthy();
    act(() => { on({ type: "plan", plan, report }); on({ type: "done", say: "One row is a capacity.", plan, report, model: "h" }); end(); });
    fireEvent.click(await screen.findByRole("button", { name: "Permits, waiting for you" }));
    expect(screen.getByText("4 ontology changes")).toBeTruthy();
    cleanup();
    render(<Workspace />);
    expect(await screen.findByText("4 ontology changes")).toBeTruthy();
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
    pipes.listPipelines.mockResolvedValue({ pipelines: [{ id: "p", slug: "link-d1234567-capacity", status: "live", lastRunAt: "x", lastStatus: "succeeded", edges: [], nodes: [{ id: "o", kind: "object_output", config: { madeType: true, objectTypeName: "Capacity" } }] }] });
    render(<Workspace />);
    fireEvent.click(within(await screen.findByRole("region", { name: "Mappings" })).getByRole("button", { name: "Permits, connected" }));
    expect(await screen.findByText("Connected to your ontology")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Take back" })).toBeTruthy();
    press("See the objects");
    expect(push).toHaveBeenLastCalledWith("/studio/manager?view=instances&env=mtl&type=Capacity");
  });

  it("shows the page the agent opens, and leaves a line to open it again", async () => {
    answers({ type: "open", page: "objects", object: "Installation" }, { type: "done", say: null, plan: null, report: null, model: "h" });
    await open();
    press("Find what this source is, and connect it");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/studio/manager?view=instances&env=mtl&type=Installation"));
    expect(screen.queryByText("I found nothing to propose.")).toBeNull();
    push.mockClear();
    press(/^Instances ?· Installation$/);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("adds a tab without taking the screen from somebody who went elsewhere, and opens no page it was not given", async () => {
    let on: (e: AgentEvent) => void = () => undefined;
    agent.askAgent.mockImplementation((_e: string, _b: unknown, f: (e: AgentEvent) => void) => { on = f; return new Promise<void>(() => undefined); });
    await open();
    press("Find what this source is, and connect it");
    fireEvent.click(screen.getByRole("button", { name: "Live sources" }));
    push.mockClear();
    act(() => { on({ type: "open", page: "network", object: null }); on({ type: "open", page: "toString", object: null }); });
    expect(push).not.toHaveBeenCalled();
    const tabs = within(screen.getByRole("group", { name: "Tabs" }));
    expect(tabs.getAllByRole("button", { name: /^Close/ }).map((b) => b.getAttribute("aria-label"))).toEqual(["Close Permits", "Close Network"]);
  });
});

describe("a plan in the browser", () => {
  it("is changed one piece at a time", () => {
    expect(changesOf(plan, report).map((c) => c.id)).toEqual(["type", "link belongs_to", "fields", "newest"]);
    expect(without(plan, "link belongs_to")!.links).toEqual([]);
    expect(without(plan, "newest")!.newest).toBeNull();
    expect(without(plan, "type")).toBeNull();
    expect(rename(plan, "site", "place").key).toEqual(["place", "unit"]);
    expect(leaveOut(plan, "unit").key).toEqual(["site"]);
    expect(bringIn(plan, "Bêds", "text").fields.at(-1)!.property).toBe("beds_2");
  });

  it("stays in one place of the talk, under what was last done to it", () => {
    const step = (title: string): AgentEvent => ({ type: "step", step: { title, ok: true, detail: [] } });
    const t = [step("a"), { type: "plan", plan, report } as AgentEvent, step("b"), { type: "plan", plan, report } as AgentEvent, step("c")].reduce(heard, NEW_TALK);
    expect(t.log.map((e) => (e.k === "step" ? e.step.title : e.k))).toEqual(["a", "b", "c", "plan"]);
  });

  it("reads lines however the network cuts them", async () => {
    const text = new TextEncoder().encode('{"type":"ping"}\n{"type":"status","message":"é"}\n{"type":"failed","message":"b"}');
    const got: AgentEvent[] = [];
    await readLines<AgentEvent>(new ReadableStream({ start(c) { text.forEach((b) => c.enqueue(Uint8Array.of(b))); c.close(); } }), (e) => got.push(e));
    expect(got).toEqual([{ type: "status", message: "é" }, { type: "failed", message: "b" }]);
  });
});
