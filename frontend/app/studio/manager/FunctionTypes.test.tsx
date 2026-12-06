// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/auth";

import type { FunctionOffer, FunctionType, FunctionTypeList } from "../analyst-api";

const api = vi.hoisted(() => ({
  fetchFunctionTypes: vi.fn(),
  createFunctionType: vi.fn(),
  saveFunctionType: vi.fn(),
  removeFunctionType: vi.fn(),
  tryFunctionType: vi.fn(),
  fetchDeclaredActionTypes: vi.fn(),
}));
vi.mock("../analyst-api", async (orig) => ({ ...(await orig<typeof import("../analyst-api")>()), ...api }));

import { FunctionTypesPage } from "./FunctionTypes";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

const OFFER: FunctionOffer = {
  objectTypes: [
    { name: "Ventilator", properties: ["site", "status", "Flow"] },
    { name: "Bed", properties: ["state", "staffed"] },
  ],
  metrics: [{ key: "occupancy", label: "Occupancy" }],
  datasets: [{ id: "d1", name: "Surgeries by period", slug: "surgeries", columns: ["period", "waiting", "region"] }],
};

const BY_SITE: FunctionType = {
  key: "ventilators_available_by_site",
  label: "Ventilators available by site",
  description: "The ventilators that are free, at each site.",
  inputs: [{ name: "site", kind: "text", required: false, says: "The site's name.", min: null, max: null, choices: [] }],
  active: true,
  missing: null,
  block: "aggregate",
  config: { type: "Ventilator", where: [{ property: "status", equals: { value: "available" } }], agg: "count", property: null, groupBy: { value: "site" }, as: "ventilators_available" },
};
const KEPT: FunctionType = {
  key: "occupancy_kept",
  label: "Occupancy kept at a unit",
  description: "What the twin kept of the occupancy of a unit.",
  inputs: [
    { name: "unit", kind: "text", required: true, says: "The unit's name.", min: null, max: null, choices: [] },
    { name: "hours", kind: "number", required: true, says: "The window.", min: 1, max: 72, choices: [] },
  ],
  active: false,
  missing: "The twin keeps no measure named “occupancy” over time.",
  block: "history",
  config: { metric: "occupancy", unit: { input: "unit" }, hours: { input: "hours" } },
};

/** A formula that follows a forecast, with a number nobody measured. */
const NURSES: FunctionType = {
  key: "nurses_needed",
  label: "Nurses needed, evening shift",
  description: "The nurses the forecast occupancy calls for.",
  inputs: [
    { name: "site", kind: "text", required: true, says: "The site, by its name.", min: null, max: null, choices: [] },
    { name: "hours_ahead", kind: "number", required: true, says: "How many hours ahead of now.", min: 0, max: 336, choices: [] },
  ],
  active: true,
  missing: null,
  block: "formula",
  config: {
    values: [
      { name: "occupancy_ahead", measure: "occupancy", at: "ahead" },
      { name: "patients_per_nurse", assumed: 5, says: "1 nurse for 5 patients" },
    ],
    expression: "ceil(occupancy_ahead / patients_per_nurse)",
    as: "nurses",
    unit: { input: "site" },
    hoursAhead: { input: "hours_ahead" },
  },
};

const list = (types: FunctionType[] = [], over: Partial<FunctionTypeList> = {}): FunctionTypeList => ({ types, unreadable: [], offer: OFFER, ...over });
async function page(l: FunctionTypeList = list(), onChanged?: () => void) {
  api.fetchFunctionTypes.mockResolvedValue(l);
  render(<FunctionTypesPage env="mtl" onChanged={onChanged} />);
  await screen.findByRole("button", { name: "Add a function" });
}
const card = (name: string) => screen.getByRole("listitem", { name });
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });

beforeEach(() => {
  // No action type names a function, unless a test says otherwise.
  api.fetchDeclaredActionTypes.mockResolvedValue([]);
  api.saveFunctionType.mockResolvedValue({});
  api.createFunctionType.mockResolvedValue({});
  api.removeFunctionType.mockResolvedValue(undefined);
});

describe("the function types of a project", () => {
  it("says a project declared none, and that the analyst keeps the tools of the code", async () => {
    await page();
    expect(screen.getByText(/This project declared none: the analyst has the tools of the code, listed below\./)).toBeTruthy();
    expect(screen.getByText(/It only\s+reads, and nothing written here is run as code\./)).toBeTruthy();
    expect(screen.queryAllByRole("listitem").length).toBe(0);
  });

  it("asks for an environment, and says when the list could not be read", async () => {
    const { unmount } = render(<FunctionTypesPage env={null} />);
    expect(screen.getByText("Open an environment to read its function types.")).toBeTruthy();
    expect(api.fetchFunctionTypes).not.toHaveBeenCalled();
    unmount();

    api.fetchFunctionTypes.mockRejectedValue(new ApiError(500, "INTERNAL", "The database did not answer."));
    render(<FunctionTypesPage env="mtl" />);
    expect((await screen.findByRole("alert")).textContent).toBe("The function types could not be read: The database did not answer.");
  });

  it("shows a declared tool: its name for the analyst, its block, what it reads and what it is given", async () => {
    await page(list([BY_SITE, KEPT], { unreadable: ["Old shape"] }));
    const own = card("Ventilators available by site");
    expect(within(own).getByText("Count or total")).toBeTruthy();
    expect(within(own).getByText("ventilators_available_by_site")).toBeTruthy();
    expect(within(own).getByText("The ventilators that are free, at each site.")).toBeTruthy();
    expect(within(own).getByText("Counts the Ventilator where status is “available”, by site.")).toBeTruthy();
    expect(within(own).getByText("Given: site (text, optional)")).toBeTruthy();
    expect(within(own).getByRole("switch").getAttribute("aria-checked")).toBe("true");

    // One that is off and cannot run says both, with what is missing.
    const kept = card("Occupancy kept at a unit");
    expect(within(kept).getByRole("switch").getAttribute("aria-checked")).toBe("false");
    expect(within(kept).getByText("Switched off: the analyst is not offered it. It can still be tried.")).toBeTruthy();
    expect(within(kept).getByRole("alert").textContent).toBe("Cannot run on this project. The twin keeps no measure named “occupancy” over time.");
    expect(within(kept).getByText("Given: unit (text) · hours (number from 1 to 72)")).toBeTruthy();

    // A stored row that can no longer be read is named, not hidden.
    expect(screen.getByText(/One stored tool can no longer be read and is not offered to the analyst:\s+Old shape\./)).toBeTruthy();
  });

  it("switches a tool off by writing it again as it was declared, then reads the list again", async () => {
    const onChanged = vi.fn();
    await page(list([BY_SITE]), onChanged);
    fireEvent.click(within(card("Ventilators available by site")).getByRole("switch"));
    await waitFor(() => expect(api.saveFunctionType).toHaveBeenCalledTimes(1));
    expect(api.saveFunctionType).toHaveBeenCalledWith("mtl", "ventilators_available_by_site", {
      label: BY_SITE.label,
      description: BY_SITE.description,
      inputs: BY_SITE.inputs,
      block: "aggregate",
      config: BY_SITE.config,
      active: false,
    });
    await waitFor(() => expect(api.fetchFunctionTypes).toHaveBeenCalledTimes(2));
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("removes a tool only once a person confirmed, and says why when the server refuses", async () => {
    await page(list([BY_SITE]));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(within(card("Ventilators available by site")).getByRole("button", { name: "Remove" }));
    expect(confirm.mock.calls[0]![0]).toMatch(/Remove the tool “Ventilators available by site”\? The analyst will no longer be offered it\./);
    expect(api.removeFunctionType).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    api.removeFunctionType.mockRejectedValue(new ApiError(404, "NOT_FOUND", "That function type is not in this project."));
    fireEvent.click(within(card("Ventilators available by site")).getByRole("button", { name: "Remove" }));
    expect((await screen.findByRole("alert")).textContent).toBe("That function type is not in this project.");
    expect(api.removeFunctionType).toHaveBeenCalledWith("mtl", "ventilators_available_by_site");
  });
});

describe("declaring a tool", () => {
  it("says what to correct, and sends nothing until it is", async () => {
    await page();
    fireEvent.click(screen.getByRole("button", { name: "Add a function" }));
    const form = screen.getByRole("form", { name: "New function" });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    const problems = within(form).getByRole("alert");
    expect(within(problems).getByText("Give the tool a name, in your own words.")).toBeTruthy();
    expect(within(problems).getByText("Pick the object type it counts.")).toBeTruthy();
    expect(api.createFunctionType).not.toHaveBeenCalled();
  });

  it("builds a count by group from what the project holds, with a filter taken from an input", async () => {
    const onChanged = vi.fn();
    await page(list(), onChanged);
    fireEvent.click(screen.getByRole("button", { name: "Add a function" }));
    const form = screen.getByRole("form", { name: "New function" });
    const f = within(form);

    type(f.getByPlaceholderText("Ventilators available by site"), "Ventilators available by site");
    type(f.getByPlaceholderText(/The ventilators that are free, at each site\./), "The ventilators that are free, at each site.");

    fireEvent.click(f.getByRole("button", { name: "Add an input" }));
    type(f.getByLabelText("Input 1: name"), "site");
    type(f.getByLabelText("Input 1: what it is for"), "The site's name.");
    fireEvent.click(f.getByRole("checkbox", { name: "required" }));

    // The object types are the project's own, and their properties follow the pick.
    const picker = f.getByLabelText("Object type") as HTMLSelectElement;
    expect(Array.from(picker.options).map((o) => o.textContent)).toEqual(["pick an object type…", "Ventilator", "Bed"]);
    type(picker, "Ventilator");

    fireEvent.click(f.getByRole("button", { name: "Add a filter" }));
    expect(Array.from((f.getByLabelText("Filter 1: on") as HTMLSelectElement).options).map((o) => o.textContent)).toEqual(["pick…", "site", "status", "Flow"]);
    type(f.getByLabelText("Filter 1: on"), "status");
    type(f.getByLabelText("Filter 1: value"), "available");
    fireEvent.click(f.getByRole("button", { name: "Add a filter" }));
    type(f.getByLabelText("Filter 2: on"), "site");
    type(f.getByLabelText("Filter 2: taken from"), "site");
    // A filter that takes an input has no value to write.
    expect(f.queryByLabelText("Filter 2: value")).toBeNull();

    // A count is grouped by where each object stands, or by a property of the type.
    expect(Array.from((f.getByRole("combobox", { name: "By group" }) as HTMLSelectElement).options).map((o) => o.textContent)).toEqual([
      "No group: one value",
      "by the unit each is attached to",
      "by the site each stands at",
      "by site",
      "by status",
      "by Flow",
    ]);
    type(f.getByRole("combobox", { name: "By group" }), "=site");
    type(f.getByPlaceholderText("ventilators_available"), "ventilators_available");

    fireEvent.click(f.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.createFunctionType).toHaveBeenCalledTimes(1));
    expect(api.createFunctionType).toHaveBeenCalledWith("mtl", {
      label: "Ventilators available by site",
      description: "The ventilators that are free, at each site.",
      inputs: [{ name: "site", kind: "text", required: false, says: "The site's name.", min: null, max: null, choices: [] }],
      block: "aggregate",
      config: {
        type: "Ventilator",
        where: [
          { property: "status", equals: { value: "available" } },
          { property: "site", equals: { input: "site" } },
        ],
        agg: "count",
        property: null,
        groupBy: { value: "site" },
        as: "ventilators_available",
      },
      active: true,
    });
    await waitFor(() => expect(screen.queryByRole("form", { name: "New function" })).toBeNull());
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("keeps the form open and shows the server's sentence when it refuses", async () => {
    await page(list([BY_SITE]));
    api.saveFunctionType.mockRejectedValue(new ApiError(400, "BAD_REQUEST", "The filter on “ward” names a property the type Ventilator does not declare."));
    fireEvent.click(within(card("Ventilators available by site")).getByRole("button", { name: "Edit" }));
    const form = screen.getByRole("form", { name: "Ventilators available by site" });
    // A tool that exists keeps its block.
    expect((within(form).getByRole("combobox", { name: "Block" }) as HTMLSelectElement).disabled).toBe(true);
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect((await within(form).findByRole("alert")).textContent).toBe("The filter on “ward” names a property the type Ventilator does not declare.");
    expect(api.saveFunctionType).toHaveBeenCalledWith("mtl", "ventilators_available_by_site", expect.objectContaining({ block: "aggregate", config: BY_SITE.config, active: true }));
    expect(screen.getByRole("form", { name: "Ventilators available by site" })).toBeTruthy();
  });

  it("offers the measures the twin keeps and the project's datasets, each for its block", async () => {
    await page();
    fireEvent.click(screen.getByRole("button", { name: "Add a function" }));
    const f = within(screen.getByRole("form", { name: "New function" }));

    type(f.getByRole("combobox", { name: "Block" }), "history");
    expect(Array.from((f.getByRole("combobox", { name: "Measure" }) as HTMLSelectElement).options).map((o) => o.textContent)).toEqual(["pick a measure…", "Occupancy"]);
    expect(f.getByText(/nothing is known before the history started\./)).toBeTruthy();

    type(f.getByRole("combobox", { name: "Block" }), "dataset");
    type(f.getByRole("combobox", { name: "Dataset" }), "surgeries");
    expect(f.getByRole("checkbox", { name: "period" })).toBeTruthy();
    expect(f.getByRole("checkbox", { name: "waiting" })).toBeTruthy();

    type(f.getByRole("combobox", { name: "Block" }), "formula");
    expect(f.getByText(/A value that is missing\s+stops the formula: nothing stands in for it\./)).toBeTruthy();
  });

  it("declares a formula that follows a forecast: a reading, a forecast, and a number said to be assumed", async () => {
    await page();
    fireEvent.click(screen.getByRole("button", { name: "Add a function" }));
    const form = screen.getByRole("form", { name: "New function" });
    const f = within(form);
    type(f.getByPlaceholderText("Ventilators available by site"), "Nurses needed, evening shift");
    type(f.getByRole("combobox", { name: "Block" }), "formula");
    type(f.getByPlaceholderText(/The ventilators that are free/), "The nurses the forecast occupancy calls for, at one nurse for five patients.");

    // Nothing is asked about a site or an hour while the formula only counts objects.
    fireEvent.click(f.getByRole("button", { name: "Add a value" }));
    expect(f.queryByRole("combobox", { name: "Site: taken from" })).toBeNull();

    // A value that reads a measure: the site is set up as an input, without a word typed.
    type(f.getByLabelText("Value 1: name"), "occupancy_ahead");
    type(f.getByRole("combobox", { name: "Value 1: what it stands for" }), "measure");
    expect(Array.from((f.getByRole("combobox", { name: "Value 1: measure" }) as HTMLSelectElement).options).map((o) => o.textContent)).toEqual(["pick a measure…", "Occupancy"]);
    type(f.getByRole("combobox", { name: "Value 1: measure" }), "occupancy");
    expect((f.getByRole("combobox", { name: "Site: taken from" }) as HTMLSelectElement).value).toBe("site");
    expect(f.queryByRole("combobox", { name: "Hours ahead: taken from" })).toBeNull();
    // As a model forecasts it: the distance ahead is set up the same way, and the form says what that makes of the result.
    type(f.getByRole("combobox", { name: "Value 1: read when" }), "ahead");
    expect((f.getByRole("combobox", { name: "Hours ahead: taken from" }) as HTMLSelectElement).value).toBe("@hours_ahead");
    expect(f.getByText(/may only write 0, 1, 2, 10, 100, 1000\./)).toBeTruthy();
    expect(f.getByText(/A formula that reads a forecast gives a forecast, with a range/)).toBeTruthy();
    expect((f.getByLabelText("Input 1: name") as HTMLInputElement).value).toBe("site");
    expect((f.getByLabelText("Input 2: name") as HTMLInputElement).value).toBe("hours_ahead");

    // A number nobody measured is written with what it stands for.
    fireEvent.click(f.getByRole("button", { name: "Add a value" }));
    type(f.getByLabelText("Value 2: name"), "patients_per_nurse");
    type(f.getByRole("combobox", { name: "Value 2: what it stands for" }), "assumed");
    type(f.getByLabelText("Value 2: the number assumed"), "5");
    fireEvent.click(f.getByRole("button", { name: "Save" }));
    expect(within(form).getByRole("alert").textContent).toContain("Say what the assumed value “patients_per_nurse” stands for");
    expect(api.createFunctionType).not.toHaveBeenCalled();
    type(f.getByLabelText("Value 2: what the number stands for"), "1 nurse for 5 patients");

    type(f.getByPlaceholderText("round(closed / (closed + staffed) * 100, 1)"), "ceil(occupancy_ahead / patients_per_nurse)");
    type(f.getByPlaceholderText("beds_closed_pct"), "nurses");
    fireEvent.click(f.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.createFunctionType).toHaveBeenCalledTimes(1));
    expect(api.createFunctionType).toHaveBeenCalledWith(
      "mtl",
      expect.objectContaining({
        label: "Nurses needed, evening shift",
        block: "formula",
        inputs: [
          { name: "site", kind: "text", required: true, says: "The site, by its name.", min: null, max: null, choices: [] },
          { name: "hours_ahead", kind: "number", required: true, says: "How many hours ahead of now.", min: 0, max: 336, choices: [] },
        ],
        config: {
          values: [
            { name: "occupancy_ahead", measure: "occupancy", at: "ahead" },
            { name: "patients_per_nurse", assumed: 5, says: "1 nurse for 5 patients" },
          ],
          expression: "ceil(occupancy_ahead / patients_per_nurse)",
          as: "nurses",
          unit: { input: "site" },
          hoursAhead: { input: "hours_ahead" },
        },
      }),
    );
  });

  it("says on its card where a formula over measures reads, and what it assumed", async () => {
    const nurses: FunctionType = {
      key: "nurses_needed",
      label: "Nurses needed, evening shift",
      description: "The nurses the forecast occupancy calls for.",
      inputs: [
        { name: "site", kind: "text", required: true, says: "The site, by its name.", min: null, max: null, choices: [] },
        { name: "hours_ahead", kind: "number", required: true, says: "How many hours ahead of now.", min: 0, max: 336, choices: [] },
      ],
      active: true,
      missing: null,
      block: "formula",
      config: {
        values: [
          { name: "occupancy_ahead", measure: "occupancy", at: "ahead" },
          { name: "patients_per_nurse", assumed: 5, says: "1 nurse for 5 patients" },
        ],
        expression: "ceil(occupancy_ahead / patients_per_nurse)",
        as: "nurses",
        unit: { input: "site" },
        hoursAhead: { input: "hours_ahead" },
      },
    };
    await page(list([nurses]));
    expect(
      within(card("Nurses needed, evening shift")).getByText(
        "Computes ceil(occupancy_ahead / patients_per_nurse), from occupancy_ahead, patients_per_nurse. Read at the input site, as many hours ahead of now as hours_ahead says: occupancy_ahead is occupancy as a shown model forecasts it. Assumed: patients_per_nurse = 5 (1 nurse for 5 patients).",
      ),
    ).toBeTruthy();
    // Opened to be edited, it shows each value as what it stands for.
    fireEvent.click(within(card("Nurses needed, evening shift")).getByRole("button", { name: "Edit" }));
    const f = within(screen.getByRole("form", { name: "Nurses needed, evening shift" }));
    expect((f.getByRole("combobox", { name: "Value 1: what it stands for" }) as HTMLSelectElement).value).toBe("measure");
    expect((f.getByRole("combobox", { name: "Value 2: what it stands for" }) as HTMLSelectElement).value).toBe("assumed");
    expect((f.getByLabelText("Value 2: what the number stands for") as HTMLInputElement).value).toBe("1 nurse for 5 patients");
    expect((f.getByRole("combobox", { name: "Hours ahead: taken from" }) as HTMLSelectElement).value).toBe("@hours_ahead");
  });
});

describe("trying a declared tool", () => {
  it("runs it once with what a person gives, and shows what the analyst would read", async () => {
    await page(list([KEPT]));
    api.tryFunctionType.mockResolvedValue({ ok: true, result: { unit: "CHUM", readings: 3, last: 137 }, ms: 42 });
    fireEvent.click(within(card("Occupancy kept at a unit")).getByRole("button", { name: "Try" }));
    const trial = screen.getByRole("form", { name: "Try Occupancy kept at a unit" });
    expect(within(trial).getByText("No model is called, and nothing is kept.")).toBeTruthy();
    type(within(trial).getByLabelText("unit"), "CHUM");
    type(within(trial).getByLabelText("hours"), "48");
    fireEvent.click(within(trial).getByRole("button", { name: "Run it once" }));

    await within(trial).findByText("What the analyst would read · 42 ms");
    // A number goes as a number: the tool's own bounds are the server's to hold.
    expect(api.tryFunctionType).toHaveBeenCalledWith("mtl", "occupancy_kept", { unit: "CHUM", hours: 48 });
    expect(trial.querySelector("pre")!.textContent).toBe(JSON.stringify({ unit: "CHUM", readings: 3, last: 137 }, null, 2));
  });

  it("shows a refusal in the words the analyst would be told", async () => {
    await page(list([KEPT]));
    api.tryFunctionType.mockResolvedValue({ ok: false, refused: "hours has to be at most 72.", ms: 1 });
    fireEvent.click(within(card("Occupancy kept at a unit")).getByRole("button", { name: "Try" }));
    const trial = screen.getByRole("form", { name: "Try Occupancy kept at a unit" });
    fireEvent.click(within(trial).getByRole("button", { name: "Run it once" }));
    expect((await within(trial).findByRole("status")).textContent).toBe("Refused, as the analyst would be told: hours has to be at most 72.");
    expect(api.tryFunctionType).toHaveBeenCalledWith("mtl", "occupancy_kept", {});
  });

  it("shows what a formula returned as a person reads it: the result, then each name with what it rests on", async () => {
    await page(list([NURSES]));
    api.tryFunctionType.mockResolvedValue({
      ok: true,
      ms: 12,
      result: {
        nurses: 6,
        nurses_low: 4,
        nurses_high: 8,
        is: "a forecast, not a measurement: it rests on what a model forecasts",
        for: "2026-12-04T20:00:00.000Z",
        site: "Hôpital de Verdun",
        rests_on: [
          { name: "functional", is: "measured", measure: "functional", value: 26, read_seconds_ago: 3700 },
          { name: "occupancy_ahead", is: "forecast", measure: "occupancy", value: 79, low: 54, high: 105, model: "Chronos-2", made_at: "2026-12-04T12:29:00.000Z" },
          { name: "patients_per_nurse", is: "assumed", value: 5, says: "1 nurse for 5 patients" },
        ],
      },
    });
    fireEvent.click(within(card("Nurses needed, evening shift")).getByRole("button", { name: "Try" }));
    const trial = within(screen.getByRole("form", { name: "Try Nurses needed, evening shift" }));
    fireEvent.click(trial.getByRole("button", { name: "Run it once" }));

    const result = within(await trial.findByRole("group", { name: "The result" }));
    expect(result.getByText("6")).toBeTruthy();
    expect(result.getByText(/^Hôpital de Verdun · for .+ · from 4 to 8$/)).toBeTruthy();
    // The result says what it is before anything else does.
    expect(result.getAllByText("Forecast").length).toBe(2);
    const names = within(result.getByRole("list", { name: "What it rests on" })).getAllByRole("listitem");
    expect(names.map((li) => li.textContent)).toEqual([
      "functional26Measured read 1 h ago",
      expect.stringMatching(/^occupancy_ahead79Forecast 54 to 105 · Chronos-2, made .+$/),
      "patients_per_nurse5Assumed 1 nurse for 5 patients",
    ]);
    expect(result.getByText("A result that rests on a forecast is a forecast. It is never shown as measured.")).toBeTruthy();
    expect(result.getByText("A number nobody measured is part of it: the result holds as far as that assumption does.")).toBeTruthy();
    // What the analyst would read is still there, whole.
    expect(trial.getByText("What the analyst would read · 12 ms")).toBeTruthy();
  });

  it("shows only what the analyst would read when the result does not say what it rests on", async () => {
    await page(list([KEPT]));
    api.tryFunctionType.mockResolvedValue({ ok: true, result: { unit: "CHUM", readings: 3 }, ms: 4 });
    fireEvent.click(within(card("Occupancy kept at a unit")).getByRole("button", { name: "Try" }));
    const trial = within(screen.getByRole("form", { name: "Try Occupancy kept at a unit" }));
    fireEvent.click(trial.getByRole("button", { name: "Run it once" }));
    await trial.findByText("What the analyst would read · 4 ms");
    expect(trial.queryByRole("group", { name: "The result" })).toBeNull();
  });

  it("closes the trial, and opens beside the list rather than inside a card", async () => {
    await page(list([KEPT]));
    expect(screen.getByText("Choose a function to change it or to try it, or add one.")).toBeTruthy();
    fireEvent.click(within(card("Occupancy kept at a unit")).getByRole("button", { name: "Try" }));
    const trial = screen.getByRole("form", { name: "Try Occupancy kept at a unit" });
    expect(card("Occupancy kept at a unit").contains(trial)).toBe(false);
    expect(screen.queryByText("Choose a function to change it or to try it, or add one.")).toBeNull();

    fireEvent.click(within(trial).getByRole("button", { name: "Close the trial" }));
    expect(screen.queryByRole("form", { name: "Try Occupancy kept at a unit" })).toBeNull();
  });
});

describe("the functions of a project, by what uses them", () => {
  const ROOM: FunctionType = {
    ...NURSES,
    key: "room_at_the_receiving_site",
    label: "Room at the receiving site",
    description: "Stretchers a site is forecast to have free at the hour aimed at.",
    config: {
      values: [
        { name: "functional", measure: "functional", at: "latest" },
        { name: "occupancy_ahead", measure: "occupancy", at: "ahead" },
      ],
      expression: "functional * (100 - occupancy_ahead) / 100",
      as: "stretchers_free",
      unit: { input: "site" },
      hoursAhead: { input: "hours_ahead" },
    },
  };
  const sizedBy = (name: string, key: string | null) => ({ name, sizedBy: key });

  it("lists each function once, under what it is used by, in the order: an action, a forecast, the analyst", async () => {
    api.fetchDeclaredActionTypes.mockResolvedValue([sizedBy("Divert ambulances to a site with room", "room_at_the_receiving_site"), sizedBy("Open overflow stretchers", null)]);
    await page(list([BY_SITE, NURSES, ROOM]));

    const groups = within(screen.getByRole("region", { name: "Functions" })).getAllByRole("group");
    expect(groups.map((g) => g.getAttribute("aria-label"))).toEqual(["Size an action", "Follow a forecast", "Read by the analyst"]);
    const inGroup = (name: string) => within(screen.getByRole("group", { name })).getAllByRole("listitem").filter((li) => li.getAttribute("aria-label")).map((li) => li.getAttribute("aria-label"));
    // A function an action names is listed there, even though it also reads a forecast.
    expect(inGroup("Size an action")).toEqual(["Room at the receiving site"]);
    expect(inGroup("Follow a forecast")).toEqual(["Nurses needed, evening shift"]);
    expect(inGroup("Read by the analyst")).toEqual(["Ventilators available by site"]);
    expect(screen.getByText("3")).toBeTruthy();
  });

  it("says on a card what the function is used by, its formula, and what it assumes", async () => {
    api.fetchDeclaredActionTypes.mockResolvedValue([sizedBy("Divert ambulances to a site with room", "room_at_the_receiving_site")]);
    await page(list([BY_SITE, NURSES, ROOM]));

    const usedBy = (name: string) => within(within(card(name)).getByRole("list", { name: "What it is used by" })).getAllByRole("listitem").map((li) => li.textContent);
    expect(usedBy("Room at the receiving site")).toEqual([
      "Used by the action « Divert ambulances to a site with room ».",
      "Follows the forecast of Occupancy: read on the Network page, under “What follows”.",
      "Also a reading tool of the analyst.",
    ]);
    expect(usedBy("Nurses needed, evening shift")).toEqual(["Follows the forecast of Occupancy: read on the Network page, under “What follows”.", "Also a reading tool of the analyst."]);
    expect(usedBy("Ventilators available by site")).toEqual(["A reading tool of the analyst."]);

    // The formula is written as it is, and an assumed number is a tag on the card.
    expect(within(card("Room at the receiving site")).getByText("functional * (100 - occupancy_ahead) / 100")).toBeTruthy();
    expect(within(card("Nurses needed, evening shift")).getByText("Assumed · patients_per_nurse = 5")).toBeTruthy();
    expect(within(card("Room at the receiving site")).queryByText(/^Assumed ·/)).toBeNull();
  });

  it("still lists the functions when the action types cannot be read, and says what it cannot say", async () => {
    api.fetchDeclaredActionTypes.mockRejectedValue(new Error("no action types"));
    await page(list([BY_SITE]));

    expect(within(card("Ventilators available by site")).getByText("The action types could not be read, so it is not said here whether an action is sized by it.")).toBeTruthy();
    expect(within(card("Ventilators available by site")).getByText("A reading tool of the analyst.")).toBeTruthy();
  });

  it("says, before removing a function, which action is left without a figure", async () => {
    api.fetchDeclaredActionTypes.mockResolvedValue([sizedBy("Divert ambulances to a site with room", "room_at_the_receiving_site")]);
    await page(list([ROOM]));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(within(card("Room at the receiving site")).getByRole("button", { name: "Remove" }));

    expect(confirm.mock.calls[0]![0]).toMatch(/The action « Divert ambulances to a site with room » is sized by it and will have no figure\.$/);
    expect(api.removeFunctionType).not.toHaveBeenCalled();
  });

  it("keeps the card in the list while it is edited, marked, with the form beside it", async () => {
    await page(list([BY_SITE]));
    fireEvent.click(within(card("Ventilators available by site")).getByRole("button", { name: "Edit" }));

    expect(within(card("Ventilators available by site")).getByText("Being edited")).toBeTruthy();
    const form = screen.getByRole("form", { name: "Ventilators available by site" });
    expect(card("Ventilators available by site").contains(form)).toBe(false);
    fireEvent.click(within(form).getByRole("button", { name: "Cancel" }));
    expect(within(card("Ventilators available by site")).queryByText("Being edited")).toBeNull();
  });

  it("shows the form and the trial of the same function together, each kept apart", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await page(list([BY_SITE]));
    fireEvent.click(within(card("Ventilators available by site")).getByRole("button", { name: "Edit" }));
    fireEvent.click(within(card("Ventilators available by site")).getByRole("button", { name: "Try" }));

    expect(screen.getByRole("form", { name: "Ventilators available by site" })).toBeTruthy();
    expect(screen.getByRole("form", { name: "Try Ventilators available by site" })).toBeTruthy();
    // Two siblings with one key would let React mix them up.
    expect(errors.mock.calls.some((c) => String(c[0]).includes("same key"))).toBe(false);
  });
});
