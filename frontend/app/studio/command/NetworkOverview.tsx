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
import { busiest, overAhead, tallyNow, type HourCount } from "./network-overview";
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
  children,
}: {
  sites: readonly TwinNetworkSite[];
  forecasts: ReadonlyMap<string, UnitForecast>;
  measure: { key: string; label: string; unit: Unit };
  rule: BandRule | null;
  now: number;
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
        <section aria-label={`${measure.label}, over the network`} className={cn(CARD, "shrink-0 px-4 py-3")}>
          <h2 className="text-[15px] text-ink">{measure.label}</h2>
          <p className="mt-1 flex items-baseline gap-2">
            <span className="text-[34px] font-light leading-none tabular-nums text-ink">{tally.over}</span>
            <span className="text-[14px] text-ink-muted">of {tally.over + tally.under} sites past {limit} now</span>
          </p>
          {hours.length > 1 && top ? <Ahead hours={hours} top={top} now={now} /> : <p className="mt-2 text-[13px] text-ink-muted">No shown model forecasts this measure.</p>}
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
    <div className={cn(CARD, "flex items-center gap-2.5 px-4 py-2.5")}>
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
      <p className="flex min-w-0 flex-1 items-baseline justify-between gap-1 whitespace-nowrap text-[14px] text-ink-body">
        {label}
        <span className="text-[28px] font-light leading-none tabular-nums text-ink">{value}</span>
      </p>
    </div>
  );
}

const W = 300;
const H = 78;

/** Sites past the threshold, hour by hour: a count on the forecasts, with the busiest hour marked. */
function Ahead({ hours, top, now }: { hours: readonly HourCount[]; top: HourCount; now: number }) {
  const most = Math.max(...hours.map((h) => h.over), 1);
  const least = Math.min(...hours.map((h) => h.over));
  const x = (i: number) => (W * i) / (hours.length - 1);
  const y = (n: number) => 57 - (40 * (n - least)) / Math.max(1, most - least);
  const line = hours.map((h, i) => `${x(i).toFixed(1)},${y(h.over).toFixed(1)}`).join(" ");
  const i = hours.indexOf(top);
  const anchor = x(i) < 50 ? "start" : x(i) > W - 50 ? "end" : "middle";
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" className="mt-1 block" role="img" aria-label={`Sites forecast past the threshold, hour by hour. The most: ${top.over} of ${top.of}, ${clockText(top.at, now)}.`}>
      <rect x={Math.max(0, x(i) - 8)} y={4} width={16} height={56} rx="4" className="fill-ink" opacity="0.08" />
      <polygon points={`0,60 ${line} ${W},60`} className="fill-scenario" opacity="0.14" />
      <polyline points={line} fill="none" className="stroke-scenario" strokeWidth="1.8" strokeLinejoin="round" />
      <circle cx={x(i)} cy={y(top.over)} r="3.6" className="fill-ink" />
      <text x={x(i)} y={Math.max(11, y(top.over) - 8)} textAnchor={anchor} fontSize="12" className="fill-ink">
        {top.over}
      </text>
      <text x={0} y={75} fontSize="12" className="fill-ink-muted">
        {i > 12 ? "now" : ""}
      </text>
      <text x={x(i)} y={75} textAnchor={anchor} fontSize="12" className="fill-ink-body">
        {clockText(top.at, now)}
      </text>
      <text x={W} y={75} textAnchor="end" fontSize="12" className="fill-scenario">
        {i < hours.length - 22 ? "forecast" : ""}
      </text>
    </svg>
  );
}
