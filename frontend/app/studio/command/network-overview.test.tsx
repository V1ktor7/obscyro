// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TwinNetworkSite } from "@/lib/platform-api";

import type { UnitForecast } from "../forecast-models-api";
import { NetworkOverview } from "./NetworkOverview";
import { busiest, calmName, cardsOf, heartOf, overAhead, tallyNow } from "./network-overview";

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
  it("puts the site selected first, then those about to pass the threshold, then those past it", () => {
    const ids = (selected: string | null) => cardsOf(SITES, FORECASTS, "occ", RULE, selected, NOW).map((c) => c.id);
    expect(ids(null)).toEqual(["A", "C", "B"]);
    expect(ids("B")).toEqual(["B", "A", "C"]);
    expect(cardsOf(SITES, FORECASTS, "occ", RULE, null, NOW)[0]).toMatchObject({ over: false, crossesAt: FIRST + 2 * HOUR });
    // A site with neither a reading nor a forecast is shown only when a person picked it.
    expect(ids("D")[0]).toBe("D");
  });
  it("opens the map where most of the sites stand", () => {
    expect(heartOf([[-73.6, 45.5], [-73.5, 45.5], [-71.2, 46.8]])).toEqual([expect.closeTo(-73.55), 45.5]);
    expect(heartOf([])).toBeNull();
  });
  it("writes a name in capitals as a person does, and leaves the others", () => {
    expect(calmName("HÔPITAL DU SACRÉ-COEUR-DE-MONTRÉAL")).toBe("Hôpital du Sacré-Coeur-de-Montréal");
    expect(calmName("CENTRE HOSPITALIER (CHUM)")).toBe("Centre Hospitalier (CHUM)");
    expect(calmName("Site A")).toBe("Site A");
  });
});

describe("the column", () => {
  it("says how many are past the threshold now and at the busiest hour, and a card selects its site", () => {
    const onPick = vi.fn();
    render(<NetworkOverview sites={SITES} forecasts={FORECASTS} measure={{ key: "occ", label: "Occupancy", unit: "percent" }} rule={RULE} selectedId={null} now={NOW} onPick={onPick} />);
    expect(screen.getByText("of 3 sites past 100% now")).toBeTruthy();
    expect(screen.getByRole("img", { name: /The most: 3 of 3/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Hôpital B|HÔPITAL B/ }));
    expect(onPick).toHaveBeenCalledWith("B");
  });
  it("says that nothing is watched when no rule is", () => {
    render(<NetworkOverview sites={SITES} forecasts={new Map()} measure={{ key: "occ", label: "Occupancy", unit: "percent" }} rule={null} selectedId={null} now={NOW} onPick={vi.fn()} />);
    expect(screen.getByText(/nothing says what a shortage is/)).toBeTruthy();
  });
});
