// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ds = vi.hoisted(() => ({ listDatasets: vi.fn(), createDataset: vi.fn(), loadRows: vi.fn(), getDataset: vi.fn(), deleteDataset: vi.fn(), moveDataset: vi.fn() }));
vi.mock("../datasets-api", async (orig) => ({ ...(await orig<typeof import("../datasets-api")>()), ...ds }));
const con = vi.hoisted(() => ({ listDatasources: vi.fn(), listSyncs: vi.fn(), listSources: vi.fn(), listConnectors: vi.fn(), createSource: vi.fn(), createSync: vi.fn(), runSync: vi.fn(), listSyncRuns: vi.fn(), testRestConnector: vi.fn() }));
vi.mock("../connectivity-api", () => con);
const pipes = vi.hoisted(() => ({ listPipelines: vi.fn(), createPipeline: vi.fn(), savePipeline: vi.fn(), runPipeline: vi.fn(), listPipelineRuns: vi.fn() }));
const api = vi.hoisted(() => ({ deleteIngestSource: vi.fn(), listUnattachedSources: vi.fn() }));
vi.mock("@/lib/platform-api", () => api);
const asks = vi.hoisted(() => ({ askText: vi.fn() }));
vi.mock("../ask-text", () => asks);
vi.mock("../pipelines-api", () => pipes);
const ai = vi.hoisted(() => ({ fetchModels: vi.fn(), propose: vi.fn() }));
vi.mock("./data-assistant-api", async (orig) => ({ ...(await orig<typeof import("./data-assistant-api")>()), ...ai }));
const agent = vi.hoisted(() => ({ findSources: vi.fn(), askAgent: vi.fn() }));
vi.mock("./data-agent-api", async (orig) => ({ ...(await orig<typeof import("./data-agent-api")>()), ...agent }));
const nav = vi.hoisted(() => ({ url: "/studio/data", push: vi.fn(), again: new Set<() => void>() }));
/** An address that really changes, as the browser's does. */
const go = (url: string) => { nav.url = url; nav.again.forEach((f) => f()); };
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore, useMemo } = await import("react");
  const useUrl = () => useSyncExternalStore((f) => { nav.again.add(f); return () => void nav.again.delete(f); }, () => nav.url);
  const router = { push: nav.push, replace: nav.push };
  return { useRouter: () => router, usePathname: () => useUrl().split("?")[0], useSearchParams: () => { const q = useUrl().split("?")[1] ?? ""; return useMemo(() => new URLSearchParams(q), [q]); } };
});
vi.mock("../AlertBanner", () => ({ AlertPill: () => null }));
const studio = vi.hoisted(() => ({ hasKey: true, selectedEnv: "mtl" as string | null, health: "ok", signOut: vi.fn(), environments: [{ slug: "mtl", name: "Montreal", type: "operations" }], fullScreen: false, setFullScreen: vi.fn(), bumpOntology: vi.fn(), setSelectedEnv: vi.fn(), refreshEnvironments: vi.fn() }));
vi.mock("../StudioShell", () => ({ useStudio: () => studio }));

/** A page with a form, that says its address and whether it is looked at. */
const alive = vi.hoisted(() => ({ mounts: 0 }));
vi.mock("../pages", async () => {
  const { useEffect } = await import("react");
  const { useArrivals, useOnScreen, usePageParams } = await import("../tab-page");
  return {
    PageOf: ({ id }: { id: string }) => {
      const params = usePageParams().toString();
      const said = `${useOnScreen() ? "shown" : "hidden"} ${params} ${useArrivals()}`;
      useEffect(() => { alive.mounts += 1; }, []);
      return <div data-testid={id} data-said={said}>The page itself<input aria-label={`Name in ${id}`} /></div>;
    },
  };
});

import Workspace from "./Workspace";
import { forgetTalks } from "./use-talks";

const dataset = (over: object) => ({ id: "d1", name: "Emergency rooms", kind: "table", columnSchema: [{ name: "Nb_civieres", type: "number", nullable: false }], rowCount: 137, retentionDays: 30, description: null, lastWrittenAt: new Date().toISOString(), ...over });
const MODELS = {
  model: "anthropic/h",
  providers: [
    { id: "anthropic", label: "Anthropic", ready: true, why: null, models: [{ id: "anthropic/h", label: "Haiku" }] },
    { id: "openai", label: "OpenAI", ready: false, why: "Needs OPENAI_API_KEY on the server.", models: [] },
    { id: "own", label: "Your own model", ready: true, why: null, models: [{ id: "own/m", label: "m" }] },
  ],
};
const csv = ["site,nom,naissance,arrivee,dx", ...Array.from({ length: 30 }, (_, i) => `Hospital A,Exemple ${i},19${40 + i}-01-01,2026-12-10,${i % 2 ? "IRA" : "SCA"}`)].join("\n");
const file = (text = csv, name = "visites.csv") => Object.assign(new File([text], name), { text: () => Promise.resolve(text) });
const drop = (f = file()) => fireEvent.change(screen.getByLabelText("Choose a file"), { target: { files: [f] } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  forgetTalks();
  studio.fullScreen = false;
  studio.selectedEnv = "mtl";
  nav.url = "/studio/data";
  nav.push.mockImplementation(go);
  window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as never;
  ds.listDatasets.mockResolvedValue({ datasets: [dataset({}), dataset({ id: "d2", name: "Wastewater", columnSchema: [] })] });
  con.listDatasources.mockResolvedValue({ datasources: [{ datasetId: "d1", objectTypeName: "Emergency room" }] });
  pipes.listPipelines.mockResolvedValue({ pipelines: [] });
  con.listSyncs.mockResolvedValue({ syncs: [] });
  con.listSources.mockResolvedValue({ sources: [] });
  api.listUnattachedSources.mockResolvedValue({ sources: [] });
  api.deleteIngestSource.mockResolvedValue({});
  ds.getDataset.mockResolvedValue({ preview: [{ Nb_civieres: 13 }, { Nb_civieres: 9 }], references: { upstream: [], downstream: [] } });
  ai.fetchModels.mockResolvedValue(MODELS);
  ai.propose.mockResolvedValue({ changes: [], cannot: null, model: "h" });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const opened = async () => {
  render(<Workspace />);
  await screen.findAllByText("Wastewater");
  drop();
  await screen.findByText(/columns passed every check/, undefined, { timeout: 3000 });
};

const panel = () => within(screen.getByRole("region", { name: "Sources" }));
const tabs = () => within(screen.getByRole("group", { name: "Tabs" }));

describe("the workspace", () => {
  it("opens a source on its real rows, once, in a tab that closes", async () => {
    render(<Workspace />);
    fireEvent.click(await screen.findByRole("button", { name: "Emergency rooms" }));
    expect(await screen.findByText("13")).toBeTruthy();
    expect(screen.getByText("Feeds Emergency room")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete dataset Emergency rooms" })).toBeTruthy();
    fireEvent.click(panel().getByRole("button", { name: "Wastewater, not connected" }));
    fireEvent.click(panel().getByRole("button", { name: "Emergency rooms" }));
    expect(tabs().getAllByRole("button", { name: /^Close/ })).toHaveLength(2);
    press("Close Emergency rooms");
    expect(tabs().getByRole("button", { current: "page" }).textContent).toBe("Wastewater");
    press("Close Wastewater");
    expect(screen.getByText("What do you want to connect?")).toBeTruthy();
  });

  it("finds its tabs again after the page was left, and drops the one of a source that is gone", async () => {
    window.sessionStorage.setItem("obscyro.data.tabs.mtl", JSON.stringify(["s:d1", "s:gone", "i:1", 7]));
    window.sessionStorage.setItem("obscyro.data.at.mtl", JSON.stringify("s:d1"));
    render(<Workspace />);
    expect(await screen.findByText("13")).toBeTruthy();
    expect(tabs().getAllByRole("button", { name: /^Close/ })).toHaveLength(1);
  });

  it("turns the tab of a source into its mapping, rather than add one", async () => {
    nav.url = "/studio/data?source=d2";
    render(<Workspace />);
    fireEvent.click(await screen.findByRole("button", { name: "Map it" }));
    expect(screen.getByLabelText("Ask the agent")).toBeTruthy();
    expect(tabs().getAllByRole("button", { name: /^Close/ })).toHaveLength(1);
  });

  it("opens the source a link asks for", async () => {
    nav.url = "/studio/data?source=d1";
    render(<Workspace />);
    expect(await screen.findByText("Feeds Emergency room")).toBeTruthy();
  });

  it("finds a source by a column", async () => {
    ds.listDatasets.mockResolvedValue({ datasets: [dataset({}), ...Array.from({ length: 9 }, (_, i) => dataset({ id: `x${i}`, name: `Source ${i}`, columnSchema: [] }))] });
    render(<Workspace />);
    fireEvent.change(await screen.findByLabelText("Search your sources"), { target: { value: "civières" } });
    expect(panel().getByText("Nb_civieres")).toBeTruthy();
    expect(panel().queryByText("Source 1")).toBeNull();
  });

  it("files a source in a folder made here, and puts it back when the server refuses", async () => {
    ds.moveDataset.mockResolvedValueOnce({});
    render(<Workspace />);
    await screen.findAllByText("Wastewater");
    press("New folder");
    fireEvent.change(screen.getByLabelText("Folder name"), { target: { value: "Réseau / 2026" } });
    fireEvent.keyDown(screen.getByLabelText("Folder name"), { key: "Enter" });
    expect(panel().getByText("Drop a source here")).toBeTruthy();
    fireEvent.click(panel().getByRole("button", { name: /^Wastewater/ }));
    const folder = screen.getByLabelText("Folder") as HTMLSelectElement;
    fireEvent.change(folder, { target: { value: "Réseau 2026" } });
    await waitFor(() => expect(ds.moveDataset).toHaveBeenCalledWith("mtl", "d2", "Réseau 2026"));
    expect(folder.value).toBe("Réseau 2026");
    expect(panel().queryByText("Drop a source here")).toBeNull();
    ds.moveDataset.mockRejectedValueOnce(new Error("Not allowed"));
    fireEvent.change(folder, { target: { value: "" } });
    expect(await screen.findByText("Not allowed")).toBeTruthy();
  });

  it("takes the full screen on one click, and the panel is then called over the page", async () => {
    render(<Workspace />);
    await screen.findAllByText("Wastewater");
    press("Full screen");
    expect(studio.setFullScreen).toHaveBeenCalledWith(true);
    cleanup();
    studio.fullScreen = true;
    render(<Workspace />);
    await screen.findAllByText("Wastewater");
    const menu = screen.getByRole("navigation", { name: "Studio" });
    expect(menu.className).toContain("hidden");
    press("Menu");
    expect(menu.className).not.toContain("hidden");
    press("Leave the full screen");
    expect(studio.setFullScreen).toHaveBeenLastCalledWith(false);
  });

  it("lists what arrives by itself, and says what is not connected", async () => {
    ds.listDatasets.mockResolvedValue({ datasets: [dataset({ kind: "stream" }), dataset({ id: "d2", name: "Wastewater" })] });
    render(<Workspace />);
    await screen.findAllByText("Wastewater");
    press("Live sources");
    expect(within(screen.getByRole("region", { name: "Open tab" })).queryByText("Wastewater")).toBeNull();
    fireEvent.click(within(screen.getByRole("region", { name: "Open tab" })).getByRole("button", { name: /^Emergency rooms/ }));
    expect(await screen.findByText("Feeds Emergency room")).toBeTruthy();
  });
});

const sync = (over: object = {}) => ({ id: "y1", sourceId: "a1", datasetId: "d1", name: "Hourly", mode: "snapshot", intervalSeconds: 3600, status: "active", lastRunAt: new Date().toISOString(), lastError: null, consecutiveFailures: 0, ...over });
const address = (over: object = {}) => ({ id: "a1", name: "Ministry", connector: "rest", status: "active", webhookUrl: null, lastError: null, syncCount: 1, config: { url: "https://data.example.org/er.csv?key=abc" }, ...over });
const pipeline = (over: object = {}) => ({
  id: "p1", name: "Rooms", slug: "rooms", status: "live", lastRunAt: new Date().toISOString(), lastStatus: "succeeded", lastError: null,
  nodes: [{ id: "c", kind: "object_output", name: "Room", config: { objectTypeName: "Emergency room" } }, { id: "b", kind: "filter", name: "Open only", config: {} }, { id: "a", kind: "dataset_input", name: "Emergency rooms", config: { datasetId: "d1" } }],
  edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }], ...over,
});

describe("the first line", () => {
  const box = () => screen.getByRole<HTMLTextAreaElement>("combobox", { name: "Ask the agent" });
  const write = async (text: string) => {
    render(<Workspace />);
    await screen.findByText("Not connected yet");
    await waitFor(() => expect(screen.getByRole("button", { name: "Model" }).textContent).toBe("Haiku"));
    fireEvent.change(box(), { target: { value: text, selectionStart: text.length } });
  };
  beforeEach(() => {
    agent.askAgent.mockResolvedValue(undefined);
    ds.getDataset.mockResolvedValue({ preview: [], references: { upstream: [], downstream: [] } });
  });

  it("starts a conversation from free words, on the sources the model finds", async () => {
    agent.findSources.mockResolvedValue({ datasetIds: ["d2", "d1", "gone"], open: null, say: null });
    await write("connect the sewage data to the hospitals");
    press("Ask");
    await waitFor(() => expect(agent.askAgent).toHaveBeenCalled());
    expect(agent.findSources).toHaveBeenCalledWith("mtl", { model: "anthropic/h", request: "connect the sewage data to the hospitals" });
    expect(agent.askAgent.mock.calls[0]![1]).toMatchObject({ datasetIds: ["d2", "d1"], request: "connect the sewage data to the hospitals" });
    expect(tabs().getByRole("button", { current: "page" }).textContent).toBe("Wastewater");
  });

  it("looks for nothing when the source is named", async () => {
    await write("connect @Wastewater");
    fireEvent.keyDown(box(), { key: "Escape" });
    press("Ask");
    await waitFor(() => expect(agent.askAgent).toHaveBeenCalled());
    expect(agent.findSources).not.toHaveBeenCalled();
    expect(agent.askAgent.mock.calls[0]![1].datasetIds).toEqual(["d2"]);
  });

  it("keeps what was typed when nothing is found, and says what is missing", async () => {
    agent.findSources.mockResolvedValue({ datasetIds: [], open: null, say: "There is no staff data here." });
    await write("add the nurses");
    press("Ask");
    expect(await screen.findByText("There is no staff data here.")).toBeTruthy();
    expect(box().value).toBe("add the nurses");
    agent.findSources.mockRejectedValue(new Error("The model did not answer."));
    press("Ask");
    expect(await screen.findByText("The model did not answer.")).toBeTruthy();
    expect(box().value).toBe("add the nurses");
    expect(agent.askAgent).not.toHaveBeenCalled();
  });

  it("opens the page one asks to see, and lets go of an answer that was stopped", async () => {
    let answer: (v: unknown) => void = () => undefined;
    agent.findSources.mockImplementation(() => new Promise((r) => { answer = r; }));
    await write("show me the map");
    press("Ask");
    press("Stop");
    await act(async () => answer({ datasetIds: [], open: { page: "network", object: null }, say: null }));
    expect(nav.url).toBe("/studio/data");
    press("Ask");
    await act(async () => answer({ datasetIds: [], open: { page: "network", object: null }, say: null }));
    expect(nav.url).toBe("/studio/command?env=mtl");
  });
});

describe("the tab of a source", () => {
  const open = async () => { render(<Workspace />); fireEvent.click(await panel().findByRole("button", { name: /^Emergency rooms/ })); };
  const line = (name: string) => within(screen.getByRole("group", { name }));

  it("is written to from its own tab, which becomes the conversation", async () => {
    agent.askAgent.mockResolvedValue(undefined);
    ds.getDataset.mockResolvedValue({ preview: [], references: { upstream: [], downstream: [] } });
    await open();
    await waitFor(() => expect(screen.getByRole("button", { name: "Model" }).textContent).toBe("Haiku"));
    const box = screen.getByRole<HTMLTextAreaElement>("combobox", { name: "Ask the agent" });
    const text = "link it to @Wastewater";
    fireEvent.change(box, { target: { value: text, selectionStart: text.length } });
    fireEvent.keyDown(box, { key: "Escape" });
    press("Ask");
    await waitFor(() => expect(agent.askAgent).toHaveBeenCalled());
    expect(agent.askAgent.mock.calls[0]![1]).toMatchObject({ datasetIds: ["d1", "d2"], request: text });
    expect(tabs().getAllByRole("button", { name: /^Close/ })).toHaveLength(1);
    expect(screen.getByRole<HTMLTextAreaElement>("combobox", { name: "Ask the agent" }).value).toBe("");
  });

  it("says how it arrives, reads it again on a click, and shows its past", async () => {
    con.listSyncs.mockResolvedValue({ syncs: [sync()] });
    con.listSources.mockResolvedValue({ sources: [address()] });
    con.runSync.mockResolvedValue({ rowsRead: 137, rowsWritten: 137, error: null });
    con.listSyncRuns.mockResolvedValue({ runs: [{ id: "r1", status: "failed", rowsRead: 0, rowsWritten: 0, error: "502 from the server", startedAt: new Date().toISOString(), finishedAt: null }] });
    await open();
    expect(line("Hourly").getByText("Every hour")).toBeTruthy();
    // The host only: an address can carry a key.
    expect(line("Hourly").getByText(/^data\.example\.org, last read/)).toBeTruthy();
    expect(document.body.textContent).not.toContain("key=abc");
    fireEvent.click(line("Hourly").getByRole("button", { name: "Run now" }));
    expect(await screen.findByText("137 rows read, 137 written.")).toBeTruthy();
    expect(con.runSync).toHaveBeenCalledWith("y1");
    fireEvent.click(line("Hourly").getByRole("button", { name: "History" }));
    expect(await screen.findByText("502 from the server")).toBeTruthy();
  });

  it("shows the steps in the order a row takes them, runs them, and opens the editor on them", async () => {
    pipes.listPipelines.mockResolvedValue({ pipelines: [pipeline(), pipeline({ id: "p2", name: "Elsewhere", nodes: [], edges: [] })] });
    pipes.runPipeline.mockResolvedValue({ status: "failed", rowsIn: 0, rowsOut: 0, error: null, issues: [{ nodeId: "b", message: "The filter has no column." }] });
    await open();
    expect(screen.queryByRole("group", { name: "Elsewhere" })).toBeNull();
    expect(within(screen.getByRole("list", { name: "Steps of Rooms" })).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Emergency rooms", "Open only", "Room"]);
    fireEvent.click(line("Rooms").getByRole("button", { name: "Run now" }));
    expect(await screen.findByText("The filter has no column.")).toBeTruthy();
    fireEvent.click(line("Rooms").getByRole("button", { name: "Edit steps" }));
    expect(nav.url).toBe("/studio/pipelines?env=mtl&pipeline=p1");
    expect(tabs().getByRole("button", { current: "page" }).textContent).toBe("Steps");
  });

  it("marks in the list the source whose last run failed, and says why in its tab", async () => {
    con.listSyncs.mockResolvedValue({ syncs: [sync({ consecutiveFailures: 2, lastError: "No answer" })] });
    render(<Workspace />);
    fireEvent.click(await panel().findByRole("button", { name: /^Emergency rooms.*the last run failed/ }));
    expect(screen.getByText("No answer")).toBeTruthy();
  });

  it("does not take what could not be read for nothing", async () => {
    con.listSyncs.mockRejectedValue(new Error("down"));
    await open();
    expect(screen.getByText("This could not be read.")).toBeTruthy();
    expect(screen.queryByText(/From a file/)).toBeNull();
  });

  it("starts steps by hand, without the agent", async () => {
    asks.askText.mockResolvedValue("My steps");
    pipes.createPipeline.mockResolvedValue({ id: "p9" });
    pipes.savePipeline.mockResolvedValue({});
    await open();
    press("Add steps by hand");
    await waitFor(() => expect(nav.url).toBe("/studio/pipelines?env=mtl&pipeline=p9"));
    expect(pipes.savePipeline.mock.calls[0]![1].nodes).toMatchObject([{ kind: "dataset_input", config: { datasetId: "d1" } }]);
  });

  it("opens no editor for a role that has none", async () => {
    pipes.listPipelines.mockResolvedValue({ pipelines: [pipeline()] });
    render(<Workspace capabilities={["data"]} />);
    fireEvent.click(await panel().findByRole("button", { name: /^Emergency rooms/ }));
    expect(screen.queryByRole("button", { name: "Edit steps" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add steps by hand" })).toBeNull();
  });
});

describe("an address", () => {
  const add = async () => {
    con.listConnectors.mockResolvedValue({ connectors: [{ kind: "rest", label: "REST / HTTP API", direction: "pull", modes: [], description: "", implemented: true }, { kind: "webhook", label: "Webhook", direction: "push", modes: [], description: "", implemented: true }] });
    ds.createDataset.mockResolvedValue(dataset({ id: "new", name: "Weather" }));
    ds.deleteDataset.mockResolvedValue({});
    con.createSource.mockResolvedValue(address({ id: "a9" }));
    render(<Workspace />);
    await screen.findAllByText("Wastewater");
    press("Live sources");
    press("Add an address or API");
    fireEvent.click(await screen.findByRole("button", { name: /^REST/ }));
    fireEvent.change(screen.getByPlaceholderText("ADT feed"), { target: { value: "Weather" } });
    fireEvent.change(screen.getByPlaceholderText("https://example.org/api/records"), { target: { value: "https://w.example.org" } });
    fireEvent.change(screen.getByLabelText("Read it"), { target: { value: "86400" } });
  };

  it("is added with the source it fills, and read at once", async () => {
    await add();
    con.createSync.mockResolvedValue(sync({ id: "y9" }));
    con.runSync.mockResolvedValue({ rowsRead: 3, rowsWritten: 3, error: null });
    ds.listDatasets.mockResolvedValue({ datasets: [dataset({}), dataset({ id: "new", name: "Weather" })] });
    press("Create source");
    await waitFor(() => expect(con.runSync).toHaveBeenCalledWith("y9"));
    expect(con.createSync.mock.calls[0]![1]).toMatchObject({ sourceId: "a9", datasetId: "new", mode: "snapshot", intervalSeconds: 86400 });
    expect(tabs().getByRole("button", { current: "page" }).textContent).toBe("Weather");
  });

  it("leaves nothing half made when one part is refused", async () => {
    await add();
    con.createSync.mockRejectedValue(new Error("Not allowed"));
    press("Create source");
    expect(await screen.findByText("Not allowed")).toBeTruthy();
    expect(ds.deleteDataset).toHaveBeenCalledWith("new");
    expect(api.deleteIngestSource).toHaveBeenCalledWith("a9");
  });

  it("that fills nothing is listed, to be used or deleted", async () => {
    con.listSources.mockResolvedValue({ sources: [address({ syncCount: 0 }), address({ id: "a2", name: "In use" })] });
    render(<Workspace />);
    await screen.findAllByText("Wastewater");
    press("Live sources");
    const list = within(screen.getByRole("region", { name: "Addresses that fill nothing" }));
    expect(list.getByText("Ministry")).toBeTruthy();
    expect(list.queryByText("In use")).toBeNull();
    expect(list.getByRole("button", { name: "Delete source Ministry" })).toBeTruthy();
  });
});

describe("a file", () => {
  it("is read by the software, then by the model, which is sent no value of a person", async () => {
    await opened();
    expect(ai.propose).toHaveBeenCalledTimes(1);
    const [env, body] = ai.propose.mock.calls[0]!;
    expect([env, body.model, body.request]).toEqual(["mtl", "anthropic/h", null]);
    expect(JSON.stringify(body)).not.toMatch(/Exemple|1940/);
    expect(within(screen.getByRole("region", { name: "Kept out" })).getByText("nom")).toBeTruthy();
  });

  it("hides from the person's eyes what the AI does not see", async () => {
    await opened();
    expect(screen.getAllByText("Exemple 0").length).toBeGreaterThan(0);
    press("The AI sees");
    expect(screen.queryByText("Exemple 0")).toBeNull();
    expect(screen.getAllByText("0000-00-00").length).toBeGreaterThan(0);
  });

  it("applies what was asked in words only once confirmed, and undoes it", async () => {
    await opened();
    ai.propose.mockResolvedValue({ changes: [{ column: "dx", action: "leave_out", label: null, role: null, group: null, means: [] }], cannot: null, model: "h" });
    fireEvent.change(screen.getByLabelText("Ask for a change"), { target: { value: "enlève le diagnostic" } });
    press("Ask");
    expect(await screen.findByText("1 column changes, once you confirm")).toBeTruthy();
    const out = () => within(screen.getByRole("region", { name: "Kept out" })).queryByText("dx");
    expect(out()).toBeNull();
    press("Confirm");
    expect(out()).toBeTruthy();
    press("Undo");
    expect(out()).toBeNull();
    press("Redo");
    press("History");
    press(/As it was read/);
    expect(out()).toBeNull();
  });

  it("is corrected by hand, and enters as totals under a free name", async () => {
    ds.listDatasets.mockResolvedValue({ datasets: [dataset({ name: "visites" }), dataset({ id: "d2", name: "Wastewater" })] });
    ds.createDataset.mockResolvedValue(dataset({ id: "new", name: "visites 2" }));
    ds.loadRows.mockResolvedValue({});
    await opened();
    press("Confirm all");
    press("Correct");
    fireEvent.change(screen.getByLabelText("“IRA” means"), { target: { value: "Respiratory infection" } });
    press("Save");
    press("Connect");
    await waitFor(() => expect(ds.loadRows).toHaveBeenCalled());
    expect(ds.createDataset.mock.calls[0]![1].name).toBe("visites 2");
    const rows = ds.loadRows.mock.calls[0]![1];
    expect(rows).toContainEqual({ hospital: "Hospital A", period: "2026-12-10", measure: "Dx", group: "Respiratory infection", value: 15 });
    expect(JSON.stringify(rows)).not.toContain("Exemple");
  });

  it("leaves no empty dataset behind when the rows are refused", async () => {
    ds.createDataset.mockResolvedValue(dataset({ id: "new" }));
    ds.loadRows.mockRejectedValue(new Error("Too large"));
    ds.deleteDataset.mockResolvedValue({});
    await opened();
    press("Confirm all");
    press("Keep as it is");
    press("Connect");
    expect(await screen.findByText("Too large")).toBeTruthy();
    expect(ds.deleteDataset).toHaveBeenCalledWith("new");
  });

  it("is kept when one goes back, and comes back from Removed", async () => {
    await opened();
    press("Back");
    fireEvent.click(within(screen.getByRole("region", { name: "Mappings" })).getByRole("button", { name: "visites.csv, waiting for you" }));
    press("Discard this import");
    expect(screen.queryByRole("button", { name: "Close visites.csv" })).toBeNull();
    expect(screen.getByText("Removed")).toBeTruthy();
    press("Put back");
    expect(screen.getByRole("button", { name: "Close visites.csv" })).toBeTruthy();
  });

  it("still stands when the model fails", async () => {
    ai.propose.mockRejectedValue(new Error("Anthropic could not be reached."));
    render(<Workspace />);
    await screen.findAllByText("Wastewater");
    drop();
    expect(await screen.findByText(/could not be reached.*own reading stands/)).toBeTruthy();
    press("OK");
    expect(screen.getByText(/columns passed every check/)).toBeTruthy();
  });
});

describe("the model", () => {
  it("is chosen in place, is the one asked, and is kept; one without a key says what is missing", async () => {
    await opened();
    press("Model");
    expect(screen.getByText(/OPENAI_API_KEY/)).toBeTruthy();
    press("m");
    fireEvent.change(screen.getByLabelText("Ask for a change"), { target: { value: "by month" } });
    press("Ask");
    await waitFor(() => expect(ai.propose).toHaveBeenCalledTimes(2));
    expect(ai.propose.mock.calls[1]![1]).toMatchObject({ model: "own/m", request: "by month" });
    expect(window.localStorage.getItem("obscyro.data.model")).toBe("own/m");
  });

  it("can be none: nothing is sent, and the page works by hand", async () => {
    window.localStorage.setItem("obscyro.data.model", "none");
    await opened();
    expect(ai.propose).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Confirm all" })).toBeTruthy();
  });
});

describe("the pages, in tabs", () => {
  const menu = () => within(screen.getByRole("navigation", { name: "Studio" }));
  const at = () => tabs().getByRole("button", { current: "page" }).textContent;
  const follow = (name: string) => act(() => go(menu().getByRole("link", { name }).getAttribute("href")!));

  it("lists every page of the Studio, one section unfolded at a time", async () => {
    render(<Workspace />);
    await screen.findAllByText("Wastewater");
    const links = () => within(screen.getByRole("region", { name: "Pages" })).getAllByRole("link").map((a) => a.textContent);
    expect(links()).toEqual(["Ontology", "Twin", "Models", "Kept series", "Govern"]);
    press("Pages of Twin");
    expect(links()).toEqual(["Ontology", "Twin", "Network", "Analysis", "Response", "Units", "Models", "Kept series", "Govern"]);
    // The workspace is this very panel: it is not listed in itself.
    expect(menu().queryByRole("link", { name: "Workspace" })).toBeNull();
  });

  it("opens a page in a tab, once, and closing it goes back to the one beside", async () => {
    render(<Workspace />);
    fireEvent.click(await screen.findByRole("button", { name: "Emergency rooms" }));
    follow("Twin");
    expect(screen.getByTestId("/studio/command")).toBeTruthy();
    expect(at()).toBe("Network");
    act(() => go("/studio/analysis?env=mtl"));
    act(() => go("/studio/command?env=mtl"));
    expect(tabs().getAllByRole("button", { name: /^Close/ }).map((b) => b.getAttribute("aria-label"))).toEqual(["Close Emergency rooms", "Close Network", "Close Analysis"]);
    press("Close Network");
    expect(at()).toBe("Analysis");
    press("Close Analysis");
    expect(at()).toBe("Emergency rooms");
    expect(nav.url).toBe("/studio/data?env=mtl");
    expect(screen.queryByText("The page itself")).toBeNull();
  });

  it("keeps what was typed in a page while another one is read, and lets go of it when its tab closes", async () => {
    nav.url = "/studio/manager?view=objectTypes&env=mtl";
    render(<Workspace />);
    await act(async () => undefined);
    const id = "/studio/manager?view=objectTypes";
    const field = () => screen.getByLabelText(`Name in ${id}`) as HTMLInputElement;
    fireEvent.input(field(), { target: { value: "Ward" } });
    act(() => go("/studio/live?env=mtl&unit=u1"));
    // Hidden, it keeps its own address and knows that nobody looks at it.
    expect(field().value).toBe("Ward");
    expect(screen.getByTestId(id).dataset.said).toBe("hidden view=objectTypes&env=mtl 0");
    expect(screen.getByTestId(id).parentElement!.className).toBe("hidden");
    const mounted = alive.mounts;
    fireEvent.click(tabs().getByRole("button", { name: "Object types" }));
    expect(field().value).toBe("Ward");
    expect(screen.getByTestId(id).dataset.said).toMatch(/^shown/);
    expect(alive.mounts).toBe(mounted);
    press("Close Object types");
    expect(screen.queryByTestId(id)).toBeNull();
  });

  it("opens again what a link names, but not when a tab is only looked at again", async () => {
    nav.url = "/studio/live?env=mtl&unit=u1";
    render(<Workspace />);
    await act(async () => undefined);
    const arrivals = () => screen.getByTestId("/studio/live").dataset.said!.split(" ")[2];
    const first = arrivals();
    act(() => go("/studio/command?env=mtl"));
    fireEvent.click(tabs().getByRole("button", { name: "Units" }));
    expect(arrivals()).toBe(first);
    act(() => go("/studio/command?env=mtl"));
    act(() => go("/studio/live?env=mtl&unit=u1"));
    expect(Number(arrivals())).toBe(Number(first) + 1);
  });

  it("does not close, to make room, a page in which something was typed", async () => {
    nav.url = "/studio/manager?view=objectTypes";
    render(<Workspace />);
    await act(async () => undefined);
    fireEvent.input(screen.getByLabelText("Name in /studio/manager?view=objectTypes"), { target: { value: "x" } });
    for (const p of ["/studio/manager?view=instances", "/studio/manager?view=actionTypes", "/studio/manager?view=functions", "/studio/live", "/studio/analysis", "/studio/response", "/studio/lab", "/studio/manager?view=rules"]) act(() => go(p));
    const open = tabs().getAllByRole("button", { name: /^Close/ }).map((b) => b.getAttribute("aria-label"));
    expect(open).toHaveLength(8);
    expect(open).toContain("Close Object types");
    expect(open).not.toContain("Close Instances");
  });

  it("brings the whole tab into the row, its cross included", async () => {
    const brought: Element[] = [];
    const before = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function () { brought.push(this); };
    try {
      render(<Workspace />);
      await act(async () => undefined);
      act(() => go("/studio/live?env=mtl"));
      const last = brought[brought.length - 1] as HTMLElement;
      expect(within(last).getByRole("button", { name: "Close Units" })).toBeTruthy();
    } finally {
      Element.prototype.scrollIntoView = before;
    }
  });

  it("keeps the row of tabs short: past eight pages the oldest closes, never a source", async () => {
    render(<Workspace />);
    fireEvent.click(await screen.findByRole("button", { name: "Emergency rooms" }));
    for (const p of ["/studio/manager?view=objectTypes", "/studio/manager?view=instances", "/studio/manager?view=actionTypes", "/studio/manager?view=functions", "/studio/live", "/studio/analysis", "/studio/response", "/studio/lab", "/studio/manager?view=rules"]) act(() => go(p));
    const open = tabs().getAllByRole("button", { name: /^Close/ }).map((b) => b.getAttribute("aria-label"));
    expect(open).toHaveLength(9);
    expect(open[0]).toBe("Close Emergency rooms");
    expect(open).not.toContain("Close Object types");
    expect(at()).toBe("Rules");
  });

  it("finds a page where it was left, and after a reload too", async () => {
    nav.url = "/studio/live?env=mtl&unit=u7";
    const { unmount } = render(<Workspace />);
    expect(at()).toBe("Units");
    fireEvent.click(menu().getByRole("button", { name: "New mapping" }));
    expect(await screen.findByText("What do you want to connect?")).toBeTruthy();
    unmount();
    render(<Workspace />);
    fireEvent.click(tabs().getByRole("button", { name: "Units" }));
    expect(nav.url).toBe("/studio/live?env=mtl&unit=u7");
  });

  it("keeps a file being read while another page is looked at", async () => {
    await opened();
    act(() => go("/studio/command?env=mtl"));
    fireEvent.click(tabs().getByRole("button", { name: "visites.csv" }));
    expect(screen.getByText(/columns passed every check/)).toBeTruthy();
  });

  it("leaves the map its width, and folds the panel beside any page on one click", async () => {
    nav.url = "/studio/command?env=mtl";
    render(<Workspace />);
    await act(async () => undefined);
    const panelClass = () => screen.getByRole("navigation", { name: "Studio", hidden: true }).className;
    expect(panelClass()).not.toContain("lg:flex");
    press("Menu");
    expect(panelClass()).toContain("lg:flex");
    act(() => go("/studio/manager?view=rules"));
    expect(at()).toBe("Rules");
    press("Menu");
    expect(panelClass()).not.toContain("lg:flex");
  });

  it("lists only what a role opens, and reads no source for one that has none", async () => {
    render(<Workspace capabilities={["ontology"]} email="a@b.ca" role="viewer" />);
    await act(async () => undefined);
    expect(within(screen.getByRole("region", { name: "Pages" })).getAllByRole("link").map((a) => a.textContent)).toEqual(["Ontology", "Govern"]);
    expect(screen.queryByRole("region", { name: "Sources" })).toBeNull();
    expect(ds.listDatasets).not.toHaveBeenCalled();
    expect(screen.getByText("a@b.ca")).toBeTruthy();
    press("Sign out");
    expect(studio.signOut).toHaveBeenCalled();
  });

  it("starts no page before the project is known, and still has its menu without one", () => {
    studio.selectedEnv = null;
    nav.url = "/studio/command";
    const { rerender } = render(<Workspace finding />);
    expect(screen.queryByText("The page itself")).toBeNull();
    rerender(<Workspace />);
    expect(screen.getByText("The page itself")).toBeTruthy();
    expect(menu().getByRole("link", { name: "Govern" })).toBeTruthy();
  });
});
