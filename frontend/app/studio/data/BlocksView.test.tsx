// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth", () => ({ apiFetch }));
const listDatasets = vi.hoisted(() => vi.fn());
vi.mock("../datasets-api", () => ({ listDatasets }));
const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
const studio = vi.hoisted(() => ({ hasKey: true, selectedEnv: "chum", setSelectedEnv: vi.fn(), refreshEnvironments: vi.fn() }));
vi.mock("../StudioShell", () => ({ useStudio: () => studio }));

import BlocksView from "./BlocksView";

const block = (slug: string, name: string, datasetCount: number, instanceCount = 0) => ({ id: slug, slug, name, datasetCount, instanceCount });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
let projects = [block("chum", "CHUM", 1, 4102), block("open", "Open data", 30)];
const calls = (method: string) => apiFetch.mock.calls.filter((c) => (c[1]?.method ?? "GET") === method);

beforeEach(() => {
  projects = [block("chum", "CHUM", 1, 4102), block("open", "Open data", 30)];
  apiFetch.mockImplementation(async (path: string) => (path === "/v1/home" ? { projects, sharedProjects: [block("net", "Network", 3)] } : path.endsWith("/contents") ? { objectTypes: 3, instances: 4102, links: 0, datasets: 1, scenarios: 0, events: 0 } : {}));
  listDatasets.mockImplementation(async (slug: string) => { if (slug === "net") throw new Error("refused"); return { datasets: slug === "open" ? [{ id: "d9", name: "Météo, Montréal" }] : [] }; });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("the blocks", () => {
  it("show what each holds, and open on their sources", async () => {
    render(<BlocksView />);
    expect(await screen.findByText("4,102 objects")).toBeTruthy();
    expect(screen.getByText("Shared with you")).toBeTruthy();
    expect(listDatasets).not.toHaveBeenCalled();
    press(/^Open data/);
    expect(studio.setSelectedEnv).toHaveBeenCalledWith("open");
    expect(push).toHaveBeenCalledWith("/studio/data?view=datasets&env=open");
  });

  it("are made from the last one, the plus, once named", async () => {
    render(<BlocksView />);
    fireEvent.click(await screen.findByRole("button", { name: "New block" }));
    expect((screen.getByRole("button", { name: "Create" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Name of the block"), { target: { value: " CIUSSS Centre-Sud " } });
    projects = [...projects, block("ciusss", "CIUSSS Centre-Sud", 0)];
    press("Create");
    expect(await screen.findByText("CIUSSS Centre-Sud")).toBeTruthy();
    expect(calls("POST")).toEqual([["/v1/ontology/environments", { method: "POST", body: { name: "CIUSSS Centre-Sud", type: "sandbox" } }]]);
    expect(studio.refreshEnvironments).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "New block" })).toBeTruthy();
  });

  it("are deleted only once their name is typed, and a shared one never", async () => {
    render(<BlocksView />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete CHUM" }));
    expect(screen.queryByRole("button", { name: "Delete Network" })).toBeNull();
    const last = (await screen.findByRole("button", { name: "Delete permanently" })) as HTMLButtonElement;
    expect(last.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Type the block name to confirm"), { target: { value: "CHUM" } });
    fireEvent.click(last);
    await waitFor(() => expect(calls("DELETE").map((c) => c[0])).toEqual(["/v1/ontology/environments/chum"]));
    expect(studio.setSelectedEnv).toHaveBeenCalledWith(null);
  });

  it("are searched together, a source found opens in its block, and one that refuses hides nothing", async () => {
    render(<BlocksView />);
    await screen.findByText("4,102 objects");
    fireEvent.change(screen.getByLabelText("Search all your data"), { target: { value: "meteo" } });
    fireEvent.click(await screen.findByRole("button", { name: /Météo, Montréal/ }));
    expect(push).toHaveBeenCalledWith("/studio/data?view=datasets&env=open&source=d9");
  });
});
