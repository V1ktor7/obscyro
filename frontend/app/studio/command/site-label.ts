// ---------------------------------------------------------------------------
// The name of a site on the map, and what it says under its dot. No screen
// here: only what is shown and when.
//
// A label per site is what made the map unreadable, so a name appears under
// the pointer and nowhere else. One exception: the selected site keeps its
// name, because it is what the inspector beside the map is about.
//
// A marker is built once and outlives a change of selection. Its name was only
// set when the pointer came or went, so the site picked before kept its label
// and the one just picked from a list showed none. This puts it right whenever
// the selection changes.
//
// A second exception, while an alert is open: the units around its site carry
// a tag under their dot, in the words of the alert's list (D10). It is written
// in the marker, not on the map's canvas: the dots of a dense city would cover
// a label drawn under them.
//
// A third, in Scenario mode: every site an event hits is ringed, in orange, or
// in red once it leaves what is usual there, and says what it comes to.
// ---------------------------------------------------------------------------

/** The attribute a marker carries: the site it stands for. */
export const SITE_ID = "siteId";

// The dark values of `ok-ink` and `ink-muted`: a marker is built outside the theme's classes.
const ROOM = "#8fe09b";
const NO_ROOM = "#c9d0cb";
// Those of `warn` and `danger`, and of their inks.
const RING = { hit: { line: "#f5a04a", ink: "#f9c98f" }, out: { line: "#ff4a3d", ink: "#ffb4aa" } } as const;

/**
 * Shows the name of the selected site and hides every other one. The selected
 * marker is raised above its neighbours, so that its name is not covered.
 */
export function nameSelected(markers: readonly HTMLElement[], selectedId: string | null): void {
  for (const el of markers) {
    const on = selectedId !== null && el.dataset[SITE_ID] === selectedId;
    const name = el.querySelector<HTMLElement>(".site-name");
    if (name) name.style.display = on ? "block" : "none";
    el.style.zIndex = on ? "2" : "";
  }
}

/**
 * Writes a tag under the dot of each site that has one, and takes it down from
 * every other: green where there is room, grey otherwise. A tagged marker is
 * raised above the untagged ones, and stays under the selected one. Called
 * after `nameSelected`, which decides which marker is on top.
 */
export function tagAround(markers: readonly HTMLElement[], tags: ReadonlyMap<string, { text: string; room: boolean; ring?: "hit" | "out" }>): void {
  for (const el of markers) {
    const said = tags.get(el.dataset[SITE_ID] ?? "") ?? null;
    const tag = el.querySelector<HTMLElement>(".site-tag");
    if (tag) {
      tag.textContent = said ? said.text : "";
      tag.style.display = said?.text ? "block" : "none";
      tag.style.color = said?.ring ? RING[said.ring].ink : said?.room ? ROOM : NO_ROOM;
    }
    const dot = el.querySelector<HTMLElement>(".site-dot");
    if (dot) {
      dot.style.outline = said?.ring ? `2px solid ${RING[said.ring].line}` : "";
      dot.style.outlineOffset = said?.ring ? "3px" : "";
    }
    if (el.style.zIndex !== "2") el.style.zIndex = said && tag ? "1" : "";
  }
}
