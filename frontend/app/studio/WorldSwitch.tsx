"use client";

/**
 * Live or Scenario: which world the map in front of you shows.
 *
 * Live is the network as it stands now, with its alerts and what a model
 * forecasts. Scenario is the same map with a few declared actions counted on
 * that forecast. The two are one map: the switch changes its mode, and
 * nothing leaves the page.
 */

import { cn } from "@/lib/cn";

export type World = "live" | "scenario";

const WORLDS: { key: World; label: string; title: string }[] = [
  { key: "live", label: "Live", title: "The network as it stands now" },
  { key: "scenario", label: "Scenario", title: "The same map, with declared actions counted on the forecast. Nothing here is done." },
];

export default function WorldSwitch({ world, onPick }: { world: World; onPick: (world: World) => void }) {
  // The world one is in is marked in its own colour: teal is the copy, never mistaken for the live network.
  const on = (w: World) => (w === "scenario" ? "bg-teal-soft font-semibold text-teal" : "bg-brand font-medium text-inverse");
  const off = "text-ink-muted hover:bg-surface-hover hover:text-ink";
  return (
    <span role="group" aria-label="What the map shows" className="flex h-9 shrink-0 overflow-hidden rounded-full bg-surface/85 p-1 backdrop-blur-xl">
      {WORLDS.map((w) => (
        <button key={w.key} type="button" aria-pressed={w.key === world} title={w.title} onClick={() => onPick(w.key)} className={cn("rounded-full px-4 text-[14px]", w.key === world ? on(w.key) : off)}>
          {w.label}
        </button>
      ))}
    </span>
  );
}
