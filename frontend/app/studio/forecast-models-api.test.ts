import { afterEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), ...auth }));

import { fetchForecastOptions } from "./forecast-models-api";

afterEach(() => vi.clearAllMocks());

const UNIT = "5f0c1a3e-8b1d-4c56-9a44-0b6d2f1e7a90";
const SITE = "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d";
const AT = "2026-12-04T20:00:00.000Z";
const asked = (): string => auth.apiFetch.mock.calls[0]![0] as string;

describe("what is asked of the server to count the options on a forecast", () => {
  it("names the unit, the measure and the instant, and nothing else by default", async () => {
    auth.apiFetch.mockResolvedValue({});
    await fetchForecastOptions("mtl", UNIT, "occupancy", AT);

    expect(asked()).toBe(`/v1/ontology/mtl/forecasts/options?unit=${UNIT}&metric=occupancy&at=${encodeURIComponent(AT)}`);
  });

  it("names the site of the map when it is another object of the twin, and never the unit twice", async () => {
    auth.apiFetch.mockResolvedValue({});
    await fetchForecastOptions("mtl", UNIT, "occupancy", AT, SITE);
    expect(asked()).toContain(`&site=${SITE}`);

    auth.apiFetch.mockClear();
    await fetchForecastOptions("mtl", UNIT, "occupancy", AT, UNIT);
    expect(asked()).not.toContain("&site=");
  });

  it("names the action types the rule of an alert lists, and leaves the parameter out when it names none", async () => {
    auth.apiFetch.mockResolvedValue({});
    await fetchForecastOptions("mtl", UNIT, "occupancy", AT, undefined, undefined, ["divert-ambulances", "open-overflow-stretchers"]);
    expect(asked().endsWith(`&only=${encodeURIComponent("divert-ambulances,open-overflow-stretchers")}`)).toBe(true);

    for (const none of [undefined, null, []] as const) {
      auth.apiFetch.mockClear();
      await fetchForecastOptions("mtl", UNIT, "occupancy", AT, undefined, undefined, none);
      expect(asked()).not.toContain("only=");
    }
  });

  it("sends the scenarios and the list together", async () => {
    auth.apiFetch.mockResolvedValue({});
    await fetchForecastOptions("mtl", UNIT, "occupancy", AT, undefined, [["a", "b"], ["a"]], ["a"]);

    expect(asked()).toContain(`&sets=${encodeURIComponent("a,b|a")}`);
    expect(asked()).toContain("&only=a");
  });
});
