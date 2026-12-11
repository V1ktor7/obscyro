/**
 * Which sites the Network map leaves out until asked (D10).
 *
 * A twin can hold far more sites than the ones that report: in the open-data
 * project some 1,600 are drawn and about a tenth carry a reading. A grey dot
 * says "nothing to read here" — a thousand of them bury the ones that speak.
 * So a site with nothing to say is left off the map by default, and one
 * control in the Layers tab draws them all again.
 *
 * Nothing is deleted and nothing is judged: a quiet site is still in the twin,
 * in the explorer and in every count that says how many sites there are.
 */
import { siteValue } from "./site-metric";

export type QuietCandidate = {
  id: string;
  openAlertCount?: number;
  metrics?: { values?: Record<string, number | null> };
};

type Has = { has(id: string): boolean };

/**
 * The ids of the sites with nothing to show for the painted measure.
 *
 * A site speaks when it carries a reading of the measure, when a shown model
 * forecasts it, when it has an open alert, or when a drawn flow ends on it
 * (an arc must not hang in the air). When no site at all carries the measure
 * there is nothing to tell apart, and nothing is left out: an empty map would
 * read as a broken one.
 */
export function quietSiteIds(
  sites: readonly QuietCandidate[],
  opts: { metric: string; forecast: Has; flowEnds: Has },
): Set<string> {
  const quiet = new Set<string>();
  let speaking = 0;
  for (const site of sites) {
    const speaks =
      siteValue(site, opts.metric) !== null ||
      opts.forecast.has(site.id) ||
      (site.openAlertCount ?? 0) > 0 ||
      opts.flowEnds.has(site.id);
    if (speaks) speaking += 1;
    else quiet.add(site.id);
  }
  return speaking === 0 ? new Set() : quiet;
}

/**
 * The same set with the selected site taken out of it: a site someone opened
 * from the explorer or an alert stays on the map. Returns the set it was given
 * when the selection changes nothing, so the map is not rebuilt on every click.
 */
export function keepSelected(quiet: Set<string>, selectedId: string | null): Set<string> {
  if (!selectedId || !quiet.has(selectedId)) return quiet;
  const next = new Set(quiet);
  next.delete(selectedId);
  return next;
}

/** What the Layers tab writes beside the control. */
export function quietLabel(count: number): string {
  return `Show ${count.toLocaleString("en-CA")} site${count === 1 ? "" : "s"} with no reading`;
}
