// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ fetchSeries: vi.fn(), readSeriesGrid: vi.fn() }));
const rules = vi.hoisted(() => ({ listTwinAlertRules: vi.fn() }));
const saved = vi.hoisted(() => ({ listViews: vi.fn(), keepView: vi.fn(), deleteView: vi.fn() }));
const address = vi.hoisted(() => ({ search: "" }));
vi.mock("../series-api", async (orig) => ({ ...(await orig<typeof import("../series-api")>()), ...api }));
vi.mock("@/lib/platform-api", async (orig) => ({ ...(await orig<typeof import("@/lib/platform-api")>()), ...rules }));
vi.mock("./views-api", () => saved);
vi.mock("../StudioShell", () => ({ useStudio: () => ({ hasKey: true, selectedEnv: "p" }) }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(address.search) }));

import AnalysisView from "./AnalysisView";
import { START } from "./analysis";

const grid = (from: string, to: string) => Array.from({ length: Math.round((Date.parse(to) - Date.parse(from)) / 3_600_000) }, (_, i) => new Date(Date.parse(from) + i * 3_600_000).toISOString());
const SITES: [string, string, number][] = [["a", "HÔPITAL ALPHA", 80], ["b", "Beta", 130], ["c", "Gamma", 110], ["d", "Delta", 60]];

beforeEach(() => {
  address.search = "";
  api.fetchSeries.mockResolvedValue({ series: [{ key: "dataset:x", label: "Other", origin: "dataset", from: "File", entities: 900, points: 5, unit: null }, { key: "twin:occ", label: "Use", origin: "twin", from: "", entities: 4, points: 9, unit: "percent" }], offer: { datasets: [] }, catchups: [] });
  api.readSeriesGrid.mockImplementation(async (_: string, b: { key: string; from: string; to: string; step: "hour"; entities?: string[] }) => {
    const g = grid(b.from, b.to);
    return { key: b.key, label: "Use", origin: "twin", unit: "percent", step: b.step, agg: "mean", from: b.from, to: b.to, asOf: null, grid: g, howToRead: "", series: SITES.filter(([id]) => !b.entities || b.entities.includes(id)).map(([entity, label, v]) => ({ entity, label, values: g.map(() => v), firstAt: null, points: 1, emptySteps: 0, replayed: 0 })) };
  });
  rules.listTwinAlertRules.mockResolvedValue({ rules: [{ metric: "occ", op: ">", threshold: 100 }] });
  saved.listViews.mockResolvedValue({ views: [] });
  saved.deleteView.mockResolvedValue({ deleted: true });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const chips = () => screen.getAllByRole("button", { name: /^Take .* off$/ }).map((b) => b.getAttribute("aria-label"));

describe("Analysis", () => {
  it("opens on the measure of the twin with its three worst sites, and every view answers the same question", async () => {
    render(<AnalysisView />);
    // The first drawing of the page takes over a second when the whole suite runs.
    await waitFor(() => expect(chips()).toEqual(["Take Beta off", "Take Gamma off", "Take Hôpital Alpha off"]), { timeout: 10_000 });
    expect((screen.getByRole("combobox", { name: "Series" }) as HTMLSelectElement).value).toBe("twin:occ");
    const ranked = within(screen.getByRole("region", { name: "Every site" }));
    expect(ranked.getAllByRole("listitem").map((l) => l.textContent)).toEqual(["1Beta130%", "2Gamma110%", "3Hôpital Alpha80%", "4Delta60%"]);
    // A week of hours, all past the threshold.
    const row = within(screen.getByRole("region", { name: "In figures" })).getByRole("row", { name: /^Beta/ });
    expect(row.textContent).toBe("Beta130%as before130%130%7 d168 of 168 hours");
    fireEvent.click(ranked.getByRole("button", { name: /Delta/ }));
    expect(chips()).toHaveLength(4);
    fireEvent.click(ranked.getByRole("button", { name: /Beta/ }));
    expect(chips()).toEqual(["Take Gamma off", "Take Hôpital Alpha off", "Take Delta off"]);
    expect(window.location.search).toContain("series=twin%3Aocc");
  }, 20_000);
  it("finds a site whatever its accents, and reads another period", async () => {
    render(<AnalysisView />);
    await waitFor(() => expect(chips()).toHaveLength(3));
    fireEvent.change(screen.getByRole("searchbox", { name: "Find a site" }), { target: { value: "hopital" } });
    expect(within(screen.getByRole("region", { name: "Every site" })).getAllByRole("listitem")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "24 h" }));
    await waitFor(() => expect(api.readSeriesGrid.mock.calls.some(([, b]) => Date.parse(b.to) - Date.parse(b.from) === 24 * 3_600_000)).toBe(true));
    expect(await screen.findByRole("button", { name: "A week before" })).toBeTruthy();
  });
  it("saves the view as a question, with no value in it, and lists it at once", async () => {
    saved.keepView.mockImplementation(async (_: string, b: object) => ({ id: "v1", keptBy: null, keptAt: "2026-12-25T00:00:00.000Z", ...b }));
    render(<AnalysisView />);
    await waitFor(() => expect(chips()).toHaveLength(3));
    // Nothing is saved yet: there is no list to open.
    expect(screen.queryByRole("button", { name: /^Saved views/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save this view" }));
    const name = screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement;
    expect(name.value).toBe("Use · 3 sites");
    fireEvent.change(name, { target: { value: "  Morning  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("button", { name: "Saved views · 1" })).toBeTruthy();
    expect(saved.keepView).toHaveBeenCalledWith("p", { name: "Morning", series: "twin:occ", question: { ...START, sites: [{ id: "b", slot: 0 }, { id: "c", slot: 1 }, { id: "a", slot: 2 }] } });
  });
  it("says why a name is refused, and keeps what was typed", async () => {
    saved.keepView.mockRejectedValue(new Error("A view named “Morning” already exists. Give this one another name."));
    render(<AnalysisView />);
    await waitFor(() => expect(chips()).toHaveLength(3));
    fireEvent.click(screen.getByRole("button", { name: "Save this view" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "Morning" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toContain("already exists");
    expect((screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement).value).toBe("Morning");
  });
  it("opens a saved view on its own series, sites and period, and deletes one after asking", async () => {
    saved.listViews.mockResolvedValue({ views: [{ id: "v1", name: "Delta, a day", series: "twin:occ", question: { ...START, period: { days: 1 }, sites: [{ id: "d", slot: 4 }] }, keptBy: null, keptAt: "2026-12-25T00:00:00.000Z" }] });
    render(<AnalysisView />);
    await waitFor(() => expect(chips()).toHaveLength(3));
    fireEvent.click(await screen.findByRole("button", { name: "Saved views · 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Delta, a day" }));
    await waitFor(() => expect(chips()).toEqual(["Take Delta off"]));
    expect(screen.getByRole("button", { name: "24 h" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Saved views · 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete view Delta, a day" }));
    expect(saved.deleteView).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete it" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Saved views/ })).toBeNull());
    expect(saved.deleteView).toHaveBeenCalledWith("p", "v1");
  });
  it("says what the server refused", async () => {
    api.readSeriesGrid.mockRejectedValue(new Error("Name the units to read."));
    render(<AnalysisView />);
    expect((await screen.findByRole("alert")).textContent).toBe("Name the units to read.");
  });
});
