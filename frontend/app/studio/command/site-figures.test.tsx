// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TwinNetworkSite } from "@/lib/platform-api";

import type { UnitFigures, UnitForecast } from "../forecast-models-api";
import { SiteCards } from "./SiteCards";
import { HoverChoice, SiteHover, type HoverMap } from "./SiteHover";
import { newWidget, type CardsWidget } from "./site-cards";
import { computedNow, figureText, formulaFigures, nowhereText, pastWord, ruleOf } from "./site-figures";
import { MAP_MEASURE, hoverLine } from "./site-hover";

/** The formulas of the project, on the cards of sites and on the one under the pointer: computed, and never said to be a reading or a forecast. */

const api = vi.hoisted(() => ({ fetchForecastsByUnit: vi.fn() }));
vi.mock("../forecast-models-api", async (real) => ({ ...(await real<typeof import("../forecast-models-api")>()), ...api }));

const NOW = Date.parse("2026-12-17T14:30:00.000Z");
const site = (id: string): TwinNetworkSite => ({ id, name: `Hospital ${id}`, contributingUnits: [{ id: `u-${id}`, name: id }], metrics: { values: { occ: 90 } } }) as unknown as TwinNetworkSite;
const SITES = [site("A"), site("B"), { ...site("C"), contributingUnits: [] }];
const ahead = (unit: string, likely: number[], note?: string): UnitForecast => ({ unit, model: { key: "c", label: "C" }, step: "hour", origin: "2026-12-17T14:00:00.000Z", issuedAt: "", low: likely, likely, high: likely, ...(note ? { note } : {}) });
const read = (r: Partial<UnitFigures>): UnitFigures => ({ forecasts: [], values: [], assumes: [], ...r });
const OCC = { key: "occ", label: "Occupancy", unit: "percent" as const };
const [NURSES, SHORT, LEFT, FREE] = formulaFigures([
  { metric: "fn:nurses", label: "Nurses needed", looks: "ahead" },
  { metric: "short:nurses", label: "Nurses needed: people short", looks: "ahead" },
  { metric: "left:gowns", label: "Gowns: quantity left", looks: "ahead" },
  { metric: "fn:free", label: "Free places", looks: "measured" },
]) as [ReturnType<typeof formulaFigures>[number], ReturnType<typeof formulaFigures>[number], ReturnType<typeof formulaFigures>[number], ReturnType<typeof formulaFigures>[number]];

beforeEach(() => {
  api.fetchForecastsByUnit.mockReset();
});
afterEach(cleanup);

describe("a formula as a figure", () => {
  it("is written whole when it is whole, and a measure keeps its unit", () => {
    expect([figureText(9, NURSES), figureText(1234.56, LEFT), figureText(98.4, OCC)]).toEqual(["9", "1,234.6", "98%"]);
  });
  it("is held against the project's rule, and what is missing against none to spare", () => {
    expect(ruleOf([{ metric: "short:nurses", op: ">", threshold: 2 }], "short:nurses")).toMatchObject({ threshold: 2 });
    expect([ruleOf([], "short:nurses"), ruleOf([], "left:gowns"), ruleOf([], "fn:nurses")]).toEqual([{ op: ">", threshold: 0 }, { op: "<=", threshold: 0 }, null]);
    expect([pastWord("short:nurses", ruleOf([], "short:nurses")), pastWord("left:gowns", ruleOf([], "left:gowns")), pastWord("left:gowns", { op: "<", threshold: 50 }), pastWord("occ", null)]).toEqual(["Short", "Out", "Under", "Over"]);
  });
  it("gives now the hour under way, or its value on the readings, at a site that counts one unit", () => {
    expect(Array.from(computedNow(SITES, read({ forecasts: [ahead("u-A", [7, 11])] }), NOW))).toEqual([["A", 7]]);
    expect(Array.from(computedNow(SITES, read({ values: [{ unit: "u-B", value: -5 }] }), NOW))).toEqual([["B", -5]]);
    expect(computedNow(SITES, undefined, NOW).size).toBe(0);
  });
  it("says why it is nowhere", () => {
    expect(nowhereText(SHORT)).toMatch(/Staff and supplies/);
    expect(nowhereText(OCC)).toBe("No site has a value for Occupancy.");
  });
});

describe("under the pointer", () => {
  const map: HoverMap = { project: () => ({ x: 800, y: 400 }), getContainer: () => ({ clientWidth: 1400, clientHeight: 800 }), on: vi.fn(), off: vi.fn() };
  it("is said to be computed, with what it assumes and the example it rests on", () => {
    const f = ahead("u-A", [2, 5], "example figure, not real");
    const line = hoverLine(SITES[0]!, f, SHORT, ruleOf([], SHORT.key), 0, NOW, "UTC", 2)!;
    expect(line).toMatchObject({ value: 5, reading: 2, age: null, past: true, forecastAt: "at 15:00" });
    render(<SiteHover map={map} pad={{ left: 0, right: 0, top: 0, bottom: 0 }} at={[-73, 45]} size={20} name="Hospital A" capacity={0} lines={[line]} pending={["Gowns"]} assumes={["one nurse for 4"]} />);
    const said = screen.getByRole("tooltip").textContent!;
    for (const words of ["Computed ahead, at 15:00 · example figure, not real", "2 this hour", "Computing Gowns…", "Assumed: one nurse for 4"]) expect(said).toContain(words);
    expect(said).not.toMatch(/Forecast|read/);
  });
  it("is offered apart from the measures", () => {
    const onKeys = vi.fn();
    render(<HoverChoice keys={[MAP_MEASURE]} map={OCC} offered={[OCC, NURSES, FREE]} onKeys={onKeys} />);
    expect(screen.getByRole("group", { name: "Computed by your formulas" }).querySelectorAll("button")).toHaveLength(2);
    fireEvent.click(screen.getByRole("checkbox", { name: "Nurses needed" }));
    expect(onKeys).toHaveBeenCalledWith([MAP_MEASURE, "fn:nurses"]);
  });
});

describe("on the cards", () => {
  function Cards() {
    const [widgets, setWidgets] = useState<CardsWidget[]>([newWidget()]);
    return <SiteCards env="mtl" sites={SITES} map={{ measure: OCC, rule: null, forecasts: new Map() }} measures={[OCC, NURSES, SHORT]} rules={[]} widgets={widgets} onWidgets={setWidgets} selectedId={null} now={NOW} onPick={vi.fn()} />;
  }
  const pick = (key: string) => {
    render(<Cards />);
    fireEvent.click(screen.getByRole("button", { name: "Choose what these cards show" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Measure" }), { target: { value: key } });
  };
  it("is read once picked, and shown as computed", async () => {
    api.fetchForecastsByUnit.mockResolvedValue({ metric: "short:nurses", ...read({ forecasts: [ahead("u-A", [0, 3], "example figure, not real"), ahead("u-B", [4, 4])], assumes: ["one nurse for 4"] }) });
    pick("short:nurses");
    expect(screen.getByText("Computing…")).toBeTruthy();
    const b = await screen.findByRole("button", { name: /Hospital B/ });
    expect(api.fetchForecastsByUnit).toHaveBeenCalledWith("mtl", "short:nurses");
    expect(b.textContent).toContain("Short this hour");
    expect(screen.getByRole("button", { name: /Hospital A/ }).textContent).toContain("Computed on an example");
    expect(screen.getByText("bars: computed peak by shift")).toBeTruthy();
    expect(screen.getByText("Assumed: one nurse for 4")).toBeTruthy();
  });
  it("says what is missing when no hospital has it", async () => {
    api.fetchForecastsByUnit.mockResolvedValue({ metric: "short:nurses", ...read({}) });
    pick("short:nurses");
    expect(await screen.findByText(/Nobody has said yet what each hospital has/)).toBeTruthy();
  });
});
