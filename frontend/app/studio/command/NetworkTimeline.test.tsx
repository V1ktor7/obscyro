// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TwinAlert, TwinUnitHistory } from "@/lib/platform-api";

import type { Investigated } from "../analyst-api";
import NetworkTimeline, { type TimelineSeries } from "./NetworkTimeline";
import type { LaneForecast } from "./site-forecast";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const NOW = new Date("2026-11-24T18:00:00.000Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();
const day = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const history = (values: [number, number | null][]): TwinUnitHistory => ({
  at: NOW.toISOString(),
  unitId: "u1",
  metric: "occupancy",
  hours: 72,
  since: hoursAgo(44),
  readings: values.map(([h, value]) => ({ value, observedAt: hoursAgo(h), observedBasis: "observed" as never, recordedAt: hoursAgo(h) })),
  cut: false,
  everySeconds: 300,
});
const series = (over: Partial<TimelineSeries> = {}): TimelineSeries => ({
  unitName: "CHUM",
  label: "Stretcher occupancy",
  unit: "percent",
  threshold: 100,
  state: "read",
  history: history([[40, 94], [30, 118], [20, 141], [6, 124]]),
  ...over,
});
const ALERT = { id: "a1", unitInstanceId: "u1", ruleId: "r1", severity: "critical", metric: "occupancy", value: 124, message: "CHUM over capacity", recommendation: "", status: "open", createdAt: hoursAgo(30) } as TwinAlert;

const investigation = (): Investigated => ({
  unit: { id: "u1", name: "CHUM" },
  metric: "occupancy",
  from: hoursAgo(72),
  to: NOW.toISOString(),
  zone: "UTC",
  series: { readings: 4, valued: 4, low: 94, high: 141, firstDay: day(hoursAgo(40)), since: hoursAgo(44), cut: false },
  line: { ruleId: "r1", op: ">", threshold: 100, severity: "critical" },
  episodes: [{ id: "e1", startsAt: hoursAgo(30), endsAt: null, startDay: day(hoursAgo(30)), endDay: day(NOW.toISOString()), peak: 141, peakAt: hoursAgo(20), readings: 3, sharedWith: [] }],
  neighbours: [],
  calendar: [],
  compared: [
    { ref: "c1", from: "candidate", title: "Ice storm warning", startsOn: day(hoursAgo(40)), endsOn: null, episode: "e1", leadDays: 1, before: null, after: null, delta: null, doubts: [] },
    { ref: "h:ev1", from: "calendar", title: "Clinic closed", startsOn: day(hoursAgo(10)), endsOn: null, episode: "e1", leadDays: -1, before: null, after: null, delta: null, doubts: [{ kind: "starts_after", days: 1 }] },
    { ref: "c2", from: "candidate", title: "Undated notice", startsOn: null, endsOn: null, episode: null, leadDays: null, before: null, after: null, delta: null, doubts: [{ kind: "no_date" }] },
  ],
  limits: [],
});

function timeline(props: Partial<Parameters<typeof NetworkTimeline>[0]> = {}) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  const all = { alerts: [ALERT], feedEvents: [], windowHours: 72, onWindow: vi.fn(), open: true, onOpen: vi.fn(), series: null, investigation: null, ...props };
  return { ...render(<NetworkTimeline {...all} />), props: all };
}

describe("the timeline under the network map", () => {
  it("is folded to its counts until it is opened, and its window is the page's", () => {
    const { props } = timeline({ open: false });
    expect(screen.getByText("1 alerts · 0 feed events in window")).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Event timeline/ }));
    expect(props.onOpen).toHaveBeenCalledWith(true);
    // The same spans as the investigation: one window for both.
    fireEvent.click(screen.getByRole("button", { name: "30 d" }));
    expect(props.onWindow).toHaveBeenCalledWith(720);
    expect(screen.getByRole("button", { name: "72 h" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("asks for a site when none is selected, and draws the two lanes it always had", () => {
    timeline();
    expect(screen.getByRole("img", { name: "Timeline lanes for alerts and feed events" })).toBeTruthy();
    expect(screen.getByText("Select a site that counts one unit to see its series here.")).toBeTruthy();
    expect(screen.getByText("CHUM over capacity")).toBeTruthy();
  });

  it("draws the series of the selected unit, with its range and its alert threshold", () => {
    const { container } = timeline({ series: series() });
    expect(screen.getByRole("img", { name: "Timeline: alerts, feed events, and Stretcher occupancy at CHUM over the last 72 h" })).toBeTruthy();
    expect(container.querySelectorAll("polyline")).toHaveLength(1);
    expect(screen.getByText("Alert threshold: 100%")).toBeTruthy();
    expect(screen.getByText(/Stretcher occupancy at CHUM: lowest 94%, highest 141% over the last 72 h\. Each value holds until the next reading\./)).toBeTruthy();
    // No investigation on screen: no band, no mark, and nothing said about them.
    expect(screen.queryByText(/Bands are the episodes/)).toBeNull();
    expect(screen.queryByText(/Episode 1/)).toBeNull();
  });

  it("says where the series stands while it is read, when it cannot be, and when nothing was kept", () => {
    timeline({ series: series({ state: "reading", history: null }) });
    expect(screen.getByText("Reading the series the twin kept…")).toBeTruthy();
    cleanup();
    timeline({ series: series({ state: "failed", history: null }) });
    expect(screen.getByText("The series could not be read.")).toBeTruthy();
    cleanup();
    timeline({ series: series({ history: { ...history([]), since: null } }) });
    expect(screen.getByText("No reading of Stretcher occupancy has been kept at CHUM yet.")).toBeTruthy();
    cleanup();
    timeline({ series: series({ history: history([]) }) });
    expect(screen.getByText("No reading of Stretcher occupancy was kept at CHUM over the last 72 h.")).toBeTruthy();
  });

  it("says the threshold is not drawn when it is far from what was read", () => {
    timeline({ series: series({ history: history([[40, 20], [10, 30]]) }) });
    expect(screen.queryByText("Alert threshold: 100%")).toBeNull();
    expect(screen.getByText(/The alert threshold \(100%\) is far from what was read, and is not drawn\./)).toBeTruthy();
  });

  it("draws what an investigation found: its episodes as bands, its events as marks, and says they are only close in time", () => {
    timeline({ series: series(), investigation: investigation() });
    expect(screen.getByText("Episode 1: the measure beyond its alert threshold")).toBeTruthy();
    expect(screen.getByText(new RegExp(`Ice storm warning · ${day(hoursAgo(40))} · candidate`))).toBeTruthy();
    expect(screen.getByText(new RegExp(`Clinic closed · ${day(hoursAgo(10))} · in the calendar`))).toBeTruthy();
    // An event without a date is not placed.
    expect(screen.queryByText(/Undated notice/)).toBeNull();
    expect(screen.getByText(/A dashed mark is a candidate, a solid one is in the calendar, each at the day its source dates it: close in time, and nothing more\./)).toBeTruthy();
    expect(screen.getByText(/3 events of the investigation/)).toBeTruthy();
  });
});

describe("a forecast on the timeline of the network page", () => {
  const HOUR = 3_600_000;
  const forecast = (over: Partial<LaneForecast> = {}): LaneForecast => ({
    modelLabel: "Chronos-2",
    issuedAt: hoursAgo(5),
    stepMs: HOUR,
    points: Array.from({ length: 24 }, (_, h) => ({ at: NOW.getTime() + h * HOUR, low: 100 + h, likely: 120 + h, high: 140 + h })),
    beyond: 43,
    ...over,
  });
  const timeline = (s: TimelineSeries | null) =>
    render(<NetworkTimeline alerts={[ALERT]} feedEvents={[]} windowHours={24} onWindow={() => {}} open onOpen={() => {}} series={s} investigation={null} />);

  it("draws the measure, then the forecast after the mark of now, and says it is not a measurement", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { container } = timeline(series({ history: history([[20, 141], [6, 124]]), forecast: forecast() }));
    const svg = container.querySelector('svg[role="img"]')!;
    expect(svg.getAttribute("aria-label")).toBe("Timeline: alerts, feed events, and Stretcher occupancy at CHUM over the last 24 h, then the forecast of Chronos-2 over the next 24 h");
    // A range and a likely line, in the role of what a model says: never the ink of the measure.
    const drawn = svg.querySelector('[data-forecast="true"]')!;
    expect(drawn.querySelector("polygon")!.getAttribute("class")).toBe("fill-scenario");
    expect(drawn.querySelector("polyline")!.getAttribute("class")).toBe("stroke-scenario");
    expect(drawn.querySelector("title")!.textContent).toMatch(/^Forecast of Chronos-2, made .*: its range\. Not a measurement\.$/);
    // The axis says where now is, and how far the forecast is drawn.
    expect(Array.from(svg.querySelectorAll("text")).map((t) => t.textContent)).toEqual(expect.arrayContaining(["now", "+24 h · forecast"]));
    // As far ahead as behind: now stands in the middle of the lane, and the measure stops there.
    const staircase = svg.querySelector("polyline.stroke-ink-body")!.getAttribute("points")!;
    expect(staircase.endsWith("480.0,116.0") || /480\.0,[\d.]+$/.test(staircase)).toBe(true);
    expect(screen.getByText(/Past the mark of now: the forecast of Chronos-2, made .*, its likely value inside its range\. A forecast, not a measurement\. It goes 43 steps further than this window shows: widen the window to see them\./)).toBeTruthy();
  });

  it("draws nothing ahead when no model is shown: the lane ends at now, as before", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { container } = timeline(series({ forecast: null }));
    const svg = container.querySelector('svg[role="img"]')!;
    expect(svg.querySelector("[data-forecast]")).toBeNull();
    expect(svg.getAttribute("aria-label")).toBe("Timeline: alerts, feed events, and Stretcher occupancy at CHUM over the last 24 h");
    expect(Array.from(svg.querySelectorAll("text")).map((t) => t.textContent)).not.toContain("+24 h · forecast");
    expect(screen.queryByText(/A forecast, not a measurement/)).toBeNull();
  });

  it("puts an alert where it was raised on the wider axis", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const recent = { ...ALERT, createdAt: hoursAgo(12) } as TwinAlert;
    const cx = (s: TimelineSeries) => {
      const { container } = render(<NetworkTimeline alerts={[recent]} feedEvents={[]} windowHours={24} onWindow={() => {}} open onOpen={() => {}} series={s} investigation={null} />);
      const x = Number(container.querySelector("circle")!.getAttribute("cx"));
      cleanup();
      return x;
    };
    // Twelve hours ago is the middle of a lane that ends at now, and a quarter of one that runs a day past it.
    expect(cx(series())).toBeCloseTo(480, 0);
    expect(cx(series({ forecast: forecast() }))).toBeCloseTo(275, 0);
  });
});
