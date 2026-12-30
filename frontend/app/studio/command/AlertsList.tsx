"use client";

/**
 * The open alerts, in the explorer of the network map.
 *
 * An alert is where a person's work often starts, and it used to start on
 * another page: the alert was read on Response or in the bell, and the map had
 * to be found again by hand. This list puts the open alerts beside the map. A
 * click on one selects the site that counts its unit, moves the map there,
 * opens its inspector and opens the alert itself in the explorer
 * (AlertDetail).
 *
 * It lists and points, nothing else: acknowledging, moving a signal through
 * its workflow and the thresholds themselves stay on the Response page. The
 * alerts are the Studio's single feed, the one every page reads.
 *
 * The alerts raised ahead come first, in a group of their own: what a shown
 * model forecasts past a rule's threshold. They are few, and they are the ones
 * there is still time to act on. They are never counted with the open alerts:
 * one is a forecast, the other a measure. The one to decide on first comes
 * first: by the moment the next declared action would be too late, and by the
 * crossing itself where no action says how long it takes.
 *
 * The alerts of a rule that compares each unit with its own habit have two
 * groups of their own, the furthest from its habit first: the units higher than
 * usual, and the quieter ones. A quiet unit is no emergency: it is said in calm
 * colours and left out of the count.
 */

import Link from "next/link";

import { cn } from "@/lib/cn";
import type { FeedAhead, TwinAlert } from "@/lib/platform-api";

import { duration, situationHref } from "../alert-feed-state";
import { aheadLine, zText } from "./alert-detail";
import { calmLead, calmName } from "./network-overview";
import { clockText, type LastCall } from "./site-levers";

const RANK: Record<string, number> = { critical: 0, warn: 1, info: 2 };
const DOT: Record<string, string> = { critical: "bg-danger", warn: "bg-warn", info: "bg-brand" };

/** Most severe first, then the most recently opened. */
export function inOrder(alerts: readonly TwinAlert[]): TwinAlert[] {
  return [...alerts].sort(
    (a, b) => (RANK[a.severity] ?? 3) - (RANK[b.severity] ?? 3) || Date.parse(b.createdAt ?? "") - Date.parse(a.createdAt ?? "") || a.id.localeCompare(b.id),
  );
}

/** The alerts raised ahead, the one to decide on first at the top. */
export function byDeadline(ahead: readonly FeedAhead[], callOf: (a: FeedAhead) => LastCall | null): { alert: FeedAhead; call: LastCall | null }[] {
  const late = (r: { call: LastCall | null }) => Number(r.call?.state === "late");
  const due = (r: { alert: FeedAhead; call: LastCall | null }) => (r.call?.state === "open" ? r.call.at : Date.parse(r.alert.crossesAt));
  return ahead.map((alert) => ({ alert, call: callOf(alert) })).sort((a, b) => late(a) - late(b) || due(a) - due(b) || a.alert.id.localeCompare(b.alert.id));
}

/**
 * The alerts of rules on the habit, by what they say of the unit: what is
 * worrying first. `rest` are those of rules with a fixed number.
 */
export function byHabit(alerts: readonly TwinAlert[]): { groups: { title: string; calm: boolean; alerts: TwinAlert[] }[]; rest: TwinAlert[] } {
  const pick = (calm: boolean, high: boolean) =>
    alerts.filter((a) => a.usual && (a.calm === true) === calm && a.usual.z > 0 === high).sort((a, b) => Math.abs(b.usual!.z) - Math.abs(a.usual!.z));
  return {
    groups: [
      { title: "Higher than usual", calm: false, alerts: pick(false, true) },
      { title: "Lower than usual", calm: false, alerts: pick(false, false) },
      { title: "Quieter than usual", calm: true, alerts: pick(true, false) },
      { title: "Above its usual, no concern", calm: true, alerts: pick(true, true) },
    ].filter((g) => g.alerts.length > 0),
    rest: alerts.filter((a) => !a.usual),
  };
}

export default function AlertsList({
  alerts,
  say = (_metric, value) => String(Math.round(value)),
  ahead = [],
  callOf = () => null,
  siteOf,
  env,
  selectedSiteId,
  onPick,
  onOpen,
  now = Date.now(),
}: {
  alerts: readonly TwinAlert[];
  /** A value of a measure, in its unit: "103%". */
  say?: (metric: string, value: number) => string;
  /** The open alerts raised ahead: a forecast, listed apart. */
  ahead?: readonly FeedAhead[];
  /** Until when one can still be answered, from the actions declared at its unit. Null: not known. */
  callOf?: (a: FeedAhead) => LastCall | null;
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
    return <p className="p-3 text-[13px] leading-snug text-ink-muted">No alert is open.</p>;
  }
  const { groups, rest } = byHabit(alerts);
  const calm = alerts.filter((a) => a.calm).length;
  const open = alerts.length - calm;
  const critical = alerts.filter((a) => a.severity === "critical").length;
  const sinceOf = (a: TwinAlert): string => {
    const opened = a.createdAt ? Date.parse(a.createdAt) : NaN;
    return Number.isFinite(opened) ? `open for ${duration(now - opened)}` : "open";
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <p className="px-3 pb-1.5 pt-2 text-[12px] text-ink-faint">
        {open === 0 ? "No alert is open on a measure" : `${open} open${critical ? ` · ${critical} critical` : ""}`}
        {calm ? ` · ${calm} quieter than usual` : ""}.{" "}
        {onOpen ? "A click opens the alert and selects its site on the map." : "A click selects the site on the map."}
      </p>
      <div className="flex min-h-0 flex-col overflow-y-auto">
      {ahead.length > 0 ? (
        <section aria-label="Raised ahead" className="pb-1.5">
          <p className="px-3 pb-1 text-[12px] font-medium uppercase tracking-[0.12em] text-scenario">Raised ahead · {ahead.length} · forecast, not a measure</p>
          <ul className="flex flex-col gap-1 px-2">
            {byDeadline(ahead, callOf).map(({ alert: a, call }) => {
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
                      <span className="block text-[13px] leading-snug text-ink">{calmLead(a.message)}</span>
                      <span className="block text-[12px] tabular-nums text-scenario">
                        {aheadLine(a, now)}
                        {site ? "" : " · its unit has no site on the map"}
                      </span>
                      {call ? (
                        <span className="block text-[13px] tabular-nums text-warn-ink">
                          {call.state === "open" ? `Decide by ${clockText(call.at, now).replace(/^at /, "")} · ${call.name}` : "No action can be ready before it"}
                        </span>
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      {groups.map((g) => (
        <section key={g.title} aria-label={g.title} className="pb-1.5">
          <p className={cn("px-3 pb-1 pt-1 text-[12px] font-medium uppercase tracking-[0.12em]", g.calm ? "text-brand" : "text-danger-ink")}>
            {g.title} · {g.alerts.length}
          </p>
          <ul className="flex flex-col gap-1 px-2">
            {g.alerts.map((a) => {
              const site = siteOf(a.unitInstanceId);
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
                    className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2 px-2 py-1.5 text-left disabled:cursor-default"
                  >
                    <span className={cn("mt-[5px] h-2 w-2 shrink-0 rounded-full", g.calm ? "border border-brand" : (DOT[a.severity] ?? "bg-ink-ghost"))} aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="block text-[13px] leading-snug text-ink">{calmName(site?.name ?? a.message.split(" — ")[0]!)}</span>
                      <span className="block text-[12px] tabular-nums text-ink-faint">
                        {say(a.metric, a.value)}, usually {say(a.metric, a.usual!.value)} · {sinceOf(a)}
                        {site ? "" : " · its unit has no site on the map"}
                      </span>
                    </span>
                    <span
                      title={`${Math.abs(a.usual!.z).toFixed(1)} spreads ${a.usual!.z < 0 ? "under" : "over"} its mean at this hour`}
                      className={cn("shrink-0 text-[12px] font-medium tabular-nums", g.calm ? "text-brand" : "text-danger-ink")}
                    >
                      {zText(a.usual!.z)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {rest.length > 0 && (ahead.length > 0 || groups.length > 0) ? (
        <p className="px-3 pb-0.5 pt-2 text-[12px] font-medium uppercase tracking-[0.12em] text-ink-faint">{groups.length > 0 ? "Past a fixed number" : "Open · measured"}</p>
      ) : null}
      <ul className="flex flex-col gap-1 px-2 pb-2">
        {inOrder(rest).map((a) => {
          const site = siteOf(a.unitInstanceId);
          const since = sinceOf(a);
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
                  <span className="block text-[13px] leading-snug text-ink">{calmLead(a.message)}</span>
                  <span className="block text-[12px] text-ink-faint">
                    {a.severity} · {since}
                    {site ? "" : " · its unit has no site on the map"}
                  </span>
                </span>
              </button>
              <div className="flex justify-end border-t border-line-faint px-2 py-1">
                <Link href={situationHref({ unit: a.unitInstanceId, alert: a.id }, env)} className="text-[12px] text-brand hover:underline">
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
