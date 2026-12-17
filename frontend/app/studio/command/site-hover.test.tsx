// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TwinNetworkSite } from "@/lib/platform-api";

import type { UnitForecast } from "../forecast-models-api";
import { HoverChoice, SiteHover, type HoverMap } from "./SiteHover";
import { MAP_MEASURE, cardPlace, hoverLine, hoverMeasures, readHoverKeys, toggleHoverKey } from "./site-hover";

/** What a site says under the pointer: the figures a person chose, a forecast and a reading never taken for one another. */

const NOW = Date.parse("2026-12-17T14:30:00.000Z");
const OCC = { key: "occ", label: "Occupancy", unit: "percent" as const };
const WAIT = { key: "wait", label: "Patients waiting", unit: "count" as const };
const RULE = { op: ">" as const, threshold: 100 };
const SITE = { id: "a", name: "HÔPITAL NOTRE-DAME", metrics: { values: { occ: 98, wait: 12 }, valueAges: { occ: { seconds: 7200, basis: "observed" } } } } as unknown as TwinNetworkSite;
const likely = [99, 131, 120];
const FORECAST: UnitForecast = { unit: "u", model: { key: "c", label: "C" }, step: "hour", origin: "2026-12-17T14:00:00.000Z", issuedAt: "", low: likely, likely, high: likely };

afterEach(cleanup);

describe("a figure of the card", () => {
  it("is the worst hour forecast, with the reading beside it", () => {
    expect(hoverLine(SITE, FORECAST, OCC, RULE, 0, NOW, "UTC")).toMatchObject({ value: 131, forecastAt: "at 15:00", reading: 98, past: true });
    // Under a floor, the worst hour is the lowest.
    expect(hoverLine(SITE, FORECAST, OCC, { op: "<", threshold: 100 }, 0, NOW, "UTC")).toMatchObject({ value: 99 });
  });
  it("is the reading when no model forecasts it, or when the forecast does not reach the hour of the map", () => {
    expect(hoverLine(SITE, undefined, WAIT, null, 0, NOW)).toMatchObject({ value: 12, forecastAt: null, reading: null, past: false });
    expect(hoverLine(SITE, FORECAST, OCC, RULE, 6, NOW)).toMatchObject({ value: 98, forecastAt: null });
  });
  it("is left out with neither", () => {
    expect(hoverLine(SITE, undefined, { ...OCC, key: "none" }, RULE, 0, NOW)).toBeNull();
  });
});

describe("the figures chosen", () => {
  it("keeps one at least and four at most", () => {
    expect(toggleHoverKey([MAP_MEASURE], MAP_MEASURE)).toEqual([MAP_MEASURE]);
    expect(toggleHoverKey([MAP_MEASURE], "wait")).toEqual([MAP_MEASURE, "wait"]);
    expect(toggleHoverKey(["a", "b", "c", "d"], "e")).toEqual(["a", "b", "c", "d"]);
  });
  it("reads what the browser kept, and starts over from what it cannot read", () => {
    expect(readHoverKeys(JSON.stringify(["wait", "wait", 3]))).toEqual(["wait"]);
    for (const raw of [null, "{x", "[]"]) expect(readHoverKeys(raw)).toEqual([MAP_MEASURE]);
  });
  it("shows a measure once, and leaves out one the project no longer has", () => {
    expect(hoverMeasures([MAP_MEASURE, "occ", "wait", "gone"], OCC, [OCC, WAIT])).toEqual([OCC, WAIT]);
    expect(hoverMeasures(["gone"], OCC, [OCC, WAIT])).toEqual([OCC]);
  });
  it("is picked in a list", () => {
    const onKeys = vi.fn();
    render(<HoverChoice keys={[MAP_MEASURE]} map={OCC} offered={[OCC, WAIT]} onKeys={onKeys} />);
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    fireEvent.click(screen.getByRole("checkbox", { name: "Patients waiting" }));
    expect(onKeys).toHaveBeenCalledWith([MAP_MEASURE, "wait"]);
  });
});

describe("the card", () => {
  const room = { width: 1400, height: 800, pad: { left: 380, right: 380, top: 130, bottom: 260 } };
  it("stands left of the site, right of it near the left column, and above the timeline", () => {
    const card = { width: 240, height: 180 };
    expect(cardPlace({ x: 800, y: 400 }, 20, card, room)).toEqual({ left: 540, top: 310 });
    expect(cardPlace({ x: 450, y: 400 }, 20, card, room).left).toBe(470);
    expect(cardPlace({ x: 800, y: 540 }, 20, card, room).top).toBe(360);
    expect(cardPlace({ x: 800, y: 100 }, 20, card, room).top).toBe(130);
  });
  it("says what is forecast and what is read, and never takes the pointer", () => {
    const map: HoverMap = { project: () => ({ x: 800, y: 400 }), getContainer: () => ({ clientWidth: 1400, clientHeight: 800 }), getPadding: () => room.pad, on: vi.fn(), off: vi.fn() };
    const lines = [hoverLine(SITE, FORECAST, OCC, RULE, 0, NOW, "UTC")!, hoverLine(SITE, undefined, WAIT, null, 0, NOW)!];
    const { unmount } = render(<SiteHover map={map} at={[-73.5, 45.5]} size={20} name={SITE.name} capacity={270} lines={lines} />);
    const card = screen.getByRole("tooltip");
    expect(card.className).toContain("pointer-events-none");
    for (const said of ["Hôpital Notre-Dame", "Forecast, at 15:00", "131%", "98% now, read", "Patients waiting", "12", "270 beds and places in all"]) expect(card.textContent).toContain(said);
    unmount();
    expect(map.off).toHaveBeenCalled();
  });
});
