import { describe, expect, it } from "vitest";
import type { TwinAlertRule, TwinMetric } from "@/lib/platform-api";
import type { PropertyDefinition } from "@/lib/property-schema";
import type { ActionType, FunctionType } from "../analyst-api";
import { carriedBy, everyText, modelSaid, originOf, restsOn, selectorText } from "./type-rests";

const metric = (over: Partial<TwinMetric>): TwinMetric => ({
  id: "m",
  organizationId: "o",
  key: "occupancy",
  label: "Occupation des civières",
  objectType: "Installation",
  unit: "percent",
  numerator: { agg: "only", property: "civieres_occupees" },
  denominator: { agg: "only", property: "civieres_fonctionnelles" },
  active: true,
  ...over,
} as TwinMetric);

const occupied = metric({ key: "occupied", label: "Civières occupées", unit: "number" as never, denominator: null });
const occupancy = metric({});
const elsewhere = metric({ key: "air", label: "Air index", objectType: "Station", denominator: null });
const retired = metric({ key: "old", label: "Old measure", active: false });

const shown = { label: "Chronos-2", metric: "occupancy", state: "on_trial" as const, standing: { shown: true } as never };
const trial = { label: "Other", metric: "occupancy", state: "on_trial" as const, standing: { shown: false } as never };
const tried = { label: "Draft", metric: "occupied", state: "tried" as const, standing: null };

const type = {
  name: "Installation",
  propertySchema: [
    { key: "civieres_occupees", type: "number", label: "Civières occupées (relevé)", unit: "civières" },
    { key: "region", type: "string" },
  ] as PropertyDefinition[],
};

describe("selectorText", () => {
  it("says what a selector reads", () => {
    expect(selectorText({ agg: "only", property: "civieres_occupees" })).toBe("property civieres_occupees");
    expect(selectorText({ agg: "sum", property: "beds", ofType: "Unit" })).toBe("sum of beds on Unit");
    expect(selectorText({ agg: "count", ofType: "Bed", inUse: true })).toBe("count of Bed in use");
    expect(selectorText({ agg: "count", ofRole: "space" })).toBe("count of space capacity");
  });
});

describe("originOf", () => {
  it("reads one property alone as measured, and anything divided or summed as computed", () => {
    expect(originOf(occupied)).toBe("measured");
    expect(originOf(occupancy)).toBe("computed");
    expect(originOf(metric({ numerator: { agg: "sum", property: "beds" }, denominator: null }))).toBe("computed");
  });
});

describe("modelSaid", () => {
  it("says how far a model has come", () => {
    expect(modelSaid(shown)).toBe("shown");
    expect(modelSaid(trial)).toBe("on trial, not shown");
    expect(modelSaid(tried)).toBe("tried on the past");
    expect(modelSaid({ state: "imported", standing: null })).toBe("imported");
  });
});

describe("carriedBy", () => {
  const rows = carriedBy(type, [occupied, occupancy, elsewhere, retired], [shown, trial, tried]);

  it("lists the properties of the type, then its measures, and leaves out another type's and a retired one", () => {
    expect(rows.map((r) => r.name)).toEqual(["Civières occupées (relevé)", "region", "Civières occupées", "Occupation des civières"]);
  });

  it("says where each value comes from", () => {
    expect(rows.map((r) => [r.origin, r.from])).toEqual([
      ["stored", "Kept on each object, as number"],
      ["stored", "Kept on each object, as string"],
      ["measured", "property civieres_occupees"],
      ["computed", "property civieres_occupees ÷ property civieres_fonctionnelles"],
    ]);
    expect(rows.map((r) => r.unit)).toEqual(["civières", null, "number", "percent"]);
  });

  it("names beside a measure every model that forecasts it, with its state", () => {
    expect(rows[3].ahead).toEqual([
      { model: "Chronos-2", said: "shown", shown: true },
      { model: "Other", said: "on trial, not shown", shown: false },
    ]);
    expect(rows[2].ahead).toEqual([{ model: "Draft", said: "tried on the past", shown: false }]);
    expect(rows[0].ahead).toEqual([]);
  });
});

describe("restsOn", () => {
  const rule = (over: Partial<TwinAlertRule>): TwinAlertRule =>
    ({ id: "r", environmentId: "e", unitKind: null, metric: "occupancy", op: ">", threshold: 100, severity: "critical", messageTemplate: "", recommendationTemplate: "", ...over }) as TwinAlertRule;
  const fn = (over: Record<string, unknown>): FunctionType =>
    ({ key: "f", label: "F", active: true, ...over }) as unknown as FunctionType;

  const rests = restsOn(
    "Installation",
    [occupied, occupancy, elsewhere],
    [rule({}), rule({ id: "r2", aheadHours: 6, unitKind: "urgence" }), rule({ id: "r3", metric: "air" })],
    [shown, tried, { label: "Air model", metric: "air", state: "on_trial", standing: null }],
    [
      fn({ label: "Count", block: "objects", config: { type: "Installation" } }),
      fn({ label: "Elsewhere", block: "aggregate", config: { type: "Station" } }),
      fn({ label: "Past", block: "history", config: { metric: "occupied" } }),
      fn({ label: "Nurses", active: false, block: "formula", config: { values: [{ name: "x", measure: "occupancy", at: "ahead" }] } }),
      fn({ label: "Unrelated", block: "formula", config: { values: [{ name: "x", assumed: 5, says: "" }] } }),
      fn({ label: "File", block: "dataset", config: {} }),
    ],
  );

  it("names the models that forecast a measure of the type", () => {
    expect(rests.forecastBy).toEqual([
      { model: "Chronos-2", measure: "Occupation des civières", said: "shown", shown: true },
      { model: "Draft", measure: "Civières occupées", said: "tried on the past", shown: false },
    ]);
  });

  it("names the rules that watch a measure of the type, with what they look at", () => {
    expect(rests.watchedBy).toHaveLength(2);
    expect(rests.watchedBy[0]).toContain("Occupation des civières");
    expect(rests.watchedBy[0]).toContain("as measured only");
    expect(rests.watchedBy[1]).toContain("6 hours ahead on a shown forecast");
    expect(rests.watchedBy[1]).toContain("urgence only");
  });

  it("names the functions that read the type or one of its measures, and says which are off", () => {
    expect(rests.readBy).toEqual(["Count", "Past", "Nurses (off)"]);
  });
});

const node = (kind: string, config: Record<string, unknown>) => ({ id: kind, kind, name: kind, x: 0, y: 0, config }) as never;

describe("what feeds a type, and what acts on it", () => {
  const action = (over: Record<string, unknown>): ActionType =>
    ({ key: "open", name: "Open overflow stretchers", effect: "capacity", bounds: { measure: "occupied" }, leadHours: 3, sizedBy: null, approver: "", active: true, ...over }) as unknown as ActionType;
  const more = {
    actions: [
      action({}),
      action({ key: "off", name: "Move patients up", bounds: { measure: "occupied" }, leadHours: null, active: false }),
      // Counted in a measure of another type, or in none: it does not act on this one.
      action({ key: "air", name: "Close a vent", bounds: { measure: "air" } }),
      action({ key: "none", name: "Call in staff", effect: "unmodelled", bounds: {} }),
    ],
    datasources: [
      { objectTypeName: "Installation", datasetId: "d1", datasetName: "MSSS — Situation horaire" },
      { objectTypeName: "Installation", datasetId: "d2", datasetName: "MSSS — M02 installations" },
      { objectTypeName: "Station", datasetId: "d3", datasetName: "RSQA — stations" },
    ],
    syncs: [
      { datasetId: "d1", name: "Urgences, horaire", status: "active", intervalSeconds: 3600 },
      { datasetId: "d3", name: "Air", status: "active", intervalSeconds: 900 },
    ],
    pipelines: [
      { name: "Urgences vers installations", status: "live" as const, nodes: [node("dataset_input", {}), node("object_output", { objectTypeName: "Installation" })] },
      // It writes another type, or a dataset: it does not build this one.
      { name: "Air vers stations", status: "live" as const, nodes: [node("object_output", { objectTypeName: "Station" })] },
      { name: "Copie", status: "draft" as const, nodes: [node("dataset_output", { objectTypeName: "Installation" })] },
    ],
  };
  const rests = restsOn("Installation", [occupied, occupancy, elsewhere], [], [], [], more);

  it("names the datasets mapped onto the type, each with the sync that refreshes it, or none", () => {
    expect(rests.fedBy).toEqual([
      { dataset: "MSSS — Situation horaire", syncs: ["Urgences, horaire · active · every hour"] },
      { dataset: "MSSS — M02 installations", syncs: [] },
    ]);
  });

  it("names the pipelines that write objects of the type, with their state", () => {
    expect(rests.builtBy).toEqual([{ pipeline: "Urgences vers installations", status: "live" }]);
  });

  it("names the action types counted in a measure of the type, with their delay and whether they are on", () => {
    expect(rests.actedOnBy).toEqual([
      { key: "open", action: "Open overflow stretchers", measure: "Civières occupées", delay: "Takes 3 hours", on: true },
      { key: "off", action: "Move patients up", measure: "Civières occupées", delay: null, on: false },
    ]);
  });

  it("lists nothing of either when the lists are not given", () => {
    const bare = restsOn("Installation", [occupied], [], [], []);
    expect(bare.fedBy).toEqual([]);
    expect(bare.builtBy).toEqual([]);
    expect(bare.actedOnBy).toEqual([]);
  });

  it("says how often a sync runs", () => {
    expect([60, 900, 3600, 7200, 86_400, 172_800, 45].map(everyText)).toEqual(["every 1 min", "every 15 min", "every hour", "every 2 hours", "every day", "every 2 days", "every 45 s"]);
  });
});
