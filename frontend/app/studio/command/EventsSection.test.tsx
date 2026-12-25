// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { EventsRead } from "../events-api";
import { EventsSection } from "./EventsSection";

afterEach(cleanup);

const NOW = Date.parse("2026-12-17T15:00:00.000Z");
const READ: EventsRead = {
  types: [
    { id: "t1", name: "Closure", description: null, changes: { measure: "places", label: "Places", way: "takes", in: "units" }, stated: "example", problem: null },
    { id: "t2", name: "Storm", description: null, changes: null, stated: null, problem: "Its type does not say what it changes: it is drawn, and not counted." },
  ],
  events: [{ id: "o1", type: "t1", title: "Works", about: null, start: "2026-12-20T08:00:00Z", end: "2026-12-23T08:00:00Z", where: null, amount: 6 }],
  capped: false,
};
const props = { read: READ, failed: false, events: [], said: null, notCounted: false, now: NOW, onAdd: vi.fn(), onAmount: vi.fn(), onRemove: vi.fn() };

describe("what hits", () => {
  it("offers the types that can be counted and what was written down, and says why the others are not", () => {
    const onAdd = vi.fn();
    const { container } = render(<EventsSection {...props} onAdd={onAdd} />);
    expect(Array.from(container.querySelectorAll("li[draggable=true]")).map((l) => l.textContent)).toEqual(["Closurefewer “Places”", expect.stringMatching(/^Works6 fewer “Places” · .*3 d$/)]);
    fireEvent.click(screen.getByRole("button", { name: /^Works/ }));
    expect(onAdd).toHaveBeenCalledWith("event:o1");
    fireEvent.click(screen.getByRole("button", { name: /How an event is counted/ }));
    expect(screen.getByText(/does not say what it changes/)).toBeTruthy();
  });
  it("asks how much, and says whose number it is", () => {
    const onAmount = vi.fn();
    const base = { type: "t1", name: "Closure", from: NOW, until: null };
    const { rerender } = render(<EventsSection {...props} events={[{ ...base, id: "e1", amount: null }]} onAmount={onAmount} />);
    expect(screen.getByText(/until then it is not counted/)).toBeTruthy();
    const input = screen.getByRole("spinbutton", { name: "How much Closure changes" });
    fireEvent.change(input, { target: { value: "12" } });
    fireEvent.blur(input);
    expect(onAmount).toHaveBeenCalledWith("e1", 12);
    rerender(<EventsSection {...props} events={[{ ...base, id: "e1", amount: 12 }, { ...base, id: "e2", amount: 6, like: "Works" }]} said={[{ type: "t1", name: "Closure", problem: null }, { type: "t1", name: "Closure", problem: "It would end before it starts." }]} />);
    expect(screen.getByText("A supposition: the number is yours")).toBeTruthy();
    expect(screen.getByText("It would end before it starts.")).toBeTruthy();
  });
  it("is spread from the site on screen to all of them, to a group, or by hand on the map", () => {
    const [onSpread, onPick] = [vi.fn(), vi.fn()];
    const event = { id: "e1", type: "t1", name: "Closure", from: NOW, until: null, amount: 12, at: { a: null } };
    const where = { unit: "a", all: ["a", "b", "c"], groups: [{ by: "health_region", groups: [{ name: "North", units: ["a", "b"] }, { name: "South", units: ["c"] }] }], picking: null, onSpread, onPick };
    const { rerender } = render(<EventsSection {...props} events={[event]} where={where} />);
    expect(screen.getByText("Hits 1 site")).toBeTruthy();
    expect(screen.getByRole("button", { name: "This site" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "All 3" }));
    fireEvent.change(screen.getByRole("combobox", { name: "A group of sites Closure hits" }), { target: { value: "0:0" } });
    fireEvent.click(screen.getByRole("button", { name: "Pick on the map" }));
    expect(onSpread.mock.calls).toEqual([["e1", ["a", "b", "c"]], ["e1", ["a", "b"]]]);
    expect(onPick).toHaveBeenCalledWith("e1");
    // Where it stands is read back from the sites it hits, whichever way they were picked.
    rerender(<EventsSection {...props} events={[{ ...event, at: { b: 3, a: null } }]} where={{ ...where, picking: "e1" }} />);
    expect(screen.getByText("Hits 2 sites")).toBeTruthy();
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("0:0");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onPick).toHaveBeenLastCalledWith(null);
  });
  it("puts what the server said of the site on screen beside the events that hit it", () => {
    const base = { type: "t1", name: "Closure", from: NOW, until: null, amount: 12 };
    const where = { unit: "a", all: ["a", "b"], groups: [], picking: null, onSpread: vi.fn(), onPick: vi.fn() };
    render(<EventsSection {...props} events={[{ ...base, id: "e1", at: { b: null } }, { ...base, id: "e2", at: { a: null } }]} said={[{ type: "t1", name: "Closure", problem: "It would end before it starts." }]} where={where} />);
    const cards = screen.getAllByRole("group", { name: "Event: Closure" });
    expect(cards.map((c) => /would end before/.test(c.textContent ?? ""))).toEqual([false, true]);
  });
  it("with no type, leads to where one is declared, and shows no example", () => {
    render(<EventsSection {...props} read={{ types: [], events: [], capped: false }} />);
    expect(screen.getByRole("link", { name: "Declare one in Ontology" }).getAttribute("href")).toBe("/studio/manager?view=objectTypes");
    expect(screen.queryByRole("button", { name: "Add an event" })).toBeNull();
  });
});
