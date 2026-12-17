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
//
// Behind the measure, the same model's word for the steps already measured:
// the range and the likely value it had frozen for each of them, as the server
// kept them. They are drawn under the staircase, from the start of the window
// to now and no further. A step with no forecast kept is a hole: the band
// stops before it and starts again after it, and nothing is drawn across.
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
  /** A scenario counted on that forecast: one line over the steps ahead. Null when there is none. */
  scenario: string | null;
  /** The forecast once events have hit it, drawn the same way. Null when there is none. */
  hit: string | null;
  /**
   * What a model had forecast for the steps behind now: one closed range and
   * one likely line per stretch of steps that have a forecast. Null when no
   * step of the window has one.
   */
  past: { ranges: string[]; likely: string[] } | null;
}

/** What a model had forecast for steps already measured: one value per step from `from`, null where no forecast is kept. */
export interface LanePastSteps {
  /** Where the first step starts, in milliseconds. */
  from: number;
  stepMs: number;
  low: readonly (number | null)[];
  likely: readonly (number | null)[];
  high: readonly (number | null)[];
}

const finite = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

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
  /** What a model had forecast for the steps behind now, to draw under the staircase. */
  past?: LanePastSteps | null;
  /** The forecast with the actions of a scenario counted: one value per step, drawn only with a forecast. */
  scenario?: { stepMs: number; points: readonly { at: number; value: number }[] } | null;
  /** The forecast once the events a person set on it have hit: one value per step. */
  hit?: { stepMs: number; points: readonly { at: number; value: number }[] } | null;
  /** The scenario stands on what was measured, behind now: it is drawn over the readings, with no forecast. */
  onMeasured?: boolean;
}): SeriesLane {
  const { start, end, box } = input;
  const now = Math.min(end, input.now ?? end);
  const x = (ms: number) => box.x0 + ((Math.min(end, Math.max(start, ms)) - start) / Math.max(1, end - start)) * (box.x1 - box.x0);
  const valued = input.readings.flatMap((r) => (r.value === null ? [] : [r.value]));
  const low = valued.length ? Math.min(...valued) : null;
  const high = valued.length ? Math.max(...valued) : null;

  // What a model had forecast for the steps behind now: those the window shows,
  // and none that is not over at now. A step with one of its three values
  // missing has no forecast: it is left out whole, never drawn in part.
  const pastStep = input.past && input.past.stepMs > 0 ? input.past.stepMs : 0;
  const behind: { i: number; at: number; low: number; likely: number; high: number }[] = [];
  if (input.past && pastStep > 0) {
    for (let i = 0; i < input.past.likely.length; i++) {
      const at = input.past.from + i * pastStep;
      if (at + pastStep <= start || at >= now) continue;
      const [l, m, h] = [input.past.low[i], input.past.likely[i], input.past.high[i]];
      if (finite(l) && finite(m) && finite(h)) behind.push({ i, at, low: l, likely: m, high: h });
    }
  }

  // What is forecast shares the scale of what was read: one axis, so that the
  // two can be compared by eye, and a range is never cut by the edge of the
  // lane. What is said to have been read stays what was read.
  const ahead = (input.forecast?.points ?? []).filter((p) => p.at + (input.forecast?.stepMs ?? 0) > now && p.at < end);
  // A scenario is drawn against a forecast, never alone: without one there is nothing to hold it against.
  // Behind now it is held against the readings themselves.
  const since = input.onMeasured ? start : now;
  const within = (line: typeof input.scenario) => (ahead.length > 0 || input.onMeasured ? (line?.points ?? []).filter((s) => Number.isFinite(s.value) && s.at + (line?.stepMs ?? 0) > since && s.at < end) : []);
  const [counted, struck] = [within(input.scenario), within(input.hit)];
  const drawn = [...valued, ...ahead.flatMap((p) => [p.low, p.high]), ...behind.flatMap((s) => [s.low, s.high]), ...counted.map((s) => s.value), ...struck.map((s) => s.value)];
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

  // The scenario: a staircase, since an action counts from the step it is ready at and not between two.
  const stairsOf = (points: typeof counted, stepMs: number): string | null => {
    if (points.length === 0) return null;
    const stairs: string[] = [];
    points.forEach((s, i) => {
      const from = x(Math.max(since, s.at));
      const to = x(i + 1 < points.length ? points[i + 1]!.at : s.at + stepMs);
      stairs.push(p(from, y(s.value)), p(to, y(s.value)));
    });
    return stairs.join(" ");
  };
  const scenario = stairsOf(counted, input.scenario?.stepMs ?? 0);
  const hit = stairsOf(struck, input.hit?.stepMs ?? 0);

  // What was forecast for the steps behind now: a point where each step starts,
  // the last of a stretch held to its end, and never past now.
  let past: SeriesLane["past"] = null;
  if (behind.length > 0) {
    const ranges: string[] = [];
    const likely: string[] = [];
    let stretch: typeof behind = [];
    const flush = () => {
      const last = stretch[stretch.length - 1];
      if (!last) return;
      const stops = [...stretch.map((s) => ({ ...s, px: x(s.at) })), { ...last, px: x(Math.min(now, last.at + pastStep)) }];
      likely.push(stops.map((s) => p(s.px, y(s.likely))).join(" "));
      ranges.push([...stops.map((s) => p(s.px, y(s.high))), ...stops.map((s) => p(s.px, y(s.low))).reverse()].join(" "));
      stretch = [];
    };
    for (const s of behind) {
      // A step with no forecast ends the stretch: nothing is drawn across the hole.
      if (stretch.length > 0 && s.i !== stretch[stretch.length - 1]!.i + 1) flush();
      stretch.push(s);
    }
    flush();
    past = { ranges, likely };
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

  return { segments, low, high, thresholdY: near ? y(input.threshold!) : null, bands, marks, marksOutside, nowX: x(now), forecast, scenario, hit, past };
}
