import { describe, expect, it, vi } from "vitest";

import { darkenImagery } from "./map-style";

/** The satellite style at night: dark imagery, and no road in the colour of an alert. */
const map = (layers: { id: string; type: string }[]) => ({ getStyle: () => ({ layers }), setPaintProperty: vi.fn() });

describe("the satellite style", () => {
  it("darkens the imagery and greys the roads, and touches neither labels nor what the page draws", () => {
    const m = map([{ id: "satellite", type: "raster" }, { id: "road-motorway-trunk", type: "line" }, { id: "road-label", type: "symbol" }, { id: "flows", type: "line" }]);
    darkenImagery(m as never);
    const touched = m.setPaintProperty.mock.calls.map((c) => `${c[0]}.${c[1]}`);
    expect(touched).toContain("satellite.raster-brightness-max");
    expect(touched).toContain("road-motorway-trunk.line-color");
    expect(touched.some((t) => /road-label|flows/.test(t))).toBe(false);
  });
  it("leaves the street style as it is", () => {
    const m = map([{ id: "road-primary", type: "line" }]);
    darkenImagery(m as never);
    expect(m.setPaintProperty).not.toHaveBeenCalled();
  });
});
