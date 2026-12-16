// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import WorldSwitch from "./WorldSwitch";

afterEach(cleanup);

describe("the Live or Scenario switch at the head of the network map", () => {
  it("changes the mode of the one map, and leaves it for no other page", () => {
    const picked: string[] = [];
    const { rerender } = render(<WorldSwitch world="live" onPick={(w) => picked.push(w)} />);
    expect(screen.getByRole("group", { name: "What the map shows" }).textContent).toBe("LiveScenario");
    // Two buttons, the one in force pressed: nothing here is a link to another page.
    expect(screen.queryAllByRole("link")).toEqual([]);
    expect(screen.getByRole("button", { name: "Live" }).getAttribute("aria-pressed")).toBe("true");
    const scenario = screen.getByRole("button", { name: "Scenario" });
    expect(scenario.getAttribute("aria-pressed")).toBe("false");
    expect(scenario.getAttribute("title")).toMatch(/Nothing here is done\./);
    fireEvent.click(scenario);
    expect(picked).toEqual(["scenario"]);
    rerender(<WorldSwitch world="scenario" onPick={(w) => picked.push(w)} />);
    // The copy is marked in teal, never in the colour of the live network.
    expect(screen.getByRole("button", { name: "Scenario" }).className).toMatch(/bg-teal-soft/);
    expect(screen.getByRole("button", { name: "Live" }).className).not.toMatch(/bg-brand-soft/);
  });
});
