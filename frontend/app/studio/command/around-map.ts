import type { AroundOnMap } from "./alert-detail";

// ---------------------------------------------------------------------------
// What an opened alert puts on the map. No screen here.
//
// The alert's detail lists the units around a site with the room each has at
// the hour of the forecast. The same list is written where those units are: a
// tag under each dot, in the words of the list, and one dashed line when the
// action picked is a transfer, from the site to the unit it is counted to.
//
// Nothing is computed here: the tags are what the detail already says, and the
// line joins two places the map already holds. A unit the map does not draw
// gets no tag, and a transfer to one gets no line.
// ---------------------------------------------------------------------------

type Place = [number, number];

/** What a site says under its dot: the phrase of its row in the list, and whether it has room. */
export interface SiteTag {
  text: string;
  room: boolean;
  /** An event hits it: ringed, and in red once it leaves what is usual there. */
  ring?: "hit" | "out";
}

/**
 * The tags of the units around, by the site the map draws for each. A unit the
 * map draws nowhere has none. Two units of one site: the nearer one speaks,
 * since the list comes nearest first.
 */
export function tagsBySite(said: AroundOnMap | null, siteOf: (unitId: string) => string | null): Map<string, SiteTag> {
  const tags = new Map<string, SiteTag>();
  for (const t of said?.tags ?? []) {
    const site = siteOf(t.unitId);
    if (site !== null && !tags.has(site)) tags.set(site, { text: t.text, room: t.room });
  }
  return tags;
}

export interface AroundFeature {
  type: "Feature";
  /** `sent`: the line of the transfer picked. `sent-label`: what that line carries. */
  properties: { kind: "sent" | "sent-label"; label: string };
  geometry: { type: "Point"; coordinates: Place } | { type: "LineString"; coordinates: Place[] };
}

/**
 * The line of the transfer picked in an opened alert, and what it carries.
 * `placeOf` gives where the map draws a unit, or null when it draws none;
 * `arc` is the curve the map draws between two places.
 */
export function aroundFeatures(said: AroundOnMap | null, placeOf: (unitId: string) => Place | null, arc: (a: Place, b: Place) => Place[]): AroundFeature[] {
  if (!said?.sent) return [];
  const from = placeOf(said.from);
  const to = placeOf(said.sent.to);
  if (!from || !to) return [];
  const line = arc(from, to);
  return [
    { type: "Feature", properties: { kind: "sent", label: "" }, geometry: { type: "LineString", coordinates: line } },
    // What the line carries is written at its middle, where it is furthest from both sites.
    { type: "Feature", properties: { kind: "sent-label", label: said.sent.text }, geometry: { type: "Point", coordinates: line[Math.floor(line.length / 2)]! } },
  ];
}
