/**
 * The basemap every Studio map draws on.
 *
 * One place for the token and the styles, so Units and Scenarios cannot drift
 * apart: a reader moving from one tab to the other should see the same globe.
 */
export const MAPBOX_TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN ?? "";

// Mapbox's own dark basemap: grey land on darker water, close to the Studio's
// ground (Gray 100), so the cells, the flow arcs and the site markers are the
// only saturated things on screen. Everything drawn on a map (ramps, halos,
// outlines) is chosen for this ground: a light basemap would need them redone.
export const STYLE_STANDARD = "mapbox://styles/mapbox/dark-v11";
export const STYLE_SATELLITE = "mapbox://styles/mapbox/satellite-streets-v12";

/** A map opens on the whole globe, turned towards the network, and stays there. */
export const GLOBE_ZOOM = 1.6;

/**
 * The satellite imagery at night: nearly grey, and dark enough for the panels
 * and the marks laid on it to be what one reads. Called each time a style is
 * loaded; the dark street style has neither imagery nor bright roads, and is left
 * as it is.
 */
export function darkenImagery(map: Pick<mapboxgl.Map, "getStyle" | "setPaintProperty">): void {
  const layers = map.getStyle()?.layers ?? [];
  if (!layers.some((l) => l.type === "raster")) return;
  for (const layer of layers) {
    // Roads come in orange and yellow, the colours of an alert: here they are grey.
    if (layer.type === "line" && /road|bridge|tunnel|motorway/.test(layer.id)) {
      map.setPaintProperty(layer.id, "line-color", /case/.test(layer.id) ? "#0b0d0c" : /motorway|trunk|major/.test(layer.id) ? "#8c9590" : "#5a635e");
      continue;
    }
    if (layer.type !== "raster") continue;
    map.setPaintProperty(layer.id, "raster-saturation", -0.72);
    map.setPaintProperty(layer.id, "raster-brightness-max", 0.5);
    map.setPaintProperty(layer.id, "raster-contrast", 0.18);
  }
}
