// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ listTwinMetrics: vi.fn() }));
vi.mock("@/lib/platform-api", async (orig) => ({ ...(await orig<typeof import("@/lib/platform-api")>()), ...api }));

import type { PropertyDefinition } from "@/lib/property-schema";
import type { EventCapability } from "../events-api";
import { EventCapabilityEditor, fromLocalInput, toLocalInput, withNeeds } from "./EventCapability";

afterEach(cleanup);

const sum = { ofType: "R", agg: "sum", property: "p" };
function Editor({ seen }: { seen: (v: EventCapability | null, rows: PropertyDefinition[]) => void }) {
  const [rows, setRows] = useState<PropertyDefinition[]>([{ key: "start", type: "string", label: "Begins" }]);
  const [value, setValue] = useState<EventCapability | null>(null);
  seen(value, rows);
  return <EventCapabilityEditor env="p" rows={rows} value={value} onChange={setValue} onAddProperties={(more) => setRows((r) => [...r, ...more])} />;
}

it("a type becomes an event with the properties it has, and adds the ones it lacks in one click", async () => {
  api.listTwinMetrics.mockResolvedValue({ metrics: [{ key: "places", label: "Places", numerator: sum }, { key: "use", label: "Use", numerator: sum, denominator: sum }] });
  const seen = vi.fn();
  render(<Editor seen={seen} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Its objects are events" }));
  // Only a measure that is a count can be changed by so many.
  await screen.findByRole("option", { name: "Places" });
  expect(screen.queryByRole("option", { name: "Use" })).toBeNull();
  fireEvent.change(screen.getByRole("combobox", { name: "What it changes" }), { target: { value: "places" } });
  fireEvent.click(screen.getByRole("button", { name: "Add the properties an event needs" }));
  const [value, rows] = seen.mock.calls.at(-1)!;
  expect(value).toEqual({ title: "name", about: null, start: "start", end: "end", where: "place", changes: { measure: "places", way: "takes", in: "units", amount: "amount" }, stated: null });
  expect(rows.map((r: PropertyDefinition) => [r.key, r.type])).toEqual([["start", "string"], ["name", "string"], ["end", "string"], ["place", "string"], ["amount", "number"]]);
  expect(withNeeds(value, rows).add).toEqual([]);
});

it("a moment is picked on the clock of the person, and kept with its own", () => {
  const iso = new Date(2026, 11, 20, 8, 30).toISOString();
  expect(toLocalInput(iso)).toBe("2026-12-20T08:30");
  expect(fromLocalInput("2026-12-20T08:30")).toBe(iso);
  expect([toLocalInput("2026-12-20"), toLocalInput("soon"), fromLocalInput("")]).toEqual(["2026-12-20T00:00", "", ""]);
});
