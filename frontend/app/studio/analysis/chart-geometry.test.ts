import { describe, expect, it } from "vitest";

import { formatValue, niceTicks, scaleFor } from "./chart-geometry";

/**
 * A chart that is wrong does not throw. It draws.
 *
 * Every case here produced either a misleading picture or an invisible one, and
 * none of them would have appeared in a log.
 */

describe("the vertical scale", () => {
  it("starts a bar chart at zero", () => {
    // 40 next to 20 has to look twice as long. An axis cropped to 19-41 makes
    // a 5% difference look like a doubling, which is the oldest misleading
    // chart there is.
    const s = scaleFor([20, 40], true);
    expect(s.min).toBe(0);
    expect(s.norm(20)).toBeCloseTo(0.5, 5);
  });

  it("lets a line sit above zero, and says that it does", () => {
    // Forcing zero flattens a real movement between 1900 and 1990 into a
    // straight line. The flag is what lets the axis admit the crop.
    const s = scaleFor([1900, 1990], false);
    expect(s.min).toBe(1900);
    expect(s.zeroBased).toBe(false);
  });

  it("keeps negative values visible on a zero-based scale", () => {
    const s = scaleFor([-5, 10], true);
    expect(s.min).toBe(-5);
    expect(s.max).toBe(10);
  });

  it("does not divide by zero on a flat series", () => {
    // Every value 227. Without the guard the range is zero, every point is
    // NaN, and the path disappears from the document with no error — a blank
    // card that reads as "no data" when the truth is "nothing changed".
    const s = scaleFor([227, 227, 227], false);
    expect(Number.isFinite(s.norm(227))).toBe(true);
    expect(s.max).toBeGreaterThan(s.min);
  });

  it("handles a series that is flat at zero", () => {
    const s = scaleFor([0, 0], false);
    expect(Number.isFinite(s.norm(0))).toBe(true);
    expect(s.max).toBeGreaterThan(s.min);
  });

  it("survives an empty series", () => {
    expect(Number.isFinite(scaleFor([], false).norm(3))).toBe(true);
  });

  it("ignores a non-finite value rather than poisoning the range", () => {
    const s = scaleFor([10, NaN, 20], true);
    expect(s.max).toBe(20);
    expect(Number.isFinite(s.norm(10))).toBe(true);
  });
});

describe("axis ticks", () => {
  it("lands on round numbers", () => {
    // 0, 4713.4, 9426.8 is arithmetically correct and unreadable.
    const ticks = niceTicks(scaleFor([0, 18000], true));
    expect(ticks.every((t) => t % 1000 === 0)).toBe(true);
  });

  it("leaves no floating point dust on the axis", () => {
    for (const t of niceTicks(scaleFor([0, 1], true))) {
      expect(String(t)).not.toMatch(/00000|99999/);
    }
  });

  it("returns something for a flat scale rather than an empty axis", () => {
    expect(niceTicks(scaleFor([5, 5], false)).length).toBeGreaterThan(0);
  });

  it("stays inside the scale", () => {
    const s = scaleFor([3, 97], false);
    for (const t of niceTicks(s)) {
      expect(t).toBeGreaterThanOrEqual(s.min);
      expect(t).toBeLessThanOrEqual(s.max);
    }
  });
});

describe("what a reader sees", () => {
  it("does not print a mean to fourteen decimals", () => {
    expect(formatValue(33.66666666666667)).toBe("33,7");
  });

  it("rounds a large number rather than pretending to precision", () => {
    expect(formatValue(1984.4)).toMatch(/1\s?984/);
  });

  it("says nothing rather than NaN", () => {
    expect(formatValue(NaN)).toBe("—");
  });
});
