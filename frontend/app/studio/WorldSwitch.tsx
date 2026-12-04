"use client";

/**
 * Live or Scenario: which world the map in front of you shows.
 *
 * Live is the network as it stands now, with its alerts and what a model
 * forecasts. Scenario is the same map with a what-if set on it.
 *
 * On the Network page the two are one map: the switch changes its mode and
 * stays on the page (`onPick`). A scenario there is a few declared actions
 * counted on the forecast, and nothing leaves the screen to build one.
 *
 * The Scenarios page is the other what-if: events and policies run through the
 * engine. It has the same switch at the head of its map, where "Live" is a
 * link back to the Network page, on the same project.
 */

import Link from "next/link";

import { cn } from "@/lib/cn";

export type World = "live" | "scenario";

const WORLDS: { key: World; label: string; path: string; title: string; here: string }[] = [
  { key: "live", label: "Live", path: "/studio/command", title: "The network as it stands now", here: "The network as it stands now" },
  {
    key: "scenario",
    label: "Scenario",
    path: "/studio/simulation",
    title: "A what-if laid over the twin and run through the engine. A run is not a forecast.",
    here: "The same map, with declared actions counted on the forecast. A count, not a run: nothing here is done.",
  },
];

export function worldHref(world: World, env: string | null): string {
  const path = WORLDS.find((w) => w.key === world)!.path;
  return env ? `${path}?env=${encodeURIComponent(env)}` : path;
}

export default function WorldSwitch({
  world,
  env,
  onPick,
}: {
  world: World;
  env: string | null;
  /** Given by a page that holds both worlds on one map: the switch then changes its mode instead of leaving it. */
  onPick?: (world: World) => void;
}) {
  // The world one is in is marked in its own colour: teal is the copy, never mistaken for the live network.
  const on = (w: World) => (w === "scenario" ? "bg-teal-soft font-semibold text-teal" : "bg-brand-soft font-semibold text-brand-deep");
  const off = "text-ink-muted hover:bg-surface-hover hover:text-ink";
  return (
    <span role="group" aria-label="What the map shows" className="flex shrink-0 overflow-hidden rounded border border-line">
      {WORLDS.map((w) =>
        onPick ? (
          <button key={w.key} type="button" aria-pressed={w.key === world} title={w.here} onClick={() => onPick(w.key)} className={cn("px-2 py-0.5 text-[11px]", w.key === world ? on(w.key) : off)}>
            {w.label}
          </button>
        ) : w.key === world ? (
          <span key={w.key} aria-current="page" title={w.title} className={cn("px-2 py-0.5 text-[11px]", on(w.key))}>
            {w.label}
          </span>
        ) : (
          <Link key={w.key} href={worldHref(w.key, env)} title={w.title} className={cn("px-2 py-0.5 text-[11px]", off)}>
            {w.label}
          </Link>
        ),
      )}
    </span>
  );
}
