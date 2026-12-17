// @vitest-environment jsdom

import { act, cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TwinNetworkSite } from "@/lib/platform-api";

import { SiteCards } from "./SiteCards";
import { HoverChoice } from "./SiteHover";
import { dragged, endDrag, putOn, startDrag, useDrop } from "./drag";
import { newWidget, placeSite, type CardsWidget } from "./site-cards";
import { MAP_MEASURE } from "./site-hover";

/** Drag and drop: a place takes what it says it takes, and what a drop does can be read back. */

const carry = () => ({ dataTransfer: { setData: vi.fn(), effectAllowed: "" } });
const dragTo = (from: Element, to: Element) => {
  fireEvent.dragStart(from, carry());
  fireEvent.dragOver(to);
  fireEvent.drop(to);
  fireEvent.dragEnd(from);
};

afterEach(() => {
  cleanup();
  act(() => endDrag());
});

describe("a place", () => {
  function Place({ onDrop }: { onDrop: (id: string) => void }) {
    const drop = useDrop((d) => d.kind === "site", (d) => onDrop(d.id));
    return (
      <>
        <p {...dragged({ kind: "site", id: "a", label: "A site" })}>site</p>
        <p {...dragged({ kind: "action", id: "b", label: "An action" })}>action</p>
        <div data-testid="place" data-ready={drop.ready} data-over={drop.over} {...drop.props} />
      </>
    );
  }
  it("lights up for what it takes, takes it once, and leaves the rest alone", () => {
    const onDrop = vi.fn();
    render(<Place onDrop={onDrop} />);
    const place = screen.getByTestId("place");
    fireEvent.dragStart(screen.getByText("site"), carry());
    expect([place.dataset.ready, place.dataset.over]).toEqual(["true", "false"]);
    fireEvent.dragOver(place);
    expect(place.dataset.over).toBe("true");
    fireEvent.drop(place);
    expect(onDrop).toHaveBeenCalledWith("a");
    expect(place.dataset.ready).toBe("false");
    // The browser is told it may not be dropped here: the event is left as it came.
    fireEvent.dragStart(screen.getByText("action"), carry());
    const over = createEvent.dragOver(place);
    fireEvent(place, over);
    expect(over.defaultPrevented).toBe(false);
    fireEvent.drop(place);
    expect(onDrop).toHaveBeenCalledTimes(1);
  });
  it("takes a site of the map, which the page does not draw itself", () => {
    const onDrop = vi.fn();
    render(<Place onDrop={onDrop} />);
    act(() => startDrag({ dataTransfer: null }, { kind: "site", id: "m", label: "M" }));
    fireEvent.drop(screen.getByTestId("place"));
    expect(onDrop).toHaveBeenCalledWith("m");
  });
});

describe("an order", () => {
  it("puts an item where another stands, from before or from after it, or from outside", () => {
    expect([putOn(["a", "b", "c"], "a", "c"), putOn(["a", "b", "c"], "c", "a"), putOn(["a", "b"], "x", "b"), putOn(["a", "b"], "a", "a")]).toEqual([["b", "c", "a"], ["c", "a", "b"], ["a", "x", "b"], ["a", "b"]]);
  });
  it("turns a group into sites chosen by hand, and grows it until it is full", () => {
    const w = newWidget();
    expect(placeSite(w, ["a", "b", "c", "d"], "a", "b")).toMatchObject({ order: "chosen", ids: ["b", "a", "c", "d"], most: 4 });
    expect(placeSite(w, ["a", "b", "c", "d"], "x", null)).toMatchObject({ ids: ["a", "b", "c", "d", "x"], most: 6 });
    const full = ["a", "b", "c", "d", "e", "f", "g", "h"];
    expect(placeSite(w, full, "x", null)).toBe(w);
    expect(placeSite(w, full, "h", "a").ids[0]).toBe("h");
  });
});

describe("on the page", () => {
  const site = (id: string, occ: number) => ({ id, name: `Hospital ${id}`, contributingUnits: [], metrics: { values: { occ } } }) as unknown as TwinNetworkSite;
  const OCC = { key: "occ", label: "Occupancy", unit: "percent" as const };
  it("moves a card, and takes one from another group", () => {
    const seen = vi.fn();
    function Cards() {
      const [widgets, setWidgets] = useState<CardsWidget[]>([{ ...newWidget(), order: "highest", most: 2 }, { ...newWidget("w2"), order: "lowest", most: 2 }]);
      return <SiteCards env={null} sites={[site("A", 90), site("B", 80), site("C", 10), site("D", 20)]} map={{ measure: OCC, rule: null, forecasts: new Map() }} measures={[]} rules={[]} widgets={widgets} onWidgets={(w) => { setWidgets(w); seen(w); }} selectedId={null} now={0} onPick={vi.fn()} />;
    }
    render(<Cards />);
    const card = (id: string) => screen.getByRole("button", { name: new RegExp(`Hospital ${id}`) });
    dragTo(card("A"), card("B"));
    expect(seen.mock.lastCall![0][0]).toMatchObject({ order: "chosen", ids: ["B", "A"] });
    dragTo(card("C"), card("B"));
    expect(seen.mock.lastCall![0][0]).toMatchObject({ ids: ["C", "B", "A"], most: 4 });
    // The other group keeps its own.
    expect(seen.mock.lastCall![0][1]).toMatchObject({ order: "lowest" });
    // A whole group, by its title.
    const [one, two] = screen.getAllByRole("region");
    dragTo(two!.querySelector("[draggable]")!, one!);
    expect(seen.mock.lastCall![0].map((w: CardsWidget) => w.id)).toEqual(["w2", "first"]);
  });
  it("puts the figures of the hover card in order", () => {
    const onKeys = vi.fn();
    render(<HoverChoice keys={[MAP_MEASURE, "wait"]} map={OCC} offered={[OCC, { key: "wait", label: "Waiting", unit: "count" }, { key: "in", label: "Present", unit: "count" }]} onKeys={onKeys} />);
    const row = (name: RegExp) => screen.getByRole("checkbox", { name }).parentElement!;
    dragTo(row(/Waiting/), row(/The one on the map/));
    expect(onKeys).toHaveBeenLastCalledWith(["wait", MAP_MEASURE]);
    dragTo(row(/Present/), row(/Waiting/));
    expect(onKeys).toHaveBeenLastCalledWith([MAP_MEASURE, "in", "wait"]);
  });
});
