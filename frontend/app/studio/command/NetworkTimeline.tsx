"use client";

/**
 * The timeline under the network map.
 *
 * Two lanes it always had: when alerts opened, and when feeds delivered. A
 * third appears when a site that counts one unit is selected: the series of
 * the measure the map paints, over the same window, as the twin kept it.
 *
 * When an investigation of that unit is on screen, the lane also carries what
 * it found: the episodes it counted, as bands under the series, and the events,
 * as marks at the day a source dates them. A dashed mark is a candidate, a
 * solid one is already in the calendar. That an event stands before an episode
 * is all the drawing says: the two are close in time.
 *
 * When a model's forecast is shown for that unit and that measure, the whole
 * timeline runs past now: the measure stops at a mark, and the forecast comes
 * after it, in the colour of what a model says. It is drawn as far ahead as
 * the window looks behind, at most.
 *
 * Behind the measure, from the start of the window to now, the same model's
 * word for the hours already measured: the range and the likely value it had
 * frozen for each of them, at the lead picked in the inspector. It is drawn
 * under the staircase and lighter than the forecast ahead, so that what was
 * measured is never hidden. One line under the lane gives the server's
 * figures of that comparison; the page counts none.
 *
 * Under the forecast, two more lanes when there is something to put in them:
 * the action picked in the inspector and the decisions recorded, each followed
 * by its review; and the other actions that can still be ready, dashed. They
 * are what a person retained or may retain: nothing there is triggered.
 *
 * Under the drawing, what is said on screen is short: where the series
 * stands, its lowest and highest reading, that what stands after now is a
 * forecast and not a measurement, the figures of the comparison, and each
 * limit of what is drawn (a threshold too far to draw, a forecast that goes
 * further than the window, events outside it, actions not drawn). The
 * sentences that explain the lines, the bands and the marks are behind one
 * fold, "How to read", closed on arrival. The drawing keeps its label for a
 * screen reader either way.
 *
 * It is drawn at the size it is given: the axis takes the width of the bar and
 * the lanes keep their height. Scaled like a picture, it grew as tall as the
 * map was wide, and squeezed the panels above it.
 *
 * Folded to its counts on arrival, like every panel on the map.
 */

import { ChevronDown } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import type { TwinAlert, TwinUnitHistory } from "@/lib/platform-api";

import type { Investigated } from "../analyst-api";
import { OVERLAY_BAR } from "../map-overlay";
import { PlanBlocks } from "./PlanBlocks";
import { TimeCursor } from "./TimeCursor";
import { eventFigures, rowsOf, spanSaid } from "./events-ahead";
import type { Place } from "./forecast-scenario";
import type { BandRule } from "./site-metric";
import { pastSaid } from "./map-past";
import { dragged, useDrop } from "./drag";
import { formatMetricValue } from "../twin-ui";
import { decisionLanes, lanesText, moreText, type DecisionLanes, type LaneBar, type TimelinePlan } from "./forecast-decisions";
import { laneAria, laneFigures, laneHow, laneSteps, laneTitle, type LanePast } from "./forecast-past";
import { HowToRead } from "./HowToRead";
import { SPANS, spanLabel, type Pairing } from "./investigation";
import { seriesLane } from "./series-lane";
import { whenText, type LaneForecast } from "./site-forecast";

type Unit = "percent" | "ratio" | "count" | "number" | "hours";

/** The series of the selected unit, as far as the page has read it. */
export interface TimelineSeries {
  unitName: string;
  label: string;
  unit: Unit;
  /** The alert threshold on this measure, when a rule sets one. */
  threshold: number | null;
  state: "reading" | "read" | "failed";
  history: TwinUnitHistory | null;
  /** The forecast of a model the display rule lets through, for this unit and this measure. Null when there is none. */
  forecast?: LaneForecast | null;
  /**
   * What that model had forecast for the hours behind now, as far as the page
   * has read it: drawn behind the series. Null when there is nothing to hold
   * against it, and when the display rule no longer lets the model through.
   */
  past?: LanePast | null;
}

/** "18 h", "3 d": a stretch of time ahead, as short as the buttons say theirs. */
const aheadLabel = (ms: number): string => {
  const hours = Math.round(ms / 3_600_000);
  return hours >= 96 && hours % 24 === 0 ? `${hours / 24} d` : `${hours} h`;
};

/** The width drawn before the bar is measured, and where nothing can be measured. */
const WIDTH = 900;
/** Below this the lanes have no room for their names and an axis: the drawing is then shrunk to fit. */
const NARROWEST = 320;
const LEFT = 70;
const ALERTS_Y = 14;
const FEEDS_Y = 34;
/** The height of the series. */
const SERIES_H = 60;
/** The lane of what was picked or decided, and each row of the other actions under it. */
/** What a date takes at an end of the axis. The cursor, which carries its own, is kept clear of it. */
const DATE_W = 108;
const OTHER_ROW = 25;
const BAR_H = 21;
/** Under the lanes, the line where the ends of the axis are named. */
const AXIS_H = 16;

/** The width the drawing is given, in pixels: read once it is on screen, and again when the panels beside it fold. */
export function useWidth(on: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(WIDTH);
  useEffect(() => {
    const el = ref.current;
    if (!on || !el || typeof ResizeObserver === "undefined") return;
    const read = () => {
      if (el.clientWidth > 0) setWidth(Math.max(NARROWEST, Math.round(el.clientWidth)));
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, [on]);
  return { ref, width };
}
const BAR: Record<LaneBar["kind"], { rect: string; text: string; opacity: number }> = {
  picked: { rect: "fill-scenario", text: "fill-ink", opacity: 0.34 },
  decided: { rect: "fill-scenario", text: "fill-ink", opacity: 0.55 },
  review: { rect: "fill-brand", text: "fill-ink", opacity: 0.3 },
  // Nothing was retained: the quiet grey of what is only possible.
  other: { rect: "fill-ink", text: "fill-ink-body", opacity: 0.1 },
  // A scenario is not a decision: teal, the colour of the copy, and never the purple of what is retained.
  scenario: { rect: "fill-teal", text: "fill-ink", opacity: 0.28 },
  event: { rect: "fill-warn", text: "fill-ink", opacity: 0.32 },
};
const MARK: Record<Pairing, string> = { before: "stroke-brand fill-brand", inside: "stroke-warn fill-warn", none: "stroke-ink-ghost fill-ink-ghost", unplaced: "stroke-ink-ghost fill-ink-ghost" };

/** An action noted as done: its name, when it started, and when it ended if that is known. */
export interface DoneMark {
  id: string;
  name: string;
  startedAt: string;
  endedAt: string | null;
}
/** An event on the timeline: one somebody wrote down, or one a person tries on the forecast. */
export interface TimelineEvent extends Place {
  id: string;
  title: string;
  /** What it changes, and how much. Null: nobody said. */
  change: string | null;
  about?: string | null;
  tried: boolean;
}
/** The sites the events hit, drawn in the place of the one selected: same bar, same height. */
export interface SeveralSites {
  count: number;
  on: boolean;
  onShow: (on: boolean) => void;
  /** What came of it, at the end of the header. */
  said: string;
  body: ReactNode;
}
const NO_EVENTS: readonly TimelineEvent[] = [];
/** The rows given to events. What does not fit is counted under the drawing. */
const EVENT_ROWS = 4;
const NONE_DONE: readonly DoneMark[] = [];
const noReach = () => {};
const noDrop = () => {};
const takesNone = () => false;

/** Where the next event of the same row starts: the name of this one is not written over it. */
const nextOn = (placed: readonly { event: TimelineEvent; row: number }[], e: TimelineEvent, row: number, at: (t: number) => number, right: number): number =>
  Math.min(right, ...placed.filter((o) => o.row === row && o.event.from > e.from).map((o) => at(o.event.from) - 4));

export default function NetworkTimeline({
  alerts,
  feedEvents,
  windowHours,
  onWindow,
  open,
  onOpen,
  series,
  investigation,
  plan,
  done = NONE_DONE,
  onPick,
  onPlace,
  onDropAction,
  takesAction,
  events = NO_EVENTS,
  onPlaceEvent,
  onDropEvent,
  rule = null,
  frame = null,
  cursor = null,
  onCursor,
  onHold,
  onAround,
  onReach,
  several = null,
  className,
}: {
  alerts: TwinAlert[];
  feedEvents: { id: string; receivedAt: string }[];
  windowHours: number;
  onWindow: (h: number) => void;
  open: boolean;
  onOpen: (open: boolean) => void;
  /** Null when no site is selected, the site counts several units, or the measure is not kept over time. */
  series: TimelineSeries | null;
  /** The investigation on screen, when it is of the unit and the measure drawn. */
  investigation: Investigated | null;
  /** What was picked and decided on the forecast of the measure drawn, and what else can be ready. Null when there is nothing. */
  plan?: TimelinePlan | null;
  /** The actions noted as done at the unit drawn: each is marked on its series at the hour it started. */
  done?: readonly DoneMark[];
  /** Picks an action, or none. Left out, the bars are only read. */
  onPick?: (key: string | null) => void;
  /** Places an action of the scenario in time, or puts it back to as soon as it can be ready. Left out, its blocks are only read. */
  onPlace?: (key: string, place: Place | null) => void;
  /**
   * A plan built from a moment behind now: the axis then runs around that moment, over what was measured, and the
   * plan stands after it. Null: the window runs to now and to what is forecast.
   */
  frame?: { start: number; at: number; end: number; /** Where the plan itself stops, when the axis goes further. */ last?: number; /** The axis is the window picked, and not the hours around the moment. */ wide?: boolean } | null;
  /** An action let go over the hours of the plan: its key, and the hour it was dropped at. */
  onDropAction?: (key: string, at: number) => void;
  takesAction?: (key: string) => boolean;
  /** The events written down that strike the unit, and those tried in the scenario on screen. */
  events?: readonly TimelineEvent[];
  /** Moves an event that is tried. Null: takes it out. */
  onPlaceEvent?: (id: string, place: Place | null) => void;
  /** An event let go over the hours ahead: what was dragged, and the hour. */
  onDropEvent?: (ref: string, at: number) => void;
  /** The threshold of the measure drawn: which way is worse. */
  rule?: BandRule | null;
  /** The moment the page is shown at. Null: now. */
  cursor?: number | null;
  /** Moves the page to a moment of the window. Left out, the timeline is only read. */
  onCursor?: (at: number | null) => void;
  onHold?: (held: boolean) => void;
  /** Back to the hours around the moment, when the axis is a window. */
  onAround?: () => void;
  /** The pointer is on the cursor: the past may be read before it is asked for. */
  onReach?: () => void;
  /** Events hit other sites than the one selected. Null: there is one site to draw. */
  several?: SeveralSites | null;
  className?: string;
}) {
  const listed = several?.on ? several : null;
  const { ref, width } = useWidth(open && !listed);
  const RIGHT = width - 10;
  const now = frame ? frame.at : Date.now();
  const start = frame ? frame.start : now - windowHours * 3_600_000;
  // With a forecast, the axis runs to the end of what is drawn of it. Without one, it ends at now.
  const forecast = !frame && series?.forecast && series.forecast.points.length > 0 ? series.forecast : null;
  const lastPoint = forecast ? forecast.points[forecast.points.length - 1]! : null;
  const end = frame ? frame.end : forecast && lastPoint ? Math.max(now, lastPoint.at + forecast.stepMs) : now;
  const x = (iso: string) => {
    const t = new Date(iso).getTime();
    return LEFT + (RIGHT - LEFT) * Math.max(0, Math.min(1, (t - start) / (end - start)));
  };
  const at = (t: number) => LEFT + (RIGHT - LEFT) * Math.max(0, Math.min(1, (t - start) / (end - start)));
  const nowX = LEFT + (RIGHT - LEFT) * ((now - start) / (end - start));

  const alertEvents = alerts.filter((a) => a.createdAt && new Date(a.createdAt).getTime() >= start && new Date(a.createdAt).getTime() <= Math.max(end, now)).slice(0, 60);
  const feeds = feedEvents.filter((e) => new Date(e.receivedAt).getTime() >= start && new Date(e.receivedAt).getTime() <= Math.max(end, now));

  // A lane with nothing to hold is not drawn under a series: the height goes to what there is to read.
  const feedsLane = !series || feeds.length > 0;
  const eventsLane = investigation !== null;
  const y0 = feedsLane ? FEEDS_Y + 22 : ALERTS_Y + 24;
  const BOX = { x0: LEFT, x1: RIGHT, y0, y1: y0 + SERIES_H };
  const EVENTS_Y = BOX.y1 + 16;
  // The events of the window, each on a row that is free: what was written down, then what is tried, which never shares a row.
  const here = series ? events.filter((e) => e.from < end && (e.until === null || e.until > start)) : [];
  const real = rowsOf(here.filter((e) => !e.tried), end);
  const realRows = real.reduce((n, r) => Math.max(n, r.row + 1), 0);
  const tried = here.filter((e) => e.tried);
  const placedEvents = [...real, ...tried.map((event, i) => ({ event, row: realRows + i }))].filter((r) => r.row < EVENT_ROWS);
  const eventRows = placedEvents.reduce((n, r) => Math.max(n, r.row + 1), 0);
  const eventsCut = here.length - placedEvents.length;
  const HIT_Y = (eventsLane ? EVENTS_Y : BOX.y1) + 14;
  const PICK_Y = HIT_Y + eventRows * OTHER_ROW;

  const readings = series?.history?.readings;
  // Built again at each render by the page: compared by what it holds, so that the lane follows the scenario and nothing else.
  const curve = JSON.stringify([plan?.curve ?? null, plan?.hit ?? null]);
  // What the model had forecast for the hours behind now, once read. Held against the measure, never in its place.
  const behind = series?.past?.state === "read" ? series.past.past : null;
  const lane = useMemo(
    () =>
      readings || forecast || behind
        ? seriesLane({
            readings: readings ?? [],
            start,
            end,
            now: frame ? end : now,
            onMeasured: frame !== null,
            box: BOX,
            threshold: series?.threshold ?? null,
            episodes: investigation?.episodes ?? [],
            events: investigation?.compared ?? [],
            forecast,
            past: behind ? laneSteps(behind) : null,
            scenario: plan?.curve ?? null,
            hit: plan?.hit ?? null,
          })
        : null,
    // The window moves with the clock; redrawn when what is drawn changes, not every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [readings, windowHours, series?.threshold, investigation, forecast, behind, curve, width, y0, frame?.start, frame?.at, frame?.end],
  );
  const doneHere = series ? done.filter((d) => Date.parse(d.startedAt) >= start && Date.parse(d.startedAt) <= (frame ? end : now)) : [];
  // Drawn only where a step of the window has a forecast kept: the label and the titles speak of what is on screen.
  const behindDrawn = behind && lane?.past ? behind : null;
  const figures = behind ? laneFigures(behind) : null;
  const format = (v: number) => formatMetricValue(v, series?.unit ?? "number");
  // What was picked and decided stands on the same axis as the series it was decided on.
  const lanes = series && plan ? decisionLanes({ ...plan, past: frame !== null, last: frame?.last, start, end, now, x0: LEFT, x1: RIGHT }) : null;
  // Where the cursor is held, the row of the axis is as high as a thumb.
  const axisH = onCursor ? 24 : AXIS_H;
  // A scenario has nothing to pick: its blocks take the lane, unless a decision stands there.
  const pickLane = !lanes?.scenario || lanes.picked.length > 0;
  const OTHER_Y = PICK_Y + (pickLane ? OTHER_ROW : 0);
  // A plan with nothing in it yet keeps its lane: it is where the first action is dropped.
  const emptyPlan = !!series && !!(onDropAction || onDropEvent) && !!plan?.scenario && !lanes && !(tried.length > 0 && !onDropAction);
  const height = axisH + (!series ? FEEDS_Y + 8 : emptyPlan ? PICK_Y + BAR_H + 4 : !lanes ? (eventRows > 0 ? PICK_Y - (OTHER_ROW - BAR_H) + 4 : (eventsLane ? EVENTS_Y : BOX.y1) + 10) : lanes.others.length > 0 ? OTHER_Y + lanes.others.length * OTHER_ROW : PICK_Y + BAR_H + 4);
  // An event is read by pointing at it, and kept on screen by a click.
  const [pointed, setPointed] = useState<string | null>(null);
  const [kept, setKept] = useState<string | null>(null);
  const read = here.find((e) => e.id === (pointed ?? kept)) ?? null;
  const readFigures = read && !read.tried && series ? eventFigures({ readings: readings ?? [], place: read, now: Date.now(), unit: series.unit, rule }) : null;
  // Under the drawing, two kinds of words. `said` stays on screen: where the series stands, its figures, and each
  // limit of what is drawn that a person can act on. `how` explains the drawing, and is behind the fold.
  const said: string[] = [];
  const how: string[] = [];
  if (series) {
    if (series.state === "reading") said.push("Reading the series the twin kept…");
    else if (series.state === "failed") said.push("The series could not be read.");
    else if (lane && lane.low !== null && lane.high !== null) {
      said.push(`Lowest ${format(lane.low)}, highest ${format(lane.high)} ${frame ? "over the hours drawn" : `over the last ${spanLabel(windowHours)}`}.`);
      how.push("Each value holds until the next reading.");
      if (frame) said.push("In white, what was measured. The scenario is an estimate of what did not happen.");
    } else if (series.history?.since) said.push(`No reading of ${series.label} was kept at ${series.unitName} over the last ${spanLabel(windowHours)}.`);
    else said.push(`No reading of ${series.label} has been kept at ${series.unitName} yet.`);
    if (series.state === "read" && lane && series.threshold !== null && lane.thresholdY === null && lane.low !== null) {
      said.push(`The alert threshold (${format(series.threshold)}) is far from what was read, and is not drawn.`);
    }
    if (behindDrawn) how.push(laneHow(behindDrawn));
    if (forecast) {
      // What is measured and what a model said stay distinct without a click: whose forecast it is, and that it is one.
      said.push(`After now: the forecast of ${forecast.modelLabel}, not a measurement.`);
      how.push(`After the mark of now: the forecast of ${forecast.modelLabel}, made ${whenText(forecast.issuedAt)}, its likely value inside its range. A forecast, not a measurement.`);
      if (forecast.beyond > 0) said.push(`The forecast goes ${forecast.beyond} step${forecast.beyond === 1 ? "" : "s"} further than this window shows: widen the window to see them.`);
    }
    if (investigation) {
      how.push("Bands are the episodes the investigation counted. A dashed mark is a candidate, a solid one is in the calendar, each at the day its source dates it: close in time, and nothing more.");
      if (lane && lane.marksOutside > 0) said.push(`${lane.marksOutside} dated event${lane.marksOutside === 1 ? " falls" : "s fall"} outside this window.`);
    }
    if (eventsCut > 0) said.push(`${eventsCut} more event${eventsCut === 1 ? "" : "s"} in this window ${eventsCut === 1 ? "is" : "are"} not drawn.`);
    if (real.length > 0) how.push("Grey bars are events written down in the Ontology, from their start to their end.");
    if (lane?.hit) how.push("The orange line is the forecast once the events you set on it have hit, with nothing done.");
    if (doneHere.length > 0) how.push("A solid line with a name marks when a past action started, as a person noted it.");
    if (lanes) {
      how.push(lanesText(lanes).trim());
      const more = moreText(lanes);
      if (more) said.push(more);
    }
  }
  const laneBar = (b: LaneBar, y: number) => (
    <g key={b.key} data-lane={b.kind}>
      <rect x={b.x} y={y} width={b.width} height={BAR_H} rx={Math.min(BAR_H, b.width) / 2} className={b.short ? "fill-warn" : BAR[b.kind].rect} fillOpacity={BAR[b.kind].opacity} />
      {b.label ? (
        <text x={b.x + 11} y={y + BAR_H - 6.5} fontSize="12" className={BAR[b.kind].text}>
          {b.label}
        </text>
      ) : null}
      {/* The last moment to decide it. */}
      {b.decideX !== undefined ? (
        <circle data-decide={b.key} cx={b.decideX} cy={y + BAR_H / 2} r={3.5} className="fill-warn">
          <title>{b.title}</title>
        </circle>
      ) : null}
      <title>{b.title}</title>
    </g>
  );

  return (
    <div className={cn(OVERLAY_BAR, "px-5 py-4", className)}>
      <div className={cn("flex items-center gap-2", several && open && "flex-wrap")}>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => onOpen(!open)}
          className="mr-1 flex shrink-0 items-center gap-1.5 text-[15px] text-ink hover:text-brand"
        >
          Event timeline
          <ChevronDown className={cn("h-3.5 w-3.5 text-ink-faint transition-transform", open && "rotate-180")} aria-hidden="true" />
        </button>
        {several && open ? (
          <span role="group" aria-label="What the timeline shows" className="mr-1 flex shrink-0 rounded-full bg-canvas/50 p-0.5">
            {[
              { label: "This site", on: false },
              { label: `${several.count} sites`, on: true },
            ].map((v) => (
              <button key={v.label} type="button" aria-pressed={several.on === v.on} onClick={() => several.onShow(v.on)} className={cn("h-6 shrink-0 rounded-full px-3 text-[13px]", several.on === v.on ? "bg-line-strong text-ink" : "text-ink-muted hover:text-ink")}>
                {v.label}
              </button>
            ))}
          </span>
        ) : null}
        {frame && listed ? null : frame && onAround ? (
          <button type="button" aria-pressed={!frame.wide} onClick={onAround} title="A day before the moment, and up to three after" className={cn("h-7 shrink-0 rounded-full px-3 text-[13px]", !frame.wide ? "bg-line-strong text-ink" : "text-ink-muted hover:text-ink")}>
            Around it
          </button>
        ) : null}
        {(frame && (!onAround || listed) ? [] : SPANS).map(({ hours: h, label }) => (
          <button
            key={h}
            type="button"
            aria-pressed={windowHours === h && !(frame && !frame.wide)}
            onClick={() => onWindow(h)}
            className={cn("h-7 shrink-0 rounded-full px-3 text-[13px]", windowHours === h && !(frame && !frame.wide) ? "bg-line-strong text-ink" : "text-ink-muted hover:text-ink")}
          >
            {label}
          </button>
        ))}
        <span className="ml-auto min-w-0 truncate text-[13px] text-ink-muted">
          {listed ? (
            <span className="text-ink">{listed.said}</span>
          ) : (
            <>
          {series ? `${series.unitName} · ${series.label} · ` : ""}
          {alertEvents.length} alert{alertEvents.length === 1 ? "" : "s"} · {feeds.length} feed event{feeds.length === 1 ? "" : "s"}
          {investigation ? ` · ${investigation.compared.length} event${investigation.compared.length === 1 ? "" : "s"} of the investigation` : ""}
            </>
          )}
        </span>
      </div>
      {open && listed ? listed.body : null}
      {open && !listed ? (
        <div ref={ref}>
          <div className="relative mt-3">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            width="100%"
            height={height}
            className="block"
            role="img"
            aria-label={
              series
                ? `Timeline: alerts, feed events, and ${series.label} at ${series.unitName} over the last ${spanLabel(windowHours)}${
                    behindDrawn ? `, ${laneAria(behindDrawn)}` : ""
                  }${forecast ? `, then the forecast of ${forecast.modelLabel} over the next ${aheadLabel(end - now)}` : ""}${investigation ? ". Bands are the episodes the investigation counted, and marks its dated events: close in time, and nothing more" : ""}${lanes ? ". Below, what was picked or decided on that forecast, and the other actions that can be ready" : ""}`
                : "Timeline lanes for alerts and feed events"
            }
          >
            <line x1={LEFT} y1={ALERTS_Y} x2={RIGHT} y2={ALERTS_Y} stroke="#262b28" strokeWidth="1" />
            {feedsLane ? <line x1={LEFT} y1={FEEDS_Y} x2={RIGHT} y2={FEEDS_Y} stroke="#262b28" strokeWidth="1" /> : null}
            <text x={0} y={ALERTS_Y + 4} fontSize="12" className="fill-ink-muted">
              Alerts
            </text>
            {feedsLane ? (
              <text x={0} y={FEEDS_Y + 4} fontSize="12" className="fill-ink-muted">
                Feeds
              </text>
            ) : null}
            {alertEvents.map((a) => (
              <circle
                key={a.id}
                cx={x(a.createdAt!)}
                cy={ALERTS_Y}
                r={a.severity === "critical" ? 5 : 4}
                fill={a.severity === "critical" ? "#ff4a3d" : a.severity === "warn" ? "#f5a04a" : "#8caac8"}
                opacity="0.85"
              >
                <title>{a.message}</title>
              </circle>
            ))}
            {feeds.map((e) => (
              <rect key={e.id} x={x(e.receivedAt) - 1} y={FEEDS_Y - 5} width={2} height={10} fill="#8caac8" opacity="0.6">
                <title>ingest event · {new Date(e.receivedAt).toLocaleString()}</title>
              </rect>
            ))}

            {series ? (
              <>
                <text x={0} y={(BOX.y0 + BOX.y1) / 2 + 4} fontSize="12" className="fill-ink-muted">
                  Series
                </text>
                {eventsLane ? (
                  <text x={0} y={EVENTS_Y + 4} fontSize="12" className="fill-ink-muted">
                    Events
                  </text>
                ) : null}
                <rect x={BOX.x0} y={BOX.y0 - 4} width={BOX.x1 - BOX.x0} height={BOX.y1 - BOX.y0 + 8} rx="10" className="fill-canvas" opacity="0.45" />
                {eventsLane ? <line x1={LEFT} y1={EVENTS_Y} x2={RIGHT} y2={EVENTS_Y} className="stroke-line-soft" strokeWidth="1" /> : null}
                {lane?.bands.map((b) => (
                  <rect key={b.id} x={b.x} y={BOX.y0 - 4} width={b.width} height={BOX.y1 - BOX.y0 + 8} className="fill-danger" opacity="0.14">
                    <title>Episode {b.id.replace(/^e/, "")}: the measure beyond its alert threshold</title>
                  </rect>
                ))}
                {/* What the model had forecast for the hours behind now: under the staircase, and lighter than what it says ahead. */}
                {behindDrawn && lane?.past ? (
                  <g data-past="true">
                    {lane.past.ranges.map((points, i) => (
                      <polygon key={`range-${i}`} points={points} className="fill-scenario" opacity="0.13" strokeWidth="0">
                        <title>{laneTitle(behindDrawn, "range")}</title>
                      </polygon>
                    ))}
                    {lane.past.likely.map((points, i) => (
                      <polyline key={`likely-${i}`} points={points} fill="none" className="stroke-scenario" strokeWidth="0.9" opacity="0.6" strokeLinejoin="round">
                        <title>{laneTitle(behindDrawn, "likely")}</title>
                      </polyline>
                    ))}
                  </g>
                ) : null}
                {lane?.thresholdY != null ? (
                  <line x1={LEFT} y1={lane.thresholdY} x2={RIGHT} y2={lane.thresholdY} className="stroke-danger" strokeWidth="1" strokeDasharray="3 3" opacity="0.7">
                    <title>Alert threshold: {format(series.threshold!)}</title>
                  </line>
                ) : null}
                {lane?.segments.map((points, i) => (
                  <polyline key={i} points={points} fill="none" className="stroke-ink-body" strokeWidth="1.4" strokeLinejoin="round" />
                ))}
                {/* What a model says, after the mark of now: a range and a likely line, in the colour of what is not the network. */}
                {forecast && lane?.forecast ? (
                  <g data-forecast="true">
                    <polygon points={lane.forecast.range} className="fill-scenario" opacity="0.22" strokeWidth="0">
                      <title>
                        Forecast of {forecast.modelLabel}, made {whenText(forecast.issuedAt)}: its range. Not a measurement.
                      </title>
                    </polygon>
                    <polyline points={lane.forecast.likely} fill="none" className="stroke-scenario" strokeWidth="1.4" strokeLinejoin="round">
                      <title>
                        Forecast of {forecast.modelLabel}, made {whenText(forecast.issuedAt)}: its likely value. Not a measurement.
                      </title>
                    </polyline>
                  </g>
                ) : null}
                {/* A scenario counted on that forecast: teal, the colour of the copy, over the purple it is held against. */}
                {(forecast || frame) && lane?.scenario ? (
                  <polyline data-scenario-curve="true" points={lane.scenario} fill="none" className="stroke-teal" strokeWidth="1.6" strokeLinejoin="round">
                    <title>
                      {forecast
                        ? `Scenario ${plan?.scenario}: the forecast of ${forecast.modelLabel} with the actions of the scenario counted while each is in place. Expected, not a measurement.`
                        : `Scenario ${plan?.scenario}: what was measured, with the actions of the scenario counted while each is in place. An estimate: it did not happen.`}
                    </title>
                  </polyline>
                ) : null}
                {/* What an event covers of the series: always for one that is tried, when it is pointed at for one written down. */}
                {placedEvents
                  .filter(({ event: e }) => e.tried || e.id === read?.id)
                  .map(({ event: e }) => {
                    const [a, b] = [at(e.from), at(e.until ?? end)];
                    return <rect key={e.id} data-covers={e.id} x={a} y={BOX.y0 - 4} width={Math.max(1, b - a)} height={BOX.y1 - BOX.y0 + 8} className={e.tried ? "fill-warn" : "fill-ink"} opacity="0.08" />;
                  })}
                {(forecast || frame) && lane?.hit ? (
                  <polyline data-hit-curve="true" points={lane.hit} fill="none" className="stroke-warn" strokeWidth="1.5" strokeLinejoin="round">
                    <title>The forecast once the events set on it have hit, with nothing done. A supposition, not a measurement.</title>
                  </polyline>
                ) : null}
                {eventRows > 0 ? (
                  <text x={0} y={HIT_Y + 14} fontSize="12" className={tried.length > 0 ? "fill-warn-ink" : "fill-ink-muted"}>
                    Events
                  </text>
                ) : null}
                {placedEvents.map(({ event: e, row }) => {
                  const [a, b] = [at(e.from), at(e.until ?? end)];
                  const wide = Math.max(e.tried ? 28 : 6, b - a);
                  const y = HIT_Y + row * OTHER_ROW;
                  const fits = (text: string) => text.length * 6.4 + 22 <= wide;
                  // What it changes is written when its bar holds it: the name alone may run past a short one.
                  const name = e.change && (e.tried || fits(`${e.title} · ${e.change}`)) ? `${e.title} · ${e.change}` : e.title;
                  const room = Math.floor((Math.max(wide, e.tried ? 0 : Math.min(RIGHT - a, nextOn(real, e, row, at, RIGHT) - a)) - 22) / 6.4);
                  return (
                    <g key={e.id} data-event={e.tried ? "tried" : "written"}>
                      <rect x={a} y={y} width={wide} height={BAR_H} rx={Math.min(BAR_H, wide) / 2} className={e.tried ? "fill-warn" : "fill-ink"} fillOpacity={e.tried ? 0.32 : e.id === read?.id ? 0.3 : 0.16} />
                      {room > 2 ? (
                        <text x={a + 11} y={y + BAR_H - 6.5} fontSize="12" className="fill-ink">
                          {name.length > room ? `${name.slice(0, room - 1)}…` : name}
                        </text>
                      ) : null}
                    </g>
                  );
                })}
                {/* What was done, at the hour it started: over the series it was done about. */}
                {doneHere.map((d) => (
                  <g key={d.id} data-done="true">
                    {d.endedAt ? <rect x={x(d.startedAt)} y={BOX.y0 - 4} width={Math.max(1, x(d.endedAt) - x(d.startedAt))} height={BOX.y1 - BOX.y0 + 8} className="fill-teal" opacity="0.12" /> : null}
                    <line x1={x(d.startedAt)} y1={BOX.y0 - 4} x2={x(d.startedAt)} y2={BOX.y1 + 4} className="stroke-teal" strokeWidth="1.6" />
                    {RIGHT - x(d.startedAt) > 90 ? (
                      <text x={x(d.startedAt) + 4} y={BOX.y0 + 6} fontSize="12" className="fill-teal">
                        {d.name.length > 26 ? `${d.name.slice(0, 25)}…` : d.name}
                      </text>
                    ) : null}
                    <title>
                      {d.name}, started {whenText(d.startedAt)}
                      {d.endedAt ? `, ended ${whenText(d.endedAt)}` : ""}. Noted as done.
                    </title>
                  </g>
                ))}
                {lane?.marks.map((m) => (
                  <g key={m.ref} className={MARK[m.pairing]}>
                    <line x1={m.x} y1={BOX.y0 - 4} x2={m.x} y2={EVENTS_Y} strokeWidth="1" strokeDasharray={m.from === "candidate" ? "2 3" : undefined} fill="none" />
                    {m.from === "candidate" ? (
                      <rect x={m.x - 3.5} y={EVENTS_Y - 3.5} width={7} height={7} transform={`rotate(45 ${m.x} ${EVENTS_Y})`} strokeWidth="0" />
                    ) : (
                      <circle cx={m.x} cy={EVENTS_Y} r={4} strokeWidth="0" />
                    )}
                    <title>
                      {m.title} · {m.day} · {m.from === "candidate" ? "candidate" : "in the calendar"}
                    </title>
                  </g>
                ))}
                {lanes ? (
                  <g data-lanes="true">
                    {pickLane ? (
                      <text x={0} y={PICK_Y + 14} fontSize="12" className="fill-ink-muted">
                        Picked
                      </text>
                    ) : null}
                    {lanes.others.length > 0 ? (
                      <text x={0} y={OTHER_Y + 14} fontSize="12" className={lanes.scenario ? "fill-teal" : "fill-ink-muted"}>
                        {lanes.scenario ? `In ${lanes.scenario}` : "Others"}
                      </text>
                    ) : null}
                    {lanes.peakX !== null ? (
                      <line x1={lanes.peakX} y1={BOX.y0 - 4} x2={lanes.peakX} y2={height - axisH} className="stroke-scenario" strokeWidth="1" strokeDasharray="3 3">
                        <title>The peak of the forecast: what an action has to be ready for.</title>
                      </line>
                    ) : null}
                    {lanes.picked.map((b) => laneBar(b, PICK_Y))}
                    {lanes.others.map((b, i) => laneBar(b, OTHER_Y + i * OTHER_ROW))}
                  </g>
                ) : null}
              </>
            ) : null}

            <text x={LEFT} y={height - (onCursor ? 8 : 3)} fontSize="12" className="fill-ink-muted">
              {frame ? (onCursor && nowX - LEFT < DATE_W + DATE_W / 2 ? null : pastSaid(start)) : `−${spanLabel(windowHours)}`}
            </text>
            {frame ? (
              <>
                {/* Where the plan starts. On both sides of it, what was measured. */}
                <line x1={nowX} y1={6} x2={nowX} y2={height - axisH} className="stroke-ink" strokeWidth="1" />
                {onCursor ? null : (
                  <text x={nowX} y={height - 3} textAnchor="middle" fontSize="12" className="fill-ink">
                    {pastSaid(now)}
                  </text>
                )}
                <text x={RIGHT} y={height - (onCursor ? 8 : 3)} textAnchor="end" fontSize="12" className="fill-ink-muted">
                  {onCursor && RIGHT - nowX < DATE_W + DATE_W / 2 ? null : pastSaid(end)}
                </text>
              </>
            ) : forecast ? (
              <>
                {/* Where what was measured stops. Everything to its right is said by a model. */}
                <line x1={nowX} y1={6} x2={nowX} y2={height - axisH} className="stroke-ink-faint" strokeWidth="1" strokeDasharray="2 2" />
                {/* "now" sits left of its mark, so that it never runs into the label of what is ahead. */}
                {onCursor ? null : (
                  <text x={nowX - 3} y={height - 3} textAnchor="end" fontSize="12" className="fill-ink-muted">
                    now
                  </text>
                )}
                <text x={RIGHT} y={height - (onCursor ? 8 : 3)} textAnchor="end" fontSize="12" className="fill-scenario">
                  +{aheadLabel(end - now)}
                  {RIGHT - nowX >= 120 ? " · forecast" : ""}
                </text>
              </>
            ) : onCursor ? null : (
              <text x={RIGHT} y={height - 3} textAnchor="end" fontSize="12" className="fill-ink-muted">
                now
              </text>
            )}
          </svg>
          {lanes && onPick && !lanes.scenario ? <PickByHand lanes={lanes} from={nowX} to={RIGHT} pickY={PICK_Y} otherY={OTHER_Y} onPick={onPick} /> : null}
          {onCursor ? <TimeCursor at={cursor} start={start} end={frame ? end : now} now={Date.now()} x0={LEFT} x1={frame ? RIGHT : nowX} ends={frame ? DATE_W : undefined} top={height - axisH} onMove={onCursor} onHold={onHold} onReach={onReach ?? noReach} /> : null}
          {lanes?.scenario && onPlace ? <PlanBlocks lanes={lanes} top={OTHER_Y} row={OTHER_ROW} height={BAR_H} now={now} start={start} end={end} x0={LEFT} x1={RIGHT} last={frame?.last} past={frame !== null} onPlace={onPlace} /> : null}
          {placedEvents
            .filter(({ event: e }) => !e.tried)
            .map(({ event: e, row }) => (
              <button
                key={e.id}
                type="button"
                aria-pressed={kept === e.id}
                aria-label={`${e.title}, ${spanSaid(e, Date.now())}${e.change ? `, ${e.change}` : ""}`}
                onPointerEnter={() => setPointed(e.id)}
                onPointerLeave={() => setPointed(null)}
                onFocus={() => setPointed(e.id)}
                onBlur={() => setPointed(null)}
                onClick={() => setKept((k) => (k === e.id ? null : e.id))}
                style={{ left: at(e.from), top: HIT_Y + row * OTHER_ROW, width: Math.max(12, at(e.until ?? end) - at(e.from)), height: BAR_H }}
                className="absolute rounded-full hover:bg-ink/10"
              />
            ))}
          {tried.length > 0 && onPlaceEvent ? (
            <PlanBlocks
              blocks={tried.slice(0, Math.max(0, EVENT_ROWS - realRows)).map((e) => ({ key: e.id, title: `${e.title}: ${e.change ?? "nobody said how much"}, ${spanSaid(e, now)}. A supposition.`, at: { from: e.from, until: e.until } }))}
              top={HIT_Y + realRows * OTHER_ROW}
              row={OTHER_ROW}
              height={BAR_H}
              now={now}
              start={start}
              end={end}
              x0={LEFT}
              x1={RIGHT}
              last={frame?.last}
              onPlace={onPlaceEvent}
            />
          ) : null}
          {series && plan?.scenario && (onDropAction || onDropEvent) ? (
            <PlanDrop
              says={onDropAction && onDropEvent ? "Drag an event or an action here from the panel" : onDropEvent ? "Drag an event here from the panel, at the hour it should hit" : "Drag an action here from the panel, at the hour it should start"}
              onDropEvent={onDropEvent}
              letter={plan.scenario}
              empty={emptyPlan}
              x0={nowX}
              x1={LEFT + ((RIGHT - LEFT) * (Math.min(end, frame?.last ?? end) - start)) / (end - start)}
              from={now}
              to={Math.min(end, frame?.last ?? end)}
              top={BOX.y0 - 4}
              laneY={PICK_Y}
              bottom={height - axisH}
              takes={onDropAction ? takesAction : takesNone}
              onDrop={onDropAction ?? noDrop}
            />
          ) : null}
          </div>

          <div className="mt-2.5 flex max-h-28 flex-wrap items-baseline gap-x-4 gap-y-0.5 overflow-y-auto text-[13px] leading-snug">
          {/* The comparison drawn behind the series, in one line: the server's figures, written as they came. */}
          {series?.past ? (
            <p data-past-line="true" className="m-0 text-ink-muted">
              {series.past.state === "reading" ? (
                "Reading the past forecast…"
              ) : series.past.state === "failed" ? (
                "The past forecast could not be read."
              ) : figures ? (
                <>
                  <span className="text-scenario">{figures.made}</span>
                  <span className="tabular-nums text-ink-body">{figures.figures.map((f) => ` · ${f}`).join("")}</span>
                </>
              ) : null}
            </p>
          ) : null}
          {read ? (
            <p data-event-line="true" className="m-0 w-full text-ink-body">
              {read.title} · {spanSaid(read, Date.now())}
              {read.change ? ` · ${read.change}` : ""}
              {read.about ? `. ${read.about}` : ""}
              {readFigures ? <span className="text-ink-muted">{` · Measured while it lasted: ${readFigures} Close in time, and nothing more.`}</span> : null}
            </p>
          ) : null}
          {series ? (
            <>
              {/* What stays under the drawing: where the series stands, its figures, and each limit of what is drawn. */}
              <p data-caption="true" className="m-0 text-ink-muted">
                {said.join(" ")}
              </p>
              {/* What the lines, the bands and the marks are: one click away, so that the figures are read first. */}
              {how.length > 0 ? (
                <HowToRead about="the timeline">
                  <p>{how.join(" ")}</p>
                </HowToRead>
              ) : null}
            </>
          ) : (
            <p className="m-0 text-ink-muted">Select a site that counts one unit to see its series here.</p>
          )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** The hand's way to pick: a bar dragged onto the lane above it, or clicked. Laid over the drawing, which stays a drawing. */
function PickByHand({ lanes, from, to, pickY, otherY, onPick }: { lanes: DecisionLanes; from: number; to: number; pickY: number; otherY: number; onPick: (key: string | null) => void }) {
  const picked = lanes.picked.find((b) => b.kind === "picked") ?? null;
  const pick = useDrop((d) => d.kind === "action" && d.from !== "picked", (d) => onPick(d.id));
  const drop = useDrop((d) => d.kind === "action" && d.from === "picked", () => onPick(null));
  const hand = (b: LaneBar, y: number, key: string, from: string) => (
    <button
      key={b.key}
      type="button"
      title={b.title}
      aria-label={from === "picked" ? `${b.label || key}: take the pick back` : `Pick ${b.label || key}`}
      onClick={() => onPick(from === "picked" ? null : key)}
      style={{ left: b.x, top: y, width: Math.max(24, b.width), height: BAR_H }}
      className="absolute cursor-grab rounded-full hover:bg-ink/10 active:cursor-grabbing"
      {...dragged({ kind: "action", id: key, from, label: b.label || key })}
    />
  );
  if (!picked && lanes.others.length === 0) return null;
  return (
    <>
      <div
        data-drop="pick"
        style={{ left: from, top: pickY, width: Math.max(0, to - from), height: BAR_H }}
        className={cn("absolute flex items-center rounded-full px-3 text-[12px] text-ink-faint transition-colors", pick.over ? "bg-scenario/40 text-ink" : pick.ready ? "bg-scenario/20 text-ink" : lanes.picked.length === 0 ? "bg-ink/5" : "pointer-events-none")}
        {...pick.props}
      >
        {lanes.picked.length === 0 ? <span className="truncate">Drag an action here, or click it, to pick it</span> : null}
      </div>
      {drop.ready ? <div data-drop="unpick" style={{ left: from, top: otherY, width: Math.max(0, to - from), height: Math.max(1, lanes.others.length) * OTHER_ROW }} className={cn("absolute rounded-xl", drop.over ? "bg-ink/10" : "bg-ink/5")} {...drop.props} /> : null}
      {picked ? hand(picked, pickY, picked.key.replace(/^pick:/, ""), "picked") : null}
      {drop.ready ? null : lanes.others.map((b, i) => hand(b, otherY + i * OTHER_ROW, b.key.replace(/^other:/, ""), "timeline"))}
    </>
  );
}

/**
 * The hours of a plan as a place to drop an action: dragged from the panel, it
 * starts at the hour it is let go over. The hour is said while it is in the air.
 */
export function PlanDrop({ says, letter, empty, x0, x1, from, to, top, laneY, bottom, takes, onDrop, onDropEvent }: { says: string; letter: string; empty: boolean; x0: number; x1: number; from: number; to: number; top: number; laneY: number; bottom: number; takes?: (key: string) => boolean; onDrop: (key: string, at: number) => void; onDropEvent?: (ref: string, at: number) => void }) {
  const [x, setX] = useState<number | null>(null);
  const width = Math.max(0, x1 - x0);
  const hour = (px: number) => from + (Math.max(0, Math.min(width, px)) / Math.max(1, width)) * (to - from);
  const drop = useDrop(
    (d) => (d.kind === "event" ? !!onDropEvent : d.kind === "action" && (takes?.(d.id) ?? true)),
    (d) => (d.kind === "event" ? onDropEvent?.(d.id, hour(x ?? 0)) : onDrop(d.id, hour(x ?? 0))),
  );
  return (
    <>
      {empty ? (
        <>
          <span style={{ left: 0, top: laneY + 2 }} className="absolute text-[12px] text-teal">
            In {letter}
          </span>
          <span style={{ left: x0, top: laneY, width, height: BAR_H }} className="pointer-events-none absolute flex items-center overflow-hidden whitespace-nowrap rounded-full bg-ink/5 px-3 text-[12px] text-ink-faint">
            {says}
          </span>
        </>
      ) : null}
      <div
        data-drop="plan"
        style={{ left: x0, top, width, height: Math.max(0, bottom - top) }}
        className={cn("absolute rounded-lg transition-colors", drop.ready ? (drop.over ? "bg-teal/15" : "bg-teal/5 ring-1 ring-teal/40") : "pointer-events-none")}
        {...drop.props}
        onDragOver={(e) => {
          drop.props.onDragOver(e);
          setX(e.clientX - e.currentTarget.getBoundingClientRect().left);
        }}
      >
        {drop.over && x !== null ? (
          <>
            <span style={{ left: Math.max(0, Math.min(width, x)) }} className="pointer-events-none absolute inset-y-0 w-px bg-teal" />
            <span style={{ left: Math.max(0, Math.min(width - 90, x + 6)) }} className="pointer-events-none absolute top-1 whitespace-nowrap rounded-full bg-teal px-2.5 text-[12px] leading-5 text-inverse">
              {pastSaid(Math.round(hour(x) / 900_000) * 900_000)}
            </span>
          </>
        ) : null}
      </div>
    </>
  );
}
