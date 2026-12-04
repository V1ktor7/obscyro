// ---------------------------------------------------------------------------
// The name of a site on the map. No screen here: only what is shown and when.
//
// A label per site is what made the map unreadable, so a name appears under
// the pointer and nowhere else. One exception: the selected site keeps its
// name, because it is what the inspector beside the map is about.
//
// A marker is built once and outlives a change of selection. Its name was only
// set when the pointer came or went, so the site picked before kept its label
// and the one just picked from a list showed none. This puts it right whenever
// the selection changes.
// ---------------------------------------------------------------------------

/** The attribute a marker carries: the site it stands for. */
export const SITE_ID = "siteId";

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
