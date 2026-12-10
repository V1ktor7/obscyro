// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { TwinAlert } from "@/lib/platform-api";

import TimelineRow, { MARKS_ROOM } from "./TimelineRow";

afterEach(cleanup);

const ALERT = { id: "a1", unitInstanceId: "u1", ruleId: "r1", severity: "critical", metric: "occupancy", value: 124, message: "CHUM over capacity", recommendation: "", status: "open", createdAt: new Date().toISOString() } as TwinAlert;

/** The row as the page lays it at the bottom of the map. */
function row(open = false) {
  const { container } = render(<TimelineRow alerts={[ALERT]} feedEvents={[]} windowHours={72} onWindow={() => {}} open={open} onOpen={() => {}} series={null} investigation={null} />);
  return container.querySelector('[data-timeline-row="true"]')!;
}

describe("the row of the timeline, at the bottom of the network map", () => {
  it("holds the timeline alone, as wide as the map: the key of the map's marks is no longer in it", () => {
    const line = row();
    // One child, the bar of the timeline, and it takes the whole width of the row.
    expect(line.children).toHaveLength(1);
    const bar = line.firstElementChild!;
    expect(bar.contains(screen.getByRole("button", { name: "Event timeline" }))).toBe(true);
    expect(bar.className).toContain("w-full");
    // The row is not a line shared between two things any more.
    expect(line.className).not.toContain("gap-");
    expect(line.className).not.toContain("items-end");
    // No key of the map here: neither its words nor its list.
    expect(screen.queryByRole("list", { name: "Map key" })).toBeNull();
    for (const word of ["site", "flow · see rail", "flow · listed below", "area"]) expect(screen.queryByText(word)).toBeNull();
  });

  it("stops short of the bottom edge of the map, folded or not: the map's wordmark and attribution stay readable under it", () => {
    for (const open of [false, true]) {
      const line = row(open);
      // A margin under the bar, never a padding inside it: the strip is the map's, with nothing laid on it.
      expect(line.className.split(" ")).toContain(MARKS_ROOM);
      expect(MARKS_ROOM).toMatch(/^mb-\d+$/);
      cleanup();
    }
  });

  it("moves nothing of the map's own: no rule of the page's stylesheet touches the corners where the provider writes", () => {
    // The wordmark and the attribution stay where the provider puts them, at the bottom edge, in the strip the row leaves.
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
    expect(css).not.toContain("mapboxgl-ctrl-bottom");
  });
});
