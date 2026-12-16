"use client";

import type { ComponentProps } from "react";

import { cn } from "@/lib/cn";

import NetworkTimeline from "./NetworkTimeline";

/**
 * The row at the bottom of the network map: the timeline alone, as wide as
 * the panels open beside it leave it, and as the map when they are folded.
 *
 * It used to share the row with a key of the map's marks, which took width
 * from the timeline. The key is at the top of the Layers tab now (MapKey).
 *
 * The map draws its provider's wordmark bottom left and its attribution bottom
 * right, and the provider's terms require both to stay readable. A bar laid
 * down to the bottom edge of the map covers them, and lifted above the bar
 * they would stand on the panels beside it. So the row stops short of the
 * edge: it leaves a strip of the map under itself, as high as the wordmark,
 * where no panel reaches. Nothing is measured, and nothing moves when the
 * timeline is unfolded.
 */

/**
 * The room left under the bar, on top of the margin the page keeps all round
 * its panels (12 px): 32 px in all, for a wordmark whose top stands 29 px
 * above the edge of the map.
 */
export const MARKS_ROOM = "mb-5";
/** The same room under a panel that runs down to the last row, on the screens wide enough for it to. */
export const MARKS_ROOM_WIDE = "xl:mb-5";

export default function TimelineRow({ className, ...timeline }: ComponentProps<typeof NetworkTimeline>) {
  return (
    <div data-timeline-row="true" className={cn(MARKS_ROOM, "min-w-0 shrink-0", className)}>
      <NetworkTimeline {...timeline} className="w-full" />
    </div>
  );
}
