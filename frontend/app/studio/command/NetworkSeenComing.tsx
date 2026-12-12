"use client";

import { useEffect, useState } from "react";

import { fetchNetworkReplay, type NetworkReplay } from "../forecast-models-api";
import { networkReplayLines } from "./forecast-past";
import { HowToRead } from "./HowToRead";
import type { BandRule } from "./site-metric";

/** The lead the network's tally is made at: a day ahead, as a site's card reads it first. */
export const NETWORK_LEAD_HOURS = 24;

type Held = { key: string; state: "read"; replay: NetworkReplay | null } | { key: string; state: "failed" };

/**
 * What the shown model saw coming across the network, at the head of the
 * alerts: how often the alert threshold was passed, and how many of those
 * crossings the forecast of a day before had announced.
 *
 * The server counts; this writes. Nothing is drawn when no model is shown for
 * the measure: there is no forecast to hold against what was measured.
 */
export default function NetworkSeenComing({ env, metric, rule, limit }: { env: string | null; metric: string | null; rule: BandRule | null; limit: string }) {
  const [held, setHeld] = useState<Held | null>(null);
  const op = rule?.op ?? null;
  const threshold = rule?.threshold ?? null;
  const key = env && metric && op !== null && threshold !== null ? `${env}|${metric}|${op}|${threshold}` : null;

  useEffect(() => {
    if (!key || !env || !metric || op === null || threshold === null) return;
    let live = true;
    fetchNetworkReplay(env, metric, NETWORK_LEAD_HOURS, { op, threshold })
      .then((r) => {
        if (live) setHeld({ key, state: "read", replay: r.replay });
      })
      .catch(() => {
        if (live) setHeld({ key, state: "failed" });
      });
    return () => {
      live = false;
    };
  }, [key, env, metric, op, threshold]);

  // Kept with what it was read for: one measure's tally never shows under another's threshold.
  const mine = held && held.key === key ? held : null;
  if (!mine) return null;
  if (mine.state === "failed") {
    return <p className="m-0 shrink-0 border-b border-line-faint px-3 py-1.5 text-[10.5px] leading-snug text-ink-faint">What was seen coming across the network could not be read.</p>;
  }
  if (!mine.replay) return null;
  const lines = networkReplayLines(mine.replay, limit);
  return (
    <section aria-label="Seen coming, across the network" data-network-replay="true" className="shrink-0 border-b border-line-faint px-3 pb-1.5 pt-2">
      <p className="m-0 text-[10px] font-medium uppercase tracking-wide text-ink-faint">Seen coming · {lines.over}</p>
      {lines.nothing ? <p className="m-0 text-[10.5px] leading-snug text-ink-body">{lines.nothing}</p> : null}
      {lines.rows.map((r) => (
        <div key={r.label} className="flex items-baseline justify-between gap-2 text-[10.5px]">
          <span className="shrink-0 text-ink-muted">{r.label}</span>
          <span className="min-w-0 text-right tabular-nums text-ink">{r.value}</span>
        </div>
      ))}
      <HowToRead about="what was seen coming" className="mt-1">
        <p>{lines.how}</p>
      </HowToRead>
    </section>
  );
}
