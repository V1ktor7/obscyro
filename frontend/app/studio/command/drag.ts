"use client";

import { useState, useSyncExternalStore, type DragEvent } from "react";

// ---------------------------------------------------------------------------
// Drag and drop, with what the browser offers and nothing else. A thing that is
// dragged says what it is; a place that takes it lights up while it is in the
// air, and again when the pointer is over it.
//
// What is dragged is kept here as well as in the browser's own transfer: a page
// may not read the transfer before the drop, and a place has to know whether it
// would take the thing to say so.
//
// Nothing is done by a drop that a click does not do somewhere else.
// ---------------------------------------------------------------------------

export interface Dragged {
  /** A site of the map, a group of cards, a figure of the hover card, an action, an event, a site of an analysis. */
  kind: "site" | "group" | "figure" | "action" | "event" | "entity";
  id: string;
  /** Where it was taken from: a group of cards, a scenario. */
  from?: string;
  label: string;
}

let inTheAir: Dragged | null = null;
const watching = new Set<() => void>();
const hold = (d: Dragged | null) => {
  if (inTheAir === d) return;
  inTheAir = d;
  for (const tell of Array.from(watching)) tell();
};

/** Starts a drag from an element the page does not draw with React: a site on the map. */
export function startDrag(e: { dataTransfer: DataTransfer | null }, d: Dragged): void {
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = "copyMove";
    // Dropped outside the page, it is its name.
    e.dataTransfer.setData("text/plain", d.label);
  }
  hold(d);
}
export const endDrag = () => hold(null);

/** The properties of an element that can be dragged. */
export const dragged = (d: Dragged) => ({
  draggable: true,
  onDragStart: (e: DragEvent) => {
    e.stopPropagation();
    startDrag(e, d);
  },
  onDragEnd: endDrag,
});

const subscribe = (tell: () => void) => {
  watching.add(tell);
  return () => {
    watching.delete(tell);
  };
};

/** What is being dragged now, anywhere on the page. */
export const useDragged = (): Dragged | null => useSyncExternalStore(subscribe, () => inTheAir, () => null);

/** A place something can be dropped on. `ready`: what is in the air would be taken. `over`: the pointer holds it here. */
export function useDrop(accepts: (d: Dragged) => boolean, onDrop: (d: Dragged) => void) {
  const air = useDragged();
  const ready = air !== null && accepts(air);
  const [over, setOver] = useState(false);
  return {
    ready,
    over: ready && over,
    props: {
      onDragOver: (e: DragEvent) => {
        if (!inTheAir || !accepts(inTheAir)) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(true);
      },
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (e: DragEvent) => {
        setOver(false);
        if (!inTheAir || !accepts(inTheAir)) return;
        e.preventDefault();
        e.stopPropagation();
        const d = inTheAir;
        hold(null);
        onDrop(d);
      },
    },
  };
}

/** A list with one of its items put where another stands: after it when it comes from before, so that each place can be reached. */
export function putOn<T>(list: readonly T[], item: T, onto: T): T[] {
  const [from, to] = [list.indexOf(item), list.indexOf(onto)];
  if (to < 0 || item === onto) return [...list];
  const rest = list.filter((x) => x !== item);
  const at = rest.indexOf(onto) + (from >= 0 && from < to ? 1 : 0);
  return [...rest.slice(0, at), item, ...rest.slice(at)];
}
