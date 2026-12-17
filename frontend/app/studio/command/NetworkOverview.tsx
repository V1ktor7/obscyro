"use client";

/**
 * The network at a glance, in the left column of the map: the sites each side
 * of the threshold, and how many are forecast past it hour by hour. The cards
 * of sites stand under them (SiteCards.tsx).
 *
 * What is measured is drawn in white and what a model says in its own colour.
 */

import type { ReactNode } from "react";

import type { TwinMetric, TwinNetworkSite } from "@/lib/platform-api";
import { cn } from "@/lib/cn";

import type { UnitForecast } from "../forecast-models-api";
import { formatMetricValue } from "../twin-ui";
import { busiest, overAhead, runsOf, tallyNow, type HourCount } from "./network-overview";
import { clockText } from "./site-levers";
import type { BandRule } from "./site-metric";

type Unit = TwinMetric["unit"];
const CARD = "rounded-xl bg-surface/85 backdrop-blur-xl";

export function NetworkOverview({
  sites,
  forecasts,
  measure,
  rule,
  now,
  past,
  children,
}: {
  sites: readonly TwinNetworkSite[];
  forecasts: ReadonlyMap<string, UnitForecast>;
  measure: { key: string; label: string; unit: Unit };
  rule: BandRule | null;
  now: number;
  /** The page is at a moment behind now: which, and how many sites were past the threshold hour by hour. */
  past?: { at: number; said: string; counts: readonly HourCount[] };
  /** The cards of sites, under the counts. */
  children?: ReactNode;
}) {
  const tally = tallyNow(sites, measure.key, rule);
  const hours = overAhead(forecasts, rule, now);
  const top = busiest(hours);
  const limit = rule ? formatMetricValue(rule.threshold, measure.unit) : null;
  return (
    <div className="flex min-h-0 flex-col gap-2 overflow-y-auto">
      {tally && limit ? (
        <div className="grid shrink-0 grid-cols-2 gap-2">
          <Tile icon="ok" label={`${rule!.op.startsWith(">") ? "Under" : "Over"} ${limit}`} value={tally.under} />
          <Tile icon="over" label={rule!.op.startsWith(">") ? "Over" : "Under"} value={tally.over} />
        </div>
      ) : null}
      {tally ? (
        <section aria-label={`${measure.label}, over the network`} className={cn(CARD, "shrink-0 px-5 py-4")}>
          <h2 className="text-[15px] text-ink">{measure.label}</h2>
          <p className="mt-1 flex items-baseline gap-2">
            <span className="text-[34px] font-light leading-none tabular-nums text-ink">{tally.over}</span>
            <span className="text-[14px] text-ink-muted">of {tally.over + tally.under} sites past {limit} {past ? "then" : "now"}</span>
          </p>
          {past ? (
            past.counts.length > 1 ? <Hours {...withMoment(past.counts, { at: past.at, over: tally.over, of: tally.over + tally.under })} now={now} measured said={past.said} /> : <p className="mt-2 text-[13px] text-ink-muted">Reading the past…</p>
          ) : hours.length > 1 && top ? <Hours hours={hours} at={top} now={now} /> : <p className="mt-2 text-[13px] text-ink-muted">No shown model forecasts this measure.</p>}
        </section>
      ) : (
        <p className={cn(CARD, "p-4 text-[13px] text-ink-muted")}>No alert rule watches {measure.label}: nothing says what a shortage is.</p>
      )}
      {children}
    </div>
  );
}

function Tile({ icon, label, value }: { icon: "ok" | "over"; label: string; value: number }) {
  return (
    <div className={cn(CARD, "flex items-center gap-2.5 px-4 py-3")}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 18 18" className="shrink-0">
        {icon === "ok" ? (
          <>
            <circle cx="9" cy="9" r="8" className="fill-ok" />
            <path d="M5.5 9.2l2.4 2.4 4.6-5" fill="none" className="stroke-inverse" strokeWidth="1.8" />
          </>
        ) : (
          <path d="M9 1.5l8 14.5H1z" className="fill-danger" />
        )}
      </svg>
      <p className="flex min-w-0 flex-1 items-baseline justify-between gap-1 whitespace-nowrap text-[13px] text-ink-body">
        {label}
        <span className="text-[24px] font-light leading-none tabular-nums text-ink">{value}</span>
      </p>
    </div>
  );
}

const W = 300;
const H = 78;

/** The hours, with the one nearest to the moment on screen replaced by that moment: the mark and the figure above it are the same count. */
function withMoment(hours: readonly HourCount[], moment: HourCount): { hours: readonly HourCount[]; at: HourCount } {
  const nearest = hours.reduce((m, h) => (Math.abs(h.at - moment.at) < Math.abs(m.at - moment.at) ? h : m));
  return { hours: hours.map((h) => (h === nearest ? moment : h)), at: moment };
}

/**
 * Sites past the threshold, hour by hour. Ahead, a count on the forecasts with
 * the busiest hour marked. Behind, a count of readings with the hour on screen
 * marked, in the ink of what is measured.
 */
function Hours({ hours, at: top, now, measured = false, said }: { hours: readonly HourCount[]; at: HourCount; now: number; measured?: boolean; said?: string }) {
  const runs = runsOf(hours);
  const drawn = runs.flat().map((i) => hours[i]!.over);
  const most = Math.max(...drawn, 1);
  const least = Math.min(...drawn, most);
  const x = (i: number) => (W * i) / (hours.length - 1);
  const y = (n: number) => 57 - (40 * (n - least)) / Math.max(1, most - least);
  const lines = runs.map((run) => ({ from: x(run[0]!), to: x(run[run.length - 1]!), points: run.map((i) => `${x(i).toFixed(1)},${y(hours[i]!.over).toFixed(1)}`).join(" ") }));
  const i = hours.indexOf(top);
  const anchor = x(i) < 50 ? "start" : x(i) > W - 50 ? "end" : "middle";
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" className="mt-1 block" role="img" aria-label={measured ? `Sites measured past the threshold, hour by hour. ${said}: ${top.over} of ${top.of}.` : `Sites forecast past the threshold, hour by hour. The most: ${top.over} of ${top.of}, ${clockText(top.at, now)}.`}>
      <rect x={Math.max(0, x(i) - 8)} y={4} width={16} height={56} rx="4" className="fill-ink" opacity="0.08" />
      {/* An hour that was not read is a hole in the line, never a zero. */}
      {lines.map((l) => (
        <g key={l.from}>
          <polygon points={`${l.from.toFixed(1)},60 ${l.points} ${l.to.toFixed(1)},60`} className={measured ? "fill-ink" : "fill-scenario"} opacity={measured ? 0.1 : 0.14} />
          <polyline points={l.points} fill="none" className={measured ? "stroke-ink-body" : "stroke-scenario"} strokeWidth="1.8" strokeLinejoin="round" />
        </g>
      ))}
      <circle cx={x(i)} cy={y(top.over)} r="3.6" className="fill-ink" />
      <text x={x(i)} y={Math.max(11, y(top.over) - 8)} textAnchor={anchor} fontSize="12" className="fill-ink">
        {top.over}
      </text>
      <text x={0} y={75} fontSize="12" className="fill-ink-muted">
        {!measured && i > 12 ? "now" : ""}
      </text>
      <text x={x(i)} y={75} textAnchor={anchor} fontSize="12" className="fill-ink-body">
        {clockText(top.at, now)}
      </text>
      <text x={W} y={75} textAnchor="end" fontSize="12" className={measured ? "fill-ink-muted" : "fill-scenario"}>
        {i < hours.length * 0.7 ? (measured ? "now" : "forecast") : ""}
      </text>
    </svg>
  );
}
