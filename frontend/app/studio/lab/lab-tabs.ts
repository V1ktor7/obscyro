/**
 * The lab's tabs, and how the address names one.
 *
 * The lab has no row of tabs of its own. The Studio's navigation lists them
 * above the page (`platform-nav.ts`, section "models"), each as a link to
 * `/studio/lab?tab=…`, and the page shows the one the address names. So a tab
 * that is here and not there is a tab nothing leads to: `lab-tabs.test.ts`
 * holds the two lists together.
 *
 * Kept apart from the page so it can be read and tested without it.
 *
 * The list of models comes first, and the page opens on it: it is what the
 * section is named for. The record of the forecast loops follows. The three
 * tabs where something is trained or tried by hand are the Workbench, a group
 * of its own in the navigation.
 *
 * Four tabs were removed: Causality, Signal model (ARX), Simulate vs reality
 * and Feed simulator. All four worked on data channels, and a project fed by
 * sources and syncs has none: they showed empty tables whatever was done. An
 * address that still names one of them opens the list of models, like any unknown tab.
 */

export type LabTab = "models" | "imported" | "notebook" | "forecast" | "live";

export const LAB_TABS: readonly LabTab[] = ["imported", "live", "models", "forecast", "notebook"];

/** The tab an address names. The list of models when it names none, or one that does not exist. */
export function labTabFrom(value: string | null): LabTab {
  return value && (LAB_TABS as readonly string[]).includes(value) ? (value as LabTab) : "imported";
}
