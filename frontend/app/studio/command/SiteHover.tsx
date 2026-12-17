"use client";

/**
 * The card a site shows when the pointer is over it, without a click, and the
 * list that says which figures it carries. The card never takes the pointer:
 * the dot under it keeps its click.
 */

import { ArrowUpRight, Check, GripVertical } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { cn } from "@/lib/cn";

import { fetchForecastsByUnit, type UnitFigures } from "../forecast-models-api";
import { dragged, putOn, useDrop } from "./drag";
import { calmName } from "./network-overview";
import { figureText, type Figure as Shown } from "./site-figures";
import { HOVER_MOST, MAP_MEASURE, cardPlace, readHoverKeys, toggleHoverKey, type HoverLine } from "./site-hover";

/** What the card needs of the map, so that a test can stand for it. */
export interface HoverMap {
  project: (at: [number, number]) => { x: number; y: number };
  getContainer: () => { clientWidth: number; clientHeight: number };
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

const NONE: ReadonlyMap<string, UnitFigures> = new Map();
const EMPTY: UnitFigures = { forecasts: [], values: [], assumes: [] };

/** The latest forecasts of the measures the map has not read itself, and what the formulas give. Read once for all the sites, never on a hover. One not read yet is absent. */
export function useForecastsOfMeasures(env: string | null, metrics: readonly string[], stamp: number): ReadonlyMap<string, UnitFigures> {
  const wanted = metrics.join("\n");
  const [held, setHeld] = useState<{ env: string; byMetric: ReadonlyMap<string, UnitFigures> } | null>(null);
  useEffect(() => {
    if (!env || wanted === "") return;
    let gone = false;
    // Each is drawn as it comes: a formula takes longer to compute than a forecast to read.
    for (const m of wanted.split("\n"))
      void fetchForecastsByUnit(env, m)
        .then((r): UnitFigures => ({ ...EMPTY, ...r }))
        .catch(() => null)
        .then((read) => {
          if (gone) return;
          setHeld((was) => {
            const before = was?.env === env ? was.byMetric : NONE;
            // A read that fails keeps what was last read.
            return { env, byMetric: new Map(before).set(m, read ?? before.get(m) ?? EMPTY) };
          });
        });
    return () => {
      gone = true;
    };
  }, [env, wanted, stamp]);
  return held && held.env === env ? held.byMetric : NONE;
}

export function SiteHover({
  map,
  pad,
  at,
  size,
  name,
  capacity,
  lines,
  pending = [],
  assumes = [],
  then = null,
  plan,
}: {
  map: HoverMap;
  /** What the columns, the bar and the timeline cover. */
  pad: { left: number; right: number; top: number; bottom: number };
  at: [number, number];
  /** The width of the site's dot, which stands on its point. */
  size: number;
  name: string;
  capacity: number;
  lines: readonly HoverLine[];
  /** The figures still being computed, by name. */
  pending?: readonly string[];
  /** What the formulas shown take for granted. */
  assumes?: readonly string[];
  /** The page is at a moment behind now: which. The figures are what was read then. */
  then?: string | null;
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
      const card = { width: ref.current?.offsetWidth ?? 0, height: ref.current?.offsetHeight ?? 0 };
      setPlace(cardPlace({ x: p.x, y: p.y - size / 2 }, size / 2 + 14, card, { width, height, pad }));
    };
    put();
    map.on("move", put);
    return () => {
      map.off("move", put);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, lng, lat, size, pad.left, pad.right, pad.top, pad.bottom, lines.length, pending.length, assumes.length, plan]);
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
        {then ? null : <ArrowUpRight className="mt-0.5 h-4 w-4 shrink-0 text-ink" aria-hidden="true" />}
      </div>
      {then ? <span className="-mt-2 text-[13px] text-ink-muted">{then}</span> : null}
      {first ? (
        <div className="flex flex-col">
          <span className="text-[14px] leading-snug text-ink-body">{first.label}</span>
          <When line={first} />
          <Figure line={first} className="mt-2 text-[46px]" unit="text-[20px]" />
          <Now line={first} className="mt-1.5" />
        </div>
      ) : pending.length === 0 ? (
        <span className="text-[14px] text-ink-muted">{then ? "No reading here then." : "No value here for what is chosen."}</span>
      ) : null}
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
      {pending.length > 0 ? <span className="text-[13px] leading-snug text-ink-muted">Computing {pending.join(", ")}…</span> : null}
      {assumes.length > 0 ? <span className="line-clamp-3 text-[13px] leading-snug text-warn-ink">Assumed: {assumes.join("; ")}</span> : null}
      {plan ? <span className="text-[14px] leading-snug text-teal">{plan}</span> : null}
      {capacity > 0 ? <span className="text-[13px] leading-none text-ink-muted">{capacity.toLocaleString("en-CA")} beds and places in all</span> : null}
    </div>
  );
}

/** A forecast, a computed figure and a reading are never the same words. */
function When({ line }: { line: HoverLine }) {
  if (line.formula) return <span className="text-[13px] leading-snug text-scenario">{line.forecastAt ? `Computed ahead, ${line.forecastAt}` : "Computed now"}{line.note ? ` · ${line.note}` : ""}</span>;
  if (line.readAt) return <span className="text-[13px] leading-snug text-ink-muted">Measured, {line.readAt}</span>;
  return line.forecastAt ? <span className="text-[13px] leading-snug text-scenario">Forecast, {line.forecastAt}</span> : <span className="text-[13px] leading-snug text-ink-muted">Now{line.age ? `, ${line.age}` : ""}</span>;
}

function Now({ line, className }: { line: HoverLine; className?: string }) {
  if (!line.forecastAt) return null;
  return <span className={cn("text-[13px] leading-snug text-ink-muted", className)}>{line.formula ? (line.reading === null ? "" : `${figureText(line.reading, line)} this hour`) : line.reading === null ? "No reading now" : `${figureText(line.reading, line)} now${line.age ? `, ${line.age}` : ""}`}</span>;
}

function Figure({ line, className, unit }: { line: HoverLine; className: string; unit: string }) {
  const text = figureText(line.value, line);
  const share = text.endsWith("%");
  return (
    <span className={cn("font-light leading-none tracking-[-0.02em] tabular-nums", line.past ? "text-danger-ink" : "text-ink", className)}>
      {share ? text.slice(0, -1) : text}
      {share ? <span className={cn("tracking-normal", unit)}>%</span> : null}
    </span>
  );
}

/** Which figures the card carries: the measure of the map, any other a site has a value for, and the formulas of the project. */
export function HoverChoice({ keys, map, offered, onKeys }: { keys: readonly string[]; map: Shown; offered: readonly Shown[]; onKeys: (next: string[]) => void }) {
  const all = [{ key: MAP_MEASURE, label: `The one on the map: ${map.label}` }, ...offered.filter((m) => m.key !== map.key)];
  const chosen = keys.flatMap((k) => all.find((m) => m.key === k) ?? []);
  const isFormula = (key: string) => offered.some((m) => m.key === key && m.formula);
  const measures = all.filter((m) => !keys.includes(m.key) && !isFormula(m.key));
  const formulas = all.filter((m) => !keys.includes(m.key) && isFormula(m.key));
  return (
    <div className="flex flex-col gap-1">
      {/* What the card carries comes first, in its order: the first is the one written large. */}
      <Rows said="Shown when the pointer is over a site" rows={chosen} keys={keys} onKeys={onKeys} />
      {chosen.length > 1 ? <p className="px-2.5 pb-1 text-[13px] text-ink-faint">The first is written large. Drag to change the order.</p> : null}
      {measures.length > 0 ? <Rows said="Other measures" rows={measures} keys={keys} onKeys={onKeys} /> : null}
      {formulas.length > 0 ? (
        <>
          <p className="px-2.5 pt-2 text-[13px] text-ink-muted">Computed by your formulas</p>
          <Rows said="Computed by your formulas" rows={formulas} keys={keys} onKeys={onKeys} />
        </>
      ) : null}
    </div>
  );
}

function Rows({ said, rows, keys, onKeys }: { said: string; rows: readonly { key: string; label: string }[]; keys: readonly string[]; onKeys: (next: string[]) => void }) {
  return (
    <div role="group" aria-label={said} className="flex flex-col gap-1">
      {rows.map((m) => (
        <FigureRow key={m.key} figure={m} keys={keys} onKeys={onKeys} />
      ))}
    </div>
  );
}

function FigureRow({ figure: m, keys, onKeys }: { figure: { key: string; label: string }; keys: readonly string[]; onKeys: (next: string[]) => void }) {
  const on = keys.includes(m.key);
  const movable = on && keys.length > 1;
  const drop = useDrop((d) => on && d.kind === "figure" && d.id !== m.key && (keys.includes(d.id) || keys.length < HOVER_MOST), (d) => onKeys(putOn(keys, d.id, m.key)));
  const full = !on && keys.length >= HOVER_MOST;
  return (
    <div {...(full ? {} : dragged({ kind: "figure", id: m.key, label: m.label }))} {...drop.props} className={cn("flex items-center rounded-lg", on && "bg-surface-hover", !full && "cursor-grab", drop.over ? "ring-2 ring-brand/70" : drop.ready && "ring-1 ring-brand/30")}>
      {movable ? <GripVertical className="ml-1.5 h-4 w-4 shrink-0 text-ink-faint" aria-hidden="true" /> : null}
      <button
        type="button"
        role="checkbox"
        aria-checked={on}
        disabled={on ? keys.length === 1 : full}
        onClick={() => onKeys(toggleHoverKey(keys, m.key))}
        className={cn("flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[14px] disabled:cursor-default", on ? "text-ink" : "text-ink-muted hover:bg-surface-hover hover:text-ink disabled:opacity-50")}
      >
        <span aria-hidden="true" className={cn("flex h-4 w-4 shrink-0 items-center justify-center rounded-full", on ? "bg-brand text-inverse" : "bg-line-strong")}>
          {on ? <Check className="h-3 w-3" /> : null}
        </span>
        {m.label}
      </button>
    </div>
  );
}
