// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TwinAlert, TwinUnitHistory } from "@/lib/platform-api";

import type { Investigated } from "../analyst-api";
import type { ForecastDecision, ForecastPast, PastSummary } from "../forecast-models-api";
import type { TimelinePlan } from "./forecast-decisions";
import type { LanePast } from "./forecast-past";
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

/** The fold under the drawing: the sentences that explain it are behind "How to read", closed on arrival. */
const howToRead = () => screen.getByRole("button", { name: "How to read: the timeline" });
const noHowToRead = () => screen.queryByRole("button", { name: /^How to read/ });
/** What is said under the drawing without a click: where the series stands, its figures, the limits of what is drawn. */
const caption = (container: Element) => container.querySelector("[data-caption]")!.textContent;

describe("the timeline under the network map", () => {
  it("is folded to its counts until it is opened, and its window is the page's", () => {
    const { props } = timeline({ open: false });
    expect(screen.getByText("1 alert · 0 feed events")).toBeTruthy();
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
    // Under the drawing, without a click: the lowest and the highest reading, and nothing else.
    expect(caption(container)).toBe("Lowest 94%, highest 141% over the last 72 h.");
    // How a value is read is behind the fold, closed on arrival.
    expect(howToRead().getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText(/Each value holds until the next reading/)).toBeNull();
    fireEvent.click(howToRead());
    expect(howToRead().getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Each value holds until the next reading.")).toBeTruthy();
    // No investigation on screen: no band, no mark, and nothing said about them, fold open or not.
    expect(screen.queryByText(/Bands are the episodes/)).toBeNull();
    expect(screen.queryByText(/Episode 1/)).toBeNull();
    // What was said under the drawing has not moved.
    expect(caption(container)).toBe("Lowest 94%, highest 141% over the last 72 h.");
  });

  it("says where the series stands while it is read, when it cannot be, and when nothing was kept", () => {
    timeline({ series: series({ state: "reading", history: null }) });
    expect(screen.getByText("Reading the series the twin kept…")).toBeTruthy();
    // A state is said on screen, and there is nothing to explain yet: no fold.
    expect(noHowToRead()).toBeNull();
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
    // A limit of what is drawn: said under the drawing, with the readings, and not behind the fold.
    expect(screen.getByText(/The alert threshold \(100%\) is far from what was read, and is not drawn\./)).toBeTruthy();
    expect(howToRead().getAttribute("aria-expanded")).toBe("false");
  });

  it("draws what an investigation found: its episodes as bands, its events as marks, and says they are only close in time", () => {
    timeline({ series: series(), investigation: investigation() });
    expect(screen.getByText("Episode 1: the measure beyond its alert threshold")).toBeTruthy();
    expect(screen.getByText(new RegExp(`Ice storm warning · ${day(hoursAgo(40))} · candidate`))).toBeTruthy();
    expect(screen.getByText(new RegExp(`Clinic closed · ${day(hoursAgo(10))} · in the calendar`))).toBeTruthy();
    // An event without a date is not placed.
    expect(screen.queryByText(/Undated notice/)).toBeNull();
    expect(screen.getByText(/3 events of the investigation/)).toBeTruthy();
    // The label of the drawing says what the bands and the marks are, fold open or not.
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe(
      "Timeline: alerts, feed events, and Stretcher occupancy at CHUM over the last 72 h. Bands are the episodes the investigation counted, and marks its dated events: close in time, and nothing more",
    );
    // On screen, what the bands and the marks are is behind the fold.
    expect(screen.queryByText(/A dashed mark is a candidate/)).toBeNull();
    fireEvent.click(howToRead());
    expect(
      screen.getByText(/Bands are the episodes the investigation counted\. A dashed mark is a candidate, a solid one is in the calendar, each at the day its source dates it: close in time, and nothing more\./),
    ).toBeTruthy();
  });

  it("says under the drawing how many dated events fall outside the window, without a click", () => {
    const found = investigation();
    // Ten days ago: outside a window of 72 hours.
    found.compared = [...found.compared, { ...found.compared[0]!, ref: "c9", title: "Old notice", startsOn: day(hoursAgo(240)) }];
    const { container } = timeline({ series: series(), investigation: found });
    expect(caption(container)).toBe("Lowest 94%, highest 141% over the last 72 h. 1 dated event falls outside this window.");
    expect(screen.queryByText(/Old notice/)).toBeNull();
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
    // Without a click: whose forecast stands past now, that it is not a measurement, and a limit a person can lift by widening the window.
    expect(caption(container)).toBe(
      "Lowest 124%, highest 141% over the last 24 h. After now: the forecast of Chronos-2, not a measurement. The forecast goes 43 steps further than this window shows: widen the window to see them.",
    );
    // When it was made and how it is drawn are behind the fold, in the sentence as it was written.
    expect(screen.queryByText(/After the mark of now/)).toBeNull();
    fireEvent.click(howToRead());
    expect(
      screen.getByText(/^Each value holds until the next reading\. After the mark of now: the forecast of Chronos-2, made .*, its likely value inside its range\. A forecast, not a measurement\.$/),
    ).toBeTruthy();
  });

  it("draws nothing ahead when no model is shown: the lane ends at now, as before", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { container } = timeline(series({ forecast: null }));
    const svg = container.querySelector('svg[role="img"]')!;
    expect(svg.querySelector("[data-forecast]")).toBeNull();
    expect(svg.getAttribute("aria-label")).toBe("Timeline: alerts, feed events, and Stretcher occupancy at CHUM over the last 24 h");
    expect(Array.from(svg.querySelectorAll("text")).map((t) => t.textContent)).not.toContain("+24 h · forecast");
    // Nothing is said of a forecast, under the drawing or behind the fold.
    fireEvent.click(howToRead());
    expect(screen.getByText("Each value holds until the next reading.")).toBeTruthy();
    expect(screen.queryByText(/A forecast, not a measurement/)).toBeNull();
    expect(screen.queryByText(/further than this window shows/)).toBeNull();
    expect(screen.queryByText(/not a measurement/)).toBeNull();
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

describe("what was picked and decided, under the forecast on the timeline", () => {
  const HOUR = 3_600_000;
  const at = (h: number) => NOW.getTime() + h * HOUR;
  const forecast: LaneForecast = {
    modelLabel: "Chronos-2",
    issuedAt: hoursAgo(1),
    stepMs: HOUR,
    points: Array.from({ length: 24 }, (_, h) => ({ at: at(h), low: 100 + h, likely: 120 + h, high: 140 + h })),
    beyond: 0,
  };
  const decision = (): ForecastDecision => ({
    id: "d-1",
    unit: { id: "u1", name: "CHUM" },
    metric: { key: "occupancy", label: "Stretcher occupancy", unit: "percent" },
    aimedAt: new Date(at(6)).toISOString(),
    stepSeconds: 3600,
    model: "Chronos-2",
    issuedAt: hoursAgo(1),
    action: { key: "open-stretchers", name: "Open overflow stretchers", approver: "Head nurse on duty", leadHours: 3 },
    counted: {
      before: { value: 126, low: 106, high: 146, follows: [] },
      option: {
        key: "open-stretchers",
        name: "Open overflow stretchers",
        effect: "capacity",
        leadHours: 3,
        inTime: true,
        approver: "Head nurse on duty",
        size: 10,
        sizeUnit: "units",
        sizedBy: null,
        changes: { measure: "functional_stretchers", label: "Functional stretchers", by: 10 },
        after: { value: 109, low: 92, high: 126 },
        follows: [],
        assumed: [],
        problem: null,
      },
    },
    note: null,
    decidedBy: "A person",
    decidedAt: NOW.toISOString(),
    readyAt: new Date(at(3)).toISOString(),
    measured: null,
  });
  const plan = (over: Partial<TimelinePlan> = {}): TimelinePlan => ({ peak: { at: at(6), stepMs: HOUR }, picked: null, others: [], decisions: [], ...over });
  const drawn = (p: TimelinePlan | null, s: TimelineSeries | null = series({ forecast })) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    const { container } = render(<NetworkTimeline alerts={[ALERT]} feedEvents={[]} windowHours={24} onWindow={() => {}} open onOpen={() => {}} series={s} investigation={null} plan={p} />);
    return container.querySelector('svg[role="img"]')!;
  };
  const bars = (svg: Element, kind: string) => Array.from(svg.querySelectorAll(`[data-lane="${kind}"]`));

  it("draws nothing more when nothing is picked, decided or can be ready: the timeline keeps its height", () => {
    for (const p of [null, plan()]) {
      const svg = drawn(p);
      expect(svg.querySelector("[data-lanes]")).toBeNull();
      expect(svg.getAttribute("viewBox")).toBe("0 0 900 124");
      // Nothing is said of lanes that are not drawn, under the drawing or behind the fold.
      fireEvent.click(howToRead());
      expect(screen.getByText(/After the mark of now/)).toBeTruthy();
      expect(screen.queryByText(/Under the forecast/)).toBeNull();
      cleanup();
    }
    // Without a series there is no axis to stand on.
    expect(drawn(plan({ picked: { key: "a", name: "A", readyAt: at(1) } }), null).querySelector("[data-lanes]")).toBeNull();
  });

  it("puts the action picked under the forecast, from when it would be ready to the peak, and the others in grey below", () => {
    const svg = drawn(
      plan({
        picked: { key: "open-stretchers", name: "Open overflow stretchers", readyAt: at(3) },
        others: [
          { key: "divert", name: "Divert ambulances", readyAt: at(1) },
          { key: "ward", name: "Move patients up", readyAt: at(4) },
        ],
      }),
    );
    expect(Array.from(svg.querySelectorAll("[data-lanes] > text")).map((t) => t.textContent)).toEqual(["Picked", "Others"]);
    // An axis of two days over 820: three hours past now is 531.25, the peak six hours past it 582.5.
    const [picked] = bars(svg, "picked");
    const rect = picked!.querySelector("rect")!;
    expect(Number(rect.getAttribute("x"))).toBeCloseTo(531.25, 1);
    expect(Number(rect.getAttribute("width"))).toBeCloseTo(51.25, 1);
    // What a person retained on what a model says: the role of the forecast, never the ink of a measure.
    expect(rect.getAttribute("class")).toBe("fill-scenario");
    expect(picked!.querySelector("text")!.textContent).toBe("Open overflow stretchers");
    expect(picked!.querySelector("title")!.textContent).toMatch(/^Open overflow stretchers: picked, not recorded\. Ready .+, before the peak .+\.$/);
    // The others are in a quiet grey: nothing was retained.
    const others = bars(svg, "other");
    expect(others).toHaveLength(2);
    expect(others[0]!.querySelector("rect")!.getAttribute("class")).toBe("fill-ink");
    expect(Number(others[0]!.querySelector("rect")!.getAttribute("fill-opacity"))).toBeLessThan(0.2);
    expect(others[1]!.querySelector("title")!.textContent).toMatch(/^Move patients up: not picked\. Ready .+ if it were decided now; .+ to be in place at the peak\.$/);
    // One row each, under the lane of what was picked: the drawing grows by what it holds.
    expect(Number(others[1]!.querySelector("rect")!.getAttribute("y")) - Number(others[0]!.querySelector("rect")!.getAttribute("y"))).toBe(25);
    expect(svg.getAttribute("viewBox")).toBe("0 0 900 203");
    // The peak is marked where the bars end.
    const peak = svg.querySelector("[data-lanes] > line")!;
    expect(Number(peak.getAttribute("x1"))).toBeCloseTo(582.5, 1);
    expect(peak.querySelector("title")!.textContent).toBe("The peak of the forecast: what an action has to be ready for.");
    expect(svg.getAttribute("aria-label")).toMatch(/over the next 24 h\. Below, what was picked or decided on that forecast, and the other actions that can be ready$/);
    // What the two lanes hold is behind the fold: the bars carry their names, and each has its title.
    expect(screen.queryByText(/Under the forecast/)).toBeNull();
    fireEvent.click(howToRead());
    expect(
      screen.getByText(
        /Under the forecast: the action picked runs from when it would be ready to the peak; the other actions that can be ready in time are in grey, from when each would be ready\. A person decides: nothing is triggered in the establishment's systems\.$/,
      ),
    ).toBeTruthy();
  });

  it("picks an action by a click or a drop on the lane above, and takes the pick back the same way", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    const onPick = vi.fn();
    const timeline = (p: TimelinePlan, pick?: typeof onPick) => <NetworkTimeline alerts={[]} feedEvents={[]} windowHours={24} onWindow={() => {}} open onOpen={() => {}} series={series({ forecast })} investigation={null} plan={p} onPick={pick} />;
    const others = [{ key: "divert", name: "Divert ambulances", readyAt: at(1) }];
    const { container, rerender } = render(timeline(plan({ others }), onPick));
    const carry = { dataTransfer: { setData: vi.fn(), effectAllowed: "" } };
    fireEvent.click(screen.getByRole("button", { name: /^Pick Divert/ }));
    expect(onPick).toHaveBeenLastCalledWith("divert");
    onPick.mockClear();
    fireEvent.dragStart(screen.getByRole("button", { name: /^Pick Divert/ }), carry);
    fireEvent.drop(container.querySelector('[data-drop="pick"]')!);
    expect(onPick).toHaveBeenLastCalledWith("divert");
    rerender(timeline(plan({ picked: others[0]! }), onPick));
    fireEvent.dragStart(screen.getByRole("button", { name: /take the pick back/ }), carry);
    fireEvent.drop(container.querySelector('[data-drop="unpick"]')!);
    expect(onPick).toHaveBeenLastCalledWith(null);
    // Where nothing can be picked, the bars are only read.
    rerender(timeline(plan({ others })));
    expect(screen.queryByRole("button", { name: /^Pick/ })).toBeNull();
  });

  it("says under the drawing how many actions the lane does not draw, without a click", () => {
    const others = ["Divert ambulances", "Move patients up", "Open a ward", "Call in staff", "Delay electives"].map((name, i) => ({ key: `k${i}`, name, readyAt: at(1 + i) }));
    const svg = drawn(plan({ others }));
    // Three rows are drawn, and the two left out are counted on screen.
    expect(bars(svg, "other")).toHaveLength(3);
    expect(caption(svg.parentElement!.parentElement!)!.endsWith(" 2 more actions that can be ready are not drawn.")).toBe(true);
  });

  it("in Scenario mode names the lane after the scenario and draws its actions in teal, never as a pick", () => {
    const svg = drawn(
      plan({
        scenario: "A",
        others: [
          { key: "divert", name: "Divert ambulances", readyAt: at(1) },
          { key: "open-stretchers", name: "Open overflow stretchers", readyAt: at(3) },
        ],
      }),
    );
    expect(Array.from(svg.querySelectorAll("[data-lanes] > text")).map((t) => t.textContent)).toEqual(["In A"]);
    expect(bars(svg, "picked")).toHaveLength(0);
    expect(bars(svg, "other")).toHaveLength(0);
    const inA = bars(svg, "scenario");
    expect(inA).toHaveLength(2);
    // Teal is the colour of the copy: not the purple of what a model says, nor the grey of what is merely possible.
    expect(inA[0]!.querySelector("rect")!.getAttribute("class")).toBe("fill-teal");
    expect(inA[0]!.querySelector("rect")!.getAttribute("stroke-dasharray")).toBeNull();
    expect(inA[1]!.querySelector("title")!.textContent).toMatch(/^Open overflow stretchers: in scenario A, not decided\. In place from .+\.$/);
    fireEvent.click(howToRead());
    expect(screen.getByText(/the actions of scenario A run from when each is in place, and a block can be dragged to another hour or stretched by its end; none of them is decided./)).toBeTruthy();
  });

  it("in Scenario mode draws the scenario as a line of its own over the forecast, in teal, and says it is expected", () => {
    const curve = { stepMs: HOUR, points: [{ at: at(1), value: 100 }, { at: at(2), value: 90 }] };
    const line = drawn(plan({ scenario: "A", curve })).querySelector('[data-scenario-curve="true"]')!;
    expect(line.getAttribute("class")).toContain("stroke-teal");
    expect(line.querySelector("title")!.textContent).toContain("Scenario A");
    expect(line.querySelector("title")!.textContent).toContain("Expected, not a measurement.");
    cleanup();
    // A scenario that counts nothing is the forecast itself.
    expect(drawn(plan({ scenario: "A", curve: null })).querySelector("[data-scenario-curve]")).toBeNull();
  });

  it("draws the events written down, says what was measured while one lasted, and lets one that is tried be moved", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    const now = new Date(NOW).getTime();
    const onPlaceEvent = vi.fn();
    const events = [
      { id: "o1", title: "Works", change: "6 fewer “Places”", about: "North wing", tried: false, from: now - 10 * HOUR, until: now - 4 * HOUR },
      { id: "far", title: "Long ago", change: null, tried: false, from: now - 900 * HOUR, until: now - 800 * HOUR },
      { id: "e1", title: "Wave", change: "20% more “Patients”", tried: true, from: now + 5 * HOUR, until: now + 9 * HOUR },
    ];
    const hit = { stepMs: HOUR, points: [{ at: now + 5 * HOUR, value: 150 }, { at: now + 6 * HOUR, value: 160 }] };
    const { container } = render(<NetworkTimeline alerts={[]} feedEvents={[]} windowHours={72} onWindow={() => {}} open onOpen={() => {}} series={series({ forecast })} investigation={null} plan={plan({ scenario: "A", others: [], hit })} events={events} onPlaceEvent={onPlaceEvent} onDropEvent={() => {}} />);
    expect(Array.from(container.querySelectorAll("[data-event]")).map((g) => g.getAttribute("data-event"))).toEqual(["written", "tried"]);
    expect(container.querySelector('[data-hit-curve="true"] title')!.textContent).toContain("A supposition, not a measurement.");
    // What is tried covers its hours at once; what was written down does when it is pointed at.
    expect(Array.from(container.querySelectorAll("[data-covers]")).map((r) => r.getAttribute("data-covers"))).toEqual(["e1"]);
    fireEvent.click(screen.getByRole("button", { name: /^Works, / }));
    expect(container.querySelector("[data-event-line]")!.textContent).toMatch(/^Works · .* · 6 fewer “Places”\. North wing/);
    const block = screen.getByRole("button", { name: /^Wave: 20% more “Patients”, .*A supposition\. Arrow keys move it, Delete takes it out\.$/ });
    fireEvent.keyDown(block, { key: "ArrowRight" });
    expect(onPlaceEvent).toHaveBeenLastCalledWith("e1", { from: now + 6 * HOUR, until: now + 10 * HOUR });
    fireEvent.keyDown(block, { key: "Delete" });
    expect(onPlaceEvent).toHaveBeenLastCalledWith("e1", null);
  });

  it("framed on a moment behind now, draws the plan over what was measured, and says which is which", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    const [start, then, end] = [40, 20, 2].map((h) => new Date(NOW).getTime() - h * HOUR) as [number, number, number];
    const curve = { stepMs: HOUR, points: [{ at: then + HOUR, value: 90 }, { at: then + 2 * HOUR, value: 80 }] };
    const p = plan({ peak: { at: then + 5 * HOUR, stepMs: HOUR }, scenario: "A", curve, others: [{ key: "divert", name: "Divert ambulances", readyAt: then + HOUR, until: then + 6 * HOUR, leadMs: HOUR, decideBy: then }] });
    const { container } = render(<NetworkTimeline alerts={[]} feedEvents={[]} windowHours={72} onWindow={() => {}} open onOpen={() => {}} series={series({ forecast })} investigation={null} plan={p} frame={{ start, at: then, end }} />);
    const svg = container.querySelector('svg[role="img"]')!;
    // Nothing of what is forecast today stands on those hours.
    expect(svg.querySelector('[data-forecast="true"]')).toBeNull();
    expect(svg.querySelector('[data-scenario-curve="true"] title')!.textContent).toBe("Scenario A: what was measured, with the actions of the scenario counted while each is in place. An estimate: it did not happen.");
    // Twenty hours of thirty-eight, on 820 from 70: the moment, then an hour later the block.
    const rect = bars(svg, "scenario")[0]!.querySelector("rect")!;
    expect(Number(rect.getAttribute("x"))).toBeCloseTo(70 + (820 * 21) / 38, 0);
    expect(Number(rect.getAttribute("width"))).toBeCloseTo((820 * 5) / 38, 0);
    expect(bars(svg, "scenario")[0]!.querySelector("text")!.textContent).toBe("Divert ambulances · decided at that moment");
    expect(screen.queryByRole("button", { name: "72 h" })).toBeNull();
    expect(caption(container)).toContain("The scenario is an estimate of what did not happen.");
  });

  it("redraws that line when the scenario changes, and takes it off when there is none, with nothing else read again", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    const held = series({ forecast });
    const at2 = (value: number): TimelinePlan => plan({ scenario: "A", curve: { stepMs: HOUR, points: [{ at: at(1), value }, { at: at(2), value }] } });
    const timeline = (p: TimelinePlan | null) => <NetworkTimeline alerts={[]} feedEvents={[]} windowHours={24} onWindow={() => {}} open onOpen={() => {}} series={held} investigation={null} plan={p} />;
    const { container, rerender } = render(timeline(plan()));
    const line = () => container.querySelector('[data-scenario-curve="true"]')?.getAttribute("points") ?? null;
    expect(line()).toBeNull();
    rerender(timeline(at2(100)));
    const first = line();
    expect(first).not.toBeNull();
    rerender(timeline(at2(80)));
    expect(line()).not.toBeNull();
    expect(line()).not.toBe(first);
    rerender(timeline(plan()));
    expect(line()).toBeNull();
  });

  it("draws a recorded decision to its instant, then its review, and no row of others when there is none", () => {
    const svg = drawn(plan({ decisions: [decision()] }));
    const [decided] = bars(svg, "decided");
    const [review] = bars(svg, "review");
    expect(Number(decided!.querySelector("rect")!.getAttribute("x"))).toBeCloseTo(531.25, 1);
    expect(decided!.querySelector("title")!.textContent).toMatch(/^Open overflow stretchers: decided .+, ready .+, for the forecast .+\.$/);
    // The review holds the step of the instant: an hour, 17.08 on this axis, in the role of the product and not of a model.
    expect(Number(review!.querySelector("rect")!.getAttribute("x"))).toBeCloseTo(582.5, 1);
    expect(Number(review!.querySelector("rect")!.getAttribute("width"))).toBeCloseTo(17.08, 1);
    expect(review!.querySelector("rect")!.getAttribute("class")).toBe("fill-brand");
    expect(review!.querySelector("title")!.textContent).toMatch(/^Review .+: what is measured then is set beside what was expected with Open overflow stretchers\.$/);
    expect(Array.from(svg.querySelectorAll("[data-lanes] > text")).map((t) => t.textContent)).toEqual(["Picked"]);
    expect(svg.getAttribute("viewBox")).toBe("0 0 900 153");
    fireEvent.click(howToRead());
    expect(screen.getByText(/a recorded decision runs from when its action is ready to the instant it was taken for, then its review sets what is measured beside what was expected\./)).toBeTruthy();
  });
});

describe("what a model had forecast, behind the series on the timeline", () => {
  const HOUR = 3_600_000;
  // The server's figures. They are not what the arrays below would add up to, on purpose:
  // a figure counted in the page would show.
  const SUMMARY: PastSummary = { n: 140, inside: 111, above: 20, below: 9, insideShare: 0.7929, meanGap: 16.1, meanMeasured: 124, gapShare: 0.13, bias: -3.2, widest: null };
  // The 24 hours before now, hour by hour. The hours that start 14 and 13 hours ago have no forecast kept.
  const STEPS = Array.from({ length: 24 }, (_, i) => i);
  const kept = (i: number) => i !== 10 && i !== 11;
  const past = (over: Partial<ForecastPast> = {}): ForecastPast => ({
    model: { key: "chronos_2", label: "Chronos-2" },
    metric: "occupancy",
    unit: "percent",
    step: "hour",
    leadSteps: 24,
    everyHours: 6,
    from: hoursAgo(24),
    to: NOW.toISOString(),
    holdHours: 3,
    measured: STEPS.map(() => 130),
    low: STEPS.map((i) => (kept(i) ? 60 + i : null)),
    likely: STEPS.map((i) => (kept(i) ? 120 + i : null)),
    high: STEPS.map((i) => (kept(i) ? 180 + i : null)),
    madeBefore: STEPS.map((i) => (kept(i) ? 24 + (i % 6) : null)),
    gap: STEPS.map(() => null),
    gapShare: STEPS.map(() => null),
    origins: 4,
    summary: SUMMARY,
    ...over,
  });
  const read = (over: Partial<ForecastPast> = {}): LanePast => ({ state: "read", past: past(over) });
  const forecast: LaneForecast = {
    modelLabel: "Chronos-2",
    issuedAt: hoursAgo(5),
    stepMs: HOUR,
    points: Array.from({ length: 24 }, (_, h) => ({ at: NOW.getTime() + h * HOUR, low: 100 + h, likely: 120 + h, high: 140 + h })),
    beyond: 0,
  };
  // Readings from 124% to 141%: well inside the band the model had given, 60% to 203%.
  const measured = history([[20, 141], [6, 124]]);
  const drawn = (s: TimelineSeries, windowHours = 24) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    const { container } = render(<NetworkTimeline alerts={[ALERT]} feedEvents={[]} windowHours={windowHours} onWindow={() => {}} open onOpen={() => {}} series={s} investigation={null} />);
    return { container, svg: container.querySelector('svg[role="img"]')! };
  };
  const coords = (el: Element) => el.getAttribute("points")!.split(" ").map((pt) => pt.split(",").map(Number) as [number, number]);
  const line = (container: Element) => container.querySelector("[data-past-line]");
  const LABEL = "Timeline: alerts, feed events, and Stretcher occupancy at CHUM over the last 24 h";

  it("draws its range and its likely value under the staircase, for the hours behind now only, lighter than the forecast ahead", () => {
    const { svg } = drawn(series({ history: measured, forecast, past: read() }));
    const behind = svg.querySelector('[data-past="true"]')!;
    const ahead = svg.querySelector('[data-forecast="true"]')!;
    const staircase = svg.querySelector("polyline.stroke-ink-body")!;
    // The role of what a model says, never the ink of a measure.
    expect(behind.querySelector("polygon")!.getAttribute("class")).toBe("fill-scenario");
    expect(behind.querySelector("polyline")!.getAttribute("class")).toBe("stroke-scenario");
    // Lighter than what the model says ahead: a fainter band, a thinner and fainter line.
    expect(Number(behind.querySelector("polygon")!.getAttribute("opacity"))).toBeLessThan(Number(ahead.querySelector("polygon")!.getAttribute("opacity")));
    expect(Number(behind.querySelector("polyline")!.getAttribute("stroke-width"))).toBeLessThan(Number(ahead.querySelector("polyline")!.getAttribute("stroke-width")));
    expect(Number(behind.querySelector("polyline")!.getAttribute("opacity"))).toBeLessThan(1);
    // Under the staircase: drawn before it, so that what was measured is on top and whole.
    expect(behind.compareDocumentPosition(staircase) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(staircase.getAttribute("opacity")).toBeNull();
    // As far ahead as behind: now stands at 480. The past stops there, and the forecast starts there, as before.
    const behindXs = Array.from(behind.querySelectorAll("polygon, polyline")).flatMap((el) => coords(el).map(([px]) => px));
    expect([Math.min(...behindXs), Math.max(...behindXs)]).toEqual([70, 480]);
    expect(Math.min(...coords(ahead.querySelector("polygon")!).map(([px]) => px))).toBe(480);
    expect(ahead.querySelector("title")!.textContent).toMatch(/^Forecast of Chronos-2, made .*: its range\. Not a measurement\.$/);
  });

  it("breaks the band where no forecast was kept, and draws nothing across the hole", () => {
    const { svg } = drawn(series({ history: measured, forecast, past: read() }));
    const behind = svg.querySelector('[data-past="true"]')!;
    // Two stretches: the ten hours before the hole, the twelve after it.
    expect(behind.querySelectorAll("polygon")).toHaveLength(2);
    expect(behind.querySelectorAll("polyline")).toHaveLength(2);
    // An hour is 17.08 wide on this axis: the hole runs from 240.8 to 275.
    const xs = Array.from(behind.querySelectorAll("polygon, polyline")).flatMap((el) => coords(el).map(([px]) => px));
    expect(xs.some((px) => px > 241 && px < 274.9)).toBe(false);
    expect(xs).toEqual(expect.arrayContaining([240.8, 275]));
  });

  it("holds the whole band inside the lane, and still reports the lowest and highest reading only", () => {
    const { svg } = drawn(series({ history: measured, forecast, past: read() }));
    const ys = Array.from(svg.querySelectorAll('[data-past="true"] polygon')).flatMap((el) => coords(el).map(([, py]) => py));
    // The lane runs from 54 to 106: the band reaches both edges and passes neither.
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([38, 98]);
    expect(screen.getByText(/Lowest 124%, highest 141% over the last 24 h\./)).toBeTruthy();
    expect(screen.queryByText(/lowest 60%|highest 203%/)).toBeNull();
  });

  it("says whose forecast it is, how far ahead it was made, and that it is not a measurement", () => {
    const { svg } = drawn(series({ history: measured, forecast, past: read() }));
    expect(svg.getAttribute("aria-label")).toBe(`${LABEL}, with what Chronos-2 had forecast 24 h before drawn behind it, then the forecast of Chronos-2 over the next 24 h`);
    const behind = svg.querySelector('[data-past="true"]')!;
    expect(Array.from(behind.querySelectorAll("polygon > title")).map((t) => t.textContent)).toEqual(Array(2).fill("Forecast of Chronos-2, made at least 24 h before each hour: its range. Not a measurement."));
    expect(Array.from(behind.querySelectorAll("polyline > title")).map((t) => t.textContent)).toEqual(Array(2).fill("Forecast of Chronos-2, made at least 24 h before each hour: its likely value. Not a measurement."));
    // The lead is the one the server answered for.
    cleanup();
    const six = drawn(series({ history: measured, past: read({ leadSteps: 6 }) }));
    expect(six.svg.getAttribute("aria-label")).toBe(`${LABEL}, with what Chronos-2 had forecast 6 h before drawn behind it`);
    expect(line(six.container)!.textContent).toMatch(/^Forecast of Chronos-2 made 6 h before · /);
  });

  it("explains the band behind the fold, and keeps its figures in sight", () => {
    const { container } = drawn(series({ history: measured, forecast, past: read() }));
    const HOW = "Behind the series, lighter: what Chronos-2 had forecast at least 24 h before each hour, its likely value inside its range. A forecast, not a measurement.";
    // Closed on arrival: the server's figures are read without a click, the sentence is not on screen.
    expect(howToRead().getAttribute("aria-expanded")).toBe("false");
    expect(line(container)!.textContent).toBe("Forecast of Chronos-2 made 24 h before · 111 of 140 hours inside its range (79%) · mean gap 16.1 points (13%)");
    expect(container.textContent).not.toContain("Behind the series");
    fireEvent.click(howToRead());
    // In the order of the drawing: the measure, what was forecast behind it, what is forecast ahead.
    const said = container.querySelector("[data-how-to-read] p")!.textContent!;
    expect(said).toContain(HOW);
    expect(said.indexOf("Each value holds")).toBeLessThan(said.indexOf("Behind the series"));
    expect(said.indexOf("Behind the series")).toBeLessThan(said.indexOf("After the mark of now"));
    // Opening it moves no figure.
    expect(line(container)!.textContent).toBe("Forecast of Chronos-2 made 24 h before · 111 of 140 hours inside its range (79%) · mean gap 16.1 points (13%)");
    // Nothing is said of a band that is not drawn: while it is read, the fold explains the measure and the forecast ahead only.
    cleanup();
    const reading = drawn(series({ history: measured, forecast, past: { state: "reading" } }));
    fireEvent.click(howToRead());
    expect(reading.container.textContent).not.toContain("Behind the series");
    expect(line(reading.container)!.textContent).toBe("Reading the past forecast…");
  });

  it("writes one line of the server's figures under the lane, and counts none", () => {
    const { container } = drawn(series({ history: measured, forecast, past: read() }));
    // 22 hours are drawn; the line says 140, because the server did.
    expect(line(container)!.textContent).toBe("Forecast of Chronos-2 made 24 h before · 111 of 140 hours inside its range (79%) · mean gap 16.1 points (13%)");
    expect(container.querySelectorAll("[data-past-line]")).toHaveLength(1);
    // The lead takes the colour of the band it names; the figures stay in ink.
    expect(line(container)!.querySelector("span")!.className).toBe("text-scenario");
    expect(line(container)!.querySelectorAll("span")[1]!.className).toContain("text-ink-body");
    // A gap is not an alert: no red, no yellow.
    expect(line(container)!.querySelector('[class*="danger"], [class*="warn"]')).toBeNull();
  });

  it("is drawn without a forecast ahead too: the lane ends at now, and the band with it", () => {
    const { svg } = drawn(series({ history: measured, forecast: null, past: read() }));
    expect(svg.querySelector("[data-forecast]")).toBeNull();
    const xs = Array.from(svg.querySelectorAll('[data-past="true"] polygon')).flatMap((el) => coords(el).map(([px]) => px));
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([70, 890]);
    expect(svg.getAttribute("aria-label")).toBe(`${LABEL}, with what Chronos-2 had forecast 24 h before drawn behind it`);
  });

  it("says briefly that it is reading, or that it could not read, and draws nothing meanwhile", () => {
    const reading = drawn(series({ history: measured, forecast, past: { state: "reading" } }));
    expect(line(reading.container)!.textContent).toBe("Reading the past forecast…");
    expect(reading.svg.querySelector("[data-past]")).toBeNull();
    expect(reading.svg.getAttribute("aria-label")).toBe(`${LABEL}, then the forecast of Chronos-2 over the next 24 h`);
    cleanup();
    const failed = drawn(series({ history: measured, forecast, past: { state: "failed" } }));
    expect(line(failed.container)!.textContent).toBe("The past forecast could not be read.");
    expect(failed.svg.querySelector("[data-past]")).toBeNull();
    // The measure and the forecast ahead are untouched.
    expect(failed.svg.querySelector("polyline.stroke-ink-body")).toBeTruthy();
    expect(failed.svg.querySelector('[data-forecast="true"]')).toBeTruthy();
  });

  it("draws nothing and says nothing when the display rule no longer shows the model, or when nothing was asked", () => {
    for (const none of [null, undefined]) {
      const { container, svg } = drawn(series({ history: measured, forecast, past: none }));
      expect(svg.querySelector("[data-past]")).toBeNull();
      expect(line(container)).toBeNull();
      expect(svg.getAttribute("aria-label")).toBe(`${LABEL}, then the forecast of Chronos-2 over the next 24 h`);
      expect(container.textContent).not.toMatch(/past forecast|Forecast made/);
      cleanup();
    }
  });

  it("says in a few words when there is nothing to compare, and speaks of no band it did not draw", () => {
    const none = STEPS.map(() => null);
    const empty: PastSummary = { n: 0, inside: 0, above: 0, below: 0, insideShare: null, meanGap: null, meanMeasured: null, gapShare: null, bias: null, widest: null };
    const { container, svg } = drawn(series({ history: measured, past: read({ low: none, likely: none, high: none, madeBefore: none, origins: 0, summary: empty }) }));
    expect(line(container)!.textContent).toBe("Forecast of Chronos-2 made 24 h before · nothing to compare yet");
    expect(svg.querySelector("[data-past]")).toBeNull();
    expect(svg.getAttribute("aria-label")).toBe(LABEL);
    // The staircase is drawn as if nothing had been asked.
    expect(svg.querySelectorAll("polyline")).toHaveLength(1);
  });

  it("writes the same line whatever the window: the server compares over the one asked for, whole", () => {
    const month = read({ from: hoursAgo(30 * 24), to: NOW.toISOString() });
    const { container } = drawn(series({ history: measured, past: month }), 720);
    expect(line(container)!.textContent).toBe("Forecast of Chronos-2 made 24 h before · 111 of 140 hours inside its range (79%) · mean gap 16.1 points (13%)");
  });
});

describe("NetworkTimeline when events hit several sites", () => {
  const several = (over = {}) => ({ count: 9, on: true, onShow: vi.fn(), said: "5 of 9 sites become unusual", body: <p>the nine sites</p>, ...over });

  it("draws the sites hit in the place of the one selected, and goes back to it", () => {
    const it = several();
    const { container } = timeline({ series: series(), several: it });
    expect(screen.getByText("the nine sites")).toBeTruthy();
    expect(screen.getByText("5 of 9 sites become unusual")).toBeTruthy();
    expect(container.querySelector('svg[aria-label^="CHUM"]')).toBeNull();
    expect(screen.getByRole("button", { name: "9 sites" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "This site" }));
    expect(it.onShow).toHaveBeenCalledWith(false);
  });

  it("keeps the site selected drawn while the others are only counted", () => {
    timeline({ series: series(), several: several({ on: false }) });
    expect(screen.queryByText("the nine sites")).toBeNull();
    expect(screen.getByRole("button", { name: "This site" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("offers no choice when one site is hit", () => {
    timeline({ series: series() });
    expect(screen.queryByRole("button", { name: "This site" })).toBeNull();
  });
});
