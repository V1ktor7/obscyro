"use client";

/**
 * The card a site shows when the pointer is over it, without a click, and the
 * list that says which figures it carries. The card never takes the pointer:
 * the dot under it keeps its click.
 */

import { ArrowUpRight, Check } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { cn } from "@/lib/cn";

import { fetchForecastsByUnit, type UnitForecast } from "../forecast-models-api";
import { formatMetricValue } from "../twin-ui";
import { calmName } from "./network-overview";
import { HOVER_MOST, MAP_MEASURE, cardPlace, readHoverKeys, toggleHoverKey, type HoverLine, type HoverMeasure } from "./site-hover";

/** What the card needs of the map, so that a test can stand for it. */
export interface HoverMap {
  project: (at: [number, number]) => { x: number; y: number };
  getContainer: () => { clientWidth: number; clientHeight: number };
  getPadding: () => { left?: number; right?: number; top?: number; bottom?: number };
  on: (type: "move", f: () => void) => unknown;
  off: (type: "move", f: () => void) => unknown;
}

const storeKey = (env: string) => `obscyro:site-hover:${env}`;

/** The figures chosen for a project, as this browser kept them. */
export function useHoverKeys(env: string | null): [string[], (next: string[]) => void] {
  const [keys, setKeys] = useState<string[]>([MAP_MEASURE]);
  useEffect(() => {
    if (!env) return;
    try {
      setKeys(readHoverKeys(localStorage.getItem(storeKey(env))));
    } catch {
      setKeys([MAP_MEASURE]);
    }
  }, [env]);
  const save = useCallback(
    (next: string[]) => {
      setKeys(next);
      try {
        if (env) localStorage.setItem(storeKey(env), JSON.stringify(next));
      } catch {
        // A browser that keeps nothing: the choice holds until the page is left.
      }
    },
    [env],
  );
  return [keys, save];
}

const NONE: ReadonlyMap<string, UnitForecast[]> = new Map();

/** The latest forecasts of the measures the map has not read itself. Read once for all the sites, never on a hover. */
export function useForecastsOfMeasures(env: string | null, metrics: readonly string[], stamp: number): ReadonlyMap<string, UnitForecast[]> {
  const wanted = metrics.join("\n");
  const [held, setHeld] = useState<{ env: string; byMetric: ReadonlyMap<string, UnitForecast[]> } | null>(null);
  useEffect(() => {
    if (!env || wanted === "") return;
    let gone = false;
    void Promise.all(
      wanted.split("\n").map((m) =>
        fetchForecastsByUnit(env, m)
          .then((r) => [m, r.forecasts] as const)
          .catch(() => [m, [] as UnitForecast[]] as const),
      ),
    ).then((all) => !gone && setHeld({ env, byMetric: new Map(all) }));
    return () => {
      gone = true;
    };
  }, [env, wanted, stamp]);
  return held && held.env === env ? held.byMetric : NONE;
}

export function SiteHover({
  map,
  at,
  size,
  name,
  capacity,
  lines,
  plan,
}: {
  map: HoverMap;
  at: [number, number];
  /** The width of the site's dot, which stands on its point. */
  size: number;
  name: string;
  capacity: number;
  lines: readonly HoverLine[];
  /** What the scenario on screen comes to here. */
  plan?: string | null;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const [lng, lat] = at;
  useLayoutEffect(() => {
    const put = () => {
      const p = map.project([lng, lat]);
      const { clientWidth: width, clientHeight: height } = map.getContainer();
      const pad = map.getPadding();
      const card = { width: ref.current?.offsetWidth ?? 0, height: ref.current?.offsetHeight ?? 0 };
      setPlace(cardPlace({ x: p.x, y: p.y - size / 2 }, size / 2 + 14, card, { width, height, pad: { left: pad.left ?? 0, right: pad.right ?? 0, top: pad.top ?? 0, bottom: pad.bottom ?? 0 } }));
    };
    put();
    map.on("move", put);
    return () => {
      map.off("move", put);
    };
  }, [map, lng, lat, size, lines.length, plan]);
  const [first, ...others] = lines;
  return (
    <div
      ref={ref}
      role="tooltip"
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? "visible" : "hidden" }}
      className="pointer-events-none absolute z-[5] flex w-[248px] flex-col gap-3 rounded-xl border border-line bg-surface/90 px-4 py-3.5 shadow-lg shadow-black/40 backdrop-blur-xl"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 text-[16px] font-medium leading-tight text-ink">{calmName(name)}</span>
        <ArrowUpRight className="mt-0.5 h-4 w-4 shrink-0 text-ink" aria-hidden="true" />
      </div>
      {first ? (
        <div className="flex flex-col">
          <span className="text-[14px] leading-snug text-ink-body">{first.label}</span>
          <When line={first} />
          <Figure line={first} className="mt-2 text-[46px]" unit="text-[20px]" />
          <Now line={first} className="mt-1.5" />
        </div>
      ) : (
        <span className="text-[14px] text-ink-muted">No reading of what is chosen here.</span>
      )}
      {others.map((l) => (
        <div key={l.key} className="flex items-end justify-between gap-3 border-t border-line-soft pt-2.5">
          <span className="flex min-w-0 flex-col">
            <span className="text-[14px] leading-snug text-ink-body">{l.label}</span>
            <When line={l} />
            <Now line={l} />
          </span>
          <Figure line={l} className="shrink-0 text-[28px]" unit="text-[14px]" />
        </div>
      ))}
      {plan ? <span className="text-[14px] leading-snug text-teal">{plan}</span> : null}
      {capacity > 0 ? <span className="text-[13px] leading-none text-ink-muted">{capacity.toLocaleString("en-CA")} beds and places in all</span> : null}
    </div>
  );
}

/** A forecast and a reading are never the same words, nor the same colour. */
function When({ line }: { line: HoverLine }) {
  return line.forecastAt ? <span className="text-[13px] leading-snug text-scenario">Forecast, {line.forecastAt}</span> : <span className="text-[13px] leading-snug text-ink-muted">Now{line.age ? `, ${line.age}` : ""}</span>;
}

function Now({ line, className }: { line: HoverLine; className?: string }) {
  if (!line.forecastAt) return null;
  return <span className={cn("text-[13px] leading-snug text-ink-muted", className)}>{line.reading === null ? "No reading now" : `${formatMetricValue(line.reading, line.unit)} now${line.age ? `, ${line.age}` : ""}`}</span>;
}

function Figure({ line, className, unit }: { line: HoverLine; className: string; unit: string }) {
  const text = formatMetricValue(line.value, line.unit);
  const share = text.endsWith("%");
  return (
    <span className={cn("font-light leading-none tracking-[-0.02em] tabular-nums", line.past ? "text-danger-ink" : "text-ink", className)}>
      {share ? text.slice(0, -1) : text}
      {share ? <span className={cn("tracking-normal", unit)}>%</span> : null}
    </span>
  );
}

/** Which figures the card carries: the measure of the map, and any other a site has a value for. */
export function HoverChoice({ keys, map, offered, onKeys }: { keys: readonly string[]; map: HoverMeasure; offered: readonly HoverMeasure[]; onKeys: (next: string[]) => void }) {
  const rows = [{ key: MAP_MEASURE, label: `The one on the map: ${map.label}` }, ...offered.filter((m) => m.key !== map.key)];
  return (
    <div role="group" aria-label="Shown when the pointer is over a site" className="flex flex-col gap-1">
      {rows.map((m) => {
        const on = keys.includes(m.key);
        return (
          <button
            key={m.key}
            type="button"
            role="checkbox"
            aria-checked={on}
            disabled={on ? keys.length === 1 : keys.length >= HOVER_MOST}
            onClick={() => onKeys(toggleHoverKey(keys, m.key))}
            className={cn("flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[14px] disabled:cursor-default", on ? "bg-surface-hover text-ink" : "text-ink-muted hover:bg-surface-hover hover:text-ink disabled:opacity-50")}
          >
            <span aria-hidden="true" className={cn("flex h-4 w-4 shrink-0 items-center justify-center rounded-full", on ? "bg-brand text-inverse" : "bg-line-strong")}>
              {on ? <Check className="h-3 w-3" /> : null}
            </span>
            {m.label}
          </button>
        );
      })}
    </div>
  );
}
