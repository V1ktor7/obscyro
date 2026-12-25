// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { StruckRow } from "./events-several";
import { SitesStruck, type StruckEvent } from "./SitesStruck";

/** The sites an event hits, in the timeline: how hard, what comes of it, and an order that does not move under the hand. */

const HOUR = 3_600_000;
const NOW = Date.parse("2026-12-17T15:00:00.000Z");
afterEach(cleanup);

const row = (unitId: string, state: StruckRow["state"], before: number, after: number): StruckRow => ({
  unitId,
  siteId: `site-${unitId}`,
  name: `Site ${unitId.toUpperCase()}`,
  stepMs: HOUR,
  steps: Array.from({ length: 6 }, (_, i) => ({ at: NOW + i * HOUR, before, after: i > 0 && i < 4 ? after : before, low: before - 20, high: before + 10, out: state === "out" && i > 0 && i < 4 })),
  peak: { at: NOW + HOUR, before, after },
  state,
  beyond: 0,
  problem: null,
});
const ROWS = [row("a", "out", 118, 136), row("b", "usual", 135, 140)];
const STORM: StruckEvent = { id: "e1", type: "t1", name: "Storm", amount: 15, in: "percent", change: "15% more “Patients”", from: NOW + HOUR, until: NOW + 4 * HOUR, at: { a: null, b: 5 } };
const props = {
  rows: ROWS,
  counting: false,
  failed: false,
  events: [STORM],
  now: NOW,
  hours: 48,
  held: { confidence: 99.7, days: 28 },
  format: (v: number) => `${v}%`,
  selected: "a",
  onSite: vi.fn(),
  onForce: vi.fn(),
};
const names = () => screen.getAllByRole("listitem").map((li) => within(li).getAllByRole("button")[0]!.textContent);

describe("the sites an event hits", () => {
  it("each say their worst hour, and where it is unusual", () => {
    const { container } = render(<SitesStruck {...props} />);
    const [a, b] = screen.getAllByRole("listitem");
    expect(a!.textContent).toBe("Site A15%118 → 136%unusual");
    expect(b!.textContent).toBe("Site B5%135 → 140%usual there");
    expect([a!.querySelectorAll("[data-out]").length, b!.querySelectorAll("[data-out]").length, container.querySelectorAll("[data-usual]").length]).toEqual([1, 0, 2]);
    // What it is not is said without a click; what the lines are, behind one.
    expect(screen.getByText(/A supposition, not a forecast\. No patient moves between sites\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /How to read/ }));
    expect(screen.getByText(/from its last 28 days: a value past it has less than 0\.3 in 100 to be chance/)).toBeTruthy();
  });
  it("are hit harder or less one by one, down to not at all", () => {
    const onForce = vi.fn();
    render(<SitesStruck {...props} onForce={onForce} />);
    fireEvent.click(screen.getByRole("button", { name: "Storm hits Site A harder" }));
    fireEvent.click(screen.getByRole("button", { name: "Storm hits Site A less hard" }));
    fireEvent.click(screen.getByRole("button", { name: "Take Site B out of Storm" }));
    expect(onForce.mock.calls).toEqual([["e1", "a", 20], ["e1", "a", 10], ["e1", "b", null]]);
  });
  it("keep their order while a hand is on the list, and take the new one when it leaves", () => {
    const { rerender } = render(<SitesStruck {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Storm hits Site A harder" }));
    const turned = [ROWS[1]!, ROWS[0]!];
    rerender(<SitesStruck {...props} rows={turned} />);
    expect(names()).toEqual(["Site A", "Site B"]);
    fireEvent.pointerLeave(screen.getByRole("list"));
    expect(names()).toEqual(["Site B", "Site A"]);
  });
  it("are opened alone from their name", () => {
    const onSite = vi.fn();
    render(<SitesStruck {...props} onSite={onSite} />);
    fireEvent.click(screen.getByRole("button", { name: "Site B" }));
    expect(onSite).toHaveBeenCalledWith("site-b");
  });
  it("say what could not be counted, and when nothing could", () => {
    const { rerender } = render(<SitesStruck {...props} rows={[...ROWS, { ...row("c", "unknown", 0, 0), steps: [], peak: null, problem: "Nothing is forecast there." }]} />);
    expect(screen.getByText("Not counted: Nothing is forecast there.")).toBeTruthy();
    rerender(<SitesStruck {...props} rows={null} />);
    expect(screen.getByText("Counting each site…")).toBeTruthy();
    rerender(<SitesStruck {...props} rows={null} failed />);
    expect(screen.getByText(/the server did not answer/)).toBeTruthy();
  });
  it("on the past, are an estimate of what did not happen", () => {
    render(<SitesStruck {...props} past held={null} />);
    expect(screen.getByText(/An estimate: it did not happen\./)).toBeTruthy();
  });
  it("with two events, show the force of the one that is named", () => {
    const onForce = vi.fn();
    render(<SitesStruck {...props} onForce={onForce} events={[STORM, { ...STORM, id: "e2", name: "Closure", in: "units", amount: 4, at: { b: null } }]} />);
    // The last one set is the one in hand, and it does not hit Site A.
    expect(screen.getAllByRole("listitem")[0]!.textContent).toContain("not hit");
    fireEvent.click(screen.getByRole("button", { name: "Closure hits Site B harder" }));
    fireEvent.click(within(screen.getByRole("group", { name: "The event whose force is shown" })).getByRole("button", { name: "Storm" }));
    fireEvent.click(screen.getByRole("button", { name: "Storm hits Site A harder" }));
    expect(onForce.mock.calls).toEqual([["e2", "b", 5], ["e1", "a", 20]]);
  });
});
