// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { EnvObjectType } from "@/lib/platform-api";

const api = vi.hoisted(() => ({ listTwinAlertRules: vi.fn(), listTwinMetrics: vi.fn() }));
vi.mock("@/lib/platform-api", async (orig) => ({ ...(await orig<typeof import("@/lib/platform-api")>()), ...api }));

const analyst = vi.hoisted(() => ({ fetchFunctionTypes: vi.fn() }));
vi.mock("../analyst-api", async (orig) => ({ ...(await orig<typeof import("../analyst-api")>()), ...analyst }));

const models = vi.hoisted(() => ({ fetchForecastModels: vi.fn() }));
vi.mock("../forecast-models-api", async (orig) => ({ ...(await orig<typeof import("../forecast-models-api")>()), ...models }));

import { ResourcePages } from "./ManagerView";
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

describe("the Object types page", () => {
  function page(onOpenType: (name: string, target?: string) => void) {
    served();
    const noop = () => {};
    const summary = {
      types: [
        { id: "t0", name: "Region", description: null, propertyCount: 1, instanceCount: 18, dependents: 0, createdAt: "" },
        { id: "t1", name: "Installation", description: null, propertyCount: 1, instanceCount: 1590, dependents: 2, createdAt: "" },
      ],
    };
    render(
      <ResourcePages
        view="objectTypes"
        env="demo"
        openType={type}
        envInfo={null}
        environments={[]}
        summary={summary as never}
        types={[type]}
        linkTypes={[]}
        typeGroups={[]}
        healthFlags={[]}
        recentObjects={[]}
        onOpenType={onOpenType as never}
        onOpenInstance={noop}
        onNewLinkType={noop}
        onDeleteLinkType={async () => {}}
        onLinkTypeChanged={noop}
        onEnvCreated={async () => {}}
        onImported={noop}
        onError={noop}
      />,
    );
  }

  it("opens a type under the list when its row is clicked, and marks the open one", async () => {
    const onOpenType = vi.fn();
    page(onOpenType);
    const row = screen.getByText("Region").closest("tr")!;
    fireEvent.click(row);
    expect(onOpenType).toHaveBeenCalledWith("Region", "objectTypes");
    expect(screen.getByText("Installation").closest("tr")!.getAttribute("aria-selected")).toBe("true");
    expect(row.getAttribute("aria-selected")).toBe("false");
    expect(await screen.findByRole("heading", { name: "What Installation carries" })).toBeTruthy();
  });

  it("goes to the objects of a type from its count, without opening the type twice", async () => {
    const onOpenType = vi.fn();
    page(onOpenType);
    fireEvent.click(screen.getByRole("button", { name: "1,590" }));
    expect(onOpenType).toHaveBeenCalledTimes(1);
    expect(onOpenType).toHaveBeenCalledWith("Installation");
    await screen.findByRole("heading", { name: "What Installation carries" });
  });
});
