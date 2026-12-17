"use client";

import { useEffect, useMemo, useState } from "react";

import { fetchTwinReadings } from "@/lib/platform-api";

import { pastKey, pastOf, type PastRead } from "./map-past";

/**
 * The readings of a window for the measures on screen, read once for every
 * unit: the cursor then moves without asking the server. Nothing is read while
 * `on` is false. A measure not read yet is absent from `reads`.
 */
export function usePast(env: string | null, metrics: readonly string[], hours: number, on: boolean): { reads: ReadonlyMap<string, PastRead>; failed: boolean; reading: boolean } {
  const [held, setHeld] = useState<ReadonlyMap<string, PastRead | "failed">>(new Map());
  const wanted = metrics.join("\n");
  useEffect(() => {
    if (!env || !on || wanted === "") return;
    let gone = false;
    for (const m of wanted.split("\n")) {
      const key = pastKey(env, m, hours);
      fetchTwinReadings(env, m, hours)
        .then((r): PastRead | "failed" => pastOf(r))
        .catch(() => "failed" as const)
        .then((read) => {
          // One that fails keeps what was read before of the same window.
          if (!gone) setHeld((was) => (read === "failed" && typeof was.get(key) === "object" ? was : new Map(was).set(key, read)));
        });
    }
    return () => {
      gone = true;
    };
  }, [env, wanted, hours, on]);
  return useMemo(() => {
    const reads = new Map<string, PastRead>();
    let [failed, reading] = [false, false];
    for (const m of env && wanted !== "" ? wanted.split("\n") : []) {
      const r = held.get(pastKey(env!, m, hours));
      if (r === undefined) reading = true;
      else if (r === "failed") failed = true;
      else reads.set(m, r);
    }
    return { reads, failed, reading: on && reading };
  }, [env, wanted, hours, held, on]);
}
