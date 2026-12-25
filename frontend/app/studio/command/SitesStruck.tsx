"use client";

/**
 * The sites an event hits, one under the other, in the timeline of the network
 * map: the event at the top, on the hours it lasts, and under it a line per
 * site. Each site is held against itself: a grey band is what is usual there
 * at that hour, and its line turns red where the event takes it out of it. The
 * furthest out is first.
 *
 * It takes the place of the one site the timeline draws, in the same bar and
 * at the same height: the list scrolls inside.
 *
 * Every figure is the server's. A press on − or + says how hard the event hits
 * one site; the server counts again, and the list keeps its order until the
 * pointer leaves it, so that a line does not move away from under the hand.
 */

import { Minus, Plus, X } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/cn";

import { amountAt, spanSaid, touches, type TriedEvent } from "./events-ahead";
import { midnights, pressOf, pressed, struckSaid, type StruckRow } from "./events-several";
import type { Place } from "./forecast-scenario";
import { HowToRead } from "./HowToRead";
import { PlanDrop, useWidth } from "./NetworkTimeline";
import { PlanBlocks } from "./PlanBlocks";
import { clockText } from "./site-levers";

const HOUR = 3_600_000;
/** The room beside the drawing: the name of a site, how hard it is hit, and what it comes to. */
const NAME_W = 190;
const FORCE_W = 100;
const PEAK_W = 108;
/** Under this width the name of a site is given less room, and under the next one a site takes two lines. */
const ROOMY = 720;
const TIGHT = 480;
const LANE_H = 34;
const BLOCK_ROW = 25;
const BLOCK_H = 21;
const AXIS_H = 16;

/** An event as this list needs it: what one press adds to it, and how its amount is written. */
export interface StruckEvent extends TriedEvent {
  in: "units" | "percent";
  /** "20% more “Patients”". Null: nobody said how much. */
  change: string | null;
}

const STATE: Record<StruckRow["state"], { says: string; tone: string }> = {
  out: { says: "unusual", tone: "text-danger-ink" },
  already: { says: "already unusual", tone: "text-danger-ink" },
  usual: { says: "usual there", tone: "text-ink-muted" },
  unknown: { says: "too little past", tone: "text-ink-muted" },
};

export function SitesStruck({
  rows,
  counting,
  failed,
  events,
  now,
  past = false,
  hours,
  held,
  format,
  selected,
  onSite,
  onForce,
  onPlaceEvent,
  onDropEvent,
}: {
  /** Null while they are counted for the first time. */
  rows: readonly StruckRow[] | null;
  /** Something changed and is being counted again: the figures on screen are those of before. */
  counting: boolean;
  failed: boolean;
  events: readonly StruckEvent[];
  now: number;
  /** Counted on what was measured after a moment behind now, and not on a forecast. */
  past?: boolean;
  /** The window the person picked: what is drawn stops there. */
  hours: number;
  /** What "unusual" was read against. */
  held: { confidence: number; days: number } | null;
  format: (v: number) => string;
  /** The unit of the site on screen. */
  selected: string | null;
  onSite: (siteId: string) => void;
  /** How hard an event hits one unit. Null: not at all. */
  onForce: (event: string, unit: string, amount: number | null) => void;
  onPlaceEvent?: (id: string, place: Place | null) => void;
  onDropEvent?: (ref: string, at: number) => void;
}) {
  const { ref, width } = useWidth(true);
  const [picked, setPicked] = useState<string | null>(null);
  // The order of the list while a hand is on it.
  const [kept, setKept] = useState<readonly string[] | null>(null);
  const tight = width < TIGHT;
  const nameW = width < ROOMY ? 124 : NAME_W;
  const [x0, x1] = tight ? [0, width - FORCE_W - 8] : [nameW, width - FORCE_W - PEAK_W - 16];
  const reach = Math.max(now + HOUR, ...(rows ?? []).map((r) => (r.steps.length > 0 ? r.steps[r.steps.length - 1]!.at + r.stepMs : 0)));
  const end = past ? reach : Math.min(reach, now + hours * HOUR);
  const x = (t: number) => x0 + (x1 - x0) * Math.max(0, Math.min(1, (t - now) / (end - now)));
  const forced = events.find((e) => e.id === picked) ?? events[events.length - 1] ?? null;
  const by = forced ? pressOf(forced.in) : 1;
  const said = rows ? struckSaid(rows) : null;
  const shown = kept && rows ? [...rows].sort((a, b) => place(kept, a.unitId) - place(kept, b.unitId)) : (rows ?? []);
  const days = midnights(now, end);

  const force = (row: StruckRow) => {
    if (!forced) return null;
    const amount = touches(forced, row.unitId) ? amountAt(forced, row.unitId) : null;
    if (amount === null) return <span className="text-[13px] text-ink-faint">not hit</span>;
    const [less, more] = [pressed(amount, -by), pressed(amount, by)];
    const press = (to: number) => () => {
      setKept((k) => k ?? shown.map((r) => r.unitId));
      onForce(forced.id, row.unitId, to > 0 ? to : null);
    };
    const button = "flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink/5 text-ink-muted hover:bg-ink/15 hover:text-ink";
    return (
      <>
        <button type="button" onClick={press(less)} aria-label={less > 0 ? `${forced.name} hits ${row.name} less hard` : `Take ${row.name} out of ${forced.name}`} className={button}>
          {less > 0 ? <Minus className="h-3.5 w-3.5" aria-hidden="true" /> : <X className="h-3.5 w-3.5" aria-hidden="true" />}
        </button>
        <span className={cn("min-w-[2.75rem] text-center text-[13px] tabular-nums", forced.at?.[row.unitId] != null ? "text-warn-ink" : "text-ink-body")} title={forced.at?.[row.unitId] != null ? "Its own number" : "The number of the event"}>
          {amount}
          {forced.in === "percent" ? "%" : ""}
        </span>
        <button type="button" onClick={press(more)} aria-label={`${forced.name} hits ${row.name} harder`} className={button}>
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </>
    );
  };

  return (
    <div data-sites-struck="true" className="mt-3">
      <div ref={ref} className="relative" style={{ height: events.length * BLOCK_ROW + AXIS_H }}>
        <svg viewBox={`0 0 ${width} ${events.length * BLOCK_ROW + AXIS_H}`} width="100%" height={events.length * BLOCK_ROW + AXIS_H} className="block" aria-hidden="true">
          {events.map((e, i) => {
            const [a, b] = [x(e.from), x(e.until ?? end)];
            const wide = Math.max(28, b - a);
            const text = e.change ? `${e.name} · ${e.change}` : e.name;
            const room = Math.floor((wide - 22) / 6.4);
            return (
              <g key={e.id}>
                <rect x={a} y={i * BLOCK_ROW} width={wide} height={BLOCK_H} rx={BLOCK_H / 2} className="fill-warn" fillOpacity={forced?.id === e.id ? 0.4 : 0.22} />
                {room > 2 ? (
                  <text x={a + 11} y={i * BLOCK_ROW + BLOCK_H - 6.5} fontSize="12" className="fill-ink">
                    {text.length > room ? `${text.slice(0, room - 1)}…` : text}
                  </text>
                ) : null}
              </g>
            );
          })}
          <text x={x0} y={events.length * BLOCK_ROW + 11} fontSize="12" className="fill-ink-muted">
            {past ? clockText(now, Date.now()).replace(/^at /, "") : "now"}
          </text>
          {days.map((t) => (
            <text key={t} x={x(t)} y={events.length * BLOCK_ROW + 11} fontSize="12" textAnchor="middle" className="fill-ink-muted">
              {x(t) - x0 > 60 && x1 - x(t) > 20 ? new Date(t).toLocaleDateString([], { weekday: "short", day: "numeric" }) : ""}
            </text>
          ))}
        </svg>
        {!tight ? (
          <span className="absolute bottom-0 flex text-[12px] text-ink-muted" style={{ right: 0, width: FORCE_W + PEAK_W + 8, lineHeight: `${AXIS_H}px` }}>
            <span className="text-center" style={{ width: FORCE_W }}>
              Force here
            </span>
            <span className="flex-1 pl-2 text-right">Worst hour</span>
          </span>
        ) : null}
        {/* With two events or more, which one the − and + are for: the one named here. */}
        {!tight && events.length > 1 ? (
          <span role="group" aria-label="The event whose force is shown" className="absolute left-0 top-0 flex flex-col" style={{ width: nameW - 12 }}>
            {events.map((e) => (
              <button key={e.id} type="button" aria-pressed={forced?.id === e.id} onClick={() => setPicked(e.id)} style={{ height: BLOCK_ROW }} className={cn("truncate text-left text-[13px]", forced?.id === e.id ? "text-warn-ink" : "text-ink-muted hover:text-ink")}>
                {e.name}
              </button>
            ))}
          </span>
        ) : null}
        {onPlaceEvent ? (
          <PlanBlocks
            blocks={events.map((e) => ({ key: e.id, title: `${e.name}: ${e.change ?? "nobody said how much"}, ${spanSaid(e, now)}. A supposition.`, at: { from: e.from, until: e.until } }))}
            top={0}
            row={BLOCK_ROW}
            height={BLOCK_H}
            now={now}
            start={now}
            end={end}
            x0={x0}
            x1={x1}
            onPlace={onPlaceEvent}
          />
        ) : null}
        {onDropEvent ? <PlanDrop says="" letter="" empty={false} x0={x0} x1={x1} from={now} to={end} top={0} laneY={0} bottom={events.length * BLOCK_ROW + AXIS_H} takes={() => false} onDrop={() => {}} onDropEvent={onDropEvent} /> : null}
      </div>

      {rows === null ? (
        <p className="m-0 mt-2 text-[13px] text-ink-muted">{failed ? "The sites could not be counted: the server did not answer." : "Counting each site…"}</p>
      ) : (
        <ul
          aria-label="The sites it hits, the furthest from what is usual there first"
          onPointerLeave={() => setKept(null)}
          onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setKept(null)}
          className={cn("m-0 mt-1 -mr-4 max-h-[156px] list-none overflow-y-auto p-0 transition-opacity [scrollbar-gutter:stable]", counting && "opacity-60")}
        >
          {shown.map((row) => (
            <li key={row.unitId} data-state={row.state} className={cn("border-t border-line-soft", tight ? "py-1.5" : "flex items-center")}>
              <span className={cn("flex items-center", tight ? "justify-between gap-2" : "shrink-0")} style={tight ? undefined : { width: nameW }}>
                <button
                  type="button"
                  disabled={row.siteId === null}
                  onClick={() => row.siteId && onSite(row.siteId)}
                  title={`${row.name}: open it alone`}
                  className={cn("min-w-0 truncate pr-3 text-left text-[13px]", row.unitId === selected ? "text-ink" : "text-ink-body hover:text-ink")}
                >
                  {row.name}
                </button>
                {tight ? <Worst row={row} format={format} now={now} /> : null}
              </span>
              <span className="flex min-w-0 items-center">
                {row.problem !== null ? (
                  <span className="truncate text-[13px] text-ink-muted" style={{ width: x1 - x0 }} title={row.problem}>
                    Not counted: {row.problem}
                  </span>
                ) : (
                  <Lane row={row} width={Math.max(1, x1 - x0)} from={now} to={end} days={days} past={past} format={format} />
                )}
                <span className="ml-2 flex shrink-0 items-center justify-center" style={{ width: FORCE_W }}>
                  {force(row)}
                </span>
              </span>
              {tight ? null : (
                <span className="ml-2 flex shrink-0 justify-end" style={{ width: PEAK_W }}>
                  <Worst row={row} format={format} now={now} />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-0.5 text-[13px] leading-snug text-ink-muted">
        <p className="m-0">
          {said && said.rest.length > 0 ? `${said.rest.join(", ")}. ` : ""}
          {past ? "An estimate: it did not happen. " : "A supposition, not a forecast. "}
          No patient moves between sites.
        </p>
        <HowToRead about="the sites it hits">
          <p>
            {held
              ? `Each site is held against itself. The grey band is what is usual there at that hour, from its last ${held.days} days: a value past it has less than ${chance(held.confidence)} in 100 to be chance. `
              : "Too little of the past is kept to say what is usual at these sites. "}
            {past ? "The dashed line is what was measured" : "The dashed line is the forecast"}, the orange one is what the event makes of it, and it is red where that is unusual. Each line has its own scale.
          </p>
        </HowToRead>
      </div>
    </div>
  );
}

const place = (order: readonly string[], unit: string): number => {
  const i = order.indexOf(unit);
  return i < 0 ? order.length : i;
};
/** What is left when one is so sure: 99.7 leaves 0.3. */
const chance = (confidence: number): string => String(Math.round((100 - confidence) * 10) / 10);

/** The worst hour of the event at a site: as forecast, then with it. */
function Worst({ row, format, now }: { row: StruckRow; format: (v: number) => string; now: number }) {
  if (!row.peak) return <span className="text-[13px] text-ink-faint">–</span>;
  const state = STATE[row.state];
  return (
    <span className="flex shrink-0 flex-col items-end leading-tight" title={clockText(row.peak.at, now)}>
      <span className="whitespace-nowrap text-[13px] tabular-nums text-ink-muted">
        {format(row.peak.before).replace(/%$/, "")} → <span className="text-ink">{format(row.peak.after)}</span>
      </span>
      <span className={cn("text-[12px]", state.tone)}>{state.says}</span>
    </span>
  );
}

/** One site over the hours ahead: what is usual there, what is forecast, and what the events make of it. */
function Lane({ row, width, from, to, days, past, format }: { row: StruckRow; width: number; from: number; to: number; days: readonly number[]; past: boolean; format: (v: number) => string }) {
  const steps = row.steps.filter((s) => s.at + row.stepMs > from && s.at < to);
  const values = steps.flatMap((s) => [s.before, s.after, s.low, s.high]).filter((v): v is number => v !== null);
  const [least, most] = [Math.min(...values), Math.max(...values)];
  const x = (t: number) => Math.round(width * Math.max(0, Math.min(1, (t - from) / (to - from))) * 10) / 10;
  const y = (v: number) => Math.round((LANE_H - 4 - ((v - least) / Math.max(1e-9, most - least)) * (LANE_H - 8)) * 10) / 10;
  /** Each value holds for its step. A step with none cuts the line. */
  const stairs = (of: (s: (typeof steps)[number]) => number | null): string[] => {
    const runs: string[][] = [[]];
    for (const s of steps) {
      const v = of(s);
      if (v === null) runs.push([]);
      else runs[runs.length - 1]!.push(`${x(s.at)},${y(v)} ${x(s.at + row.stepMs)},${y(v)}`);
    }
    return runs.filter((r) => r.length > 0).map((r) => r.join(" "));
  };
  const band = steps.filter((s) => s.low !== null && s.high !== null);
  const says = row.peak ? `${row.name}: ${format(row.peak.before)} as ${past ? "measured" : "forecast"}, ${format(row.peak.after)} with it, ${clockText(row.peak.at, from)}. ${STATE[row.state].says}.` : `${row.name}: nothing hits it in these hours.`;
  return (
    <svg viewBox={`0 0 ${width} ${LANE_H}`} width={width} height={LANE_H} role="img" aria-label={says} className="block shrink-0">
      {days.map((t) => (
        <line key={t} x1={x(t)} y1={0} x2={x(t)} y2={LANE_H} className="stroke-line-soft" strokeWidth="1" />
      ))}
      {band.length > 0 ? (
        <polygon
          data-usual="true"
          points={[...band.map((s) => `${x(s.at)},${y(s.high!)} ${x(s.at + row.stepMs)},${y(s.high!)}`), ...[...band].reverse().map((s) => `${x(s.at + row.stepMs)},${y(s.low!)} ${x(s.at)},${y(s.low!)}`)].join(" ")}
          className="fill-ink"
          opacity="0.2"
        />
      ) : null}
      {stairs((s) => s.before).map((points, i) => (
        <polyline key={`b${i}`} points={points} fill="none" className={past ? "stroke-ink-body" : "stroke-scenario"} strokeWidth="1.2" strokeDasharray="3 2.5" />
      ))}
      {stairs((s) => s.after).map((points, i) => (
        <polyline key={`a${i}`} data-with="true" points={points} fill="none" className="stroke-warn" strokeWidth="1.5" strokeLinejoin="round" />
      ))}
      {stairs((s) => (s.out ? s.after : null)).map((points, i) => (
        <polyline key={`o${i}`} data-out="true" points={points} fill="none" className="stroke-danger" strokeWidth="2.4" strokeLinejoin="round" />
      ))}
    </svg>
  );
}
