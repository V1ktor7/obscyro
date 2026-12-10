// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { PaintKey } from "./PaintKey";

afterEach(cleanup);

const OVER_100 = { op: ">" as const, threshold: 100 };

describe("the key of the colours of the map, under the badge measure of the Layers tab", () => {
  const keys = () =>
    within(screen.getByRole("list", { name: "Colour key" })).getAllByRole("listitem").map((li) => li.textContent);
  const fold = () => screen.getByRole("button", { name: /How to read/ });

  it("says where red starts with the figure of the rule, and what grey and a square are, without opening anything", () => {
    render(<PaintKey measure="Occupation des civières" rule={OVER_100} hoursAhead={0} />);
    expect(keys()).toEqual(["> 100", "approaching", "no reading", "sensor"]);
    expect(fold().getAttribute("aria-expanded")).toBe("false");
    // The sentences are not on screen until the fold is opened.
    expect(screen.queryByText(/changing the rule changes the map/)).toBeNull();
    expect(screen.queryByText(/Grey means no reading/)).toBeNull();
  });

  it("keeps the sentences one click away, the measure named", () => {
    render(<PaintKey measure="Occupation des civières" rule={OVER_100} hoursAhead={0} />);
    fireEvent.click(fold());
    expect(screen.getByText(/Red where the alert on Occupation des civières fires/)).toBeTruthy();
    expect(screen.getByText(/Grey means no reading, not a calm one/)).toBeTruthy();
    expect(screen.getByText(/its badge is Occupation des civières/)).toBeTruthy();
  });

  it("says on screen that nobody set a threshold, and judges nothing", () => {
    render(<PaintKey measure="Wait time" rule={null} hoursAhead={0} />);
    expect(keys()).toEqual(["a value, not judged", "no reading", "sensor"]);
    expect(screen.getByText("No alert rule watches this measure: no threshold to colour by.")).toBeTruthy();
  });

  it("says on screen that a map painted ahead is a forecast, and that a dimmed site keeps its last reading", () => {
    render(<PaintKey measure="Occupation des civières" rule={OVER_100} hoursAhead={24} />);
    expect(keys()).toEqual([
      "> 100",
      "approaching",
      "no reading",
      "sensor",
      "forecast 24 h from now, not a measurement",
      "dimmed · last reading",
    ]);
  });

  it("offers no approach to a rule of equality: a value is the threshold or it is not", () => {
    render(<PaintKey measure="Diversion" rule={{ ...OVER_100, op: "==" as const, threshold: 1 }} hoursAhead={0} />);
    expect(keys()).toEqual(["== 1", "no reading", "sensor"]);
  });

  it("paints each swatch with the colour the map paints, so the key and the map cannot drift apart", () => {
    const { container } = render(<PaintKey measure="Occupation des civières" rule={OVER_100} hoursAhead={0} />);
    const painted = Array.from(container.querySelectorAll<HTMLElement>('li [aria-hidden="true"]')).map(
      (s) => s.style.background,
    );
    // over, near, absent: the three fills of site-metric; the sensor swatch is an outline.
    expect(painted).toEqual(["rgb(250, 77, 86)", "rgb(241, 194, 27)", "rgb(111, 111, 111)", ""]);
  });
});
