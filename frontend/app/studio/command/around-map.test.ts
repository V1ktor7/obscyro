import { describe, expect, it } from "vitest";

import type { AroundOnMap } from "./alert-detail";
import { aroundFeatures } from "./around-map";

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
  it("tags each unit around where the map draws it, in the words of the list", () => {
    const tags = aroundFeatures({ ...SAID, sent: null }, placeOf, arc);
    // A unit the map does not draw gets no tag: nothing is placed by guess.
    expect(tags.map((f) => f.properties)).toEqual([
      { kind: "tag", label: "150% at 15:00 · no room", room: 0 },
      { kind: "tag", label: "79% at 15:00 · room for 5", room: 1 },
    ]);
    expect(tags.map((f) => f.geometry)).toEqual([
      { type: "Point", coordinates: PLACES.chum },
      { type: "Point", coordinates: PLACES.verdun },
    ]);
  });

  it("draws the transfer picked as one line from the site to where it is counted to, and says what it carries at its middle", () => {
    const [, , line, label] = aroundFeatures(SAID, placeOf, arc);
    expect(line).toEqual({ type: "Feature", properties: { kind: "sent", label: "", room: 0 }, geometry: { type: "LineString", coordinates: arc(PLACES.hgj!, PLACES.verdun!) } });
    expect(label!.properties).toEqual({ kind: "sent-label", label: "5 patients", room: 0 });
    expect(label!.geometry).toEqual({ type: "Point", coordinates: [(PLACES.hgj![0] + PLACES.verdun![0]) / 2, (PLACES.hgj![1] + PLACES.verdun![1]) / 2] });
  });

  it("draws no line to or from a unit the map does not place, and nothing once the alert is closed", () => {
    expect(aroundFeatures({ ...SAID, tags: [], sent: { to: "cardio", text: "4 patients" } }, placeOf, arc)).toEqual([]);
    expect(aroundFeatures({ ...SAID, from: "elsewhere", tags: [] }, placeOf, arc)).toEqual([]);
    expect(aroundFeatures(null, placeOf, arc)).toEqual([]);
  });
});
