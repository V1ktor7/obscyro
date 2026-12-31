// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ds = vi.hoisted(() => ({ listDatasets: vi.fn(), createDataset: vi.fn(), loadRows: vi.fn(), getDataset: vi.fn(), deleteDataset: vi.fn(), moveDataset: vi.fn() }));
vi.mock("../datasets-api", async (orig) => ({ ...(await orig<typeof import("../datasets-api")>()), ...ds }));
const con = vi.hoisted(() => ({ listDatasources: vi.fn() }));
vi.mock("../connectivity-api", () => con);
const pipes = vi.hoisted(() => ({ listPipelines: vi.fn() }));
vi.mock("../pipelines-api", () => pipes);
const ai = vi.hoisted(() => ({ fetchModels: vi.fn(), propose: vi.fn() }));
vi.mock("./data-assistant-api", async (orig) => ({ ...(await orig<typeof import("./data-assistant-api")>()), ...ai }));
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
    expect(links()).toEqual(["Ontology", "Twin", "Models", "Data tools", "Govern"]);
    press("Pages of Twin");
    expect(links()).toEqual(["Ontology", "Twin", "Network", "Analysis", "Response", "Units", "Models", "Data tools", "Govern"]);
    press("Pages of Data tools");
    expect(links()).toEqual(["Ontology", "Twin", "Models", "Data tools", "Kept series", "Connections", "Syncs", "Lineage", "Pipelines", "Data health", "Govern"]);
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
    nav.url = "/studio/manager?view=discover";
    render(<Workspace />);
    await act(async () => undefined);
    fireEvent.input(screen.getByLabelText("Name in /studio/manager?view=discover"), { target: { value: "x" } });
    for (const v of ["objectTypes", "linkTypes", "properties", "schema", "instances", "actionTypes", "functions", "rules"]) act(() => go(`/studio/manager?view=${v}`));
    const open = tabs().getAllByRole("button", { name: /^Close/ }).map((b) => b.getAttribute("aria-label"));
    expect(open).toHaveLength(8);
    expect(open).toContain("Close Discover");
    expect(open).not.toContain("Close Object types");
  });

  it("keeps the row of tabs short: past eight pages the oldest closes, never a source", async () => {
    render(<Workspace />);
    fireEvent.click(await screen.findByRole("button", { name: "Emergency rooms" }));
    for (const v of ["discover", "objectTypes", "linkTypes", "properties", "schema", "instances", "actionTypes", "functions", "rules"]) act(() => go(`/studio/manager?view=${v}`));
    const open = tabs().getAllByRole("button", { name: /^Close/ }).map((b) => b.getAttribute("aria-label"));
    expect(open).toHaveLength(9);
    expect(open[0]).toBe("Close Emergency rooms");
    expect(open).not.toContain("Close Discover");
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
