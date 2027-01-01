"use client";

/**
 * What the Analysis page draws: lines on one axis, and every site in order.
 *
 * The same drawing serves a stretch of time, a day hour by hour, and a period
 * over the one before it: only what stands under the axis changes. A hole in
 * what was read is a hole in the line. The pointer, or the arrow keys, read
 * every line at one step; a drag keeps a part of the period.
 */

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { cn } from "@/lib/cn";

import { dragged } from "../command/drag";
import { niceTicks, scaleFor } from "./chart-geometry";
import { TINTS, type Ranked, type Tick } from "./analysis";

export interface Line {
  id: string;
  label: string;
  /** A colour of `TINTS`, or null for what a line is held against. */
  tint: string | null;
  values: readonly (number | null)[];
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setWidth(Math.max(260, Math.round(el.getBoundingClientRect().width) || 640));
    read();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return { ref, width };
}

const [LEFT, TOP, BOTTOM] = [46, 10, 24];
const RIGHT_BARE = 12;
/** The room a name takes at the end of its line. */
const RIGHT_NAMED = 128;

/** Where the names at the ends of the lines stand: each beside its line, none over another. */
export function endLabels(ends: readonly { id: string; y: number }[], top: number, bottom: number, room = 15): Map<string, number> {
  const sorted = [...ends].sort((a, b) => a.y - b.y).map((e) => ({ ...e }));
  for (let i = 1; i < sorted.length; i += 1) sorted[i]!.y = Math.max(sorted[i]!.y, sorted[i - 1]!.y + room);
  const over = sorted.length ? sorted[sorted.length - 1]!.y - bottom : 0;
  if (over > 0) {
    sorted[sorted.length - 1]!.y -= over;
    for (let i = sorted.length - 2; i >= 0; i -= 1) sorted[i]!.y = Math.min(sorted[i]!.y, sorted[i + 1]!.y - room);
  }
  return new Map(sorted.map((e) => [e.id, Math.max(top, e.y)]));
}

/** A line cut where nothing was read. A value alone between two holes is a dot. */
export function pathsOf(values: readonly (number | null)[], x: (i: number) => number, y: (v: number) => number): { d: string; alone: { x: number; y: number } | null }[] {
  const out: { d: string; alone: { x: number; y: number } | null }[] = [];
  let part: { x: number; y: number }[] = [];
  const flush = () => {
    if (part.length === 1) out.push({ d: "", alone: part[0]! });
    else if (part.length > 1) out.push({ d: part.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" "), alone: null });
    part = [];
  };
  values.forEach((v, i) => (v === null ? flush() : part.push({ x: x(i), y: y(v) })));
  flush();
  return out;
}

export function LinesChart({
  lines,
  labels,
  axis,
  fmt,
  threshold,
  says,
  height = 260,
  named = true,
  onKeep,
}: {
  lines: readonly Line[];
  /** What each step is, said in the readout. */
  labels: readonly string[];
  /** What stands under the axis, for as many labels as there is room for. */
  axis: (room: number) => readonly Tick[];
  fmt: (v: number) => string;
  threshold: number | null;
  /** The whole drawing in one sentence, for a screen reader. */
  says: string;
  height?: number;
  /** Writes the names at the ends of the lines, where there is room. */
  named?: boolean;
  /** A drag over the drawing keeps these steps. Left out, it is only read. */
  onKeep?: (from: number, to: number) => void;
}) {
  const { ref, width } = useWidth();
  const [at, setAt] = useState<number | null>(null);
  const [held, setHeld] = useState<{ from: number; to: number } | null>(null);
  const n = labels.length;
  const ends = named && lines.length > 1 && lines.length <= 4 && width > 520;
  const right = width - (ends ? RIGHT_NAMED : RIGHT_BARE);
  const bottom = height - BOTTOM;
  const scale = useMemo(() => {
    const values = lines.flatMap((l) => l.values.filter((v): v is number => v !== null));
    if (values.length === 0) return scaleFor(threshold === null ? [] : [threshold], false);
    const [lo, hi] = [Math.min(...values), Math.max(...values)];
    // The threshold shares the axis when it is near: far off, it would flatten every line to show a level nothing reached.
    const near = threshold !== null && threshold >= lo - Math.max(hi - lo, 1) && threshold <= hi + Math.max(hi - lo, 1);
    return scaleFor(near ? [...values, threshold] : values, false);
  }, [lines, threshold]);
  const x = (i: number) => LEFT + (n <= 1 ? 0.5 : i / (n - 1)) * (right - LEFT);
  const y = (v: number) => bottom - scale.norm(v) * (bottom - TOP);
  const stepAt = (clientX: number, el: Element): number => {
    const box = el.getBoundingClientRect();
    const px = ((clientX - box.left) / Math.max(1, box.width)) * width;
    return Math.max(0, Math.min(n - 1, Math.round(((px - LEFT) / Math.max(1, right - LEFT)) * (n - 1))));
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const i = stepAt(e.clientX, e.currentTarget);
    setAt(i);
    if (held) setHeld({ ...held, to: i });
  };
  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (!onKeep || e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const i = stepAt(e.clientX, e.currentTarget);
    setHeld({ from: i, to: i });
  };
  const up = () => {
    // A click is not a stretch: three steps are the shortest that says something.
    if (held && Math.abs(held.to - held.from) >= 3) onKeep?.(Math.min(held.from, held.to), Math.max(held.from, held.to));
    setHeld(null);
  };
  const key = (e: KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Escape") return;
    e.preventDefault();
    setAt((i) => (e.key === "Escape" ? null : Math.max(0, Math.min(n - 1, (i ?? (e.key === "ArrowLeft" ? n : -1)) + (e.key === "ArrowLeft" ? -1 : 1)))));
  };
  const inkOf = (l: Line) => l.tint ?? "rgb(var(--s-ink-faint))";
  const endsAt = ends
    ? endLabels(
        lines.flatMap((l) => {
          const last = l.values.reduce<number | null>((s, v) => v ?? s, null);
          return last === null ? [] : [{ id: l.id, y: y(last) }];
        }),
        TOP,
        bottom,
      )
    : null;
  const ticks = niceTicks(scale, 4).filter((t) => t >= scale.min && t <= scale.max);
  const readAt = at !== null && at < n ? at : null;

  return (
    <div ref={ref} className="relative">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        height={height}
        role="img"
        aria-label={says}
        tabIndex={0}
        onPointerMove={move}
        onPointerLeave={() => !held && setAt(null)}
        onPointerDown={down}
        onPointerUp={up}
        onPointerCancel={() => setHeld(null)}
        onKeyDown={key}
        onBlur={() => setAt(null)}
        className={cn("block touch-pan-y rounded-lg focus:outline-none focus-visible:ring-1 focus-visible:ring-line-strong", onKeep && "cursor-crosshair select-none")}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={LEFT} y1={y(t)} x2={right} y2={y(t)} className="stroke-line-soft" strokeWidth="1" />
            <text x={LEFT - 8} y={y(t) + 4} textAnchor="end" fontSize="12" className="fill-ink-muted tabular-nums">
              {fmt(t)}
            </text>
          </g>
        ))}
        {axis(Math.max(2, Math.floor((right - LEFT) / 64))).map(({ i, label }) => (
          <text key={i} x={x(i)} y={height - 6} textAnchor={x(i) < LEFT + 20 ? "start" : x(i) > right - 20 ? "end" : "middle"} fontSize="12" className="fill-ink-muted">
            {label}
          </text>
        ))}
        {threshold !== null && threshold >= scale.min && threshold <= scale.max ? (
          <line x1={LEFT} y1={y(threshold)} x2={right} y2={y(threshold)} className="stroke-danger" strokeWidth="1" strokeDasharray="3 3" opacity="0.8">
            <title>Alert threshold: {fmt(threshold)}</title>
          </line>
        ) : null}
        {held ? <rect x={Math.min(x(held.from), x(held.to))} y={TOP} width={Math.abs(x(held.to) - x(held.from))} height={bottom - TOP} className="fill-ink" opacity="0.1" /> : null}
        {lines.map((l) => (
          <g key={l.id} data-line={l.id}>
            {pathsOf(l.values, x, y).map((p, i) =>
              p.alone ? <circle key={i} cx={p.alone.x} cy={p.alone.y} r="2" fill={inkOf(l)} /> : <path key={i} d={p.d} fill="none" stroke={inkOf(l)} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={l.tint ? undefined : "4 4"} />,
            )}
            {endsAt?.has(l.id) ? (
              <>
                <circle cx={right + 10} cy={endsAt.get(l.id)!} r="4" fill={inkOf(l)} />
                <text x={right + 19} y={endsAt.get(l.id)! + 4} fontSize="12" className="fill-ink-body">
                  {l.label.length > 16 ? `${l.label.slice(0, 15)}…` : l.label}
                  <title>{l.label}</title>
                </text>
              </>
            ) : null}
          </g>
        ))}
        {readAt !== null ? (
          <g pointerEvents="none">
            <line x1={x(readAt)} y1={TOP} x2={x(readAt)} y2={bottom} className="stroke-ink-faint" strokeWidth="1" />
            {lines.map((l) => (l.values[readAt] == null ? null : <circle key={l.id} cx={x(readAt)} cy={y(l.values[readAt]!)} r="4" fill={inkOf(l)} className="stroke-surface" strokeWidth="2" />))}
          </g>
        ) : null}
      </svg>
      {readAt !== null && !held ? (
        <div role="status" style={{ left: `${(100 * x(readAt)) / width}%`, top: TOP }} className={cn("pointer-events-none absolute z-10 min-w-[10rem] rounded-lg bg-surface-hover px-3 py-2 text-[13px] shadow-lg shadow-black/40", x(readAt) > width / 2 ? "-translate-x-[calc(100%+10px)]" : "translate-x-[10px]")}>
          <p className="m-0 mb-1 whitespace-nowrap text-ink-muted">{labels[readAt]}</p>
          {lines.map((l) => (
            <p key={l.id} className="m-0 flex items-center gap-2 whitespace-nowrap">
              <span aria-hidden="true" className="h-0.5 w-3 shrink-0 rounded" style={{ background: inkOf(l) }} />
              <span className="tabular-nums text-ink">{l.values[readAt] == null ? "no reading" : fmt(l.values[readAt]!)}</span>
              <span className="max-w-[14rem] truncate text-ink-muted">{l.label}</span>
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Every site in order. A bar is as long as its figure, from zero, in one hue:
 * the colours are the sites drawn on the other charts. A site is added with a
 * click, or dragged onto the chart.
 */
export function RankingBars({ rows, fmt, slots, onPick, full }: { rows: readonly Ranked[]; fmt: (v: number) => string; slots: ReadonlyMap<string, number>; onPick?: (id: string) => void; full?: boolean }) {
  const most = Math.max(1e-9, ...rows.map((r) => Math.abs(r.value)));
  return (
    <ol className="m-0 flex list-none flex-col gap-0.5 p-0">
      {rows.map((r, i) => {
        const slot = slots.get(r.id);
        const body = (
          <>
            <span className="w-6 shrink-0 text-right text-[12px] tabular-nums text-ink-faint">{i + 1}</span>
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline gap-2">
                {slot !== undefined ? <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 self-center rounded-full" style={{ background: TINTS[slot] }} /> : null}
                <span className="min-w-0 flex-1 truncate text-[14px] text-ink" title={r.label}>
                  {r.label}
                </span>
                <span className="shrink-0 text-[14px] tabular-nums text-ink">{fmt(r.value)}</span>
              </span>
              <span aria-hidden="true" className="mt-1 block h-1.5 rounded-full bg-line-soft">
                <span className="block h-full rounded-full bg-ink-faint" style={{ width: `${(100 * Math.abs(r.value)) / most}%` }} />
              </span>
            </span>
          </>
        );
        return (
          <li key={r.id} {...(onPick && slot === undefined ? dragged({ kind: "entity", id: r.id, label: r.label }) : {})}>
            {onPick ? (
              <button type="button" aria-pressed={slot !== undefined} disabled={slot === undefined && full} onClick={() => onPick(r.id)} className={cn("flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-surface-hover disabled:opacity-60", slot === undefined && "cursor-grab", slot !== undefined && "bg-surface-hover")}>
                {body}
              </button>
            ) : (
              <span className="flex items-center gap-2 px-2 py-1.5">{body}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
