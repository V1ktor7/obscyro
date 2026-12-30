// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ds = vi.hoisted(() => ({ listDatasets: vi.fn(), createDataset: vi.fn(), loadRows: vi.fn(), getDataset: vi.fn(), deleteDataset: vi.fn() }));
vi.mock("../datasets-api", () => ds);
const con = vi.hoisted(() => ({ listDatasources: vi.fn() }));
vi.mock("../connectivity-api", () => con);
const pipes = vi.hoisted(() => ({ listPipelines: vi.fn() }));
vi.mock("../pipelines-api", () => pipes);
const ai = vi.hoisted(() => ({ fetchModels: vi.fn(), propose: vi.fn() }));
vi.mock("./data-assistant-api", async (orig) => ({ ...(await orig<typeof import("./data-assistant-api")>()), ...ai }));
const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("../StudioShell", () => ({ useStudio: () => ({ hasKey: true, selectedEnv: "mtl" }) }));

import DataView from "./DataView";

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
  window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as never;
  ds.listDatasets.mockResolvedValue({ datasets: [dataset({}), dataset({ id: "d2", name: "Wastewater", columnSchema: [] })] });
  con.listDatasources.mockResolvedValue({ datasources: [{ datasetId: "d1", objectTypeName: "Emergency room" }] });
  pipes.listPipelines.mockResolvedValue({ pipelines: [] });
  ds.getDataset.mockResolvedValue({ preview: [{ Nb_civieres: 13 }, { Nb_civieres: 9 }], references: { upstream: [], downstream: [] } });
  ai.fetchModels.mockResolvedValue(MODELS);
  ai.propose.mockResolvedValue({ changes: [], cannot: null, model: "h" });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const opened = async () => {
  render(<DataView />);
  await screen.findByText("Wastewater");
  drop();
  await screen.findByText(/columns passed every check/, undefined, { timeout: 3000 });
};

describe("home", () => {
  it("shows a card per source, what it feeds, and opens it on a real row", async () => {
    render(<DataView />);
    expect(await screen.findByText("Feeds Emergency room")).toBeTruthy();
    expect(screen.getByText("Not linked to the ontology")).toBeTruthy();
    press(/^Emergency rooms/);
    expect(await screen.findByText("13")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete dataset Emergency rooms" })).toBeTruthy();
  });

  it("finds a source by its name or by a column", async () => {
    render(<DataView />);
    await screen.findByText("Wastewater");
    fireEvent.change(screen.getByLabelText("Search your data"), { target: { value: "civières" } });
    expect(screen.getByText("From Emergency rooms")).toBeTruthy();
    expect(screen.queryByText("Wastewater")).toBeNull();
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
    expect(screen.getByText("To review")).toBeTruthy();
    press(/visites\.csv/);
    press("Discard this import");
    expect(screen.getByText("Removed")).toBeTruthy();
    press("Put back");
    expect(screen.getByText("To review")).toBeTruthy();
  });

  it("still stands when the model fails", async () => {
    ai.propose.mockRejectedValue(new Error("Anthropic could not be reached."));
    render(<DataView />);
    await screen.findByText("Wastewater");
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
