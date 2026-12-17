"use client";

/**
 * The network at a glance, in the left column of the map: the sites each side
 * of the threshold, how many are forecast past it hour by hour, and the few to
 * look at first. A card selects its site.
 *
 * What is measured is drawn in white and what a model says in its own colour.
 */

import type { TwinMetric, TwinNetworkSite } from "@/lib/platform-api";
import { cn } from "@/lib/cn";

import type { UnitForecast } from "../forecast-models-api";
import { formatMetricValue } from "../twin-ui";
import { busiest, calmName, cardsOf, overAhead, tallyNow, type HourCount, type SiteCard } from "./network-overview";
import { clockText } from "./site-levers";
import type { BandRule } from "./site-metric";

type Unit = TwinMetric["unit"];
const CARD = "rounded-xl bg-surface/85 backdrop-blur-xl";

export function NetworkOverview({
  sites,
  forecasts,
  measure,
  rule,
  selectedId,
  now,
  onPick,
}: {
  sites: readonly TwinNetworkSite[];
  forecasts: ReadonlyMap<string, UnitForecast>;
  measure: { key: string; label: string; unit: Unit };
  rule: BandRule | null;
  selectedId: string | null;
  now: number;
  onPick: (siteId: string) => void;
}) {
  const tally = tallyNow(sites, measure.key, rule);
  const hours = overAhead(forecasts, rule, now);
  const top = busiest(hours);
  const cards = cardsOf(sites, forecasts, measure.key, rule, selectedId, now);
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
        <section aria-label={`${measure.label}, over the network`} className={cn(CARD, "shrink-0 p-4")}>
          <h2 className="text-[15px] text-ink">{measure.label}</h2>
          <p className="mt-1 flex items-baseline gap-2">
            <span className="text-[42px] font-light leading-none tabular-nums text-ink">{tally.over}</span>
            <span className="text-[14px] text-ink-muted">of {tally.over + tally.under} sites past {limit} now</span>
          </p>
          {hours.length > 1 && top ? <Ahead hours={hours} top={top} now={now} /> : <p className="mt-2 text-[13px] text-ink-muted">No shown model forecasts this measure.</p>}
        </section>
      ) : (
        <p className={cn(CARD, "p-4 text-[13px] text-ink-muted")}>No alert rule watches {measure.label}: nothing says what a shortage is.</p>
      )}
      {cards.length > 0 ? (
        <div className="grid shrink-0 grid-cols-2 gap-2">
          {cards.map((c) => (
            <Card key={c.id} card={c} unit={measure.unit} rule={rule} selected={c.id === selectedId} now={now} onPick={() => onPick(c.id)} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Tile({ icon, label, value }: { icon: "ok" | "over"; label: string; value: number }) {
  return (
    <div className={cn(CARD, "flex flex-col gap-1 px-4 py-3")}>
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18">
        {icon === "ok" ? (
          <>
            <circle cx="9" cy="9" r="8" className="fill-ok" />
            <path d="M5.5 9.2l2.4 2.4 4.6-5" fill="none" className="stroke-inverse" strokeWidth="1.8" />
          </>
        ) : (
          <path d="M9 1.5l8 14.5H1z" className="fill-danger" />
        )}
      </svg>
      <p className="flex items-baseline justify-between gap-2 text-[14px] text-ink-body">
        {label}
        <span className="text-[28px] font-light leading-none tabular-nums text-ink">{value}</span>
      </p>
    </div>
  );
}

const W = 300;
const H = 104;

/** Sites past the threshold, hour by hour: a count on the forecasts, with the busiest hour marked. */
function Ahead({ hours, top, now }: { hours: readonly HourCount[]; top: HourCount; now: number }) {
  const most = Math.max(...hours.map((h) => h.over), 1);
  const least = Math.min(...hours.map((h) => h.over));
  const x = (i: number) => (W * i) / (hours.length - 1);
  const y = (n: number) => 82 - (62 * (n - least)) / Math.max(1, most - least);
  const line = hours.map((h, i) => `${x(i).toFixed(1)},${y(h.over).toFixed(1)}`).join(" ");
  const i = hours.indexOf(top);
  const anchor = x(i) < 50 ? "start" : x(i) > W - 50 ? "end" : "middle";
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" className="mt-2 block" role="img" aria-label={`Sites forecast past the threshold, hour by hour. The most: ${top.over} of ${top.of}, ${clockText(top.at, now)}.`}>
      <rect x={Math.max(0, x(i) - 8)} y={8} width={16} height={78} rx="4" className="fill-ink" opacity="0.08" />
      <polygon points={`0,86 ${line} ${W},86`} className="fill-scenario" opacity="0.14" />
      <polyline points={line} fill="none" className="stroke-scenario" strokeWidth="1.8" strokeLinejoin="round" />
      <circle cx={x(i)} cy={y(top.over)} r="3.6" className="fill-ink" />
      <text x={x(i)} y={Math.max(11, y(top.over) - 8)} textAnchor={anchor} fontSize="12" className="fill-ink">
        {top.over}
      </text>
      <text x={0} y={101} fontSize="12" className="fill-ink-muted">
        {i > 12 ? "now" : ""}
      </text>
      <text x={x(i)} y={101} textAnchor={anchor} fontSize="12" className="fill-ink-body">
        {clockText(top.at, now)}
      </text>
      <text x={W} y={101} textAnchor="end" fontSize="12" className="fill-scenario">
        {i < hours.length - 22 ? "forecast" : ""}
      </text>
    </svg>
  );
}

function Card({ card: c, unit, rule, selected, now, onPick }: { card: SiteCard; unit: Unit; rule: BandRule | null; selected: boolean; now: number; onPick: () => void }) {
  const said = c.over ? "Over now" : c.crossesAt !== null ? `Over ${clockText(c.crossesAt, now)}` : c.value === null ? "No reading" : rule ? "Under" : "";
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={selected}
      className={cn(
        "flex min-h-[168px] flex-col justify-between gap-1 rounded-xl px-3.5 py-3 text-left transition-colors",
        selected ? "bg-[linear-gradient(165deg,rgb(124_138_128)_0%,rgb(58_68_61)_46%,rgb(23_28_25)_100%)] text-ink" : "bg-surface/85 backdrop-blur-xl hover:bg-surface-hover",
      )}
    >
      <span className="line-clamp-2 text-[14px] leading-tight text-ink">{calmName(c.name)}</span>
      <svg aria-hidden="true" viewBox="0 0 130 54" width="92" className="self-center stroke-ink" fill="none" strokeOpacity="0.75" strokeWidth="1.2" strokeLinejoin="round" strokeLinecap="round">
        <path d="M14 27h66l24-15h12M14 21h62l26-16M14 18v12M30 27l28 17M86 27L54 44M22 44h78M36 21v-6h24v6" />
        <circle cx="28" cy="48" r="4" />
        <circle cx="94" cy="48" r="4" />
      </svg>
      <span className="flex w-full items-baseline justify-between gap-1">
        <span className={cn("text-[12px] leading-tight", selected ? "text-ink-body" : "text-ink-muted")}>{said}</span>
        <span className={cn("text-[24px] font-light leading-none tabular-nums", c.over ? "text-danger-ink" : "text-ink")}>{c.value === null ? "—" : formatMetricValue(c.value, unit)}</span>
      </span>
      <Spark values={c.ahead} threshold={rule?.threshold ?? null} />
    </button>
  );
}

/** The forecast of a site over the hours ahead, against the threshold. Nothing is drawn where nothing is forecast. */
function Spark({ values, threshold }: { values: readonly (number | null)[]; threshold: number | null }) {
  const known = values.flatMap((v) => (v === null ? [] : [v]));
  if (known.length < 2) return <span className="block h-[26px]" />;
  const all = threshold === null ? known : [...known, threshold];
  const [low, high] = [Math.min(...all), Math.max(...all)];
  const y = (v: number) => 23 - (20 * (v - low)) / Math.max(1e-9, high - low);
  const points = values.flatMap((v, i) => (v === null ? [] : [`${((130 * i) / (values.length - 1)).toFixed(1)},${y(v).toFixed(1)}`])).join(" ");
  return (
    <svg aria-hidden="true" viewBox="0 0 130 26" width="100%" className="block">
      {threshold !== null ? <line x1="0" x2="130" y1={y(threshold)} y2={y(threshold)} className="stroke-ink" strokeOpacity="0.45" strokeDasharray="2 3" /> : null}
      <polyline points={points} fill="none" className="stroke-scenario" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}
