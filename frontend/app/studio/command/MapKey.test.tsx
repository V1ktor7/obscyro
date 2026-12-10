// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { MapKey } from "./MapKey";

afterEach(cleanup);

describe("the key of the marks on the network map, at the top of the Layers tab", () => {
  const keys = () => within(screen.getByRole("list", { name: "Map key" })).getAllByRole("listitem").map((li) => li.textContent);

  it("names a site and a flow, and sends to the list of flows under it", () => {
    render(<MapKey areas={false} />);
    expect(keys()).toEqual(["site", "flow · listed below"]);
  });

  it("names an area only when a shape is drawn on the map", () => {
    render(<MapKey areas />);
    expect(keys()).toEqual(["site", "flow · listed below", "area"]);
  });

  it("is a plain list, not a bar laid on the map: it takes no room from the timeline", () => {
    const { container } = render(<MapKey areas />);
    // The bar it used to be carried the frame of an overlay and let the pointer through to nothing.
    expect(container.querySelector('[class*="pointer-events-auto"], [class*="backdrop-blur"], [class*="shadow"]')).toBeNull();
    // Each swatch is decoration: the word beside it is what is read.
    expect(container.querySelectorAll('[aria-hidden="true"]')).toHaveLength(3);
  });
});
