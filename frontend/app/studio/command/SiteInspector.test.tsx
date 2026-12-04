// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { AnchorHTMLAttributes } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import type { TwinMetric, TwinNetworkSite, TwinUnitDetail } from "@/lib/platform-api";

import type { ActionType } from "../analyst-api";
import type { ShownForecast } from "../forecast-models-api";
import SiteInspector, { type UnitReading } from "./SiteInspector";
import { whenText } from "./site-forecast";
import { clockText, type SiteLevers } from "./site-levers";

afterEach(cleanup);

// 18:00 in Montréal on 22 November; the census of 17:45 is fifteen minutes old.
const AT = "2026-11-22T23:00:00.000Z";
const MTL = "America/Toronto";
const census = (key: string, label: string, unit: TwinMetric["unit"], agg: TwinMetric["numerator"]["agg"] = "sum"): TwinMetric => ({
  id: key,
  organizationId: "org",
  key,
  label,
  objectType: "OrgUnit",
  unit,
  numerator: { ofType: "ReleveUrgence", agg, property: key },
  active: true,
});
const OCCUPANCY: TwinMetric = { ...census("occupancy", "Occupation des civières", "percent"), denominator: { ofType: "ReleveUrgence", agg: "sum", property: "f" } };
const DEFS: TwinMetric[] = [
  OCCUPANCY,
  census("present", "People in the emergency room", "count"),
  census("waiting", "Waiting to see a doctor", "count"),
  census("stay", "Average stay, walk-in patients", "hours", "only"),
];

function site(over: Partial<TwinNetworkSite["metrics"]> = {}, units = 1): TwinNetworkSite {
  return {
    id: "site-1",
    name: "HÔPITAL GÉNÉRAL JUIF",
    kind: "Installation",
    code: "51248250",
    parentId: null,
    objectType: "OrgUnit",
    latitude: 45.49,
    longitude: -73.63,
    worstAlertSeverity: "critical",
    openAlertCount: 1,
    contributingUnits: Array.from({ length: units }, (_, i) => ({ id: `u${i + 1}`, name: i === 0 ? "HÔPITAL GÉNÉRAL JUIF" : `Unit ${i + 1}` })),
    metrics: {
      unitId: "site-1",
      instanceCountByType: { ReleveUrgence: 1 },
      values: { occupancy: 209.43, present: 136, waiting: 35, stay: 5.99 },
      occupancyPct: 209.43,
      numericMeans: {},
      freshnessSeconds: 900,
      freshnessBasis: "observed",
      valueAges: {
        occupancy: { seconds: 900, basis: "observed" },
        present: { seconds: 900, basis: "observed" },
        waiting: { seconds: 900, basis: "observed" },
        stay: { seconds: 900, basis: "observed", period: "previous_day", zone: MTL },
      },
      fetchedAgeSeconds: 2,
      linkedInstanceCount: 572,
      ...over,
    },
  } as TwinNetworkSite;
}

const detail = (): TwinUnitDetail => ({
  at: AT,
  metrics: site().metrics,
  trends: {
    at: AT,
    changes: {
      occupancy: { previous: { value: 203.8, at: "2026-11-22T21:45:00.000Z", atIs: "observed" }, delta: 5.63 },
      present: { previous: { value: 130, at: "2026-11-22T21:45:00.000Z", atIs: "observed" }, delta: 6 },
      waiting: { previous: { value: 35, at: "2026-11-22T21:45:00.000Z", atIs: "observed" }, delta: 0 },
      stay: { previous: { value: 6.4, at: "2026-11-22T04:45:00.000Z", atIs: "observed" }, delta: -0.41 },
    },
    means: { stay: { mean: 6.2, days: 12, from: "2026-11-11", to: "2026-11-22", window: 30 } },
  },
  typeNotes: { ReleveUrgence: "Source : MSSS, Console provinciale des urgences, CC-BY 4.0. Diffusé 45 minutes après l'heure du relevé." },
  alerts: [],
  exchanges: [],
  recommendations: [],
});

const READ: UnitReading = { state: "read", detail: detail(), history: { state: "reading" } };

function inspector(props: Partial<Parameters<typeof SiteInspector>[0]> = {}) {
  const all = {
    site: site(),
    metricDefs: DEFS,
    badgeMetric: "occupancy",
    rules: [{ metric: "occupancy", op: ">" as const, threshold: 100 }],
    alerts: [
      { id: "a1", unitInstanceId: "u1", ruleId: "r1", severity: "critical" as const, metric: "occupancy", value: 209.43, message: "HÔPITAL GÉNÉRAL JUIF — civières occupées à 209.43 % de la capacité", recommendation: "", status: "open" as const },
    ],
    flows: [],
    area: null,
    reading: READ,
    onClose: vi.fn(),
    onEditLocation: vi.fn(),
    onDrillIn: vi.fn(),
    ...props,
  };
  return { props: all, ...render(<SiteInspector {...all} />) };
}

describe("the inspector of a site on the network map", () => {
  it("leads with the open alert, then the measure the map paints", () => {
    inspector();
    const text = document.body.textContent ?? "";
    // The panel grew: the alert must not end up under everything else.
    expect(text.indexOf("civières occupées à 209.43 %")).toBeLessThan(text.indexOf("alert when over 100%"));
    expect(screen.getByText("209%")).toBeTruthy();
    expect(screen.getByText("This value was read 15m ago")).toBeTruthy();
    expect(screen.getByText(/^Up 6 pts since the reading of \d{2}:45\.$/)).toBeTruthy();
  });

  it("lists what the site reports with each change, and says the hour once", () => {
    inspector();
    const block = screen.getByRole("button", { name: /Also reports/ }).parentElement!;
    expect(within(block).getByText("136")).toBeTruthy();
    expect(within(block).getByText("▲ 6")).toBeTruthy();
    expect(within(block).getByText("no change")).toBeTruthy();
    expect(within(block).getByText(/^Change since the reading of \d{2}:45\.$/)).toBeTruthy();
    // A figure of the day before is not in the list of the hour.
    expect(within(block).queryByText("5 h 59")).toBeNull();
  });

  it("keeps yesterday's figures apart, with the mean and the days it rests on", () => {
    inspector();
    const block = screen.getByRole("button", { name: /Yesterday/ }).parentElement!;
    expect(within(block).getByText("5 h 59")).toBeTruthy();
    expect(within(block).getByText("average over 12 days kept")).toBeTruthy();
    expect(within(block).getByText("6 h 12")).toBeTruthy();
    expect(within(block).getByText(/not of the last hour/)).toBeTruthy();
  });

  it("prints where the figures come from, in the organisation's words", () => {
    inspector();
    expect(screen.getByText(/CC-BY 4\.0/)).toBeTruthy();
  });

  it("shows the values and no change while the unit's history is being read, or cannot be", () => {
    inspector({ reading: { state: "reading", detail: null, history: { state: "reading" } } });
    expect(screen.getByText("136")).toBeTruthy();
    expect(screen.queryByText(/since the reading/)).toBeNull();
    cleanup();
    inspector({ reading: { state: "failed", detail: null, history: { state: "failed" } } });
    expect(screen.getByText(/could not be read\. The values above are the reading now/)).toBeTruthy();
  });

  it("says that a site counting several units has no single history to read", () => {
    inspector({ site: site({}, 3), reading: { state: "several", detail: null, history: null } });
    expect(screen.getByText(/kept unit by unit, and this site counts 3/)).toBeTruthy();
    expect(screen.queryByText(/since the reading/)).toBeNull();
  });

  it("says why a figure is withheld instead of showing a dash", () => {
    inspector({
      site: site({ values: { occupancy: 150, present: 226, waiting: 60, stay: null }, withheld: { stay: { reason: "several", count: 2 } } }),
      reading: { state: "several", detail: null, history: null },
    });
    expect(screen.getByText(/2 units under this one each publish their own average/)).toBeTruthy();
  });

  it("folds to its title, and closes", () => {
    const { props } = inspector();
    fireEvent.click(screen.getByRole("button", { name: "Fold the inspector" }));
    expect(screen.queryByText("Open unit canvas")).toBeNull();
    expect(screen.getByText("HÔPITAL GÉNÉRAL JUIF")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Unfold the inspector" }));
    expect(screen.getByText("Open unit canvas")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close inspector" }));
    expect(props.onClose).toHaveBeenCalled();
  });

  it("is folded by the page when the page says so, and tells it when the person unfolds it", () => {
    const onFolded = vi.fn();
    inspector({ folded: true, onFolded });
    // Folded from outside: the title stays, the body is gone.
    expect(screen.getByText("HÔPITAL GÉNÉRAL JUIF")).toBeTruthy();
    expect(screen.queryByText("Open unit canvas")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Unfold the inspector" }));
    expect(onFolded).toHaveBeenCalledWith(false);
  });

  it("keeps the other readings folded until asked", () => {
    inspector();
    expect(screen.queryByText("Linked instances")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Other readings/ }));
    expect(screen.getByText("572")).toBeTruthy();
  });
});

describe("the age of each figure in the inspector", () => {
  it("is said once for the figures of the hour, and under each figure of the day before", () => {
    inspector();
    const hourly = screen.getByRole("button", { name: /Also reports/ }).parentElement!;
    expect(within(hourly).getByText("Values read 15m ago.")).toBeTruthy();
    const daily = screen.getByRole("button", { name: /Yesterday/ }).parentElement!;
    expect(within(daily).getByText("published 15m ago")).toBeTruthy();
  });
});

describe("the forecast of a model, in the inspector", () => {
  const HOUR = 3_600_000;
  // Made five hours before the reading, for the 72 hours after 18:00 UTC: 80 at the first hour, one more each hour.
  const ORIGIN = Date.parse(AT) - 5 * HOUR;
  const forecast = (over: Partial<ShownForecast> = {}): ShownForecast => ({
    model: { key: "chronos_2", label: "Chronos-2", source: "service", said: { name: "chronos-2", version: "chronos-forecasting 2.3.2, amazon/chronos-2@29ec3766" } },
    metric: "occupancy",
    unit: "percent",
    step: "hour",
    origin: new Date(ORIGIN).toISOString(),
    issuedAt: new Date(ORIGIN + 26 * 60_000).toISOString(),
    low: Array.from({ length: 72 }, (_, h) => 60 + h),
    likely: Array.from({ length: 72 }, (_, h) => 80 + h),
    high: Array.from({ length: 72 }, (_, h) => 100 + h),
    record: { overall: { n: 1284, model: 6.2, reference: 29.4, held: 8.3, inside: 0.8 }, why: "Its error is 6.2, under both rules.", windowDays: 14 },
    shown: { historySteps: 336, companions: [] },
    ...over,
  });
  const block = (name = "Forecast of Occupation des civières") => screen.getByRole("region", { name });

  it("comes after the measure, says it is not one, and never borrows its colours", () => {
    inspector({ forecasts: [forecast()] });
    const text = document.body.textContent ?? "";
    // What was measured first, then what a model says, then the rest of what the site reports.
    expect(text.indexOf("209%")).toBeLessThan(text.indexOf("Forecast · not a measurement"));
    expect(text.indexOf("Forecast · not a measurement")).toBeLessThan(text.indexOf("Also reports"));
    const b = block();
    expect(within(b).getByText("Forecast · not a measurement")).toBeTruthy();
    // In 24 hours: the step that starts 29 hours after the origin.
    const value = within(b).getByText("109%");
    expect(value.className).toContain("text-scenario");
    expect(within(b).getByText("Likely value in 24 h. Range: 89% to 129%.")).toBeTruthy();
    expect(within(b).getByText(whenText(ORIGIN + 29 * HOUR))).toBeTruthy();
    // Red and yellow mean a measure crossed something: a forecast has crossed nothing, and says so in a sentence.
    expect(b.querySelector('[class*="danger"], [class*="warn"]')).toBeNull();
    expect(within(b).getByText("The likely value is past the alert threshold (alert when over 100%).")).toBeTruthy();
  });

  it("draws the forecast after the readings kept of the same measure, with the threshold and the highest step", () => {
    const kept = (hoursAgo: number, value: number) => {
      const at = new Date(Date.parse(AT) - hoursAgo * HOUR).toISOString();
      return { observedAt: at, recordedAt: at, value };
    };
    const history = { at: AT, unitId: "u1", metric: "occupancy", hours: 24, since: AT, readings: [kept(20, 150), kept(2, 209)], cut: false, everySeconds: 300 };
    inspector({ forecasts: [forecast()], reading: { ...READ, history: { state: "read", history: history as never } } });
    const b = block();
    // 24 hours of readings, then the 67 hours the forecast still covers. The highest value drawn is a reading; the threshold is on the drawing.
    const drawing = within(b).getByRole("img", { name: /^Occupation des civières\. Measured over the last 24 h, then forecast for the next 67 h, between 65% and 209% on this drawing\. The dashed line is the alert threshold, 100%\.$/ });
    expect(drawing.querySelectorAll("g.text-ink-body polyline")).toHaveLength(1);
    expect(drawing.querySelectorAll("g.text-scenario polyline, g.text-scenario polygon")).toHaveLength(2);
    expect(within(b).getByText("threshold, 100%")).toBeTruthy();
    // The forecast only rises: its highest step is its last, and the block says that rather than "peak".
    expect(drawing.querySelector("g.text-scenario circle")).toBeTruthy();
    expect(within(b).getByText(/^Likely at its last step, /)).toBeTruthy();
    expect(within(b).getByText("151% · 131% to 171%")).toBeTruthy();
    // The threshold is a neutral line: red and yellow stay what a measure crossed.
    expect(b.querySelector('[class*="danger"], [class*="warn"]')).toBeNull();
  });

  it("draws the forecast alone when no reading of the measure was kept, and no highest step without a threshold", () => {
    inspector({ forecasts: [forecast()], rules: [] });
    const b = block();
    const drawing = within(b).getByRole("img", { name: /^Occupation des civières\. Forecast for the next 67 h, between 65% and 171% on this drawing\.$/ });
    expect(drawing.querySelectorAll("g.text-ink-body polyline")).toHaveLength(0);
    expect(within(b).queryByText(/^threshold,/)).toBeNull();
    expect(within(b).queryByText(/^Likely at its/)).toBeNull();
  });

  it("opens on the hour the map is painted at, and still lets a person aim elsewhere", () => {
    const { rerender, props } = inspector({ forecasts: [forecast()], moment: 6 });
    // Six hours ahead: the step that starts 11 hours after the origin.
    expect(within(block()).getByText("Likely value in 6 h. Range: 71% to 111%.")).toBeTruthy();
    fireEvent.click(within(block()).getByRole("button", { name: "in 48 h" }));
    expect(within(block()).getByText("Likely value in 48 h. Range: 113% to 153%.")).toBeTruthy();
    // A new moment on the map is a new question: the block follows it again.
    rerender(<SiteInspector {...props} moment={24} />);
    expect(within(block()).getByText("Likely value in 24 h. Range: 89% to 129%.")).toBeTruthy();
  });

  it("says which model made it and when, how it has done against the two rules, and what it does not see", () => {
    inspector({ forecasts: [forecast()] });
    const b = within(block());
    expect(b.getByText(`Made ${whenText(ORIGIN + 26 * 60_000)} by Chronos-2, from what was known at ${whenText(ORIGIN)}.`)).toBeTruthy();
    expect(b.getByText("chronos-2 · chronos-forecasting 2.3.2, amazon/chronos-2@29ec3766")).toBeTruthy();
    // Its record: the three errors side by side, the lowest marked.
    expect(b.getByText("6.2 points · lowest")).toBeTruthy();
    expect(b.getByText("“the last value holds”").nextElementSibling!.textContent).toBe("8.3 points");
    expect(b.getByText("“the same hour a week before”").nextElementSibling!.textContent).toBe("29.4 points");
    expect(b.getByText("Mean error over the 1,284 steps of its frozen forecasts measured in the last 14 days. 80% of them fell inside its range.")).toBeTruthy();
    expect(b.getByText(/^The model was shown 14 days of Occupation des civières and nothing else\. Nothing that happened after it was made is in it\. Ward beds, staff and calls to 811 are not in the twin\./)).toBeTruthy();
  });

  it("aims at another instant when asked", () => {
    inspector({ forecasts: [forecast()] });
    const b = within(block());
    const aims = within(b.getByRole("group", { name: "Instant aimed at" })).getAllByRole("button");
    expect(aims.map((a) => [a.textContent, a.getAttribute("aria-pressed")])).toEqual([["in 6 h", "false"], ["in 24 h", "true"], ["in 48 h", "false"], ["in 66 h", "false"]]);
    fireEvent.click(b.getByRole("button", { name: "in 6 h" }));
    expect(b.getByText("91%")).toBeTruthy();
    expect(b.getByText("Likely value in 6 h. Range: 71% to 111%.")).toBeTruthy();
    expect(b.getByText("The range reaches the alert threshold (alert when over 100%); the likely value does not.")).toBeTruthy();
    expect(b.getByRole("button", { name: "in 6 h" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("draws nothing when no model has earned its place", () => {
    // The server only hands over a model the display rule lets through: an empty list is all a removed model leaves.
    inspector({ forecasts: [] });
    expect(screen.queryByText(/Forecast · not a measurement/)).toBeNull();
    expect(screen.queryByRole("region", { name: /Forecast of/ })).toBeNull();
    cleanup();
    inspector();
    expect(screen.queryByText(/Forecast · not a measurement/)).toBeNull();
  });

  it("says that a forecast is over, instead of showing it as if it still looked ahead", () => {
    const old = forecast({ origin: new Date(ORIGIN - 96 * HOUR).toISOString(), issuedAt: new Date(ORIGIN - 96 * HOUR + 26 * 60_000).toISOString() });
    inspector({ forecasts: [old] });
    const b = within(block());
    expect(b.getByText(/^The last forecast of Chronos-2 was made .* and stopped at .*\. Nothing ahead of now is forecast\.$/)).toBeTruthy();
    expect(b.queryByRole("group", { name: "Instant aimed at" })).toBeNull();
    expect(b.queryByText(/Likely value in/)).toBeNull();
  });

  it("puts the forecast of the painted measure first, and names the measure of any other", () => {
    const present = forecast({ metric: "present", unit: "count", model: { key: "other", label: "Another model", source: "endpoint", said: null }, low: [100, 110], likely: [120, 130], high: [140, 150], origin: AT });
    inspector({ forecasts: [present, forecast()] });
    const regions = screen.getAllByRole("region", { name: /Forecast of/ }).map((r) => r.getAttribute("aria-label"));
    expect(regions).toEqual(["Forecast of Occupation des civières", "Forecast of People in the emergency room"]);
    const other = within(block("Forecast of People in the emergency room"));
    // A count, in the unit of its own measure, with no threshold to hold it against.
    expect(other.getByText("130")).toBeTruthy();
    expect(other.getByText("Likely value in 1 h. Range: 110 to 150.")).toBeTruthy();
    expect(other.queryByText(/alert threshold/)).toBeNull();
  });
});

describe("what may be done before the peak, in the forecast block", () => {
  const HOUR = 3_600_000;
  const NOW = Date.parse(AT);
  // Made five hours before the reading. It climbs to 260% six hours from now, then comes back down.
  const ORIGIN = NOW - 5 * HOUR;
  const LIKELY = Array.from({ length: 72 }, (_, h) => (h <= 11 ? 150 + 10 * h : Math.max(60, 260 - 5 * (h - 11))));
  const forecast = (likely: number[] = LIKELY): ShownForecast => ({
    model: { key: "chronos_2", label: "Chronos-2", source: "service", said: null },
    metric: "occupancy",
    unit: "percent",
    step: "hour",
    origin: new Date(ORIGIN).toISOString(),
    issuedAt: new Date(ORIGIN + 26 * 60_000).toISOString(),
    low: likely.map((v) => v - 20),
    likely,
    high: likely.map((v) => v + 20),
    record: { overall: { n: 1284, model: 6.2, reference: 29.4, held: 8.3, inside: 0.8 }, why: "Its error is 6.2, under both rules.", windowDays: 14 },
    shown: { historySteps: 336, companions: [] },
  });
  const type = (over: Partial<ActionType> & Pick<ActionType, "key" | "name">): ActionType =>
    ({
      description: "",
      effect: "capacity",
      bounds: { activity: null, minUnits: null, maxUnits: null, sites: null, mode: null },
      leadHours: null,
      firstRunDay: null,
      sizedBy: null,
      runs: true,
      approver: "",
      active: true,
      builtIn: false,
      declared: true,
      missing: null,
      ...over,
    }) as ActionType;
  const TYPES = [
    type({ key: "staff", name: "Call in staff, next shift", effect: "unmodelled", bounds: { lacks: "It holds no roster by shift." }, leadHours: 12, runs: false }),
    type({ key: "overflow", name: "Open overflow stretchers", leadHours: 3, approver: "Director of nursing" }),
    type({ key: "divert", name: "Divert ambulances", effect: "transfer", bounds: { maxPerDay: null, from: null, to: null }, leadHours: 0 }),
    type({ key: "move-up", name: "Move patients up to a ward", effect: "release", bounds: { activity: null, maxPatients: 20, sites: null }, leadHours: 2, runs: false }),
  ];
  const read = (types: ActionType[] = TYPES): SiteLevers => ({ state: "read", types });
  const box = () => screen.getByRole("group", { name: "What may be done before the peak" });
  const noBox = () => screen.queryByRole("group", { name: "What may be done before the peak" });

  it("lists the action types by delay, each with when it would be ready and whether that is before the peak", () => {
    inspector({ forecasts: [forecast()], levers: read() });
    const b = within(box());
    expect(b.getByText(`The forecast peaks at 260%, ${clockText(NOW + 6 * HOUR, NOW)}, in 6 h.`)).toBeTruthy();
    expect(b.getByText("3 of 4 can be ready before the peak, if decided now.")).toBeTruthy();
    const rows = b.getAllByRole("listitem").map((li) => li.textContent);
    expect(rows).toEqual([
      "Divert ambulancesReady at onceReady now · 6 h before the peak",
      `Move patients up to a wardTakes 2 hoursReady ${clockText(NOW + 2 * HOUR, NOW)} · 4 h before the peak`,
      `Open overflow stretchersTakes 3 hoursReady ${clockText(NOW + 3 * HOUR, NOW)} · 3 h before the peakCan be approved by Director of nursing.`,
      `Call in staff, next shiftTakes 12 hoursReady ${clockText(NOW + 12 * HOUR, NOW)} · too late for this peak`,
    ]);
    // It sends to where the list is set, and says it gives no figure of an effect.
    expect(b.getAllByRole("link", { name: "Ontology, Action types" })[0]!.getAttribute("href")).toBe("/studio/manager?view=actionTypes");
    expect(b.getByText(/Nothing here says what an action would change: no run was made\./)).toBeTruthy();
  });

  it("is inside the forecast block, after the threshold sentence, and borrows no colour of a measure", () => {
    inspector({ forecasts: [forecast()], levers: read() });
    const block = screen.getByRole("region", { name: "Forecast of Occupation des civières" });
    expect(block.contains(box())).toBe(true);
    const text = block.textContent ?? "";
    expect(text.indexOf("alert threshold")).toBeLessThan(text.indexOf("What may be done before the peak"));
    expect(text.indexOf("What may be done before the peak")).toBeLessThan(text.indexOf("Its record"));
    // Too late is said in words and in a fainter ink: red and yellow stay what a measure crossed.
    expect(block.querySelector('[class*="danger"], [class*="warn"], [class*="-ok"]')).toBeNull();
    const late = within(box()).getByText("Call in staff, next shift");
    expect(late.className).toContain("text-ink-faint");
    expect(within(box()).getByText("Divert ambulances").className).not.toContain("text-ink-faint");
  });

  it("lists nothing when no shortage is forecast, when no threshold is set, or when the page gave no list", () => {
    // The likely value never passes 100%: there is no peak to be ready for.
    inspector({ forecasts: [forecast(LIKELY.map(() => 90))], levers: read() });
    expect(noBox()).toBeNull();
    cleanup();
    inspector({ forecasts: [forecast()], levers: read(), rules: [] });
    expect(noBox()).toBeNull();
    cleanup();
    inspector({ forecasts: [forecast()] });
    expect(noBox()).toBeNull();
    cleanup();
    inspector({ forecasts: [], levers: read() });
    expect(noBox()).toBeNull();
  });

  it("says that no type declares a delay, instead of listing types it cannot set against the peak", () => {
    const builtIn = [type({ key: "capacity", name: "Add or close capacity", builtIn: true, declared: false }), type({ key: "measure", name: "Apply a measure", effect: "measure", bounds: { layers: null, maxDays: null, catchments: null }, builtIn: true, declared: false })];
    inspector({ forecasts: [forecast()], levers: read(builtIn) });
    const b = within(box());
    expect(box().textContent).toContain("No action type of this project declares a delay, so none can be set against the peak. Delays are set under Ontology, Action types.");
    expect(b.queryByRole("list")).toBeNull();
    expect(b.queryByText(/can be ready before the peak/)).toBeNull();
    cleanup();
    // Some declare one: they are listed, and the others are named apart.
    inspector({ forecasts: [forecast()], levers: read([...builtIn, TYPES[1]!]) });
    expect(within(box()).getAllByRole("listitem").length).toBe(1);
    expect(within(box()).getByText("No delay declared: Add or close capacity, Apply a measure.")).toBeTruthy();
  });

  it("says when no type applies here, when the list is being read, and when it could not be", () => {
    inspector({ forecasts: [forecast()], levers: read([]) });
    expect(box().textContent).toContain("No action type of this project applies at this site. They are set under Ontology, Action types.");
    cleanup();
    inspector({ forecasts: [forecast()], levers: { state: "reading", types: [] } });
    expect(within(box()).getByText("Reading what may be done…")).toBeTruthy();
    // The peak is said even while the list is on its way.
    expect(within(box()).getByText(/^The forecast peaks at 260%/)).toBeTruthy();
    cleanup();
    inspector({ forecasts: [forecast()], levers: { state: "failed", types: [] } });
    expect(box().textContent).toContain("What may be done could not be read. It is listed under Ontology, Action types.");
    expect(within(box()).queryByRole("list")).toBeNull();
  });

  it("says that the forecast is still rising when its highest value is its last step", () => {
    // One more point each hour until the end: the forecast does not see past 66 hours from now.
    inspector({ forecasts: [forecast(Array.from({ length: 72 }, (_, h) => 80 + h))], levers: read() });
    expect(within(box()).getByText(`The forecast is still rising at its last step: 151%, ${clockText(NOW + 66 * HOUR, NOW)}, in 2 d 18 h. What follows is not forecast.`)).toBeTruthy();
    expect(within(box()).getByText("All 4 can be ready before the peak, if decided now.")).toBeTruthy();
  });
});
