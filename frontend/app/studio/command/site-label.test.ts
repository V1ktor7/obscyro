// @vitest-environment jsdom

import { describe, expect, it } from "vitest";

import { SITE_ID, nameSelected, tagAround } from "./site-label";

function marker(id: string, shown = false): HTMLElement {
  const el = document.createElement("div");
  el.dataset[SITE_ID] = id;
  el.innerHTML = `<div class="site-dot"></div><div class="site-name" style="display:${shown ? "block" : "none"}">${id}</div><div class="site-tag" style="display:none"></div>`;
  return el;
}
const shown = (el: HTMLElement): boolean => el.querySelector<HTMLElement>(".site-name")!.style.display === "block";

const tagOf = (el: HTMLElement) => {
  const tag = el.querySelector<HTMLElement>(".site-tag")!;
  return tag.style.display === "block" ? tag.textContent : null;
};

describe("what the units around an opened alert say under their dots", () => {
  const TAGS = new Map([
    ["verdun", { text: "79% at 15:00 · room for 5", room: true }],
    ["chum", { text: "150% at 15:00 · no room", room: false }],
  ]);

  it("writes a tag on each site that has one, green where there is room, and raises it under the selected site", () => {
    const markers = [marker("hgj"), marker("verdun"), marker("chum"), marker("lasalle")];
    nameSelected(markers, "hgj");
    tagAround(markers, TAGS);
    expect(markers.map(tagOf)).toEqual([null, "79% at 15:00 · room for 5", "150% at 15:00 · no room", null]);
    const colour = (el: HTMLElement) => el.querySelector<HTMLElement>(".site-tag")!.style.color;
    expect(colour(markers[1]!)).not.toBe(colour(markers[2]!));
    // The selected site stays on top; a tagged one is above the rest.
    expect(markers.map((m) => m.style.zIndex)).toEqual(["2", "1", "1", ""]);
  });

  it("takes the tags down when the alert closes, and leaves the selected site on top", () => {
    const markers = [marker("hgj"), marker("verdun")];
    nameSelected(markers, "hgj");
    tagAround(markers, TAGS);
    tagAround(markers, new Map());
    expect(markers.map(tagOf)).toEqual([null, null]);
    expect(markers.map((m) => m.style.zIndex)).toEqual(["2", ""]);
    // A selected site that is also one around keeps its place on top, with its tag.
    nameSelected(markers, "verdun");
    tagAround(markers, TAGS);
    expect([markers[1]!.style.zIndex, tagOf(markers[1]!)]).toEqual(["2", "79% at 15:00 · room for 5"]);
    // A marker built without a tag is left alone.
    const bare = document.createElement("div");
    bare.dataset[SITE_ID] = "verdun";
    tagAround([bare], TAGS);
    expect(bare.style.zIndex).toBe("");
  });
});

describe("the sites an event hits", () => {
  it("are ringed whether or not there is room for a figure, and are no longer once it is gone", () => {
    const markers = [marker("a"), marker("b"), marker("c")];
    const dot = (el: HTMLElement) => el.querySelector<HTMLElement>(".site-dot")!.style.outline;
    tagAround(markers, new Map([["a", { text: "136%", room: false, ring: "out" as const }], ["b", { text: "", room: false, ring: "hit" as const }]]));
    expect(markers.map(tagOf)).toEqual(["136%", null, null]);
    expect([dot(markers[0]!) !== "", dot(markers[1]!) !== "", dot(markers[2]!)]).toEqual([true, true, ""]);
    expect(dot(markers[0]!)).not.toBe(dot(markers[1]!));
    tagAround(markers, new Map());
    expect(markers.map(dot)).toEqual(["", "", ""]);
  });
});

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
