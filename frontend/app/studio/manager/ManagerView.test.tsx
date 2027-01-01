// @vitest-environment jsdom

/** The Object types page, from the address to what a click changes. */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ listEnvTypes: vi.fn(), getOntologySummary: vi.fn(), listEnvObjects: vi.fn(), createEnvType: vi.fn(), createEnvLinkType: vi.fn(), deleteEnvLinkType: vi.fn(), deleteEnvType: vi.fn(), importEnvironment: vi.fn() }));
vi.mock("@/lib/platform-api", async (orig) => ({ ...(await orig<typeof import("@/lib/platform-api")>()), ...api }));
vi.mock("../quality-api", () => ({ listQualityFlags: vi.fn().mockResolvedValue({ flags: [] }) }));
vi.mock("./TypeCarries", () => ({ TypeCarries: ({ type, children }: { type: { name: string }; children: React.ReactNode }) => <div>What {type.name} carries{children}</div> }));
vi.mock("./PriceList", () => ({ TypePrices: () => null, PriceListPage: () => null }));
vi.mock("./ActionTypes", () => ({ ActionTypesPage: () => <p>The actions</p> }));
const nav = vi.hoisted(() => ({ url: "/studio/manager?view=objectTypes", push: vi.fn(), again: new Set<() => void>() }));
const go = (url: string) => { nav.url = url; nav.again.forEach((f) => f()); };
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore, useMemo } = await import("react");
  const router = { push: nav.push };
  return { useRouter: () => router, useSearchParams: () => { const url = useSyncExternalStore((f) => { nav.again.add(f); return () => void nav.again.delete(f); }, () => nav.url); return useMemo(() => new URLSearchParams(url.split("?")[1]), [url]); } };
});
const studio = vi.hoisted(() => ({ hasKey: true, selectedEnv: "mtl", environments: [{ slug: "mtl", name: "Montreal", organizationName: "A" }, { slug: "lab", name: "Lab", organizationName: "A" }], ontologyVersion: 0, bumpOntology: vi.fn() }));
vi.mock("../StudioShell", () => ({ useStudio: () => studio }));

import ManagerView from "./ManagerView";

const type = (id: string, name: string, keys: string[], over = {}) => ({ id, name, description: null, nature: null, simRole: null, propertySchema: keys.map((key) => ({ key, type: "string" })), createdAt: "", ...over });
const types = [type("t1", "Room", ["beds", "floor"]), type("t2", "Hospital", ["code"]), type("t3", "Season", [])];
const linkTypes = [{ id: "l1", name: "is_in", fromType: "Room", toType: "Hospital", cardinality: "many_to_one", aggregates: "metrics", aggregateToward: "target", transitive: false }];
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const lines = async () => within(await screen.findByRole("list", { name: "Types" })).getAllByRole("listitem").map((l) => l.textContent);

beforeEach(() => {
  window.localStorage.clear();
  nav.url = "/studio/manager?view=objectTypes";
  nav.push.mockImplementation(go);
  api.listEnvTypes.mockResolvedValue({ types, linkTypes });
  api.getOntologySummary.mockResolvedValue({ totals: {}, types: types.map((t, i) => ({ id: t.id, name: t.name, instanceCount: [1795, 1, 0][i] })) });
  api.listEnvObjects.mockResolvedValue({ objects: [] });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("the list of the types", () => {
  it("says of each what it carries, what it is linked to and how many there are; the starred first", async () => {
    render(<ManagerView />);
    expect(await lines()).toEqual(["Hospital1 property, linked to Room1 object", "Room2 properties, linked to Hospital1,795 objects", "Season0 properties, not linked0 objects"]);
    press("Star Season");
    expect((await lines())[0]).toMatch(/^Season/);
  });

  it("finds a type by a property or a link, and says which", async () => {
    render(<ManagerView />);
    await lines();
    const search = (value: string) => fireEvent.change(screen.getByLabelText("Search the types"), { target: { value } });
    search("bed");
    expect(await lines()).toEqual(["Roombeds1,795 objects"]);
    search("is_in");
    expect(await lines()).toHaveLength(2);
    search("nurse");
    expect(screen.getByText("Nothing matches “nurse”.")).toBeTruthy();
  });

  it("goes to the objects of a type from their number", async () => {
    render(<ManagerView />);
    await lines();
    press("1,795 objects");
    expect(nav.url).toBe("/studio/manager?view=instances&env=mtl&type=Room");
    // Another type is chosen there.
    fireEvent.change(await screen.findByLabelText("Type"), { target: { value: "Hospital" } });
    await waitFor(() => expect(api.listEnvObjects).toHaveBeenLastCalledWith("mtl", expect.objectContaining({ type: "Hospital" })));
  });
});

describe("one type", () => {
  const open = async () => { render(<ManagerView />); await lines(); press("Room"); };

  it("opens at its own address, shows its links, and goes from one type to the other", async () => {
    await open();
    expect(nav.url).toBe("/studio/manager?view=objectTypes&env=mtl&type=Room");
    expect(screen.getByRole("heading", { name: "Room" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "What is_in does" }).textContent).toBe("many to one, figures go to Hospital");
    fireEvent.click(within(screen.getByRole("region", { name: "Links" })).getByRole("button", { name: "Hospital" }));
    expect(screen.getByRole("heading", { name: "Hospital" })).toBeTruthy();
    press("All types");
    expect(await lines()).toHaveLength(3);
  });

  it("is edited on demand, and deleted only after a second click that says what goes with it", async () => {
    await open();
    expect(screen.queryByText("Edit Room")).toBeNull();
    press("Edit");
    expect(screen.getByText("Edit Room")).toBeTruthy();
    press("Delete object type Room");
    expect(api.deleteEnvType).not.toHaveBeenCalled();
    expect(screen.getByText(/Its 1,795 objects and their links go with it, in every project/)).toBeTruthy();
    api.deleteEnvType.mockResolvedValue({ ok: true });
    press("Delete it");
    await waitFor(() => expect(nav.url).toBe("/studio/manager?view=objectTypes&env=mtl"));
    expect(api.deleteEnvType).toHaveBeenCalledWith("mtl", "Room");
  });

  it("is linked from its page, and a link goes only once sure", async () => {
    await open();
    press("Add a link");
    fireEvent.change(screen.getByPlaceholderText("e.g. collected_from"), { target: { value: "peaks_in" } });
    fireEvent.change(screen.getByLabelText("To type"), { target: { value: "Season" } });
    press("Create relationship");
    await waitFor(() => expect(api.createEnvLinkType).toHaveBeenCalledWith("mtl", { name: "peaks_in", fromType: "Room", toType: "Season", cardinality: "many_to_many" }));
    press("Delete link type is_in");
    expect(api.deleteEnvLinkType).not.toHaveBeenCalled();
    api.deleteEnvLinkType.mockRejectedValue(new Error("Your role cannot do this."));
    press("Delete it");
    expect(await screen.findByText("Your role cannot do this.")).toBeTruthy();
  });
});

describe("what the other pages did", () => {
  it("is found at their old addresses", async () => {
    nav.url = "/studio/manager?view=schema";
    render(<ManagerView />);
    expect(await screen.findByText("is_in")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Graph" }).getAttribute("aria-pressed")).toBe("true");
    for (const v of ["discover", "linkTypes", "properties", "config"]) {
      act(() => go(`/studio/manager?view=${v}`));
      expect(await lines()).toHaveLength(3);
    }
    act(() => go("/studio/manager?view=actionTypes"));
    expect(screen.getByText("The actions")).toBeTruthy();
  });

  it("edits a type picked on the graph, and nothing before", async () => {
    nav.url = "/studio/manager?view=objectTypes&as=graph";
    render(<ManagerView />);
    fireEvent.click(await screen.findByText("Season"));
    expect(screen.getByText("Edit Season")).toBeTruthy();
    press("List");
    expect(screen.queryByText("Edit Season")).toBeNull();
  });

  it("copies another project in", async () => {
    api.importEnvironment.mockResolvedValue({ types: 2, instances: 1200, linkTypes: 1, links: 5 });
    render(<ManagerView />);
    await lines();
    press("New");
    press("From another project…");
    const from = screen.getByLabelText<HTMLSelectElement>("Project to copy from");
    expect(Array.from(from.options).map((o) => o.value)).toEqual(["", "lab"]);
    fireEvent.change(from, { target: { value: "lab" } });
    press("Import");
    expect(await screen.findByText("Imported 2 types, 1,200 objects, 1 link types, 5 links.")).toBeTruthy();
    expect(api.importEnvironment).toHaveBeenCalledWith("mtl", "lab");
  });
});
