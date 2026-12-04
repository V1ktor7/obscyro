// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { OverlayPanel } from "./map-overlay";

afterEach(cleanup);

const panel = (open: boolean, className?: string) => (
  <OverlayPanel title="Layers" meta="occupancy" open={open} onToggle={() => {}} className={className}>
    <p>What the map colours</p>
  </OverlayPanel>
);

const section = () => screen.getByRole("button", { name: /^Layers/ }).closest("section")!;

describe("a panel laid over a map", () => {
  it("keeps its title bar whole when folded, whatever the panels beside it hold", () => {
    // jsdom lays nothing out: what can be held here is the rule the browser
    // applies. A folded panel that may shrink is squeezed to an empty strip as
    // soon as an open panel in the same column is taller than the column.
    render(panel(false));
    expect(section().className).toContain("shrink-0");
    expect(screen.queryByText("What the map colours")).toBeNull();
  });

  it("gives way when open, and scrolls inside itself", () => {
    render(panel(true));
    expect(section().className).not.toContain("shrink-0");
    expect(section().className).toContain("min-h-0");
    expect(screen.getByText("What the map colours").parentElement!.className).toContain("overflow-y-auto");
  });

  it("leaves the last word to the page that places it", () => {
    render(panel(false, "shrink"));
    expect(section().className).not.toContain("shrink-0");
  });
});
