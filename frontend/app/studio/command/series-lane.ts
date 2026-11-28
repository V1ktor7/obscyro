import type { Comparison, SeriesEpisode } from "../analyst-api";
import { pairingOf, type Pairing } from "./investigation";

// ---------------------------------------------------------------------------
// The series of one measure on the timeline, as geometry. No screen here.
//
// The timeline of the network page runs from a start to now. On it, the
// selected unit's series is a staircase: each value holds until the next
// reading, and a reading with no value breaks the line. When an investigation
// is on screen, its episodes are bands under the staircase and its events are
// marks on a line below, each at the day a source dates it.
//
// Nothing is drawn that was not read: an episode is one the investigation
// counted, never one guessed here from the staircase.
//
// When a model's forecast is shown, the lane runs past now. The measure stops
// at now: the last value is not carried into the hours ahead. After it comes
// the forecast, as a range and a likely line of their own. The two never
// touch as one line, because they are not one thing.
// ---------------------------------------------------------------------------

/** The rectangle the staircase is drawn in, in the units of the SVG's viewBox. */
export interface LaneBox {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export interface LaneMark {
  ref: string;
  title: string;
  day: string;
  x: number;
  from: "candidate" | "calendar";
  pairing: Pairing;
}

export interface SeriesLane {
  /** One polyline per stretch where the measure had a value. */
  segments: string[];
  low: number | null;
  high: number | null;
  /** Where the alert threshold crosses the box; null when there is none, or when it is far outside what was read. */
  thresholdY: number | null;
  bands: { id: string; x: number; width: number }[];
  marks: LaneMark[];
  /** Events of the investigation that fall outside the window drawn. */
  marksOutside: number;
  /** Where now stands on the lane: its right edge, unless a forecast is drawn past it. */
  nowX: number;
  /** The forecast ahead of now: its range as a closed shape, its likely value as a line. Null when there is none. */
  forecast: { range: string; likely: string } | null;
}

/** Midnight of a day on the clock of the person looking, in milliseconds. */
const dayStart = (day: string): number => new Date(`${day}T00:00:00`).getTime();

export function seriesLane(input: {
  /** Oldest first; a reading stands where its source dates it, or where it was written down. */
  readings: readonly { observedAt: string | null; recordedAt: string; value: number | null }[];
  start: number;
  end: number;
  box: LaneBox;
  threshold: number | null;
  episodes: readonly Pick<SeriesEpisode, "id" | "startsAt" | "endsAt">[];
  events: readonly Comparison[];
  /** Where the measure stops. Left out, it is `end`: a lane with nothing ahead ends at now. */
  now?: number;
  /** A forecast to draw after now: one point per step, each standing for `stepMs`. */
  forecast?: { stepMs: number; points: readonly { at: number; low: number; likely: number; high: number }[] } | null;
}): SeriesLane {
  const { start, end, box } = input;
  const now = Math.min(end, input.now ?? end);
  const x = (ms: number) => box.x0 + ((Math.min(end, Math.max(start, ms)) - start) / Math.max(1, end - start)) * (box.x1 - box.x0);
  const valued = input.readings.flatMap((r) => (r.value === null ? [] : [r.value]));
  const low = valued.length ? Math.min(...valued) : null;
  const high = valued.length ? Math.max(...valued) : null;

  // What is forecast shares the scale of what was read: one axis, so that the
  // two can be compared by eye. What is said to have been read stays what was read.
  const ahead = (input.forecast?.points ?? []).filter((p) => p.at + (input.forecast?.stepMs ?? 0) > now && p.at < end);
  const drawn = [...valued, ...ahead.flatMap((p) => [p.low, p.high])];
  const lowest = drawn.length ? Math.min(...drawn) : null;
  const highest = drawn.length ? Math.max(...drawn) : null;

  // The threshold shares the scale when it is near what is drawn. Far outside,
  // it would flatten the series into a line to show a level nothing reached.
  const spread = lowest !== null && highest !== null ? Math.max(highest - lowest, Math.abs(highest) * 0.05, 1) : 1;
  const near = input.threshold !== null && lowest !== null && highest !== null && input.threshold >= lowest - spread && input.threshold <= highest + spread;
  const bottom = lowest === null ? 0 : near ? Math.min(lowest, input.threshold!) : lowest;
  const top = highest === null ? 1 : near ? Math.max(highest, input.threshold!) : highest;
  const y = (v: number) => (top === bottom ? (box.y0 + box.y1) / 2 : box.y1 - ((v - bottom) / (top - bottom)) * (box.y1 - box.y0));
  const p = (px: number, py: number) => `${px.toFixed(1)},${py.toFixed(1)}`;

  const segments: string[] = [];
  let points: string[] = [];
  let lastY: number | null = null;
  const close = (untilX: number) => {
    if (lastY !== null) points.push(p(untilX, lastY));
    if (points.length > 1) segments.push(points.join(" "));
    points = [];
    lastY = null;
  };
  for (const r of input.readings) {
    const rx = x(Date.parse(r.observedAt ?? r.recordedAt));
    if (r.value === null) {
      close(rx);
      continue;
    }
    const ry = y(r.value);
    // The step: the value before holds up to this reading, then the line moves.
    if (lastY !== null) points.push(p(rx, lastY));
    points.push(p(rx, ry));
    lastY = ry;
  }
  // The last value holds until now, and no further: what comes after is not a reading.
  close(x(now));

  // The forecast: a point where each step starts, and one more where the last one ends.
  let forecast: SeriesLane["forecast"] = null;
  if (ahead.length > 0 && input.forecast) {
    const stops = [...ahead.map((s) => ({ ...s, px: x(Math.max(now, s.at)) })), { ...ahead[ahead.length - 1]!, px: x(ahead[ahead.length - 1]!.at + input.forecast.stepMs) }];
    const upper = stops.map((s) => p(s.px, y(s.high)));
    const lower = stops.map((s) => p(s.px, y(s.low))).reverse();
    forecast = { range: [...upper, ...lower].join(" "), likely: stops.map((s) => p(s.px, y(s.likely))).join(" ") };
  }

  const bands = input.episodes.flatMap((e) => {
    const from = Date.parse(e.startsAt);
    // An episode still open runs to now: it has not been measured past it.
    const to = e.endsAt ? Date.parse(e.endsAt) : now;
    if (to < start || from > end) return [];
    const bx = x(from);
    return [{ id: e.id, x: bx, width: Math.max(2, x(to) - bx) }];
  });

  let marksOutside = 0;
  const marks = input.events.flatMap((e): LaneMark[] => {
    if (!e.startsOn) return [];
    const at = dayStart(e.startsOn);
    if (Number.isNaN(at) || at < start || at > end) {
      marksOutside += 1;
      return [];
    }
    return [{ ref: e.ref, title: e.title, day: e.startsOn, x: x(at), from: e.from, pairing: pairingOf(e) }];
  });

  return { segments, low, high, thresholdY: near ? y(input.threshold!) : null, bands, marks, marksOutside, nowX: x(now), forecast };
}
