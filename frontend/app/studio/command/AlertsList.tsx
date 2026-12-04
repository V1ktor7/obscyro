"use client";

/**
 * The open alerts, in the explorer of the network map.
 *
 * An alert is where a person's work often starts, and it used to start on
 * another page: the alert was read on Response or in the bell, and the map had
 * to be found again by hand. This list puts the open alerts beside the map. A
 * click on one selects the site that counts its unit, moves the map there,
 * opens its inspector and opens the alert itself in the explorer
 * (AlertDetail); from there the analyst is one fold away.
 *
 * It lists and points, nothing else: acknowledging, moving a signal through
 * its workflow and the thresholds themselves stay on the Response page. The
 * alerts are the Studio's single feed, the one every page reads.
 *
 * The alerts raised ahead come first, in a group of their own: what a shown
 * model forecasts past a rule's threshold. They are few, and they are the ones
 * there is still time to act on. They are never counted with the open alerts:
 * one is a forecast, the other a measure.
 */

import Link from "next/link";

import { cn } from "@/lib/cn";
import type { FeedAhead, TwinAlert } from "@/lib/platform-api";

import { duration, situationHref } from "../alert-feed-state";
import { aheadLine } from "./alert-detail";

const RANK: Record<string, number> = { critical: 0, warn: 1, info: 2 };
const DOT: Record<string, string> = { critical: "bg-danger", warn: "bg-warn", info: "bg-brand" };

/** Most severe first, then the most recently opened. */
export function inOrder(alerts: readonly TwinAlert[]): TwinAlert[] {
  return [...alerts].sort(
    (a, b) => (RANK[a.severity] ?? 3) - (RANK[b.severity] ?? 3) || Date.parse(b.createdAt ?? "") - Date.parse(a.createdAt ?? "") || a.id.localeCompare(b.id),
  );
}

export default function AlertsList({
  alerts,
  ahead = [],
  siteOf,
  env,
  selectedSiteId,
  onPick,
  onOpen,
  now = Date.now(),
}: {
  alerts: readonly TwinAlert[];
  /** The open alerts raised ahead, the nearest crossing first: a forecast, listed apart. */
  ahead?: readonly FeedAhead[];
  /** The site that counts an alert's unit, when the map has one. */
  siteOf: (unitId: string) => { id: string; name: string } | null;
  env: string | null;
  selectedSiteId: string | null;
  /** Select a site: the page moves the map to it and opens its inspector. */
  onPick: (siteId: string) => void;
  /** Open the alert: the explorer shows its detail in place of this list. */
  onOpen?: (alertId: string) => void;
  now?: number;
}) {
  if (alerts.length === 0 && ahead.length === 0) {
    return <p className="p-3 text-[11.5px] leading-snug text-ink-muted">No alert is open. An alert opens when a measure crosses the threshold of one of the project&apos;s rules.</p>;
  }
  const critical = alerts.filter((a) => a.severity === "critical").length;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <p className="px-3 pb-1.5 pt-2 text-[10.5px] text-ink-faint">
        {alerts.length === 0 ? "No alert is open on a measure" : `${alerts.length} open${critical ? ` · ${critical} critical` : ""}`}.{" "}
        {onOpen ? "A click opens the alert and selects its site on the map." : "A click selects the site on the map."}
      </p>
      <div className="flex min-h-0 flex-col overflow-y-auto">
      {ahead.length > 0 ? (
        <section aria-label="Raised ahead" className="pb-1.5">
          <p className="px-3 pb-1 text-[10px] font-medium uppercase tracking-[0.12em] text-scenario">Raised ahead · {ahead.length} · forecast, not a measure</p>
          <ul className="flex flex-col gap-1 px-2">
            {ahead.map((a) => {
              const site = siteOf(a.unitId);
              const on = site !== null && site.id === selectedSiteId;
              return (
                <li key={a.id} className={cn("rounded border", on ? "border-scenario bg-surface" : "border-scenario-line bg-canvas-raised")}>
                  <button
                    type="button"
                    disabled={!site}
                    aria-pressed={site ? on : undefined}
                    onClick={() => {
                      if (!site) return;
                      onPick(site.id);
                      onOpen?.(a.id);
                    }}
                    className="grid w-full grid-cols-[auto_minmax(0,1fr)] items-start gap-2 px-2 py-1.5 text-left disabled:cursor-default"
                  >
                    <span className="mt-[5px] h-2 w-2 shrink-0 rounded-full bg-scenario" aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="block text-[11.5px] leading-snug text-ink">{a.message}</span>
                      <span className="block text-[10.5px] tabular-nums text-scenario">
                        {aheadLine(a, now)}
                        {site ? "" : " · its unit has no site on the map"}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {alerts.length > 0 ? <p className="px-3 pb-0.5 pt-2 text-[10px] font-medium uppercase tracking-[0.12em] text-ink-faint">Open · measured</p> : null}
        </section>
      ) : null}
      <ul className="flex flex-col gap-1 px-2 pb-2">
        {inOrder(alerts).map((a) => {
          const site = siteOf(a.unitInstanceId);
          const opened = a.createdAt ? Date.parse(a.createdAt) : NaN;
          const since = Number.isFinite(opened) ? `open for ${duration(now - opened)}` : "open";
          const on = site !== null && site.id === selectedSiteId;
          return (
            <li key={a.id} className={cn("rounded border", on ? "border-brand bg-surface" : "border-line-soft bg-canvas-raised")}>
              <button
                type="button"
                disabled={!site}
                aria-pressed={site ? on : undefined}
                onClick={() => {
                  if (!site) return;
                  onPick(site.id);
                  onOpen?.(a.id);
                }}
                className="grid w-full grid-cols-[auto_minmax(0,1fr)] items-start gap-2 px-2 py-1.5 text-left disabled:cursor-default"
              >
                <span className={cn("mt-[5px] h-2 w-2 shrink-0 rounded-full", DOT[a.severity] ?? "bg-ink-ghost")} aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block text-[11.5px] leading-snug text-ink">{a.message}</span>
                  <span className="block text-[10.5px] text-ink-faint">
                    {a.severity} · {since}
                    {site ? "" : " · its unit has no site on the map"}
                  </span>
                </span>
              </button>
              <div className="flex justify-end border-t border-line-faint px-2 py-1">
                <Link href={situationHref({ unit: a.unitInstanceId, alert: a.id }, env)} className="text-[10.5px] text-brand hover:underline">
                  Situation
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
      </div>
    </div>
  );
}
