"use client";

/**
 * The cursor of the timeline: the moment the whole page is shown at. Dragged to
 * the left of now, the map, the counts and the cards are those of that hour.
 * It is a slider: the arrow keys move it by an hour, and Escape comes back.
 */

import { useRef, type KeyboardEvent, type PointerEvent } from "react";

import { cn } from "@/lib/cn";

import { momentOf, pastSaid } from "./map-past";

const HOUR = 3_600_000;

export function TimeCursor({
  at,
  start,
  end,
  now,
  x0,
  x1,
  top,
  ends,
  onMove,
  onHold,
  onReach,
}: {
  /** Null: the page is at now. */
  at: number | null;
  /** What the cursor runs over: to now, or to where an axis drawn around a past moment stops. */
  start: number;
  end: number;
  now: number;
  /** Where that stands, in pixels. */
  x0: number;
  x1: number;
  /** The top of the axis row: the cursor runs over the lanes above it, and is held there. */
  top: number;
  /** The room taken by a date at each end, in pixels. */
  ends?: number;
  onMove: (at: number | null) => void;
  /** The hand takes the cursor, and lets it go: what is heavy to work out waits for the second. */
  onHold?: (held: boolean) => void;
  /** The pointer is near: what the past needs may be read before it is asked for. */
  onReach: () => void;
}) {
  const holding = useRef(false);
  const x = at === null ? x1 : x0 + ((x1 - x0) * (Math.min(end, Math.max(at, start)) - start)) / Math.max(1, end - start);
  const said = at === null ? "now" : pastSaid(at);
  const move = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.parentElement!.getBoundingClientRect();
    const share = Math.max(0, Math.min(1, (e.clientX - box.left - x0) / Math.max(1, x1 - x0)));
    onMove(momentOf(start + share * (end - start), start, now));
  };
  const letGo = () => {
    if (holding.current) onHold?.(false);
    holding.current = false;
  };
  const hold = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      holding.current = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      onHold?.(true);
      move(e);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (holding.current) move(e);
    },
    onPointerUp: () => letGo(),
    onPointerCancel: () => letGo(),
  };
  const key = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -HOUR, ArrowRight: HOUR, PageDown: -6 * HOUR, PageUp: 6 * HOUR }[e.key];
    if (e.key === "Escape" || e.key === "End") onMove(null);
    else if (e.key === "Home") onMove(momentOf(start, start, now));
    else if (by !== undefined) onMove(momentOf((at ?? now) + by, start, now));
    else return;
    e.preventDefault();
  };
  return (
    <>
      {/* The row of the axis can be pressed anywhere in the past. The lanes keep their own titles. */}
      <div data-past-strip="true" title="Press or drag to see the network as it was" onPointerEnter={onReach} style={{ left: x0, width: Math.max(0, x1 - x0), top }} className="absolute h-[22px] cursor-ew-resize touch-none" {...hold}>
        {/* It stops short of what is written at both ends: a date where the axis stops behind now, the length of the window elsewhere. */}
        <span aria-hidden="true" style={{ left: ends ?? 48, right: ends ?? 0 }} className="absolute inset-y-0 my-auto h-[3px] rounded-full bg-line-strong" />
      </div>
      {at !== null ? <span aria-hidden="true" style={{ left: x, height: top }} className="pointer-events-none absolute top-0 w-px bg-ink" /> : null}
      <div
        role="slider"
        tabIndex={0}
        aria-label="Moment shown on the map"
        aria-valuemin={Math.round(start / 1000)}
        aria-valuemax={Math.round(now / 1000)}
        aria-valuenow={Math.round((at ?? now) / 1000)}
        aria-valuetext={said}
        title={at === null ? "Drag to the left to see the network as it was" : said}
        onKeyDown={key}
        onFocus={onReach}
        onPointerEnter={onReach}
        style={{ left: x, top }}
        className={cn("absolute flex h-[22px] -translate-x-1/2 cursor-ew-resize touch-none select-none items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[12px] shadow-md shadow-black/40", at === null ? "bg-line-strong text-ink hover:bg-brand hover:text-inverse" : "bg-brand text-inverse")}
        {...hold}
      >
        <span aria-hidden="true">‹</span>
        {said}
      </div>
    </>
  );
}
