// @vitest-environment jsdom

import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { EnvObjectType } from "@/lib/platform-api";

const api = vi.hoisted(() => ({ listTwinAlertRules: vi.fn(), listTwinMetrics: vi.fn() }));
vi.mock("@/lib/platform-api", async (orig) => ({ ...(await orig<typeof import("@/lib/platform-api")>()), ...api }));

const analyst = vi.hoisted(() => ({ fetchFunctionTypes: vi.fn() }));
vi.mock("../analyst-api", async (orig) => ({ ...(await orig<typeof import("../analyst-api")>()), ...analyst }));

const models = vi.hoisted(() => ({ fetchForecastModels: vi.fn() }));
vi.mock("../forecast-models-api", async (orig) => ({ ...(await orig<typeof import("../forecast-models-api")>()), ...models }));

import { TypeCarries } from "./TypeCarries";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const type = {
  id: "t1",
  name: "Installation",
  description: null,
  nature: null,
  simRole: null,
  propertySchema: [{ key: "civieres_occupees", type: "number" }],
  createdAt: "2026-12-01T00:00:00Z",
} as unknown as EnvObjectType;

const occupancy = {
  id: "m1",
  organizationId: "o1",
  key: "occupancy",
  label: "Occupation des civières",
  objectType: "Installation",
  unit: "percent",
  numerator: { agg: "only", property: "civieres_occupees" },
  denominator: { agg: "only", property: "civieres_fonctionnelles" },
  active: true,
};

function served() {
  api.listTwinMetrics.mockResolvedValue({ metrics: [occupancy] });
  api.listTwinAlertRules.mockResolvedValue({
    rules: [{ id: "r1", environmentId: "e", unitKind: null, metric: "occupancy", op: ">", threshold: 100, severity: "critical", messageTemplate: "", recommendationTemplate: "" }],
  });
  models.fetchForecastModels.mockResolvedValue({
    models: [{ label: "Chronos-2", metric: "occupancy", state: "on_trial", standing: { shown: true } }],
    offer: {},
  });
  analyst.fetchFunctionTypes.mockResolvedValue({
    types: [{ key: "f1", label: "Infirmières nécessaires", active: true, block: "formula", config: { values: [{ name: "x", measure: "occupancy", at: "ahead" }] } }],
  });
}

describe("TypeCarries", () => {
  it("puts the properties and the measures of the type in one table, with where each value comes from", async () => {
    served();
    render(<TypeCarries env="demo" type={type} />);
    const table = await screen.findByRole("table");
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("civieres_occupees");
    expect(rows[0].textContent).toContain("Property");
    expect(rows[1].textContent).toContain("Occupation des civières");
    expect(rows[1].textContent).toContain("Computed");
    expect(rows[1].textContent).toContain("property civieres_occupees ÷ property civieres_fonctionnelles");
    expect(rows[1].textContent).toContain("Chronos-2 · shown");
  });

  it("says what rests on the type: the model, the rule and the function", async () => {
    served();
    render(<TypeCarries env="demo" type={type} />);
    const rests = await screen.findByRole("complementary", { name: "What rests on this type" });
    expect(rests.textContent).toContain("Chronos-2 · shown");
    expect(rests.textContent).toContain("as measured only");
    expect(rests.textContent).toContain("Infirmières nécessaires");
  });

  it("names a list that could not be read instead of showing it as empty", async () => {
    served();
    api.listTwinAlertRules.mockRejectedValue(new Error("down"));
    render(<TypeCarries env="demo" type={type} />);
    const rests = await screen.findByRole("complementary", { name: "What rests on this type" });
    await waitFor(() => expect(rests.textContent).toContain("Could not be read."));
    expect(rests.textContent).toContain("Chronos-2 · shown");
  });

  it("says so when the type carries nothing", async () => {
    api.listTwinMetrics.mockResolvedValue({ metrics: [] });
    api.listTwinAlertRules.mockResolvedValue({ rules: [] });
    models.fetchForecastModels.mockResolvedValue({ models: [], offer: {} });
    analyst.fetchFunctionTypes.mockResolvedValue({ types: [] });
    render(<TypeCarries env="demo" type={{ ...type, propertySchema: [] }} />);
    expect(await screen.findByText("This type declares no property, and no measure is read on it.")).toBeTruthy();
    expect(screen.getAllByText("Nothing.")).toHaveLength(3);
  });
});
