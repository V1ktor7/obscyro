"use client";

/**
 * The actions of a plan as blocks on the timeline: a block is dragged to choose
 * when the action starts, and its right end to choose when it stops. It never
 * starts before the action can be ready. Nothing is counted while the hand
 * moves: the server counts the plan once it is let go.
 *
 * Each block is a button: the arrow keys move it by an hour, with Shift they
 * move its end, and Delete puts it back to as soon as it can be ready.
 */

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { cn } from "@/lib/cn";

import { decideSaid, type DecisionLanes, type LaneBar } from "./forecast-decisions";
import type { Place } from "./forecast-scenario";
import { clockText } from "./site-levers";

const HOUR = 3_600_000;
const STEP = 15 * 60_000;
/** The shortest an action can be in place. */
const LEAST = HOUR;

const snap = (t: number) => Math.round(t / STEP) * STEP;

/** Where a block goes when its start, or its end, is moved by some time: kept between when it can be ready and the end of the forecast. */
export function movedTo(at: Place, earliest: number, end: number, by: number, part: "start" | "end"): Place {
  if (part === "end") {
    const until = snap((at.until ?? end) + by);
    return { from: at.from, until: until >= end ? null : Math.max(at.from + LEAST, until) };
  }
  const long = at.until === null ? null : at.until - at.from;
  const wished = snap(at.from + by);
  const from = Math.max(earliest, Math.min(wished, end - LEAST));
  const until = long === null ? null : snap(from + long);
  return { from, until: until !== null && until >= end ? null : until };
}

/** A block that is not an action: an event. It has no delay, and Delete takes it out. */
export interface Block {
  key: string;
  title: string;
  at: Place;
}

export function PlanBlocks({
  lanes,
  blocks,
  top,
  row,
  height,
  now,
  end,
  x0,
  x1,
  start,
  last,
  past = false,
  onPlace,
}: {
  lanes?: DecisionLanes;
  /** Events, in the place of the actions of a plan. */
  blocks?: readonly Block[];
  /** The first row, the height of a row, and of a block. */
  top: number;
  row: number;
  height: number;
  now: number;
  /** The axis: from `start` at `x0` to `end` at `x1`. */
  start: number;
  end: number;
  x0: number;
  x1: number;
  /** Where the plan stops, when the axis goes further. */
  last?: number;
  /** The plan starts from a moment behind now. */
  past?: boolean;
  /** Null: back to as soon as it can be ready. For an event: taken out. */
  onPlace: (key: string, place: Place | null) => void;
}) {
  const [held, setHeld] = useState<{ key: string; part: "start" | "end"; x: number; was: Place; place: Place } | null>(null);
  const moved = useRef(false);
  const perPx = (end - start) / Math.max(1, x1 - x0);
  const x = (t: number) => x0 + (t - start) / perPx;
  const bare = (t: number) => clockText(t, now).replace(/^at /, "");
  const keyOf = (b: LaneBar) => b.key.replace(/^scenario:/, "");

  return (
    <>
      {(blocks ? blocks.map((b): LaneBar => ({ key: b.key, kind: "event", x: 0, width: 0, label: "", title: b.title, at: { ...b.at, leadMs: 0 } })) : (lanes?.others ?? [])).map((b, i) => {
        if (!b.at) return null;
        const key = keyOf(b);
        const { leadMs } = b.at;
        const earliest = now + leadMs;
        const was: Place = { from: b.at.from, until: b.at.until };
        const on = held?.key === key ? held.place : null;
        const p = on ?? was;
        const left = x(p.from);
        const stop = Math.min(end, last ?? end);
        const right = x(Math.min(p.until ?? stop, stop));
        const hours = `${bare(p.from)} to ${p.until === null ? "the end" : bare(p.until)}`;
        const by = blocks ? null : decideSaid(p.from - leadMs, now, past);
        const down = (part: "start" | "end") => (e: PointerEvent<HTMLElement>) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          e.currentTarget.setPointerCapture?.(e.pointerId);
          moved.current = false;
          setHeld({ key, part, x: e.clientX, was, place: was });
        };
        const move = (e: PointerEvent<HTMLElement>) => {
          if (!held || held.key !== key) return;
          if (Math.abs(e.clientX - held.x) > 2) moved.current = true;
          setHeld({ ...held, place: movedTo(held.was, earliest, stop, (e.clientX - held.x) * perPx, held.part) });
        };
        const up = () => {
          if (held?.key === key && moved.current) onPlace(key, held.place);
          setHeld(null);
        };
        const press = (e: KeyboardEvent) => {
          if (e.key === "Delete" || e.key === "Backspace") onPlace(key, null);
          else if (e.key === "ArrowLeft" || e.key === "ArrowRight") onPlace(key, movedTo(was, earliest, stop, e.key === "ArrowLeft" ? -HOUR : HOUR, e.shiftKey ? "end" : "start"));
          else return;
          e.preventDefault();
        };
        return (
          <div key={b.key} style={{ left, top: top + i * row, width: Math.max(28, right - left), height }} className="absolute">
            <button
              type="button"
              title={on ? undefined : `${b.title} Drag it to choose when it ${blocks ? "hits" : "starts"}.`}
              aria-label={blocks ? `${b.title} Arrow keys move it, Delete takes it out.` : `${b.title} In place ${hours}, ${by}. Arrow keys move it.`}
              onPointerDown={down("start")}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={() => setHeld(null)}
              onKeyDown={press}
              className={cn("absolute inset-0 touch-none select-none overflow-hidden rounded-full text-left text-[12px]", on ? cn("cursor-grabbing px-3 text-inverse", blocks ? "bg-warn" : "bg-teal") : "cursor-grab hover:bg-ink/10")}
            >
              {on ? (
                <span className="whitespace-nowrap">
                  {hours}
                  {by ? ` · ${by}` : ""}
                </span>
              ) : null}
            </button>
            <span
              aria-hidden="true"
              data-end={key}
              title="Drag to choose when it stops"
              onPointerDown={down("end")}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={() => setHeld(null)}
              className="absolute inset-y-0 right-0 flex w-3.5 cursor-ew-resize touch-none items-center justify-center rounded-r-full hover:bg-ink/20"
            >
              <span className={cn("h-2.5 w-[2px] rounded-full", on ? "bg-inverse/60" : "bg-ink/50")} />
            </span>
          </div>
        );
      })}
    </>
  );
}
