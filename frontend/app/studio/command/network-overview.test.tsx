// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TwinNetworkSite } from "@/lib/platform-api";

import type { UnitForecast } from "../forecast-models-api";
import { NetworkOverview } from "./NetworkOverview";
import type { LastCall } from "./site-levers";
import { SiteCards } from "./SiteCards";
import { busiest, calmLead, calmName, cardsOf, heartOf, overAhead, shiftsAhead, tallyNow, type CardOrder } from "./network-overview";
import { addWidget, newWidget, readWidgets, type CardsWidget } from "./site-cards";

/** The network at a glance: sites are counted, and a site with no reading is in no count. */

const NOW = Date.parse("2026-12-17T14:30:00.000Z");
const HOUR = 3_600_000;
const FIRST = NOW - 30 * 60_000;
const RULE = { op: ">" as const, threshold: 100 };
const site = (id: string, value: number | null): TwinNetworkSite => ({ id, name: `HÔPITAL ${id}`, contributingUnits: [{ id: `u-${id}`, name: id }], metrics: { values: value === null ? {} : { occ: value } } }) as unknown as TwinNetworkSite;
const forecast = (likely: (number | null)[]): UnitForecast => ({ unit: "u", model: { key: "c", label: "C" }, step: "hour", origin: new Date(FIRST).toISOString(), issuedAt: "", low: likely, likely, high: likely });
const SITES = [site("A", 90), site("B", 130), site("C", 80), site("D", null)];
const FORECASTS = new Map([["A", forecast([95, 99, 112, 90])], ["B", forecast([128, 126, 124, 122])], ["C", forecast([80, null, 104, 103])]]);

afterEach(cleanup);

describe("what is counted", () => {
  it("counts the sites read each side of the threshold, and nothing without a rule", () => {
    expect(tallyNow(SITES, "occ", RULE)).toEqual({ over: 1, under: 2 });
    expect(tallyNow(SITES, "occ", null)).toBeNull();
  });
  it("counts the sites forecast past it hour by hour, out of those with a value", () => {
    const hours = overAhead(FORECASTS, RULE, NOW);
    expect(hours.map((h) => [h.over, h.of])).toEqual([[1, 3], [1, 2], [3, 3], [2, 3]]);
    expect(busiest(hours)).toMatchObject({ over: 3, at: FIRST + 2 * HOUR });
    expect(overAhead(new Map(), RULE, NOW)).toEqual([]);
  });
  it("shows the sites the person's order asks for", () => {
    const ids = (order: CardOrder, chosen: string[] = [], most = 4) => cardsOf(SITES, FORECASTS, "occ", RULE, NOW, { order, ids: chosen, most }).map((c) => c.id);
    // About to pass the threshold, the soonest first, then past it.
    expect(ids("soonest")).toEqual(["A", "C", "B"]);
    expect(ids("highest")).toEqual(["B", "A", "C"]);
    expect(ids("lowest")).toEqual(["C", "A", "B"]);
    expect(ids("peak", [], 2)).toEqual(["B", "A"]);
    // Chosen by hand: in the order they were named, and even with nothing read.
    expect(ids("chosen", ["D", "A"])).toEqual(["D", "A"]);
    expect(cardsOf(SITES, FORECASTS, "occ", RULE, NOW, { order: "soonest", ids: [], most: 4 })[0]).toMatchObject({ over: false, crossesAt: FIRST + 2 * HOUR, peak: 112 });
  });
  it("puts first the site to decide on first, and after it the one where nothing can be ready in time", () => {
    const calls = (of: (id: string) => LastCall | null) => cardsOf(SITES, FORECASTS, "occ", RULE, NOW, { order: "soonest", ids: [], most: 4 }, undefined, undefined, of).map((c) => c.id);
    const open = (at: number): LastCall => ({ state: "open", at, name: "Call in staff" });
    expect(calls((id) => open(id === "A" ? NOW + HOUR : NOW + 1))).toEqual(["C", "A", "B"]);
    expect(calls((id) => (id === "A" ? { state: "late" } : open(NOW + HOUR)))).toEqual(["C", "A", "B"]);
    render(<SiteCards env={null} sites={SITES} map={{ measure: { key: "occ", label: "Occupancy", unit: "percent" }, rule: RULE, forecasts: FORECASTS }} measures={[]} rules={[]} widgets={[newWidget()]} onWidgets={vi.fn()} selectedId={null} now={NOW} callOf={(id) => (id === "A" ? open(NOW + HOUR) : { state: "late" })} onPick={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "To decide first" })).toBeTruthy();
    expect(screen.getAllByText(/^Decide by .*\d\d:\d\d$/)).toHaveLength(1);
  });
  it("cuts the hours ahead into shifts of eight hours, each with its worst hour", () => {
    const start = new Date(2026, 11, 17, 14).getTime();
    const bars = shiftsAhead([90, 95, 101, null, 99], start, true);
    expect(bars.map((b) => [b.key, b.peak])).toEqual([["D", 95], ["E", 101]]);
    expect(shiftsAhead([90, 95], start, false)[0]!.peak).toBe(90);
    expect(shiftsAhead(Array.from({ length: 72 }, () => 1), start, true)).toHaveLength(6);
  });
  it("opens the map where most of the sites stand", () => {
    expect(heartOf([[-73.6, 45.5], [-73.5, 45.5], [-71.2, 46.8]])).toEqual([expect.closeTo(-73.55), 45.5]);
    expect(heartOf([])).toBeNull();
  });
  it("writes a name in capitals as a person does, and leaves the others", () => {
    expect(calmName("HÔPITAL DU SACRÉ-COEUR-DE-MONTRÉAL")).toBe("Hôpital du Sacré-Coeur-de-Montréal");
    expect(calmName("CENTRE HOSPITALIER (CHUM)")).toBe("Centre Hospitalier (CHUM)");
    expect(calmName("Site A")).toBe("Site A");
    expect(calmLead("HÔPITAL DE VERDUN — civières occupées à 130 %")).toBe("Hôpital de Verdun — civières occupées à 130 %");
    expect(calmLead("No unit named")).toBe("No unit named");
  });
});

describe("the column", () => {
  it("says how many are past the threshold now and at the busiest hour", () => {
    render(<NetworkOverview sites={SITES} forecasts={FORECASTS} measure={{ key: "occ", label: "Occupancy", unit: "percent" }} rule={RULE} now={NOW} />);
    expect(screen.getByText("of 3 sites past 100% now")).toBeTruthy();
    expect(screen.getByRole("img", { name: /The most: 3 of 3/ })).toBeTruthy();
  });
  it("says that nothing is watched when no rule is", () => {
    render(<NetworkOverview sites={SITES} forecasts={new Map()} measure={{ key: "occ", label: "Occupancy", unit: "percent" }} rule={null} now={NOW} />);
    expect(screen.getByText(/nothing says what a shortage is/)).toBeTruthy();
  });
});

describe("the cards, as a widget", () => {
  function Cards({ first = [newWidget()], onPick = vi.fn(), seen }: { first?: CardsWidget[]; onPick?: (id: string) => void; seen?: (w: CardsWidget[]) => void }) {
    const [widgets, setWidgets] = useState(first);
    return (
      <SiteCards
        env={null}
        sites={SITES}
        map={{ measure: { key: "occ", label: "Occupancy", unit: "percent" }, rule: RULE, forecasts: FORECASTS }}
        measures={[{ key: "occ", label: "Occupancy", unit: "percent" }, { key: "empty", label: "Nobody reads it", unit: "percent" }]}
        rules={[{ metric: "occ", ...RULE }]}
        widgets={widgets}
        onWidgets={(w) => {
          setWidgets(w);
          seen?.(w);
        }}
        selectedId="B"
        now={NOW}
        onPick={onPick}
      />
    );
  }
  const cards = () => screen.getAllByRole("button").filter((b) => b.textContent!.includes("Hôpital"));

  it("selects a site, and says that its bars are a forecast", () => {
    const onPick = vi.fn();
    render(<Cards onPick={onPick} />);
    expect(screen.getByText("bars: forecast peak by shift")).toBeTruthy();
    expect(cards()[2]!.getAttribute("aria-pressed")).toBe("true");
    // The hour under way is not given as an hour to come.
    cleanup();
    render(<SiteCards env={null} sites={[SITES[0]!]} map={{ measure: { key: "occ", label: "Occupancy", unit: "percent" }, rule: RULE, forecasts: new Map([["A", forecast([112, 90])]]) }} measures={[]} rules={[]} widgets={[newWidget()]} onWidgets={vi.fn()} selectedId={null} now={NOW} onPick={vi.fn()} />);
    expect(screen.getByText("Over this hour")).toBeTruthy();
    cleanup();
    render(<Cards onPick={onPick} />);
    fireEvent.click(cards()[0]!);
    expect(onPick).toHaveBeenCalledWith("A");
  });
  it("lets the person choose the sites, how many, and what is drawn", () => {
    const seen = vi.fn();
    render(<Cards seen={seen} />);
    fireEvent.click(screen.getByRole("button", { name: "Choose what these cards show" }));
    // A measure no site has a value for is not offered.
    expect(screen.queryByRole("option", { name: "Nobody reads it" })).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "Sites" }), { target: { value: "highest" } });
    expect(cards().map((b) => b.textContent!.includes("130%"))).toEqual([true, false, false]);
    fireEvent.click(screen.getByRole("button", { name: "2" }));
    expect(cards()).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Curve" }));
    expect(screen.getByText("line: forecast")).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "Sites" }), { target: { value: "chosen" } });
    expect(screen.getByText(/No site chosen yet/)).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox", { name: "Find a site to add" }), { target: { value: "hôpital c" } });
    fireEvent.click(screen.getByRole("button", { name: "Hôpital C" }));
    expect(seen.mock.lastCall![0][0]).toMatchObject({ order: "chosen", ids: ["C"], most: 2, draw: "curve" });
  });
  it("adds a group and removes it, and keeps one at least", () => {
    render(<Cards />);
    fireEvent.click(screen.getByRole("button", { name: "Choose what these cards show" }));
    expect(screen.queryByRole("button", { name: "Remove this one" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add another group" }));
    expect(screen.getAllByRole("region")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Remove this one" }));
    expect(screen.getAllByRole("region")).toHaveLength(1);
  });
  it("reads what the browser kept, and starts over from what it cannot read", () => {
    expect(readWidgets(null)).toEqual([newWidget()]);
    expect(readWidgets("{nonsense")).toEqual([newWidget()]);
    expect(readWidgets(JSON.stringify([{ id: "x", order: "unknown" }]))).toEqual([newWidget()]);
    const two = addWidget([newWidget()]);
    expect(two.map((w) => w.order)).toEqual(["soonest", "peak"]);
    expect(readWidgets(JSON.stringify(two))).toEqual(two);
  });
});
