import type { AroundOnMap } from "./alert-detail";

// ---------------------------------------------------------------------------
// What an opened alert puts on the map. No screen here.
//
// The alert's detail lists the units around a site with the room each has at
// the hour of the forecast. The same list is drawn where those units are: a
// tag under each, in the words of the list, and one dashed line when the
// action picked is a transfer, from the site to the unit it is counted to.
//
// Nothing is computed here: the tags are what the detail already says, and the
// line joins two places the map already holds. A unit with no place on the map
// gets no tag, and a transfer to one gets no line.
// ---------------------------------------------------------------------------

type Place = [number, number];

export interface AroundFeature {
  type: "Feature";
  /** `tag`: a unit around. `sent`: the line of the transfer picked. `sent-label`: what that line carries. `room` is 1 when the unit has room. */
  properties: { kind: "tag" | "sent" | "sent-label"; label: string; room: 0 | 1 };
  geometry: { type: "Point"; coordinates: Place } | { type: "LineString"; coordinates: Place[] };
}

/**
 * The features of the units around an opened alert. `placeOf` gives where the
 * map draws a unit, or null when it draws none; `arc` is the curve the map
 * draws between two places.
 */
export function aroundFeatures(said: AroundOnMap | null, placeOf: (unitId: string) => Place | null, arc: (a: Place, b: Place) => Place[]): AroundFeature[] {
  if (!said) return [];
  const features: AroundFeature[] = [];
  for (const t of said.tags) {
    const at = placeOf(t.unitId);
    if (at) features.push({ type: "Feature", properties: { kind: "tag", label: t.text, room: t.room ? 1 : 0 }, geometry: { type: "Point", coordinates: at } });
  }
  const from = placeOf(said.from);
  const to = said.sent ? placeOf(said.sent.to) : null;
  if (said.sent && from && to) {
    const line = arc(from, to);
    features.push({ type: "Feature", properties: { kind: "sent", label: "", room: 0 }, geometry: { type: "LineString", coordinates: line } });
    // What the line carries is written at its middle, where it is furthest from both sites.
    features.push({ type: "Feature", properties: { kind: "sent-label", label: said.sent.text, room: 0 }, geometry: { type: "Point", coordinates: line[Math.floor(line.length / 2)]! } });
  }
  return features;
}
