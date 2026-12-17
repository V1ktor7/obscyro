// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { DecisionLanes } from "./forecast-decisions";
import { PlanBlocks, movedTo } from "./PlanBlocks";

/** The blocks of a plan: an action is moved in time by hand, and never to before it can be ready. */

const H = 3_600_000;
const NOW = Date.parse("2026-12-17T15:00:00.000Z");
const END = NOW + 48 * H;

afterEach(cleanup);

describe("where a block goes", () => {
  const at = { from: NOW + 10 * H, until: NOW + 14 * H };
  const go = (by: number, part: "start" | "end", from = at) => movedTo(from, NOW + 3 * H, END, by, part);
  it("moves whole, by quarters of an hour, between when it can be ready and the end", () => {
    expect(go(2 * H + 5 * 60_000, "start")).toEqual({ from: NOW + 12 * H, until: NOW + 16 * H });
    expect(go(-20 * H, "start")).toEqual({ from: NOW + 3 * H, until: NOW + 7 * H });
    expect(go(100 * H, "start")).toEqual({ from: END - H, until: null });
  });
  it("is stretched by its end, an hour at least, and to the end of the forecast when pulled there", () => {
    expect(go(3 * H, "end")).toEqual({ from: at.from, until: NOW + 17 * H });
    expect(go(-10 * H, "end")).toEqual({ from: at.from, until: at.from + H });
    expect(go(60 * H, "end").until).toBeNull();
    expect(go(-30 * H, "end", { from: at.from, until: null as never })).toEqual({ from: at.from, until: NOW + 18 * H });
  });
});

describe("on the timeline", () => {
  const lanes = { picked: [], more: 0, peakX: null, scenario: "A", others: [{ key: "scenario:open", kind: "scenario", x: 170, width: 400, label: "Open", title: "Open stretchers: in scenario A.", at: { from: NOW + 10 * H, until: null, leadMs: 3 * H } }] } as unknown as DecisionLanes;
  // 480 pixels for 48 hours: ten an hour.
  const draw = () => {
    const onPlace = vi.fn();
    const { container } = render(<PlanBlocks lanes={lanes} top={0} row={25} height={21} now={NOW} start={NOW} end={END} x0={70} x1={550} onPlace={onPlace} />);
    return { onPlace, block: screen.getByRole("button"), edge: container.querySelector("[data-end]")! };
  };
  const pointer = (el: Element, type: string, clientX: number) => fireEvent(el, new MouseEvent(type, { bubbles: true, clientX, button: 0 }));
  it("is placed once, when it is let go, and says its hours and its deadline meanwhile", () => {
    const { onPlace, block } = draw();
    pointer(block, "pointerdown", 200);
    pointer(block, "pointermove", 230);
    expect(block.textContent).toMatch(/to the end · decide by \S+/);
    expect(onPlace).not.toHaveBeenCalled();
    pointer(block, "pointerup", 230);
    expect(onPlace).toHaveBeenCalledTimes(1);
    expect(onPlace).toHaveBeenCalledWith("open", { from: NOW + 13 * H, until: null });
  });
  it("is stretched by its end, and a press that moves nothing places nothing", () => {
    const { onPlace, block, edge } = draw();
    pointer(edge, "pointerdown", 550);
    pointer(edge, "pointermove", 450);
    pointer(edge, "pointerup", 450);
    expect(onPlace).toHaveBeenLastCalledWith("open", { from: NOW + 10 * H, until: NOW + 38 * H });
    pointer(block, "pointerdown", 200);
    pointer(block, "pointerup", 200);
    expect(onPlace).toHaveBeenCalledTimes(1);
  });
  it("is moved by the keyboard, and put back to as soon as it can be ready", () => {
    const { onPlace, block } = draw();
    fireEvent.keyDown(block, { key: "ArrowLeft" });
    expect(onPlace).toHaveBeenLastCalledWith("open", { from: NOW + 9 * H, until: null });
    fireEvent.keyDown(block, { key: "ArrowLeft", shiftKey: true });
    expect(onPlace).toHaveBeenLastCalledWith("open", { from: NOW + 10 * H, until: END - H });
    fireEvent.keyDown(block, { key: "Delete" });
    expect(onPlace).toHaveBeenLastCalledWith("open", null);
  });
});
