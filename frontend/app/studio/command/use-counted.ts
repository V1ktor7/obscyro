"use client";

import { useEffect, useState } from "react";

import type { ForecastOptions, ShownForecast } from "../forecast-models-api";
import { optionsKey, type OptionsHeld } from "./forecast-options";
import type { Peak, SiteLevers } from "./site-levers";

/**
 * What each action would change on a forecast at its peak, as the server
 * counts it. Asked only once an action declares a delay: without one, nothing
 * can be said to be in place by then. Null: not asked for.
 *
 * An answer for another peak, or for a forecast made before this one, is never
 * given under this one.
 */
export function useCounted(
  f: Pick<ShownForecast, "metric" | "issuedAt"> | null,
  peak: Peak | null,
  levers: SiteLevers | undefined,
  readOptions: ((metric: string, at: string) => Promise<ForecastOptions>) | undefined,
): OptionsHeld | null {
  const metric = f?.metric ?? null;
  const issuedAt = f?.issuedAt ?? null;
  const peakAt = peak && levers?.state === "read" && levers.types.some((t) => t.leadHours !== null) ? peak.point.at : null;
  const [held, setHeld] = useState<OptionsHeld | null>(null);
  useEffect(() => {
    if (!readOptions || peakAt === null || metric === null || issuedAt === null) return;
    const key = optionsKey(metric, peakAt, issuedAt);
    let cancelled = false;
    setHeld((h) => (h && h.key === key ? h : { key, state: "reading" }));
    readOptions(metric, new Date(peakAt).toISOString()).then(
      (options) => !cancelled && setHeld({ key, state: "read", options }),
      () => !cancelled && setHeld({ key, state: "failed" }),
    );
    return () => {
      cancelled = true;
    };
  }, [readOptions, metric, issuedAt, peakAt]);
  if (!readOptions || peakAt === null || metric === null || issuedAt === null) return null;
  return held && held.key === optionsKey(metric, peakAt, issuedAt) ? held : { key: "", state: "reading" };
}
