"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import type { ForecastPast } from "../forecast-models-api";
import { lanePast, type LaneAsk, type LanePast, type PastHeld } from "./forecast-past";

// ---------------------------------------------------------------------------
// What a model had forecast for the hours behind now, read for the timeline.
//
// One request per thing asked: a unit, a model, a lead, a window and the
// forecast on screen, all in the key. The same thing asked again (the timeline
// folded then opened, a window left then come back to) is answered from what
// was already read.
//
// The server's comparison ends at the start of the running step of the model's
// clock (an hour, or a day). So an answer is good for the step it was read in:
// once the clock is in the next one, the same thing is read again, one request
// more per step, and the band keeps up with the measure drawn over it. No timer
// is set here: the page draws again every minute while a series is on screen,
// and that is when the step is seen to have turned. The key of the service is
// shared and counted by the minute.
//
// An answer is kept with the key it was read for, and shown only under that
// key: the past of one unit, one lead or one window never stands under
// another's while its own is on the way. While a later step of the same key is
// read, what was read before stays on screen: it is the same comparison, one
// step shorter.
// ---------------------------------------------------------------------------

/** How many answers are kept. Past that, all are let go, and read again when asked. */
export const KEPT_MOST = 24;

/**
 * Reads what `ask` names, once per step, and gives what the timeline shows of
 * it. Null when nothing is asked, and when the server answered that the model
 * is no longer shown. `read` is left out while the page has no project to read.
 */
export function useLanePast(ask: LaneAsk | null, read: ((ask: LaneAsk) => Promise<ForecastPast | null>) | null | undefined): LanePast | null {
  const [held, setHeld] = useState<PastHeld | null>(null);
  const reads = useRef(new Map<string, Promise<ForecastPast | null>>());
  const key = ask?.key ?? null;
  const through = ask?.through;
  const unitId = ask?.unitId;
  const model = ask?.model;
  const leadHours = ask?.leadHours;
  const days = ask?.days;
  useEffect(() => {
    if (!read || key === null || through === undefined || unitId === undefined || model === undefined || leadHours === undefined || days === undefined) return;
    let cancelled = false;
    // What was read for this very key stays on screen, also while a later step of it is read; anything else gives way to "reading".
    setHeld((h) => (h && h.key === key && h.state === "read" ? h : { key, state: "reading" }));
    // Kept for the step it was read in: asked again within it, nothing is read.
    const slot = `${key}|${through}`;
    let asked = reads.current.get(slot);
    if (!asked) {
      if (reads.current.size >= KEPT_MOST) reads.current.clear();
      const fresh = read({ key, through, unitId, model, leadHours, days });
      reads.current.set(slot, fresh);
      // A read that failed is not kept: the next time it is asked, it is read again.
      fresh.catch(() => reads.current.get(slot) === fresh && reads.current.delete(slot));
      asked = fresh;
    }
    asked.then(
      (past) => !cancelled && setHeld({ key, state: "read", past }),
      () => !cancelled && setHeld({ key, state: "failed" }),
    );
    return () => {
      cancelled = true;
    };
  }, [read, key, through, unitId, model, leadHours, days]);
  // The same object from one render to the next, so that the lane is redrawn only when what it shows changes.
  return useMemo(() => (read ? lanePast(held, key) : null), [read, held, key]);
}
