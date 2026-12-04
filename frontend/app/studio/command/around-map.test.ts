import { describe, expect, it } from "vitest";

import type { AroundOnMap } from "./alert-detail";
import { aroundFeatures, tagsBySite } from "./around-map";

type Place = [number, number];

const PLACES: Record<string, Place> = { hgj: [-73.63, 45.5], verdun: [-73.57, 45.46], chum: [-73.56, 45.51] };
const placeOf = (unitId: string): Place | null => PLACES[unitId] ?? null;
// A straight line in three points: enough to tell the middle from the ends.
const arc = (a: Place, b: Place): Place[] => [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], b];

const SAID: AroundOnMap = {
  from: "hgj",
  tags: [
    { unitId: "chum", text: "150% at 15:00 · no room", room: false },
    { unitId: "verdun", text: "79% at 15:00 · room for 5", room: true },
    { unitId: "cardio", text: "74% now · room for 4", room: true },
  ],
  sent: { to: "verdun", text: "5 patients" },
};

describe("what an opened alert puts on the map", () => {
  it("tags each unit around at the site the map draws for it, in the words of the list", () => {
    // The map draws sites: a unit is tagged where its site is.
    const siteOf = (unitId: string) => ({ chum: "site-chum", verdun: "site-verdun" })[unitId] ?? null;
    // A unit the map does not draw gets no tag: nothing is placed by guess.
    expect(Array.from(tagsBySite(SAID, siteOf))).toEqual([
      ["site-chum", { text: "150% at 15:00 · no room", room: false }],
      ["site-verdun", { text: "79% at 15:00 · room for 5", room: true }],
    ]);
    // Two units of one site: the nearer one speaks, and the other does not replace it.
    expect(Array.from(tagsBySite(SAID, () => "one-site"))).toEqual([["one-site", { text: "150% at 15:00 · no room", room: false }]]);
    expect(tagsBySite(null, siteOf).size).toBe(0);
  });

  it("draws the transfer picked as one line from the site to where it is counted to, and says what it carries at its middle", () => {
    const [line, label, ...more] = aroundFeatures(SAID, placeOf, arc);
    expect(more).toEqual([]);
    expect(line).toEqual({ type: "Feature", properties: { kind: "sent", label: "" }, geometry: { type: "LineString", coordinates: arc(PLACES.hgj!, PLACES.verdun!) } });
    expect(label!.properties).toEqual({ kind: "sent-label", label: "5 patients" });
    expect(label!.geometry).toEqual({ type: "Point", coordinates: [(PLACES.hgj![0] + PLACES.verdun![0]) / 2, (PLACES.hgj![1] + PLACES.verdun![1]) / 2] });
  });

  it("draws no line without a transfer picked, nor to or from a unit the map does not place", () => {
    expect(aroundFeatures({ ...SAID, sent: null }, placeOf, arc)).toEqual([]);
    expect(aroundFeatures({ ...SAID, sent: { to: "cardio", text: "4 patients" } }, placeOf, arc)).toEqual([]);
    expect(aroundFeatures({ ...SAID, from: "elsewhere" }, placeOf, arc)).toEqual([]);
    expect(aroundFeatures(null, placeOf, arc)).toEqual([]);
  });
});
