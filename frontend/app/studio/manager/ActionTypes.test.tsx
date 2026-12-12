// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/auth";

import type { ActionType, ActionTypeList, AnalystToolLine, TwinOffer } from "../analyst-api";

const api = vi.hoisted(() => ({
  fetchActionTypes: vi.fn(),
  fetchAnalystTools: vi.fn(),
  createActionType: vi.fn(),
  saveActionType: vi.fn(),
  removeActionType: vi.fn(),
  switchAnalystTool: vi.fn(),
}));
vi.mock("../analyst-api", async (orig) => ({ ...(await orig<typeof import("../analyst-api")>()), ...api }));

import { ActionTypesPage } from "./ActionTypes";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

const OFFER: TwinOffer = {
  activities: ["civiere", "lit"],
  layers: ["ecole", "menage"],
  sites: [
    { id: "site:lake", name: "Lakeshore", activities: ["lit"] },
    { id: "site:north", name: "Nord", activities: ["lit"] },
    { id: "site:clinic", name: "Clinique Pointe", activities: ["civiere"] },
  ],
  catchments: [{ id: "pop:west", name: "Ouest-de-l'Île" }],
  routes: [{ source: "site:lake", target: "site:north" }],
  responses: [{ id: "load-balance", name: "Transfer when full" }],
  modes: { lit: [{ mode: "standard", leadDays: 14 }, { mode: "rush", leadDays: 3 }] },
  functions: [
    { key: "room_at_site", label: "Room at the receiving site", active: true, givesSize: true },
    { key: "can_move_up", label: "Patients who can move up", active: false, givesSize: true },
    { key: "closed_beds", label: "Closed beds", active: true, givesSize: false },
  ],
  measures: [
    { key: "functional_stretchers", label: "Functional stretchers", counts: true },
    { key: "occupied_stretchers", label: "Patients on stretchers", counts: true },
    { key: "occupancy", label: "Stretcher occupancy", counts: false },
  ],
};

const common = { description: "", leadHours: null, firstRunDay: null, sizedBy: null, runs: true, approver: "", active: true, builtIn: true, declared: false, missing: null };
const BUILT_IN: ActionType[] = [
  { ...common, key: "capacity", name: "Add or close capacity", effect: "capacity", bounds: { activity: null, minUnits: null, maxUnits: null, sites: null, mode: null, measure: null } },
  { ...common, key: "measure", name: "Apply a measure", effect: "measure", bounds: { layers: null, maxDays: null, catchments: null } },
  { ...common, key: "transfer", name: "Transfer waiting patients", effect: "transfer", bounds: { maxPerDay: null, from: null, to: null, measure: null } },
  { ...common, key: "response", name: "Follow a recorded response", effect: "response", bounds: { responses: null } },
];
const OVERFLOW: ActionType = {
  ...common,
  key: "open-overflow-beds",
  name: "Open overflow beds",
  description: "Beds opened in the old wing.",
  effect: "capacity",
  bounds: { activity: "lit", minUnits: 10, maxUnits: 60, sites: ["site:lake"], mode: null, measure: null },
  leadHours: 48,
  firstRunDay: 2,
  approver: "Director of nursing",
  builtIn: false,
  declared: true,
};
const own = { ...common, builtIn: false, declared: true, runs: false };
const MOVE_UP: ActionType = {
  ...own,
  key: "move-up",
  name: "Move admitted patients up to a ward",
  effect: "release",
  bounds: { activity: "civiere", maxPatients: 20, sites: null, measure: null },
  leadHours: 2,
  firstRunDay: 1,
  sizedBy: "can_move_up",
  approver: "Bed manager",
};
const CALL_IN: ActionType = { ...own, key: "call-in-staff", name: "Call in staff for the next shift", effect: "unmodelled", bounds: { lacks: "It holds no roster by shift." }, leadHours: 12, firstRunDay: 1 };
const line = { group: "The twin", does: "reads" as const, origin: "code" as const, inputs: [] };
const TOOLS: AnalystToolLine[] = [
  { ...line, name: "describe_twin", reads: "An overview of the twin.", where: ["ask", "options"], switchable: true, why: null, on: true },
  { ...line, name: "calculate", reads: "A calculation.", where: ["ask", "options"], switchable: false, why: "A figure the analyst derives has to be computed by a tool.", on: true },
  { ...line, name: "web_search", reads: "A search of the web.", where: ["events", "investigate"], switchable: true, why: null, on: true },
];

const list = (types: ActionType[] = BUILT_IN, over: Partial<ActionTypeList> = {}): ActionTypeList => ({ types, offer: OFFER, offerProblem: null, ...over });
async function page(l: ActionTypeList = list(), tools: AnalystToolLine[] = TOOLS) {
  api.fetchActionTypes.mockResolvedValue(l);
  api.fetchAnalystTools.mockResolvedValue({ tools });
  render(<ActionTypesPage env="mtl" />);
  await screen.findByText("What may be done");
}
const card = (name: string) => screen.getByRole("listitem", { name });

beforeEach(() => {
  api.saveActionType.mockResolvedValue({});
  api.createActionType.mockResolvedValue({});
  api.removeActionType.mockResolvedValue(undefined);
  api.switchAnalystTool.mockResolvedValue({});
});

describe("the action types of a project", () => {
  it("shows the four built-in types of a project that declared nothing, and says the analyst works as before", async () => {
    await page();
    expect(screen.getByText(/This project declared none: the four built-in types stand, and the analyst works as it always did\./)).toBeTruthy();
    expect(screen.getAllByRole("listitem").filter((li) => within(li).queryByText("built-in")).length).toBe(4);
    const capacity = card("Add or close capacity");
    expect(within(capacity).getByText("Capacity")).toBeTruthy();
    expect(within(capacity).getByText("On any activity a site provides")).toBeTruthy();
    expect(within(capacity).getByText("No approver declared.")).toBeTruthy();
    // Nothing to reset on a built-in type nobody changed.
    expect(within(capacity).queryByRole("button", { name: /Reset|Remove/ })).toBeNull();
    expect(screen.getByText("4 on")).toBeTruthy();
  });

  it("shows a type the project declared with its bounds, its delay and who can approve it", async () => {
    await page(list([...BUILT_IN, OVERFLOW]));
    expect(screen.getByText(/This project declared its own: the analyst is told to keep to them\./)).toBeTruthy();
    const c = card("Open overflow beds");
    expect(within(c).getByText("this project's")).toBeTruthy();
    expect(within(c).getByText("open-overflow-beds")).toBeTruthy();
    for (const line of ["On lit", "10 to 60 units", "At Lakeshore", "Takes 2 days", "No function: the size is the one declared"]) expect(within(c).getByText(line)).toBeTruthy();
    expect(within(c).getByText("Can be approved by Director of nursing.")).toBeTruthy();
    expect(within(c).getByRole("button", { name: /Remove/ })).toBeTruthy();
  });

  it("says when a type cannot be tested on this twin, with what is missing", async () => {
    await page(list([...BUILT_IN, { ...OVERFLOW, missing: 'No site provides "soins_intensifs". The activities of the twin are: civiere, lit.' }]));
    expect(within(card("Open overflow beds")).getByRole("alert").textContent).toBe('Cannot be tested on this twin. No site provides "soins_intensifs". The activities of the twin are: civiere, lit.');
  });

  it("says a delay under a day in hours, with what a run makes of it, and says when none is declared", async () => {
    await page(list([...BUILT_IN, { ...OVERFLOW, leadHours: 3, firstRunDay: 1 }, { ...OVERFLOW, key: "divert", name: "Divert ambulances", leadHours: 0, firstRunDay: 0 }]));
    const c = card("Open overflow beds");
    expect(within(c).getByText("Takes 3 hours")).toBeTruthy();
    expect(within(c).getByText("A run counts in whole days: in a test, it can start on day 1.")).toBeTruthy();
    expect(within(card("Divert ambulances")).getByText("Ready at once")).toBeTruthy();
    // No delay declared is neither a zero nor a silence.
    expect(within(card("Add or close capacity")).getByText("No delay declared")).toBeTruthy();
  });

  it("names the function that gives a type its size", async () => {
    await page(list([...BUILT_IN, { ...OVERFLOW, sizedBy: "room_at_site" }]));
    expect(within(card("Open overflow beds")).getByText("Sized by “Room at the receiving site”")).toBeTruthy();
    // A measure has no size: nothing is said of one.
    expect(within(card("Apply a measure")).queryByText(/Sized by|No function/)).toBeNull();
  });

  it("lists a release with its delay and its size, and says no run applies it", async () => {
    await page(list([...BUILT_IN, MOVE_UP]));
    const c = card("Move admitted patients up to a ward");
    expect(within(c).getByText("Release")).toBeTruthy();
    for (const line of ["On civiere", "20 patients at most", "Takes 2 hours", "Sized by “Patients who can move up”", "Can be approved by Bed manager."]) expect(within(c).getByText(line)).toBeTruthy();
    expect(within(c).getByText(/Listed, not tested: a run cannot release patients, so the analyst names it with its delay\s+and gives no figure of its effect\./)).toBeTruthy();
    // A run has no say on it: no day of a run is given.
    expect(within(c).queryByText(/A run counts in whole days/)).toBeNull();
  });

  it("lists what the twin does not hold with its delay and without a number, and says what the twin lacks", async () => {
    await page(list([...BUILT_IN, CALL_IN]));
    const c = card("Call in staff for the next shift");
    expect(within(c).getByText("No figure")).toBeTruthy();
    expect(within(c).getByText("Takes 12 hours")).toBeTruthy();
    expect(within(c).getByText("Listed with its delay, never with a number")).toBeTruthy();
    expect(within(c).getByText("Cannot be sized on this twin. It holds no roster by shift.")).toBeTruthy();
    expect(within(c).getByText(/Listed, not tested: no run can say what it does/)).toBeTruthy();
    // Nothing reads as a failure: a listed lever is not a broken one.
    expect(within(c).queryByRole("alert")).toBeNull();
  });

  it("says what a listed type points at that is not there, without calling it a test", async () => {
    await page(list([...BUILT_IN, { ...MOVE_UP, missing: "The function it is sized by, “Patients who can move up”, is switched off, so its size cannot be read." }]));
    expect(within(card("Move admitted patients up to a ward")).getByRole("alert").textContent).toBe(
      "Points at something this project does not hold. The function it is sized by, “Patients who can move up”, is switched off, so its size cannot be read.",
    );
  });

  it("switches a listed type off with everything it holds", async () => {
    await page(list([...BUILT_IN, MOVE_UP]));
    fireEvent.click(screen.getByRole("switch", { name: "Move admitted patients up to a ward: on" }));
    await waitFor(() => expect(api.saveActionType).toHaveBeenCalled());
    expect(api.saveActionType).toHaveBeenCalledWith("mtl", "move-up", {
      name: "Move admitted patients up to a ward",
      description: "",
      effect: "release",
      bounds: { activity: "civiere", maxPatients: 20, sites: null, measure: null },
      leadHours: 2,
      sizedBy: "can_move_up",
      approver: "Bed manager",
      active: false,
    });
  });

  it("says so when the twin could not be read, and still lists the types", async () => {
    await page(list(BUILT_IN, { offer: null, offerProblem: "The twin could not be read, so what an action type can point at is not listed and no type is checked against it." }));
    expect(screen.getByText(/The twin could not be read/)).toBeTruthy();
    expect(card("Add or close capacity")).toBeTruthy();
  });

  it("switches a type off with what it already holds, and reads the list again", async () => {
    await page(list([...BUILT_IN, OVERFLOW]));
    fireEvent.click(screen.getByRole("switch", { name: "Open overflow beds: on" }));
    await waitFor(() => expect(api.saveActionType).toHaveBeenCalled());
    expect(api.saveActionType).toHaveBeenCalledWith("mtl", "open-overflow-beds", {
      name: "Open overflow beds",
      description: "Beds opened in the old wing.",
      effect: "capacity",
      bounds: { activity: "lit", minUnits: 10, maxUnits: 60, sites: ["site:lake"], mode: null, measure: null },
      leadHours: 48,
      sizedBy: null,
      approver: "Director of nursing",
      active: false,
    });
    await waitFor(() => expect(api.fetchActionTypes).toHaveBeenCalledTimes(2));
  });

  it("switching a built-in type off is how a kind of change stops being proposed", async () => {
    await page();
    fireEvent.click(screen.getByRole("switch", { name: "Apply a measure: on" }));
    await waitFor(() => expect(api.saveActionType).toHaveBeenCalled());
    const [, key, draft] = api.saveActionType.mock.calls[0]!;
    expect([key, draft.effect, draft.active]).toEqual(["measure", "measure", false]);
  });

  it("says that a type switched off is not proposed", async () => {
    await page(list([...BUILT_IN.slice(0, 3), { ...BUILT_IN[3]!, active: false, declared: true }]));
    const c = card("Follow a recorded response");
    expect(within(c).getByText(/Switched off: the analyst does not propose this kind of change under this type\./)).toBeTruthy();
    expect(within(c).getByText("built-in, changed here")).toBeTruthy();
    expect(within(c).getByRole("button", { name: /Reset/ })).toBeTruthy();
    expect(screen.getByText("3 on")).toBeTruthy();
  });

  it("removes a type of the project, or resets a built-in one, only after a yes", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await page(list([...BUILT_IN, OVERFLOW]));
    fireEvent.click(within(card("Open overflow beds")).getByRole("button", { name: /Remove/ }));
    expect(confirm.mock.calls[0]![0]).toMatch(/Remove the action type “Open overflow beds”\?.*Nothing already tested or decided changes\./);
    expect(api.removeActionType).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(within(card("Open overflow beds")).getByRole("button", { name: /Remove/ }));
    await waitFor(() => expect(api.removeActionType).toHaveBeenCalledWith("mtl", "open-overflow-beds"));
  });

  it("shows what the server refused, in its words", async () => {
    api.saveActionType.mockRejectedValue(new ApiError(400, "ACTION_TYPE_INVALID", "The bounds cannot be read: sites: Expected array."));
    await page(list([...BUILT_IN, OVERFLOW]));
    fireEvent.click(screen.getByRole("switch", { name: "Open overflow beds: on" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The bounds cannot be read: sites: Expected array.");
  });
});

describe("declaring an action type", () => {
  async function open() {
    await page();
    fireEvent.click(screen.getByRole("button", { name: /Add an action type/ }));
    return screen.getByRole("form", { name: "New action type" });
  }

  it("offers what the twin declares, never a box to type a name of the twin in", async () => {
    const form = await open();
    const activity = within(form).getByLabelText("Activity") as HTMLSelectElement;
    expect(Array.from(activity.options).map((o) => o.textContent)).toEqual(["Any activity a site provides", "civiere", "lit"]);
    // Sites are those that provide the activity picked.
    fireEvent.change(activity, { target: { value: "lit" } });
    fireEvent.click(within(form).getByLabelText("Any site that provides the activity"));
    expect(within(form).getByLabelText("Lakeshore")).toBeTruthy();
    expect(within(form).getByLabelText("Nord")).toBeTruthy();
    expect(within(form).queryByLabelText("Clinique Pointe")).toBeNull();
    // The modes are the price list's, with the days each takes.
    const mode = within(form).getByLabelText("Mode of the price list") as HTMLSelectElement;
    expect(Array.from(mode.options).map((o) => o.textContent)).toEqual(["Any mode the price list holds", "standard · 14 days", "rush · 3 days"]);
  });

  it("writes the type as it was filled in, and reads the list again", async () => {
    const form = await open();
    fireEvent.change(within(form).getByLabelText("Name, in your own words"), { target: { value: "Open overflow beds" } });
    fireEvent.change(within(form).getByLabelText("Who can approve it"), { target: { value: "Director of nursing" } });
    fireEvent.change(within(form).getByLabelText("Activity"), { target: { value: "lit" } });
    fireEvent.change(within(form).getByLabelText("Fewest units"), { target: { value: "10" } });
    fireEvent.change(within(form).getByLabelText("Most units"), { target: { value: "60" } });
    fireEvent.click(within(form).getByLabelText("Any site that provides the activity"));
    fireEvent.click(within(form).getByLabelText("Lakeshore"));
    fireEvent.change(within(form).getByLabelText("Time before it can apply"), { target: { value: "3" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(api.createActionType).toHaveBeenCalled());
    expect(api.createActionType).toHaveBeenCalledWith("mtl", {
      name: "Open overflow beds",
      description: "",
      effect: "capacity",
      bounds: { activity: "lit", minUnits: 10, maxUnits: 60, sites: ["site:lake"], mode: null, measure: null },
      leadHours: 3,
      sizedBy: null,
      approver: "Director of nursing",
      active: true,
    });
    await waitFor(() => expect(screen.queryByRole("form", { name: "New action type" })).toBeNull());
    expect(api.fetchActionTypes).toHaveBeenCalledTimes(2);
  });

  it("says what to correct, and sends nothing until it is", async () => {
    const form = await open();
    fireEvent.change(within(form).getByLabelText("Fewest units"), { target: { value: "60" } });
    fireEvent.change(within(form).getByLabelText("Most units"), { target: { value: "10" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    const said = within(form).getByRole("alert").textContent ?? "";
    expect(said).toMatch(/Give the action type a name, in your own words\./);
    expect(said).toMatch(/The fewest units \(60\) is above the most \(10\)\./);
    expect(api.createActionType).not.toHaveBeenCalled();
  });

  it("changes what it asks for with what the type changes", async () => {
    const form = await open();
    fireEvent.change(within(form).getByLabelText("Effect"), { target: { value: "measure" } });
    fireEvent.click(within(form).getByLabelText("Any contact layer the twin declares, any factor"));
    fireEvent.click(within(form).getByLabelText("ecole"));
    fireEvent.change(within(form).getByLabelText("Highest factor on ecole"), { target: { value: "0.5" } });
    fireEvent.change(within(form).getByLabelText("Name, in your own words"), { target: { value: "Close schools" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.createActionType).toHaveBeenCalled());
    expect(api.createActionType.mock.calls[0]![1].bounds).toEqual({ layers: [{ layer: "ecole", minFactor: 0, maxFactor: 0.5 }], maxDays: null, catchments: null });

    fireEvent.click(screen.getByRole("button", { name: /Add an action type/ }));
    const again = screen.getByRole("form", { name: "New action type" });
    fireEvent.change(within(again).getByLabelText("Effect"), { target: { value: "transfer" } });
    expect(within(again).getByText(/a run lets each carry 20 patients a day, and that is an assumption\. 1 route in the twin\./)).toBeTruthy();
    fireEvent.click(within(again).getByLabelText("Any site a route leaves"));
    // Only a site a route leaves can send patients.
    expect(within(again).getByLabelText("Lakeshore")).toBeTruthy();
    expect(within(again).queryByLabelText("Clinique Pointe")).toBeNull();
  });

  it("offers the six effects, those a run applies apart from those that are only listed", async () => {
    const form = await open();
    const effect = within(form).getByLabelText("Effect") as HTMLSelectElement;
    expect(Array.from(effect.querySelectorAll("optgroup")).map((g) => [g.label, Array.from(g.querySelectorAll("option")).map((o) => o.textContent)])).toEqual([
      ["A run can apply it", ["Capacity", "Measure", "Transfer", "Recorded response"]],
      ["Listed, never run", ["Release", "No figure"]],
    ]);
  });

  it("counts the delay in hours or in days, and sends hours", async () => {
    const form = await open();
    fireEvent.change(within(form).getByLabelText("Name, in your own words"), { target: { value: "Open overflow beds" } });
    fireEvent.change(within(form).getByLabelText("Time before it can apply"), { target: { value: "2" } });
    fireEvent.change(within(form).getByLabelText("Counted in"), { target: { value: "days" } });
    expect(within(form).getByText(/A run counts in whole days: three hours is day 1 of a run\./)).toBeTruthy();
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.createActionType).toHaveBeenCalled());
    expect(api.createActionType.mock.calls[0]![1].leadHours).toBe(48);
  });

  it("offers the functions that return a size, and writes the one picked", async () => {
    const form = await open();
    const sizedBy = within(form).getByLabelText("Sized by") as HTMLSelectElement;
    // A function that returns a list is not offered; one that is switched off says so.
    expect(Array.from(sizedBy.options).map((o) => o.textContent)).toEqual(["No function: the size declared above", "Room at the receiving site", "Patients who can move up (switched off)"]);
    expect(within(form).getByText(/The analyst has to call it before a test, and a change cannot ask for more than it returned\./)).toBeTruthy();
    fireEvent.change(sizedBy, { target: { value: "room_at_site" } });
    fireEvent.change(within(form).getByLabelText("Name, in your own words"), { target: { value: "Open overflow beds" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.createActionType).toHaveBeenCalled());
    expect(api.createActionType.mock.calls[0]![1].sizedBy).toBe("room_at_site");
  });

  it("says where a function is declared when the project has none that returns a size", async () => {
    await page(list(BUILT_IN, { offer: { ...OFFER, functions: [] } }));
    fireEvent.click(screen.getByRole("button", { name: /Add an action type/ }));
    const form = screen.getByRole("form", { name: "New action type" });
    expect(within(form).getByText(/This project has no function that returns a size yet: one is declared under Ontology, Functions\./)).toBeTruthy();
  });

  it("asks nothing about a size for a measure or a recorded response", async () => {
    const form = await open();
    fireEvent.change(within(form).getByLabelText("Effect"), { target: { value: "measure" } });
    expect(within(form).queryByLabelText("Sized by")).toBeNull();
    expect(within(form).queryByLabelText("Counted on a forecast in")).toBeNull();
    fireEvent.change(within(form).getByLabelText("Effect"), { target: { value: "response" } });
    expect(within(form).queryByLabelText("Sized by")).toBeNull();
    expect(within(form).queryByLabelText("Counted on a forecast in")).toBeNull();
  });

  it("offers the measures a size can be counted in, and writes the one picked", async () => {
    const form = await open();
    const counted = within(form).getByLabelText("Counted on a forecast in") as HTMLSelectElement;
    // A ratio is not offered: units cannot be added to a percentage.
    expect(Array.from(counted.options).map((o) => o.textContent)).toEqual(["No measure: not counted on a forecast", "Functional stretchers", "Patients on stretchers"]);
    expect(within(form).getByText(/Its units are added to that measure of the site\. On Network, a forecast of that measure, or of a ratio counted from it, is then given again with this action counted on it: a count at one instant, not a run\./)).toBeTruthy();
    fireEvent.change(counted, { target: { value: "functional_stretchers" } });
    fireEvent.change(within(form).getByLabelText("Name, in your own words"), { target: { value: "Open overflow stretchers" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.createActionType).toHaveBeenCalled());
    expect(api.createActionType.mock.calls[0]![1].bounds.measure).toBe("functional_stretchers");
  });

  it("says what a size is counted in for a transfer and a release, and where a measure is defined when the twin has none", async () => {
    await page(list(BUILT_IN, { offer: { ...OFFER, measures: [{ key: "occupancy", label: "Stretcher occupancy", counts: false }] } }));
    fireEvent.click(screen.getByRole("button", { name: /Add an action type/ }));
    const form = screen.getByRole("form", { name: "New action type" });
    expect(within(form).getByText(/The twin defines no measure that is a count yet: one is defined on the Units page, under Measures\./)).toBeTruthy();
    fireEvent.change(within(form).getByLabelText("Effect"), { target: { value: "transfer" } });
    expect(within(form).getByText(/Its patients are taken from that measure of the site they leave\./)).toBeTruthy();
    fireEvent.change(within(form).getByLabelText("Effect"), { target: { value: "release" } });
    expect(within(form).getByText(/Its patients are taken from that measure of the site\. On Network/)).toBeTruthy();
  });

  it("keeps the measure a type names on the list when the twin no longer defines it, and says so", async () => {
    await page(list([...BUILT_IN, { ...OVERFLOW, bounds: { ...OVERFLOW.bounds, measure: "stretchers_gone" } } as ActionType]));
    expect(within(card("Open overflow beds")).getByText("Counted on a forecast in “stretchers_gone”")).toBeTruthy();
    fireEvent.click(within(card("Open overflow beds")).getByRole("button", { name: /Edit/ }));
    const form = screen.getByRole("form", { name: "Open overflow beds" });
    const counted = within(form).getByLabelText("Counted on a forecast in") as HTMLSelectElement;
    expect(counted.value).toBe("stretchers_gone");
    expect(Array.from(counted.options).at(-1)!.textContent).toBe("stretchers_gone (not a measure of the twin any more)");
  });

  it("declares a release: an activity, the patients at most, the sites, and the function that gives its size", async () => {
    const form = await open();
    fireEvent.change(within(form).getByLabelText("Effect"), { target: { value: "release" } });
    expect(within(form).getByText(/A run cannot release patients, so the analyst never tests it and gives no figure of its effect\./)).toBeTruthy();
    fireEvent.change(within(form).getByLabelText("Name, in your own words"), { target: { value: "Move admitted patients up to a ward" } });
    fireEvent.change(within(form).getByLabelText("Activity"), { target: { value: "civiere" } });
    fireEvent.change(within(form).getByLabelText("Patients, at most"), { target: { value: "20" } });
    fireEvent.change(within(form).getByLabelText("Time before it can apply"), { target: { value: "2" } });
    fireEvent.change(within(form).getByLabelText("Sized by"), { target: { value: "room_at_site" } });
    // No run applies it: nothing is said of a run's days, nor of a test.
    expect(within(form).queryByText(/A run counts in whole days/)).toBeNull();
    expect(within(form).queryByText(/The analyst has to call it before a test/)).toBeNull();
    expect(within(form).getByLabelText("On: the analyst may name it, with its delay")).toBeTruthy();
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.createActionType).toHaveBeenCalled());
    expect(api.createActionType).toHaveBeenCalledWith("mtl", {
      name: "Move admitted patients up to a ward",
      description: "",
      effect: "release",
      bounds: { activity: "civiere", maxPatients: 20, sites: null, measure: null },
      leadHours: 2,
      sizedBy: "room_at_site",
      approver: "",
      active: true,
    });
  });

  it("declares something the twin does not hold: what the twin lacks, a delay, an approver, and no number", async () => {
    const form = await open();
    fireEvent.change(within(form).getByLabelText("Effect"), { target: { value: "unmodelled" } });
    expect(within(form).queryByLabelText("Sized by")).toBeNull();
    expect(within(form).queryByLabelText("Activity")).toBeNull();
    fireEvent.change(within(form).getByLabelText("Name, in your own words"), { target: { value: "Call in staff for the next shift" } });
    fireEvent.change(within(form).getByLabelText("What the twin lacks to count it"), { target: { value: "It holds no roster by shift." } });
    fireEvent.change(within(form).getByLabelText("Time before it can apply"), { target: { value: "12" } });
    fireEvent.change(within(form).getByLabelText("Who can approve it"), { target: { value: "Head of the emergency department" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.createActionType).toHaveBeenCalled());
    expect(api.createActionType).toHaveBeenCalledWith("mtl", {
      name: "Call in staff for the next shift",
      description: "",
      effect: "unmodelled",
      bounds: { lacks: "It holds no roster by shift." },
      leadHours: 12,
      sizedBy: null,
      approver: "Head of the emergency department",
      active: true,
    });
  });

  it("keeps the function a type names on the list when it is gone, and says so", async () => {
    await page(list([...BUILT_IN, { ...OVERFLOW, sizedBy: "beds_gone" }]));
    fireEvent.click(within(card("Open overflow beds")).getByRole("button", { name: /Edit/ }));
    const form = screen.getByRole("form", { name: "Open overflow beds" });
    const sizedBy = within(form).getByLabelText("Sized by") as HTMLSelectElement;
    expect(sizedBy.value).toBe("beds_gone");
    expect(Array.from(sizedBy.options).at(-1)!.textContent).toBe("beds_gone (not in this project any more)");
    // The delay it was written with comes back in the unit it reads best in.
    expect((within(form).getByLabelText("Time before it can apply") as HTMLInputElement).value).toBe("2");
    expect((within(form).getByLabelText("Counted in") as HTMLSelectElement).value).toBe("days");
  });

  it("edits a type in place, and keeps what it changes", async () => {
    await page(list([...BUILT_IN, OVERFLOW]));
    fireEvent.click(within(card("Open overflow beds")).getByRole("button", { name: /Edit/ }));
    const form = screen.getByRole("form", { name: "Open overflow beds" });
    expect((within(form).getByLabelText("Effect") as HTMLSelectElement).disabled).toBe(true);
    expect((within(form).getByLabelText("Fewest units") as HTMLInputElement).value).toBe("10");
    fireEvent.change(within(form).getByLabelText("Most units"), { target: { value: "40" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.saveActionType).toHaveBeenCalled());
    const [, key, draft] = api.saveActionType.mock.calls[0]!;
    expect(key).toBe("open-overflow-beds");
    expect(draft.bounds.maxUnits).toBe(40);
    expect(draft.bounds.sites).toEqual(["site:lake"]);
  });

  it("shows the server's refusal in the form, and keeps what was typed", async () => {
    api.createActionType.mockRejectedValue(new ApiError(400, "ACTION_TYPE_INVALID", "The bounds cannot be read: maxPerDay: too big."));
    const form = await open();
    fireEvent.change(within(form).getByLabelText("Name, in your own words"), { target: { value: "Beds" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect((await within(form).findByRole("alert")).textContent).toBe("The bounds cannot be read: maxPerDay: too big.");
    expect((within(form).getByLabelText("Name, in your own words") as HTMLInputElement).value).toBe("Beds");
  });
});

describe("the analyst's tools", () => {
  it("lists each tool with what it reads and where it is offered", async () => {
    await page();
    expect(screen.getByText("3 of 3 on")).toBeTruthy();
    const search = screen.getByRole("listitem", { name: "web_search" });
    expect(within(search).getByText("A search of the web.")).toBeTruthy();
    expect(within(search).getByText("Event finder")).toBeTruthy();
    expect(within(search).getByText("Investigate")).toBeTruthy();
    expect(screen.getByText(/A project can switch one off, and the\s+analyst is then not offered it\. A reading tool of the project.s own is declared under Functions, and switched there\./)).toBeTruthy();
  });

  it("switches a tool off for the project, and reads again", async () => {
    await page();
    fireEvent.click(screen.getByRole("switch", { name: "web_search: on" }));
    await waitFor(() => expect(api.switchAnalystTool).toHaveBeenCalledWith("mtl", "web_search", false));
    await waitFor(() => expect(api.fetchAnalystTools).toHaveBeenCalledTimes(2));
  });

  it("keeps on the tools an exchange cannot do without, and says why", async () => {
    await page();
    const calc = screen.getByRole("listitem", { name: "calculate" });
    expect((within(calc).getByRole("switch") as HTMLButtonElement).disabled).toBe(true);
    expect(within(calc).getByText(/Always on\. A figure the analyst derives has to be computed by a tool\./)).toBeTruthy();
  });

  it("shows a tool the project declared with where its switch is, not as always on", async () => {
    const own: AnalystToolLine = { ...line, origin: "project", group: "Declared in this project", name: "ventilators_by_site", reads: "Ventilators by site.", where: ["ask", "options"], switchable: false, why: "It is switched on or off where it is declared, under Ontology, Functions.", on: true };
    await page(list(), [TOOLS[0]!, own]);
    const item = screen.getByRole("listitem", { name: "ventilators_by_site" });
    expect(within(item).getByText("It is switched on or off where it is declared, under Ontology, Functions.")).toBeTruthy();
    expect((within(item).getByRole("switch") as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows a tool that is off as off", async () => {
    await page(list(), [{ ...TOOLS[2]!, on: false }, TOOLS[0]!]);
    expect(screen.getByRole("switch", { name: "web_search: off" }).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText("1 of 2 on")).toBeTruthy();
  });
});

describe("reading the page", () => {
  it("asks for an environment, and says when the list cannot be read", async () => {
    render(<ActionTypesPage env={null} />);
    expect(screen.getByText("Open an environment to read its action types.")).toBeTruthy();
    cleanup();
    api.fetchActionTypes.mockRejectedValue(new ApiError(404, "ENV_NOT_FOUND", "That environment was not found."));
    api.fetchAnalystTools.mockResolvedValue({ tools: [] });
    render(<ActionTypesPage env="mtl" />);
    expect((await screen.findByRole("alert")).textContent).toBe("The action types could not be read: That environment was not found.");
  });
});

describe("what the notice buys", () => {
  const board = () => screen.getByRole("region", { name: "What the notice buys" });

  it("says that no action declares a delay, when none does", async () => {
    await page();
    expect(within(board()).getByText(/No action switched on declares a delay yet\./)).toBeTruthy();
    expect(within(board()).queryByRole("listitem")).toBeNull();
  });

  it("sets the dated actions against a peak supposed six hours ahead, and marks the peak as supposed", async () => {
    await page(list([...BUILT_IN, OVERFLOW, MOVE_UP]));
    expect(within(board()).getByText("Peak supposed")).toBeTruthy();
    expect(within(board()).getByRole("button", { name: "6 h" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(board()).getByText("With 6 hours of notice, 1 of the 2 dated actions can be in place before the peak.")).toBeTruthy();
    const rows = within(board()).getAllByRole("listitem");
    expect(rows.map((r) => r.getAttribute("data-notice-row"))).toEqual([MOVE_UP.key, OVERFLOW.key]);
    expect(rows[0]!.textContent).toContain(MOVE_UP.name);
    expect(rows[0]!.textContent).toContain("Ready 4 hours before the peak");
    expect(rows[1]!.textContent).toContain("too late");
    // The built-in types declare no delay: named, never set against the peak.
    expect(within(board()).getByText(/^No delay declared: /).textContent).toContain(BUILT_IN[0]!.name);
  });

  it("opens the whole list when the notice is long enough", async () => {
    await page(list([...BUILT_IN, OVERFLOW, MOVE_UP]));
    fireEvent.click(within(board()).getByRole("button", { name: "48 h" }));
    expect(within(board()).getByText("With 2 days of notice, all 2 dated actions can be in place before the peak.")).toBeTruthy();
    expect(within(board()).getByText("The whole list stays open from 2 days of notice.")).toBeTruthy();
    expect(within(board()).queryByText(/too late/)).toBeNull();
  });

  it("keeps how to read it behind a fold", async () => {
    await page(list([...BUILT_IN, MOVE_UP]));
    expect(within(board()).queryByText(/nothing here is forecast/)).toBeNull();
    fireEvent.click(within(board()).getByRole("button", { name: /How to read/ }));
    expect(within(board()).getByText(/nothing here is forecast/)).toBeTruthy();
  });
});
