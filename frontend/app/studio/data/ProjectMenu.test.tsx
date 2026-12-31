// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth", () => ({ apiFetch }));
const askText = vi.hoisted(() => vi.fn());
vi.mock("../ask-text", () => ({ askText }));
const studio = vi.hoisted(() => ({ environments: [{ slug: "chum", name: "CHUM" }, { slug: "net", name: "Network" }], selectedEnv: "chum", setSelectedEnv: vi.fn(), refreshEnvironments: vi.fn() }));
vi.mock("../StudioShell", () => ({ useStudio: () => studio }));

import { ProjectMenu } from "./ProjectMenu";

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const calls = (method: string) => apiFetch.mock.calls.filter((c) => (c[1]?.method ?? "GET") === method);

beforeEach(() => {
  studio.selectedEnv = "chum";
  apiFetch.mockImplementation(async (path: string, o?: { method: string }) => (path === "/v1/home" ? { projects: [{ id: "1", slug: "chum", name: "CHUM" }] } : path.endsWith("/contents") ? { objectTypes: 3, instances: 4102, links: 0, datasets: 1, scenarios: 0, events: 0 } : o?.method === "POST" ? { slug: "trial" } : {}));
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("the projects", () => {
  it("are changed from the head of the page", () => {
    render(<ProjectMenu />);
    press("Project: CHUM");
    press("Network");
    expect(studio.setSelectedEnv).toHaveBeenCalledWith("net");
  });

  it("are made by name, and entered", async () => {
    askText.mockResolvedValue(" Trial ");
    render(<ProjectMenu />);
    press("Project: CHUM");
    press("New project");
    await waitFor(() => expect(studio.setSelectedEnv).toHaveBeenCalledWith("trial"));
    expect(calls("POST")).toEqual([["/v1/ontology/environments", { method: "POST", body: { name: "Trial", type: "sandbox" } }]]);
  });

  it("are deleted only once their name is typed, and one that is only shared never", async () => {
    render(<ProjectMenu />);
    press("Project: CHUM");
    fireEvent.click(await screen.findByRole("button", { name: "Delete this project" }));
    const last = (await screen.findByRole("button", { name: "Delete permanently" })) as HTMLButtonElement;
    expect(last.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Type the project name to confirm"), { target: { value: "CHUM" } });
    fireEvent.click(last);
    await waitFor(() => expect(calls("DELETE").map((c) => c[0])).toEqual(["/v1/ontology/environments/chum"]));
    expect(studio.setSelectedEnv).toHaveBeenCalledWith(null);
    cleanup();
    studio.selectedEnv = "net";
    render(<ProjectMenu />);
    press("Project: Network");
    await waitFor(() => expect(calls("GET").filter((c) => c[0] === "/v1/home")).toHaveLength(2));
    expect(screen.queryByRole("button", { name: "Delete this project" })).toBeNull();
  });
});
