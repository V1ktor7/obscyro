// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { countedPlans, type CountedPlans } from "../analyst-api";
import { asksForPlan } from "../command/InvestigateTab";
import { whatIfOf } from "../command/forecast-scenario";
import { PlanCards } from "./PlanCards";

afterEach(cleanup);

const NOW = Date.parse("2026-12-16T17:00:00.000Z");
const COUNTED: CountedPlans = {
  unit: { id: "u1", name: "Hôpital Notre-Dame" },
  metric: { key: "occupancy", label: "Stretcher occupancy", unit: "percent" },
  at: "2026-12-17T00:00:00.000Z",
  issuedAt: "2026-12-16T12:28:00.000Z",
  threshold: 100,
  before: { value: 142, low: 112, high: 172 },
  plans: [
    { name: "Soonest", actions: [{ key: "divert", name: "Divert ambulances", readyAt: "2026-12-16T17:00:00.000Z", approver: "" }], after: { value: 118, low: 90, high: 140 }, underThreshold: false, follows: [], assumed: [], caution: null, left: [] },
    {
      name: "Fuller",
      actions: [
        { key: "divert", name: "Divert ambulances", readyAt: "2026-12-16T17:00:00.000Z", approver: "" },
        { key: "overflow", name: "Open overflow stretchers", readyAt: "2026-12-16T20:00:00.000Z", approver: "" },
      ],
      after: { value: 77, low: 51, high: 98 }, underThreshold: true, follows: [{ label: "Patients beyond", before: 5, after: 0 }], assumed: ["10 units, the most this type declares"], caution: "The sizes declared are larger than this unit.", left: [{ name: "Call in staff", why: "It takes 12 h: too late." }],
    },
  ],
};

describe("the plans of the analyst", () => {
  it("draws each as a card with the program's figures, its hours and what it rests on, and ranks none", () => {
    const onOpen = vi.fn();
    render(<PlanCards counted={COUNTED} onOpen={onOpen} now={NOW} timeZone="America/Toronto" />);
    expect(screen.getAllByRole("article").map((a) => a.getAttribute("aria-label"))).toEqual(["Soonest", "Fuller"]);
    expect(screen.getByText(/peak at 19:00\. Expected, not measured\. Not ranked\./)).toBeTruthy();
    const fuller = within(screen.getByRole("article", { name: "Fuller" }));
    for (const said of ["142%", "77%", "51% to 98%", "Likely under the alert threshold", "All in place at 15:00", "ready at 15:00", "at once"]) expect(fuller.getByText(said)).toBeTruthy();
    // What weakens the figure is read without a click; the detail, with one.
    expect(fuller.getByText("The sizes declared are larger than this unit.")).toBeTruthy();
    fireEvent.click(fuller.getByRole("button", { name: "Rests on 1 assumption" }));
    expect(fuller.getByText("Assumed: 10 units, the most this type declares")).toBeTruthy();
    expect(fuller.getByText("Left out, Call in staff: It takes 12 h: too late.")).toBeTruthy();
    expect(within(screen.getByRole("article", { name: "Soonest" })).getByText("Still over the alert threshold")).toBeTruthy();
    fireEvent.click(fuller.getByRole("button", { name: "Open in Scenario" }));
    expect(onOpen).toHaveBeenCalledWith(COUNTED, 1);
    expect(screen.getByText(/Nobody said what staff and supplies there are/)).toBeTruthy();
  });

  it("opens as scenarios of the map, the one picked on screen", () => {
    expect(whatIfOf(COUNTED.plans.map((p) => p.actions.map((a) => a.key)), 1)).toEqual({ drafts: [{ id: "s1", actions: ["divert"] }, { id: "s2", actions: ["divert", "overflow"] }], shown: "s2" });
    // A plan with nothing counted makes no empty scenario.
    expect(whatIfOf([[], ["divert"]], 0)).toEqual({ drafts: [{ id: "s2", actions: ["divert"] }], shown: "s2" });
  });

  it("reads the plans from the last step that counted some", () => {
    const step = (ok: boolean, record: unknown) => ({ tool: "count_plans", ok, record });
    expect(countedPlans([step(true, COUNTED), step(false, undefined)])).toBe(COUNTED);
    expect(countedPlans([step(false, undefined)])).toBeNull();
  });

  it("recognises a request for a plan, in both languages, and leaves a search alone", () => {
    for (const q of ["can you come up with a plan do dimish the occupation", "What should we do tonight?", "comment réduire l'occupation", "que faire à Notre-Dame ?"]) expect(asksForPlan(q)).toBe(true);
    expect(asksForPlan("What public health measures, closures, weather warnings, outbreaks or major incidents were reported in or around CHUM between 2026-12-09 and 2026-12-16?")).toBe(false);
  });
});
