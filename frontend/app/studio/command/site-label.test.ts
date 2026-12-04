// @vitest-environment jsdom

import { describe, expect, it } from "vitest";

import { SITE_ID, nameSelected } from "./site-label";

function marker(id: string, shown = false): HTMLElement {
  const el = document.createElement("div");
  el.dataset[SITE_ID] = id;
  el.innerHTML = `<div class="site-dot"></div><div class="site-name" style="display:${shown ? "block" : "none"}">${id}</div>`;
  return el;
}
const shown = (el: HTMLElement): boolean => el.querySelector<HTMLElement>(".site-name")!.style.display === "block";

describe("the name of a site on the map", () => {
  it("stays on the selected site, and on no other", () => {
    // The site picked before still shows its name; the one picked from a list never had the pointer over it.
    const markers = [marker("hgj", true), marker("verdun"), marker("chum")];
    nameSelected(markers, "verdun");
    expect(markers.map(shown)).toEqual([false, true, false]);
    expect(markers.map((m) => m.style.zIndex)).toEqual(["", "2", ""]);

    nameSelected(markers, "chum");
    expect(markers.map(shown)).toEqual([false, false, true]);
    expect(markers.map((m) => m.style.zIndex)).toEqual(["", "", "2"]);
  });

  it("leaves no name when nothing is selected, and skips a marker with no label", () => {
    const bare = document.createElement("div");
    bare.dataset[SITE_ID] = "bare";
    const markers = [marker("hgj", true), bare];
    nameSelected(markers, null);
    expect(shown(markers[0]!)).toBe(false);
    nameSelected(markers, "bare");
    expect(bare.style.zIndex).toBe("2");
    expect(shown(markers[0]!)).toBe(false);
  });
});
