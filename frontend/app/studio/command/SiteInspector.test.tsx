// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
import type { ForecastDecision, ForecastFollow, ForecastOptions, ForecastPast, PastSummary, ShownForecast } from "../forecast-models-api";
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
    unitHref: "/studio/live?unit=u1",
    ...props,
  };
  return { props: all, ...render(<SiteInspector {...all} />) };
}

/**
 * The fold of one box of the forecast block. The sentences that explain a box
 * are behind "How to read", closed on arrival; what it is about tells the
 * folds of a block apart.
 */
type Fold = "the forecast" | "the comparison with what was measured" | "what follows" | "what may be done" | "the decisions recorded";
const howToRead = (scope: HTMLElement, about: Fold) => within(scope).getByRole("button", { name: `How to read: ${about}` });
const openHow = (scope: HTMLElement, about: Fold) => fireEvent.click(howToRead(scope, about));
/** The folds inside a scope, by what each is about and whether it is open. */
const folds = (scope: HTMLElement) => within(scope).queryAllByRole("button", { name: /^How to read: / }).map((b) => [b.textContent, b.getAttribute("aria-expanded")]);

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
    expect(screen.queryByText("Open in Units")).toBeNull();
    expect(screen.getByText("Hôpital Général Juif")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Unfold the inspector" }));
    expect(screen.getByText("Open in Units")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close inspector" }));
    expect(props.onClose).toHaveBeenCalled();
  });

  it("is folded by the page when the page says so, and tells it when the person unfolds it", () => {
    const onFolded = vi.fn();
    inspector({ folded: true, onFolded });
    // Folded from outside: the title stays, the body is gone.
    expect(screen.getByText("Hôpital Général Juif")).toBeTruthy();
    expect(screen.queryByText("Open in Units")).toBeNull();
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
    // Under the drawing, its span and its scale as labels: it has no axis of its own. The sentence is behind the fold.
    expect(within(b).getByText("Last 24 h · next 67 h · 65% to 209%")).toBeTruthy();
    expect(within(b).queryByText(/on this drawing/)).toBeNull();
    openHow(b, "the forecast");
    expect(within(b).getByText("Measured over the last 24 h, then forecast for the next 67 h, between 65% and 209% on this drawing. The dashed line is the alert threshold, 100%.")).toBeTruthy();
  });

  it("draws the forecast alone when no reading of the measure was kept, and no highest step without a threshold", () => {
    inspector({ forecasts: [forecast()], rules: [] });
    const b = block();
    const drawing = within(b).getByRole("img", { name: /^Occupation des civières\. Forecast for the next 67 h, between 65% and 171% on this drawing\.$/ });
    expect(drawing.querySelectorAll("g.text-ink-body polyline")).toHaveLength(0);
    expect(within(b).queryByText(/^threshold,/)).toBeNull();
    expect(within(b).queryByText(/^Likely at its/)).toBeNull();
    // No reading drawn: the label under the drawing speaks of the hours ahead only.
    expect(within(b).getByText("Next 67 h · 65% to 171%")).toBeTruthy();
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

  it("says which model made it and when, how it has done against the two rules, and what it does not see, in figures and short lines", () => {
    inspector({ forecasts: [forecast()] });
    const b = within(block());
    // Who made it and when. What it was made from and the version that answered are behind the fold.
    expect(b.getByText(`Made ${whenText(ORIGIN + 26 * 60_000)} by Chronos-2.`)).toBeTruthy();
    // Its record: what the three figures are and over what, then the three errors side by side, the lowest marked.
    expect(b.getByText("Mean error · 1,284 steps, last 14 days")).toBeTruthy();
    expect(b.getByText("6.2 points · lowest")).toBeTruthy();
    expect(b.getByText("“the last value holds”").nextElementSibling!.textContent).toBe("8.3 points");
    expect(b.getByText("“the same hour a week before”").nextElementSibling!.textContent).toBe("29.4 points");
    expect(b.getByText("Steps inside its range").nextElementSibling!.textContent).toBe("80%");
    // A limit is said without a click: what the model was shown, and what the twin does not hold.
    const text = block().textContent ?? "";
    expect(text.indexOf("What it does not see")).toBeLessThan(text.indexOf("Shown 14 days of Occupation des civières, nothing else."));
    expect(b.getByText("Shown 14 days of Occupation des civières, nothing else.")).toBeTruthy();
    expect(b.getByText("Ward beds, staff and calls to 811 are not in the twin.")).toBeTruthy();
    // A share the server did not give is not written.
    cleanup();
    inspector({ forecasts: [forecast({ record: { ...forecast().record, overall: { ...forecast().record.overall, inside: null } } })] });
    expect(within(block()).queryByText("Steps inside its range")).toBeNull();
  });

  it("keeps the sentences that explain the forecast behind one fold, closed on arrival", () => {
    inspector({ forecasts: [forecast()] });
    const b = within(block());
    const made = `Made ${whenText(ORIGIN + 26 * 60_000)} by Chronos-2, from what was known at ${whenText(ORIGIN)}.`;
    const drawn = "Forecast for the next 67 h, between 65% and 171% on this drawing. The dashed line is the alert threshold, 100%.";
    // One fold for the block, and nothing of its sentences on screen.
    expect(folds(block())).toEqual([["How to read: the forecast", "false"]]);
    expect(b.queryByText(made)).toBeNull();
    expect(b.queryByText(/chronos-forecasting/)).toBeNull();
    expect(b.queryByText(/^Mean error over the/)).toBeNull();
    expect(b.queryByText(/^The model was shown/)).toBeNull();
    expect(b.queryByText(drawn)).toBeNull();
    // The drawing keeps its sentence for a screen reader, fold closed.
    expect(b.getByRole("img", { name: `Occupation des civières. ${drawn}` })).toBeTruthy();

    openHow(block(), "the forecast");
    expect(folds(block())).toEqual([["How to read: the forecast", "true"]]);
    // The sentences, word for word: what the drawing shows, where the forecast comes from, how its record was counted, what it does not see.
    expect(b.getByText(drawn)).toBeTruthy();
    expect(b.getByText(made)).toBeTruthy();
    expect(b.getByText("chronos-2 · chronos-forecasting 2.3.2, amazon/chronos-2@29ec3766")).toBeTruthy();
    expect(b.getByText("Mean error over the 1,284 steps of its frozen forecasts measured in the last 14 days. 80% of them fell inside its range.")).toBeTruthy();
    expect(b.getByText(/^The model was shown 14 days of Occupation des civières and nothing else\. Nothing that happened after it was made is in it\. Ward beds, staff and calls to 811 are not in the twin\./)).toBeTruthy();
    // Opening it moves no figure, and it folds again.
    expect(b.getByText("109%")).toBeTruthy();
    expect(b.getByText("6.2 points · lowest")).toBeTruthy();
    openHow(block(), "the forecast");
    expect(b.queryByText(made)).toBeNull();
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
      bounds: { activity: null, minUnits: null, maxUnits: null, sites: null, mode: null, measure: null },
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
    type({ key: "divert", name: "Divert ambulances", effect: "transfer", bounds: { maxPerDay: null, from: null, to: null, measure: null }, leadHours: 0 }),
    type({ key: "move-up", name: "Move patients up to a ward", effect: "release", bounds: { activity: null, maxPatients: 20, sites: null, measure: null }, leadHours: 2, runs: false }),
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
    // It says without a click that it gives no figure of an effect: a limit, in one line.
    expect(b.getByText("What an action would change is not counted here.")).toBeTruthy();
    // How the bars are read and where the list is set are behind the one fold of the box, closed on arrival.
    expect(folds(box())).toEqual([["How to read: what may be done", "false"]]);
    expect(b.queryByText(/^Each bar runs from now/)).toBeNull();
    expect(b.queryByRole("link", { name: "Ontology, Action types" })).toBeNull();
    openHow(box(), "what may be done");
    expect(b.getByText(/^Each bar runs from now to when the action would be ready; the mark is the peak\. The list is set under/)).toBeTruthy();
    expect(b.getByRole("link", { name: "Ontology, Action types" }).getAttribute("href")).toBe("/studio/manager?view=actionTypes");
    // The sentence left on screen is not said a second time.
    expect(b.getAllByText(/What an action would change is not counted here/)).toHaveLength(1);
    // Opening it moves nothing of the list.
    expect(b.getAllByRole("listitem").map((li) => li.textContent)).toEqual(rows);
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
    // A limit a person can lift: said without a click, in one line, with where a delay is declared.
    expect(box().textContent).toContain("No action type of this project declares a delay. Delays are set under Ontology, Action types.");
    expect(b.getByRole("link", { name: "Ontology, Action types" }).getAttribute("href")).toBe("/studio/manager?view=actionTypes");
    expect(b.queryByRole("list")).toBeNull();
    expect(b.queryByText(/can be ready before the peak/)).toBeNull();
    // What follows from it is behind the fold.
    expect(box().textContent).not.toContain("so none can be set against the peak");
    openHow(box(), "what may be done");
    expect(box().textContent).toContain("No action type of this project declares a delay, so none can be set against the peak. Delays are set under Ontology, Action types.");
    cleanup();
    // Some declare one: they are listed, and the others are named apart, with where a delay is declared.
    inspector({ forecasts: [forecast()], levers: read([...builtIn, TYPES[1]!]) });
    expect(within(box()).getAllByRole("listitem").length).toBe(1);
    expect(box().textContent).toContain("No delay declared: Add or close capacity, Apply a measure. Delays are set under Ontology, Action types.");
    expect(within(box()).getByRole("link", { name: "Ontology, Action types" }).getAttribute("href")).toBe("/studio/manager?view=actionTypes");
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

describe("what an action would change, counted on the forecast at its peak", () => {
  const HOUR = 3_600_000;
  const NOW = Date.parse(AT);
  // Made five hours before the reading. It climbs to 260% six hours from now, between 240% and 280%, then comes back down.
  const ORIGIN = NOW - 5 * HOUR;
  const LIKELY = Array.from({ length: 72 }, (_, h) => (h <= 11 ? 150 + 10 * h : Math.max(60, 260 - 5 * (h - 11))));
  const forecast = (over: Partial<ShownForecast> = {}): ShownForecast => ({
    model: { key: "chronos_2", label: "Chronos-2", source: "service", said: null },
    metric: "occupancy",
    unit: "percent",
    step: "hour",
    origin: new Date(ORIGIN).toISOString(),
    issuedAt: new Date(ORIGIN + 26 * 60_000).toISOString(),
    low: LIKELY.map((v) => v - 20),
    likely: LIKELY,
    high: LIKELY.map((v) => v + 20),
    record: { overall: { n: 1284, model: 6.2, reference: 29.4, held: 8.3, inside: 0.8 }, why: "Its error is 6.2, under both rules.", windowDays: 14 },
    shown: { historySteps: 336, companions: [] },
    ...over,
  });
  const type = (over: Partial<ActionType> & Pick<ActionType, "key" | "name">): ActionType =>
    ({
      description: "",
      effect: "capacity",
      bounds: { activity: null, minUnits: null, maxUnits: null, sites: null, mode: null, measure: null },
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
    type({ key: "overflow", name: "Open overflow stretchers", leadHours: 3, approver: "Director of nursing", bounds: { activity: null, minUnits: 5, maxUnits: 10, sites: null, mode: null, measure: "functional_stretchers" } }),
    type({ key: "divert", name: "Divert ambulances", effect: "transfer", bounds: { maxPerDay: 5, from: null, to: null, measure: "occupied_stretchers" }, leadHours: 0 }),
    type({ key: "move-up", name: "Move patients up to a ward", effect: "release", bounds: { activity: null, maxPatients: 20, sites: null, measure: "occupied_stretchers" }, leadHours: 2, runs: false, sizedBy: "can_move_up" }),
  ];
  const levers: SiteLevers = { state: "read", types: TYPES };

  // What the server counted, with 53 stretchers as last read: 260% is 137.8 patients on them.
  const follow = (key: string, label: string, value: number, low: number, high: number) => ({ key, label, value, low, high, problem: null });
  const beyond = (value: number, low: number, high: number) => follow("patients_beyond", "Patients beyond its stretchers", value, low, high);
  const nurses = (value: number, low: number, high: number) => follow("nurses_needed", "Nurses needed, evening shift", value, low, high);
  type Option = ForecastOptions["options"][number];
  const said: Omit<Option, "key" | "name" | "effect"> = { leadHours: 0, inTime: true, approver: "", size: null, sizeUnit: null, sizedBy: null, changes: null, after: null, follows: [], assumed: [], problem: null };
  const DIVERT: Option = {
    ...said,
    key: "divert",
    name: "Divert ambulances",
    effect: "transfer",
    size: 5,
    sizeUnit: "patients",
    changes: { measure: "occupied_stretchers", label: "Patients on stretchers", by: -5 },
    after: { value: 250.57, low: 230.57, high: 270.57 },
    follows: [beyond(80, 69, 90), nurses(27, 25, 29)],
    assumed: ["5 patients, the most this type declares"],
  };
  const MOVE_UP: Option = {
    ...said,
    key: "move-up",
    name: "Move patients up to a ward",
    effect: "release",
    leadHours: 2,
    size: 12,
    sizeUnit: "patients",
    sizedBy: { key: "can_move_up", label: "Patients who can move up" },
    changes: { measure: "occupied_stretchers", label: "Patients on stretchers", by: -12 },
    after: { value: 237.36, low: 217.36, high: 257.36 },
    follows: [beyond(73, 62, 83), nurses(26, 24, 28)],
  };
  const OVERFLOW: Option = {
    ...said,
    key: "overflow",
    name: "Open overflow stretchers",
    effect: "capacity",
    leadHours: 3,
    approver: "Director of nursing",
    size: 10,
    sizeUnit: "units",
    changes: { measure: "functional_stretchers", label: "Functional stretchers", by: 10 },
    after: { value: 218.73, low: 201.9, high: 235.56 },
    // Ten stretchers more leave as many patients to care for: the nurses needed do not move.
    follows: [beyond(75, 64, 85), nurses(28, 26, 30)],
    assumed: ["10 units, the most this type declares"],
  };
  const STAFF: Option = {
    ...said,
    key: "staff",
    name: "Call in staff, next shift",
    effect: "unmodelled",
    leadHours: 12,
    inTime: false,
    problem: "The twin does not hold what it acts on: it is listed with its delay, never with a figure.",
  };
  const ANSWER: ForecastOptions = {
    before: { value: 260, low: 240, high: 280, follows: [beyond(85, 74, 95), nurses(28, 26, 30)] },
    // In the order of the project's list, as the server gives them.
    options: [STAFF, OVERFLOW, DIVERT, MOVE_UP],
    together: {
      of: ["overflow", "divert", "move-up"],
      after: { value: 191.75, low: 174.92, high: 208.57 },
      follows: [beyond(58, 47, 68), nurses(25, 23, 27)],
      assumed: ["10 units, the most this type declares", "5 patients, the most this type declares"],
    },
    problem: null,
  };
  const box = () => screen.getByRole("group", { name: "What may be done before the peak" });
  const option = (name: string) => screen.getByRole("group", { name: `${name}, counted on the forecast` });
  const row = (name: string) => within(box()).getByText(name).closest("li")!;

  it("asks for the peak, and gives under each action that can be ready what it would change, beside the forecast as it is", async () => {
    const readOptions = vi.fn().mockResolvedValue(ANSWER);
    inspector({ forecasts: [forecast()], levers, readOptions });
    const asIs = await screen.findByRole("group", { name: "As forecast, with no action" });
    // The count is the server's, asked once, for the hour of the peak.
    expect(readOptions).toHaveBeenCalledTimes(1);
    expect(readOptions).toHaveBeenCalledWith("occupancy", new Date(NOW + 6 * HOUR).toISOString());
    expect(asIs.textContent).toBe(
      "As forecast at the peak, with no actionOccupation des civières260% · 240% to 280%Patients beyond its stretchers85 · 74 to 95Nurses needed, evening shift28 · 26 to 30",
    );

    expect(option("Divert ambulances").textContent).toBe(
      "Counted on the forecast · 5 patients taken from “Patients on stretchers”Occupation des civières251% · 231% to 271%Patients beyond its stretchers80 · 69 to 90Nurses needed, evening shift27 · 25 to 29Assumed: 5 patients, the most this type declares",
    );
    expect(option("Move patients up to a ward").textContent).toBe(
      "Counted on the forecast · 12 patients taken from “Patients on stretchers”Occupation des civières237% · 217% to 257%Patients beyond its stretchers73 · 62 to 83Nurses needed, evening shift26 · 24 to 28Sized by “Patients who can move up” · nothing assumed",
    );
    expect(option("Open overflow stretchers").textContent).toBe(
      "Counted on the forecast · 10 units added to “Functional stretchers”Occupation des civières219% · 202% to 236%Patients beyond its stretchers75 · 64 to 85Nurses needed, evening shift28 · 26 to 30 · unchangedAssumed: 10 units, the most this type declares",
    );
    // Each count sits in the row of its action, and the rows are still in the order of the delay.
    expect(row("Open overflow stretchers").contains(option("Open overflow stretchers"))).toBe(true);
    expect(within(box()).getAllByRole("listitem").map((li) => li.querySelector("span")!.textContent)).toEqual([
      "Divert ambulances",
      "Move patients up to a ward",
      "Open overflow stretchers",
      "Call in staff, next shift",
    ]);
    // An action that would come too late cannot change this peak: no figure, and nothing said of one.
    expect(row("Call in staff, next shift").textContent).toBe(`Call in staff, next shiftTakes 12 hoursReady ${clockText(NOW + 12 * HOUR, NOW)} · too late for this peak`);

    // All that can be ready, counted at once: named, never ranked.
    expect(screen.getByRole("group", { name: "All 3 together" }).textContent).toBe(
      "All 3 togetherOpen overflow stretchers, Divert ambulances and Move patients up to a ward, counted at once.Occupation des civières192% · 175% to 209%Patients beyond its stretchers58 · 47 to 68Nurses needed, evening shift25 · 23 to 27Assumed: 10 units, the most this type declares; 5 patients, the most this type declares",
    );
    // What the figures are, what they rest on, and what they are not: said without a click, in one line.
    expect(within(box()).getByText("Counted on the forecast, not a run. No option is ranked.")).toBeTruthy();
    expect(box().textContent).not.toContain("What an action would change is not counted here");
    // What the count is made of is behind the one fold of the box, closed on arrival.
    expect(folds(box())).toEqual([["How to read: what may be done", "false"]]);
    expect(box().textContent).not.toContain("The figures under an action are a count");
    openHow(box(), "what may be done");
    expect(box().textContent).toContain("The list is set under Ontology, Action types. The figures under an action are a count on the forecast at its peak, not a run");
    expect(box().textContent).toContain("What Occupation des civières is counted over is taken as last read. Nothing is simulated, and no option is ranked.");
    // Opening it moves no figure.
    expect(asIs.textContent).toBe(
      "As forecast at the peak, with no actionOccupation des civières260% · 240% to 280%Patients beyond its stretchers85 · 74 to 95Nurses needed, evening shift28 · 26 to 30",
    );
  });

  it("colours only what says where a size comes from: a figure never takes the colour of a measure", async () => {
    inspector({ forecasts: [forecast()], levers, readOptions: vi.fn().mockResolvedValue(ANSWER) });
    await screen.findByRole("group", { name: "As forecast, with no action" });
    const coloured = Array.from(box().querySelectorAll('[class*="danger"], [class*="warn"], [class*="-ok"]'));
    expect(coloured.map((el) => el.textContent)).toEqual([
      "Assumed: 5 patients, the most this type declares",
      "Assumed: 10 units, the most this type declares",
      "Assumed: 10 units, the most this type declares; 5 patients, the most this type declares",
    ]);
    // A size the type only declares is a hypothesis; one a function of the project gave is not.
    expect(coloured[0]!.className).toContain("text-warn-ink");
    expect(screen.getByText("Sized by “Patients who can move up” · nothing assumed").className).toContain("text-ink-faint");
    // What an action leaves as it was is said in a fainter ink, and what it moves in ink.
    expect(within(option("Open overflow stretchers")).getByText("28 · 26 to 30 · unchanged").className).toContain("text-ink-faint");
    expect(within(option("Open overflow stretchers")).getByText("219% · 202% to 236%").className).toContain("text-ink");
  });

  it("says why an action is not counted, in the server's words, and gives it no figure", async () => {
    const unnamed: Option = {
      ...said,
      key: "overflow",
      name: "Open overflow stretchers",
      effect: "capacity",
      leadHours: 3,
      problem: "It does not say which measure of a site its size is counted in, so it is not counted on a forecast. That is said under Ontology, Action types.",
    };
    inspector({ forecasts: [forecast()], levers, readOptions: vi.fn().mockResolvedValue({ ...ANSWER, options: [unnamed, DIVERT], together: null }) });
    await screen.findByRole("group", { name: "Divert ambulances, counted on the forecast" });
    expect(row("Open overflow stretchers").textContent).toContain(
      "Not counted on the forecast. It does not say which measure of a site its size is counted in, so it is not counted on a forecast. That is said under Ontology, Action types.",
    );
    expect(screen.queryByRole("group", { name: "Open overflow stretchers, counted on the forecast" })).toBeNull();
    // An action the count did not list for this site says so, and is never given a figure.
    expect(row("Move patients up to a ward").textContent).toContain("Not counted on the forecast: the count did not list it for this site.");
    // Fewer than two were counted: nothing is said of them together.
    expect(screen.queryByRole("group", { name: "All 3 together" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Both together" })).toBeNull();
  });

  it("says so while counting, when the count failed, and when there is no forecast to count on", async () => {
    inspector({ forecasts: [forecast()], levers, readOptions: () => new Promise<ForecastOptions>(() => undefined) });
    expect(within(box()).getByText("Counting them on the forecast…")).toBeTruthy();
    cleanup();

    inspector({ forecasts: [forecast()], levers, readOptions: vi.fn().mockRejectedValue(new Error("network")) });
    expect(await within(box()).findByText("What they would change could not be counted. Nothing stands in for it.")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "As forecast, with no action" })).toBeNull();
    cleanup();

    const none: ForecastOptions = { before: null, options: [], together: null, problem: "No model is shown for “Occupation des civières” at HÔPITAL GÉNÉRAL JUIF." };
    inspector({ forecasts: [forecast()], levers, readOptions: vi.fn().mockResolvedValue(none) });
    expect(await within(box()).findByText("No model is shown for “Occupation des civières” at HÔPITAL GÉNÉRAL JUIF.")).toBeTruthy();
    // The count adds to the list of delays; it never replaces it.
    expect(within(box()).getAllByRole("listitem").length).toBe(4);
    expect(box().textContent).toContain("What an action would change is not counted here.");
  });

  it("counts again on a forecast made again, and never leaves the figures of the one before on screen", async () => {
    let answer: (o: ForecastOptions) => void = () => undefined;
    const readOptions = vi
      .fn()
      .mockResolvedValueOnce(ANSWER)
      .mockImplementationOnce(() => new Promise<ForecastOptions>((resolve) => (answer = resolve)));
    const { props, rerender } = inspector({ forecasts: [forecast()], levers, readOptions });
    await within(box()).findByText("260% · 240% to 280%");

    // An hour later the model forecasts again: the same hour of peak, from another forecast.
    rerender(<SiteInspector {...props} forecasts={[forecast({ issuedAt: new Date(ORIGIN + 86 * 60_000).toISOString() })]} />);
    expect(readOptions).toHaveBeenCalledTimes(2);
    expect(within(box()).getByText("Counting them on the forecast…")).toBeTruthy();
    expect(within(box()).queryByText("260% · 240% to 280%")).toBeNull();
    expect(screen.queryByRole("group", { name: "Divert ambulances, counted on the forecast" })).toBeNull();

    answer({ ...ANSWER, before: { ...ANSWER.before!, value: 255, low: 236, high: 275 } });
    expect(await within(box()).findByText("255% · 236% to 275%")).toBeTruthy();
  });

  it("asks for no count when no action declares a delay, when no shortage is forecast, or when the page gave no way to", () => {
    const readOptions = vi.fn().mockResolvedValue(ANSWER);
    const undated = TYPES.map((t) => ({ ...t, leadHours: null }) as ActionType);
    inspector({ forecasts: [forecast()], levers: { state: "read", types: undated }, readOptions });
    expect(readOptions).not.toHaveBeenCalled();
    cleanup();
    // The likely value never passes 100%: there is no peak to count on.
    inspector({ forecasts: [forecast({ likely: LIKELY.map(() => 90) })], levers, readOptions });
    expect(readOptions).not.toHaveBeenCalled();
    cleanup();
    // The list is still on its way: nothing is asked before it is read.
    inspector({ forecasts: [forecast()], levers: { state: "reading", types: [] }, readOptions });
    expect(readOptions).not.toHaveBeenCalled();
    cleanup();
    // Without a way to count, the list stands as it did: delays, and no figure.
    inspector({ forecasts: [forecast()], levers });
    expect(box().textContent).toContain("What an action would change is not counted here.");
    expect(within(box()).queryByText("Counting them on the forecast…")).toBeNull();
  });

  it("names the actions with no delay apart, and says why they are not counted", async () => {
    const builtIn = type({ key: "capacity", name: "Add or close capacity", builtIn: true, declared: false });
    inspector({ forecasts: [forecast()], levers: { state: "read", types: [...TYPES, builtIn] }, readOptions: vi.fn().mockResolvedValue(ANSWER) });
    await screen.findByRole("group", { name: "As forecast, with no action" });
    // Named without a click, with where a delay is declared; why they are not counted is behind the fold.
    expect(box().textContent).toContain("No delay declared: Add or close capacity. Delays are set under Ontology, Action types.");
    expect(box().textContent).not.toContain("Nothing says they would be in place");
    openHow(box(), "what may be done");
    expect(within(box()).getByText("No delay declared: Add or close capacity. Nothing says they would be in place at the peak, so they are not counted on it.")).toBeTruthy();
  });

  describe("a decision taken on the forecast", () => {
    const pick = (name: string, pressed = false) => screen.getByRole("button", { name: `${pressed ? "Picked" : "Pick this action"}: ${name}` });
    const counted = async (props: Partial<Parameters<typeof SiteInspector>[0]> = {}) => {
      const out = inspector({ forecasts: [forecast()], levers, readOptions: vi.fn().mockResolvedValue(ANSWER), onPick: vi.fn(), ...props });
      await screen.findByRole("group", { name: "As forecast, with no action" });
      return out;
    };
    const decision = (over: Partial<ForecastDecision> = {}): ForecastDecision => ({
      id: "d-1",
      unit: { id: "u1", name: "Hôpital général juif" },
      metric: { key: "occupancy", label: "Occupation des civières", unit: "percent" },
      aimedAt: new Date(NOW + 6 * HOUR).toISOString(),
      stepSeconds: 3600,
      model: "Chronos-2",
      issuedAt: forecast().issuedAt,
      action: { key: "overflow", name: "Open overflow stretchers", approver: "Director of nursing", leadHours: 3 },
      counted: { before: ANSWER.before!, option: OVERFLOW },
      note: null,
      decidedBy: "A person",
      decidedAt: new Date(NOW - 5 * 60_000).toISOString(),
      readyAt: new Date(NOW - 5 * 60_000 + 3 * HOUR).toISOString(),
      measured: null,
      ...over,
    });

    it("lets a person pick an action that can be ready and has a figure, and no other", async () => {
      const { props } = await counted();
      // Three actions were counted in time. The one that comes too late has no figure, and cannot be picked.
      // The only other button of the box is its fold.
      expect(within(box()).getAllByRole("button").map((b) => b.textContent)).toEqual([
        "Pick this action: Divert ambulances",
        "Pick this action: Move patients up to a ward",
        "Pick this action: Open overflow stretchers",
        "How to read: what may be done",
      ]);
      expect(within(row("Call in staff, next shift")).queryByRole("button")).toBeNull();
      expect(pick("Open overflow stretchers").getAttribute("aria-pressed")).toBe("false");
      fireEvent.click(pick("Open overflow stretchers"));
      // The page holds the pick, with the measure it was made on: the timeline draws it too.
      expect(props.onPick).toHaveBeenCalledWith({ metric: "occupancy", key: "overflow" });
      expect(screen.queryByRole("group", { name: "Decision" })).toBeNull();
    });

    it("offers no pick when the page gave no way to hold one, or before anything was counted", async () => {
      // The fold of the box is its only button then.
      await counted({ onPick: undefined });
      expect(within(box()).queryAllByRole("button").map((b) => b.textContent)).toEqual(["How to read: what may be done"]);
      cleanup();
      inspector({ forecasts: [forecast()], levers, onPick: vi.fn() });
      expect(within(box()).queryAllByRole("button").map((b) => b.textContent)).toEqual(["How to read: what may be done"]);
    });

    it("shows what is picked, says it is not recorded, and unpicks it when asked", async () => {
      const { props } = await counted({ picked: { metric: "occupancy", key: "overflow" } });
      expect(pick("Open overflow stretchers", true).getAttribute("aria-pressed")).toBe("true");
      expect(pick("Divert ambulances").getAttribute("aria-pressed")).toBe("false");
      const group = screen.getByRole("group", { name: "Decision" });
      // When it would be ready, and that a pick is not a record: said without a click.
      expect(group.textContent).toBe("Picked: Open overflow stretchersNot recorded yet.");
      // No way to record was given: nothing offers to.
      expect(within(group).queryByRole("button")).toBeNull();
      // Where the pick is drawn is behind the fold of the box, and nothing is said there of recording.
      openHow(box(), "what may be done");
      expect(box().textContent).toContain(`Ready ${clockText(NOW + 3 * HOUR, NOW)} · 3 h before the peak. Drawn on the timeline from when it would be ready to the peak. Picked is not recorded.`);
      expect(box().textContent).not.toContain("Recording keeps this action");
      fireEvent.click(pick("Open overflow stretchers", true));
      expect(props.onPick).toHaveBeenCalledWith(null);
    });

    it("does not show as picked an action that comes too late, or a pick made on another measure", async () => {
      await counted({ picked: { metric: "occupancy", key: "staff" } });
      expect(screen.queryByRole("group", { name: "Decision" })).toBeNull();
      cleanup();
      await counted({ picked: { metric: "waiting", key: "overflow" } });
      expect(screen.queryByRole("group", { name: "Decision" })).toBeNull();
      expect(pick("Open overflow stretchers").getAttribute("aria-pressed")).toBe("false");
    });

    it("records by naming the measure, the peak, the action and the forecast on screen, and sends no figure", async () => {
      let done: () => void = () => {};
      const onRecord = vi.fn(() => new Promise<void>((resolve) => (done = resolve)));
      await counted({ picked: { metric: "occupancy", key: "overflow" }, onRecord });
      const group = screen.getByRole("group", { name: "Decision" });
      // What the button does not do is said beside it, without a click.
      expect(within(group).getByText("Kept and followed here. Nothing is sent to the hospital.")).toBeTruthy();
      // What recording keeps is behind the fold of the box.
      expect(box().textContent).not.toContain("Recording keeps this action");
      openHow(box(), "what may be done");
      expect(box().textContent).toContain(
        "Recording keeps this action, the forecast it was picked on and the figures as the server counts them again, with who decided and when. It can be approved by Director of nursing. Nothing is triggered in the establishment's systems.",
      );
      fireEvent.click(within(group).getByRole("button", { name: "Record the decision" }));
      expect(onRecord).toHaveBeenCalledTimes(1);
      // Four names and no figure: the server counts again, and keeps its own.
      expect(onRecord).toHaveBeenCalledWith({ metric: "occupancy", at: new Date(NOW + 6 * HOUR).toISOString(), action: "overflow", issuedAt: forecast().issuedAt });
      // While it is being recorded, it cannot be recorded twice.
      const busy = within(group).getByRole("button", { name: "Recording…" }) as HTMLButtonElement;
      expect(busy.disabled).toBe(true);
      done();
      await waitFor(() => expect(within(group).getByRole("button", { name: "Record the decision" })).toBeTruthy());
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("says a refusal in the server's words, and that the figures are read again when the forecast was made again", async () => {
      const refusal = (code: string, message: string) => Object.assign(new Error(message), { status: 409, code });
      const onRecord = vi.fn().mockRejectedValue(refusal("FORECAST_MADE_AGAIN", "The model has forecast again since these figures were shown. Read them again, then record the decision."));
      await counted({ picked: { metric: "occupancy", key: "overflow" }, onRecord });
      fireEvent.click(screen.getByRole("button", { name: "Record the decision" }));
      expect((await screen.findByRole("alert")).textContent).toBe(
        "Not recorded. The model has forecast again since these figures were shown. Read them again, then record the decision. The page is reading them again now.",
      );
      cleanup();
      const late = vi.fn().mockRejectedValue(refusal("ACTION_NOT_IN_TIME", "“Open overflow stretchers” takes 3 hours before it can apply: decided now, it would not be ready by that instant."));
      await counted({ picked: { metric: "occupancy", key: "overflow" }, onRecord: late });
      fireEvent.click(screen.getByRole("button", { name: "Record the decision" }));
      expect((await screen.findByRole("alert")).textContent).toBe(
        "Not recorded. “Open overflow stretchers” takes 3 hours before it can apply: decided now, it would not be ready by that instant.",
      );
    });

    /** The decisions of the box, and the steps of one: where each stands, and what it says. */
    const listed = (group: HTMLElement) => Array.from(group.querySelectorAll<HTMLElement>(":scope > ul > li"));
    const steps = (li: HTMLElement) => Array.from(li.querySelectorAll("ol > li")).map((s) => [s.getAttribute("data-state"), s.textContent]);

    it("lists what was recorded under the forecast, with what was expected and, once the instant has come, what was measured", async () => {
      const ahead = decision();
      const past = decision({
        id: "d-0",
        aimedAt: new Date(NOW - 20 * HOUR).toISOString(),
        decidedAt: new Date(NOW - 26 * HOUR).toISOString(),
        readyAt: new Date(NOW - 23 * HOUR).toISOString(),
        measured: { value: 231.4, recordedAt: new Date(NOW - 20.3 * HOUR).toISOString() },
      });
      await counted({ decisions: [ahead, past] });
      const group = screen.getByRole("group", { name: "Decisions recorded on the forecast of Occupation des civières" });
      // Inside the forecast block, before what may be done: what was decided is read first.
      expect(screen.getByRole("region", { name: "Forecast of Occupation des civières" }).contains(group)).toBe(true);
      expect(group.compareDocumentPosition(box()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      const [first, second] = listed(group);
      // Step by step: decided, to start, in place, the peak with what is expected of it, the measure.
      expect(steps(first!)).toEqual([
        ["done", `Decided${clockText(Date.parse(ahead.decidedAt), NOW)} by ${ahead.decidedBy}`],
        ["now", `Start it with your teamapproval: ${ahead.action.approver}`],
        ["ahead", `Should be in place${clockText(Date.parse(ahead.readyAt), NOW)}`],
        ["ahead", `Peak ${clockText(Date.parse(ahead.aimedAt), NOW)}260% → 219% expected, 202% to 236%`],
        ["ahead", "Measuredshown here after the peak"],
      ]);
      expect(within(first!).getByText("Assumed: 10 units, the most this type declares")).toBeTruthy();
      // Once measured: set beside what was expected, and no difference is written.
      expect(steps(second!)[4]).toEqual(["done", `Measured231%, read ${clockText(NOW - 20.3 * HOUR, NOW)}`]);
      // Its hour passed: nothing says the action was started, so nothing says it was done.
      expect(steps(second!).slice(1, 4).map(([state]) => state)).toEqual(["passed", "passed", "passed"]);
      expect(group.textContent).not.toMatch(/\b(gap|difference|less than|more than|points? (above|below))\b/i);
      expect(group.textContent).not.toContain("Only the latest");
      // A recorded decision is not an order given, and a reading beside it is not its effect: both are said without a click.
      expect(within(group).getByText("Nothing was sent to the hospital. A change measured after a decision is not its effect.")).toBeTruthy();
      // What the list is, and why nothing is subtracted, are behind the one fold of the box: said once, not under each decision.
      expect(folds(group)).toEqual([["How to read: the decisions recorded", "false"]]);
      expect(group.textContent).not.toContain("What a person decided");
      expect(group.textContent).not.toContain("set beside");
      openHow(group, "the decisions recorded");
      expect(within(group).getByText(/^What a person decided, counted on a forecast and not run\. Whether it was started is not known here/)).toBeTruthy();
      expect(group.textContent).toContain("What was measured is set beside what was expected, not subtracted from it: a change measured after a decision is not its effect.");
      // The sentence left on screen is not said a second time.
      expect(within(group).getAllByText(/Nothing was sent to the hospital/)).toHaveLength(1);
      // Still no difference written anywhere.
      expect(group.textContent).not.toMatch(/\b(gap|difference|less than|more than|points? (above|below))\b/i);
    });

    it("offers to note a decision as done once it could have been, and hands it to the page", async () => {
      const onDone = vi.fn();
      const past = decision({ id: "d-0", aimedAt: new Date(NOW - 20 * HOUR).toISOString(), decidedAt: new Date(NOW - 26 * HOUR).toISOString(), readyAt: new Date(NOW - 23 * HOUR).toISOString() });
      await counted({ decisions: [decision({ readyAt: new Date(NOW + HOUR).toISOString() }), past], onDone });
      const offers = screen.getAllByRole("button", { name: /^It was done: note it/ });
      expect(offers).toHaveLength(1);
      fireEvent.click(offers[0]!);
      expect(onDone).toHaveBeenCalledWith(past);
    });

    it("says nothing of a reading set beside an expectation when no decision listed was measured", async () => {
      await counted({ decisions: [decision()] });
      const group = screen.getByRole("group", { name: "Decisions recorded on the forecast of Occupation des civières" });
      expect(within(group).getByText("shown here after the peak")).toBeTruthy();
      // Nothing was measured: nothing to warn about on screen either.
      expect(within(group).getByText("Nothing was sent to the hospital.")).toBeTruthy();
      expect(group.textContent).not.toContain("is not its effect");
      openHow(group, "the decisions recorded");
      expect(group.textContent).toContain("What a person decided, counted on a forecast and not run.");
      expect(group.textContent).not.toContain("set beside");
    });

    it("has one fold per box, all closed on arrival, with every figure and every state read without them", async () => {
      await counted({ decisions: [decision()], readFollows: vi.fn().mockResolvedValue([]) });
      await screen.findByText(/^No formula of this project follows this forecast/);
      const block = screen.getByRole("region", { name: "Forecast of Occupation des civières" });
      // In the order of the block: what follows, the decisions, what may be done, then the forecast itself.
      expect(folds(block)).toEqual([
        ["How to read: what follows", "false"],
        ["How to read: the decisions recorded", "false"],
        ["How to read: what may be done", "false"],
        ["How to read: the forecast", "false"],
      ]);
      const b = within(block);
      // The heading, the figures, the states and the buttons are all there without a click.
      expect(b.getByText("Forecast · not a measurement")).toBeTruthy();
      expect(b.getByText(`The forecast peaks at 260%, ${clockText(NOW + 6 * HOUR, NOW)}, in 6 h.`)).toBeTruthy();
      expect(b.getByText("3 of 4 can be ready before the peak, if decided now.")).toBeTruthy();
      expect(b.getAllByText("260% · 240% to 280%").length).toBeGreaterThan(0);
      expect(b.getByText("shown here after the peak")).toBeTruthy();
      expect(b.getByText("Nothing was sent to the hospital.")).toBeTruthy();
      expect(b.getByRole("button", { name: "Pick this action: Divert ambulances" })).toBeTruthy();
      expect(b.getByText("6.2 points · lowest")).toBeTruthy();
      // Opening one leaves the others closed.
      openHow(block, "what may be done");
      expect(folds(block).map(([, open]) => open)).toEqual(["false", "false", "true", "false"]);
    });

    it("says that an action is already decided for this peak, and does not offer to pick it twice on the same forecast", async () => {
      const { props } = await counted({ decisions: [decision()], picked: { metric: "occupancy", key: "overflow" } });
      expect(row("Open overflow stretchers").textContent).toContain(`Decided ${clockText(NOW - 5 * 60_000, NOW)} for this peak.`);
      expect(within(row("Open overflow stretchers")).queryByRole("button")).toBeNull();
      // A pick left over from before the recording is not shown as one.
      expect(screen.queryByRole("group", { name: "Decision" })).toBeNull();
      expect(within(row("Divert ambulances")).getByRole("button", { name: "Pick this action: Divert ambulances" })).toBeTruthy();
      expect(props.onPick).not.toHaveBeenCalled();
      cleanup();
      // The model has forecast since: the figures are other figures, and the action can be retained again.
      await counted({ decisions: [decision({ issuedAt: new Date(ORIGIN - HOUR).toISOString() })] });
      expect(row("Open overflow stretchers").textContent).toContain("for this peak, on an earlier forecast.");
      expect(pick("Open overflow stretchers")).toBeTruthy();
      cleanup();
      // Decided for another hour: nothing is said on the row of this peak.
      await counted({ decisions: [decision({ aimedAt: new Date(NOW + 2 * HOUR).toISOString() })] });
      expect(row("Open overflow stretchers").textContent).not.toContain("Decided");
    });

    it("keeps the decisions of a measure on screen when no forecast of it is shown, and says how many it lists", () => {
      const list = [1, 2, 3, 4].map((n) => decision({ id: `d-${n}`, action: { key: "overflow", name: `Decision ${n}`, approver: "", leadHours: 3 } }));
      inspector({ forecasts: [], decisions: list });
      const group = screen.getByRole("group", { name: "Decisions recorded on the forecast of Occupation des civières" });
      expect(group.textContent).toContain("Taken on a forecast of Occupation des civières. No forecast of it is shown now.");
      expect(listed(group).map((li) => li.querySelector("p")!.textContent)).toEqual(["Decision 1", "Decision 2", "Decision 3"]);
      expect(group.textContent).toContain("Only the latest 3 are listed here.");
      // A decision on a forecast that is on screen is listed in its block, not a second time apart.
      cleanup();
      inspector({ forecasts: [forecast()], decisions: list });
      expect(screen.getAllByRole("group", { name: /^Decisions recorded/ })).toHaveLength(1);
    });
  });
});

describe("what follows from the value aimed at, in the forecast block", () => {
  const HOUR = 3_600_000;
  const NOW = Date.parse(AT);
  // Made five hours before the reading. Six hours from now it says 250%, between 203% and 294%.
  const ORIGIN = NOW - 5 * HOUR;
  const LIKELY = Array.from({ length: 72 }, (_, h) => (h <= 11 ? 140 + 10 * h : Math.max(60, 250 - 5 * (h - 11))));
  const forecast = (over: Partial<ShownForecast> = {}): ShownForecast => ({
    model: { key: "chronos_2", label: "Chronos-2", source: "service", said: null },
    metric: "occupancy",
    unit: "percent",
    step: "hour",
    origin: new Date(ORIGIN).toISOString(),
    issuedAt: new Date(ORIGIN + 26 * 60_000).toISOString(),
    low: LIKELY.map((v) => v - 47),
    likely: LIKELY,
    high: LIKELY.map((v) => v + 44),
    record: { overall: { n: 1284, model: 6.2, reference: 29.4, held: 8.3, inside: 0.8 }, why: "Its error is 6.2, under both rules.", windowDays: 14 },
    shown: { historySteps: 336, companions: [] },
    ...over,
  });
  const MEASURES = [...DEFS, census("functional_stretchers", "Functional stretchers", "count")];
  const READS: ForecastFollow["restsOn"] = [
    { name: "functional", is: "measured", value: 53, measure: "functional_stretchers" },
    { name: "occupancy_ahead", is: "forecast", value: 250, measure: "occupancy" },
  ];
  const BEYOND: ForecastFollow = {
    key: "patients_beyond",
    label: "Patients beyond its stretchers",
    value: 80,
    low: 55,
    high: 103,
    restsOn: READS,
    assumed: [],
    formula: "round(occupancy_ahead / 100 * functional - functional)",
    problem: null,
  };
  const NURSES: ForecastFollow = {
    key: "nurses_needed",
    label: "Nurses needed, evening shift",
    value: 27,
    low: 22,
    high: 32,
    restsOn: [...READS, { name: "patients_per_nurse", is: "assumed", value: 5, says: "1 nurse for 5 patients" }],
    assumed: ["1 nurse for 5 patients"],
    formula: "ceil(occupancy_ahead / 100 * functional / patients_per_nurse)",
    problem: null,
  };
  const iso = (hoursAhead: number) => new Date(NOW + hoursAhead * HOUR).toISOString();
  const box = () => screen.getByRole("group", { name: "What follows" });
  const noBox = () => screen.queryByRole("group", { name: "What follows" });

  it("asks for the hour aimed at, and gives each figure with its range, what it was computed from and what was assumed", async () => {
    const readFollows = vi.fn().mockResolvedValue([BEYOND, NURSES]);
    inspector({ forecasts: [forecast()], readFollows, moment: 6, metricDefs: MEASURES });
    await screen.findByText("Patients beyond its stretchers");
    // The step that holds "in 6 hours" starts six hours from now: the figures are computed from the big number above them.
    expect(readFollows).toHaveBeenCalledTimes(1);
    expect(readFollows).toHaveBeenCalledWith("occupancy", iso(6));
    const b = within(box());
    expect(b.getByText(whenText(NOW + 6 * HOUR))).toBeTruthy();
    // Each figure with its range and its tag: what was assumed is never behind a fold.
    expect(b.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Patients beyond its stretchers80 · 55 to 103Nothing assumed",
      "Nurses needed, evening shift27 · 22 to 32Assumed: 1 nurse for 5 patients",
    ]);
    // A hypothesis is the one thing here that takes the colour of a hypothesis; a figure never does.
    expect(b.getByText("Assumed: 1 nurse for 5 patients").className).toContain("text-warn-ink");
    expect(b.getByText("Nothing assumed").className).toContain("text-ink-faint");
    for (const figure of ["80 · 55 to 103", "27 · 22 to 32"]) {
      expect(b.getByText(figure).className).toContain("text-ink");
      expect(b.getByText(figure).className).not.toMatch(/warn|danger|ok/);
    }
    // Not forecast by a model: it says so without a click, in one line.
    expect(b.getByText("Computed by formulas, not forecast by a model.")).toBeTruthy();
    // How the range is obtained, where the formulas are set and what each figure was computed from are behind the one fold of the box.
    expect(folds(box())).toEqual([["How to read: what follows", "false"]]);
    expect(box().textContent).not.toContain("From Functional stretchers");
    expect(b.queryByRole("link", { name: "Ontology, Functions" })).toBeNull();
    openHow(box(), "what follows");
    expect(box().textContent).toContain("Computed by formulas of this project, not forecast by a model: each figure is the formula at the likely value, then at the two ends of the forecast’s range.");
    expect(b.getByRole("link", { name: "Ontology, Functions" }).getAttribute("href")).toBe("/studio/manager?view=functions");
    // One line per figure, named, with the sentence as it was written.
    expect(box().textContent).toContain("Patients beyond its stretchers. From Functional stretchers 53 as last read and Occupation des civières 250% forecast.");
    expect(box().textContent).toContain("Nurses needed, evening shift. From Functional stretchers 53 as last read and Occupation des civières 250% forecast.");
    // Opening it moves no figure.
    expect(b.getByText("80 · 55 to 103")).toBeTruthy();
    expect(b.getByText("27 · 22 to 32")).toBeTruthy();
  });

  it("is inside the forecast block, under the value it is computed from and before the record of the model", async () => {
    inspector({ forecasts: [forecast()], readFollows: vi.fn().mockResolvedValue([BEYOND]), moment: 6, metricDefs: MEASURES });
    await screen.findByText("Patients beyond its stretchers");
    const block = screen.getByRole("region", { name: "Forecast of Occupation des civières" });
    expect(block.contains(box())).toBe(true);
    const text = block.textContent ?? "";
    expect(text.indexOf("Likely value in 6 h")).toBeLessThan(text.indexOf("Patients beyond its stretchers"));
    expect(text.indexOf("Patients beyond its stretchers")).toBeLessThan(text.indexOf("Its record"));
    // Outside that box, the block still borrows no colour of a measure.
    const coloured = Array.from(block.querySelectorAll('[class*="danger"], [class*="warn"], [class*="-ok"]'));
    expect(coloured.every((el) => box().contains(el))).toBe(true);
  });

  it("asks again when a person aims elsewhere, and never leaves the answer of another hour on screen", async () => {
    let answer: (rows: ForecastFollow[]) => void = () => undefined;
    const readFollows = vi
      .fn()
      .mockResolvedValueOnce([BEYOND])
      .mockImplementationOnce(() => new Promise<ForecastFollow[]>((resolve) => (answer = resolve)));
    inspector({ forecasts: [forecast()], readFollows, moment: 6, metricDefs: MEASURES });
    await screen.findByText("80 · 55 to 103");

    fireEvent.click(screen.getByRole("button", { name: "in 24 h" }));
    expect(readFollows).toHaveBeenLastCalledWith("occupancy", iso(24));
    // Until the server answers for that hour, nothing computed for six hours ahead is shown under it.
    expect(within(box()).getByText("Computing what follows…")).toBeTruthy();
    expect(within(box()).queryByText("80 · 55 to 103")).toBeNull();
    expect(within(box()).getByText(whenText(NOW + 24 * HOUR))).toBeTruthy();

    answer([{ ...BEYOND, value: 16, low: -9, high: 39 }]);
    expect(await within(box()).findByText("16 · -9 to 39")).toBeTruthy();
  });

  it("gives no figure for a formula that could not be run, and says why in the server's words", async () => {
    const refused: ForecastFollow = { ...NURSES, value: null, low: null, high: null, restsOn: [], assumed: [], problem: "“functional” has no value here: HÔPITAL GÉNÉRAL JUIF has no reading of “functional_stretchers”. The formula was not evaluated, and nothing stands in for the missing value." };
    inspector({ forecasts: [forecast()], readFollows: vi.fn().mockResolvedValue([refused]), moment: 6, metricDefs: MEASURES });
    const row = (await screen.findByText("Nurses needed, evening shift")).closest("li")!;
    expect(within(row).getByText("no figure")).toBeTruthy();
    expect(within(row).getByText(/has no reading of “functional_stretchers”\. The formula was not evaluated/)).toBeTruthy();
    // No figure, so nothing to say about what it assumed.
    expect(within(row).queryByText(/assumed/i)).toBeNull();
  });

  it("says that no formula follows the forecast, and where one is declared", async () => {
    inspector({ forecasts: [forecast()], readFollows: vi.fn().mockResolvedValue([]), moment: 6 });
    await within(box()).findByText(/^No formula of this project follows this forecast\./);
    // A limit a person can lift: said without a click, in one line, with where a formula is declared.
    expect(box().textContent).toContain("No formula of this project follows this forecast. One is declared under Ontology, Functions.");
    expect(within(box()).getByRole("link", { name: "Ontology, Functions" }).getAttribute("href")).toBe("/studio/manager?view=functions");
    expect(within(box()).queryByRole("list")).toBeNull();
    // What such a formula is, is behind the fold.
    expect(box().textContent).not.toContain("a formula with a value that reads");
    openHow(box(), "what follows");
    expect(box().textContent).toContain("One is declared under Ontology, Functions: a formula with a value that reads Occupation des civières as a shown model forecasts it.");
  });

  it("says when what follows could not be computed, and puts nothing in its place", async () => {
    inspector({ forecasts: [forecast()], readFollows: vi.fn().mockRejectedValue(new Error("network")), moment: 6 });
    expect(await within(box()).findByText("What follows could not be computed. Nothing stands in for it.")).toBeTruthy();
    expect(within(box()).queryByRole("list")).toBeNull();
    // A state is said on screen, and there is nothing to explain: no fold.
    expect(folds(box())).toEqual([]);
  });

  it("says nothing of it when the page gave no way to read it, or when the forecast is over", () => {
    inspector({ forecasts: [forecast()], moment: 6 });
    expect(noBox()).toBeNull();
    cleanup();
    // Nothing ahead of now is forecast: there is no hour to compute for, and the server is not asked.
    const readFollows = vi.fn().mockResolvedValue([BEYOND]);
    const old = forecast({ origin: new Date(ORIGIN - 96 * HOUR).toISOString(), issuedAt: new Date(ORIGIN - 96 * HOUR + 26 * 60_000).toISOString() });
    inspector({ forecasts: [old], readFollows });
    expect(noBox()).toBeNull();
    expect(readFollows).not.toHaveBeenCalled();
  });
});

describe("what the model said in the past, held against what was measured", () => {
  const HOUR = 3_600_000;
  const NOW = Date.parse(AT);
  const ORIGIN = NOW - 5 * HOUR;
  const forecast = (over: Partial<ShownForecast> = {}): ShownForecast => ({
    model: { key: "chronos_2", label: "Chronos-2", source: "service", said: null },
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
  // The summary is the server's. It is not what the arrays below would add up to, on purpose:
  // a figure on screen that did not come from it would show.
  const SUMMARY: PastSummary = {
    n: 160,
    inside: 118,
    above: 30,
    below: 12,
    insideShare: 0.7375,
    meanGap: 14.2,
    meanMeasured: 129.1,
    gapShare: 0.11,
    bias: -6.1,
    widest: { at: "2026-12-05T19:00:00.000Z", measured: 133, likely: 92, gap: -41, share: 0.3083 },
  };
  // The seven days before the reading, hour by hour. One hour has no reading; the first thirty have no forecast.
  // Readings run from 120% to 143%, the forecast kept from 62% to 181%, always 10 points under what was measured.
  const STEPS = Array.from({ length: 168 }, (_, i) => i);
  const kept = (i: number) => i >= 30;
  const past = (over: Partial<ForecastPast> = {}): ForecastPast => ({
    model: { key: "chronos_2", label: "Chronos-2" },
    metric: "occupancy",
    unit: "percent",
    step: "hour",
    leadSteps: 24,
    everyHours: 6,
    from: new Date(NOW - 168 * HOUR).toISOString(),
    to: AT,
    holdHours: 3,
    measured: STEPS.map((i) => (i === 100 ? null : 120 + (i % 24))),
    low: STEPS.map((i) => (kept(i) ? 62 + (i % 24) : null)),
    likely: STEPS.map((i) => (kept(i) ? 110 + (i % 24) : null)),
    high: STEPS.map((i) => (kept(i) ? 158 + (i % 24) : null)),
    madeBefore: STEPS.map((i) => (kept(i) ? 24 + (i % 6) : null)),
    gap: STEPS.map((i) => (kept(i) && i !== 100 ? -10 : null)),
    gapShare: STEPS.map((i) => (kept(i) && i !== 100 ? -10 / (120 + (i % 24)) : null)),
    origins: 23,
    summary: SUMMARY,
    ...over,
  });
  const block = () => screen.getByRole("region", { name: "Forecast of Occupation des civières" });
  const held = () => within(block()).getByRole("group", { name: "Held against what was measured" });
  const noHeld = () => screen.queryByRole("group", { name: "Held against what was measured" });
  const DRAWN =
    "The last 7 days. The light line is what was measured; the band is the range forecast 24 h before, with the likely value inside it, between 62% and 181% on this drawing. The dashed line is the alert threshold, 100%.";
  const GAPS = "Below: the gap for each hour, as a share of what was measured. Up, the forecast was too high; down, too low.";

  it("draws what it said against what was measured once read, and writes the server's figures", async () => {
    const readPast = vi.fn().mockResolvedValue(past());
    inspector({ forecasts: [forecast()], readPast });
    // Until the server answers, the block says it is reading and shows no figure. There is nothing to explain yet: no fold.
    expect(within(held()).getByText("Reading what it said…")).toBeTruthy();
    expect(held().firstElementChild!.textContent).toBe("Held against what was measured");
    expect(folds(held())).toEqual([]);
    await within(held()).findByText("118 of 160 hours · 74%");
    // It opens a day ahead: the forecast of each hour as it stood at least 24 hours before.
    expect(readPast).toHaveBeenCalledTimes(1);
    expect(readPast).toHaveBeenCalledWith("chronos_2", 24);
    const h = within(held());
    const leads = within(h.getByRole("group", { name: "How far ahead the forecast was made" })).getAllByRole("button");
    expect(leads.map((l) => [l.textContent, l.getAttribute("aria-pressed")])).toEqual([["6 h ahead", "false"], ["24 h ahead", "true"], ["48 h ahead", "false"]]);

    // What was measured is in ink, broken once where an hour has no reading; what was forecast is one band, in the colour of a model.
    // Its label says the lines and the strip under them, whether the fold is open or not.
    const drawing = h.getByRole("img", { name: `${DRAWN} ${GAPS}` });
    expect(drawing.querySelectorAll("g.text-ink-body polyline")).toHaveLength(2);
    expect(drawing.querySelectorAll("g.text-scenario polygon")).toHaveLength(1);
    expect(drawing.querySelectorAll("g.text-scenario polyline")).toHaveLength(1);
    expect(h.getByText("threshold, 100%")).toBeTruthy();
    // One tick a day, whatever the clock of the person looking.
    expect(drawing.querySelectorAll("g.text-ink-faint line")).toHaveLength(7);
    // Under it, the gap of each hour that has both: 138 hours with a forecast, one of them with no reading.
    expect(drawing.querySelectorAll("g.text-ink-muted rect")).toHaveLength(137);
    // No gap passes 10% of what was measured: the strip is never stretched further than that.
    expect(h.getByText("+10%")).toBeTruthy();
    expect(h.getByText("-10%")).toBeTruthy();
    // What is needed to read it at a glance: the window beside the title, and the key of the drawing as labels.
    expect(held().firstElementChild!.textContent).toBe("Held against what was measured · the last 7 days");
    const key = () => within(h.getByRole("list", { name: "Key of the drawing" })).getAllByRole("listitem").map((li) => li.textContent);
    expect(key()).toEqual(["measured", "range forecast", "likely", "gap"]);

    // The figures are the summary's, not a count of what is drawn.
    const figure = (label: string) => h.getByText(label).nextElementSibling!.textContent;
    expect(figure("Measured inside the range")).toBe("118 of 160 hours · 74%");
    expect(figure("Above the range")).toBe("30 hours");
    // Under the figures, the same days read as crossings of the threshold.
    expect(h.getByText("Seen coming")).toBeTruthy();
    expect(figure("Below the range")).toBe("12 hours");
    expect(figure("Mean gap")).toBe("14.2 points · 11% of what was measured");
    expect(figure("Widest gap")).toBe(`41 points (31%), ${whenText("2026-12-05T19:00:00.000Z")}: 92% forecast, 133% measured`);
    expect(h.getByText("On average it forecast 6.1 points too low.")).toBeTruthy();

    // The sentences are behind the one fold of the comparison, closed on arrival. The drawing keeps its own for a screen reader.
    // Nothing is cut, nothing was measured at zero and no run was missed: no limit of the drawing to say.
    expect(held().querySelector("[data-past-limits]")).toBeNull();
    const HOW =
      "For each hour, the latest forecast frozen at least 24 h before it: the model runs every 6 h, and the forecasts kept here were made 24 to 29 h before. A reading holds until the next one, for 3 h at most. An hour with no forecast, or with no reading in force, is left out, never filled in.";
    expect(folds(held())).toEqual([["How to read: the comparison with what was measured", "false"]]);
    for (const sentence of [DRAWN, GAPS, HOW]) expect(h.queryByText(sentence)).toBeNull();
    openHow(held(), "the comparison with what was measured");
    // Word for word, in the order of the drawing: the lines, the strip under them, then how the comparison was put together.
    for (const sentence of [DRAWN, GAPS, HOW]) expect(h.getByText(sentence)).toBeTruthy();
    const said = held().textContent ?? "";
    expect(said.indexOf(DRAWN)).toBeLessThan(said.indexOf(GAPS));
    expect(said.indexOf(GAPS)).toBeLessThan(said.indexOf(HOW));
    // Opening it moves no figure and no label.
    expect(figure("Measured inside the range")).toBe("118 of 160 hours · 74%");
    expect(figure("Mean gap")).toBe("14.2 points · 11% of what was measured");
    expect(key()).toEqual(["measured", "range forecast", "likely", "gap"]);
  });

  it("keeps on screen what the drawing leaves out or shows otherwise than it is: bars cut, hours with no bar, a run missed", async () => {
    // Hour 30 was measured near zero and its gap is three times what was measured; hour 31 was measured at zero; one forecast kept is 40 h old.
    const odd = past();
    odd.gapShare = odd.gapShare.map((g, i) => (i === 30 ? 3 : i === 31 ? null : g));
    odd.gap = odd.gap.map((g, i) => (i === 31 ? 12 : g));
    odd.madeBefore = odd.madeBefore.map((m, i) => (i === 30 ? 40 : m));
    inspector({ forecasts: [forecast()], readPast: vi.fn().mockResolvedValue(odd) });
    await within(held()).findByText("118 of 160 hours · 74%");
    const limits = held().querySelector("[data-past-limits]")!;
    expect(limits.textContent).toBe(
      "One bar is wider than 100% and cut at the edge. One hour measured at zero has no bar: a gap is no share of nothing. Where a run was missed, the forecast before it is kept.",
    );
    // Read without opening the fold, which is still closed.
    expect(folds(held())).toEqual([["How to read: the comparison with what was measured", "false"]]);
    // The fold says how the strip is read, and does not say its limits a second time.
    openHow(held(), "the comparison with what was measured");
    expect(within(held()).getByText(GAPS)).toBeTruthy();
    expect(within(held()).getAllByText(/cut at the edge/)).toHaveLength(1);
  });

  it("is under the record of the model, before its three errors, and borrows no colour of an alert", async () => {
    inspector({ forecasts: [forecast()], readPast: vi.fn().mockResolvedValue(past()) });
    await within(held()).findByText("118 of 160 hours · 74%");
    const text = block().textContent ?? "";
    expect(text.indexOf("Its record")).toBeLessThan(text.indexOf("Held against what was measured"));
    expect(text.indexOf("On average it forecast 6.1 points too low.")).toBeLessThan(text.indexOf("Mean error · 1,284 steps, last 14 days"));
    expect(text.indexOf("Mean error · 1,284 steps, last 14 days")).toBeLessThan(text.indexOf("6.2 points · lowest"));
    // Its fold comes with it: after its figures, before the three errors.
    expect(text.indexOf("How to read: the comparison with what was measured")).toBeLessThan(text.indexOf("Mean error · 1,284 steps, last 14 days"));
    // A gap is not an alert: red and yellow stay what a measure crossed.
    expect(block().querySelector('[class*="danger"], [class*="warn"]')).toBeNull();
    // The figures are in ink; only the lead picked and the forecast drawn take the colour of a model.
    expect(within(held()).getByText("118 of 160 hours · 74%").className).toContain("text-ink");
    expect(within(held()).getByRole("button", { name: "24 h ahead" }).className).toContain("text-scenario");
  });

  it("reads again with the lead a person picks, and never leaves the answer for another lead on screen", async () => {
    let answer: (p: ForecastPast | null) => void = () => undefined;
    const readPast = vi
      .fn()
      .mockResolvedValueOnce(past())
      .mockImplementationOnce(() => new Promise<ForecastPast | null>((resolve) => (answer = resolve)));
    inspector({ forecasts: [forecast()], readPast });
    await within(held()).findByText("118 of 160 hours · 74%");

    fireEvent.click(within(held()).getByRole("button", { name: "6 h ahead" }));
    expect(readPast).toHaveBeenCalledTimes(2);
    expect(readPast).toHaveBeenLastCalledWith("chronos_2", 6);
    expect(within(held()).getByRole("button", { name: "6 h ahead" }).getAttribute("aria-pressed")).toBe("true");
    // Until the server answers for that lead, nothing read for a day ahead is shown under it.
    expect(within(held()).getByText("Reading what it said…")).toBeTruthy();
    expect(within(held()).queryByText("118 of 160 hours · 74%")).toBeNull();
    expect(within(held()).queryByRole("img")).toBeNull();

    const base = past();
    answer({ ...base, leadSteps: 6, madeBefore: base.madeBefore.map((m) => (m === null ? null : m - 18)), summary: { ...SUMMARY, n: 166, inside: 150, above: 10, below: 6, insideShare: 0.9036 } });
    expect(await within(held()).findByText("150 of 166 hours · 90%")).toBeTruthy();
    expect(within(held()).getByRole("img", { name: /the band is the range forecast 6 h before/ })).toBeTruthy();
    // How it was put together, for the lead on screen, behind the fold.
    openHow(held(), "the comparison with what was measured");
    expect(within(held()).getByText(/^For each hour, the latest forecast frozen at least 6 h before it: the model runs every 6 h, and the forecasts kept here were made 6 to 11 h before\. A reading holds/)).toBeTruthy();
  });

  it("reads again when the model has forecast again, and shows nothing read for the forecast before", async () => {
    const readPast = vi
      .fn()
      .mockResolvedValueOnce(past())
      .mockImplementationOnce(() => new Promise<ForecastPast | null>(() => undefined));
    const { rerender, props } = inspector({ forecasts: [forecast()], readPast });
    await within(held()).findByText("118 of 160 hours · 74%");
    // The same model, the same origin, frozen again a little later: another hour may have been measured since.
    rerender(<SiteInspector {...props} forecasts={[forecast({ issuedAt: new Date(ORIGIN + 50 * 60_000).toISOString() })]} />);
    expect(readPast).toHaveBeenCalledTimes(2);
    expect(within(held()).getByText("Reading what it said…")).toBeTruthy();
    expect(within(held()).queryByText("118 of 160 hours · 74%")).toBeNull();
  });

  it("keeps the lead a person picked when the model forecasts again", async () => {
    const readPast = vi.fn().mockResolvedValue(past());
    const { rerender, props } = inspector({ forecasts: [forecast()], readPast });
    await within(held()).findByText("118 of 160 hours · 74%");
    fireEvent.click(within(held()).getByRole("button", { name: "6 h ahead" }));
    expect(readPast).toHaveBeenLastCalledWith("chronos_2", 6);
    // The model's next run: a forecast with a new origin, so the block of the forecast is made anew.
    rerender(
      <SiteInspector
        {...props}
        forecasts={[forecast({ origin: new Date(ORIGIN + 6 * HOUR).toISOString(), issuedAt: new Date(ORIGIN + 6 * HOUR + 25 * 60_000).toISOString() })]}
      />,
    );
    // The pick is the panel's, not the block's: it is still the lead read, and the lead shown as picked.
    expect(within(held()).getByRole("button", { name: "6 h ahead" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(held()).getByRole("button", { name: "24 h ahead" }).getAttribute("aria-pressed")).toBe("false");
    expect(readPast).toHaveBeenLastCalledWith("chronos_2", 6);
  });

  it("shows the lead the page holds and tells the page of a pick, so that the timeline under the map draws with the same one", async () => {
    const readPast = vi.fn().mockResolvedValue(past());
    const onPickLead = vi.fn();
    const pressed = (name: string) => within(held()).getByRole("button", { name }).getAttribute("aria-pressed");
    const { rerender, props } = inspector({ forecasts: [forecast()], readPast, leadsPicked: { chronos_2: 6 }, onPickLead });
    await within(held()).findByText("118 of 160 hours · 74%");
    // The page's lead for this model, not the one the block would open on.
    expect(readPast).toHaveBeenCalledTimes(1);
    expect(readPast).toHaveBeenCalledWith("chronos_2", 6);
    expect([pressed("6 h ahead"), pressed("24 h ahead")]).toEqual(["true", "false"]);

    // A pick goes to the page, with the model it is for. Until the page hands it back, the lead it holds is the one shown and read.
    fireEvent.click(within(held()).getByRole("button", { name: "48 h ahead" }));
    expect(onPickLead).toHaveBeenCalledTimes(1);
    expect(onPickLead).toHaveBeenCalledWith("chronos_2", 48);
    expect([pressed("6 h ahead"), pressed("48 h ahead")]).toEqual(["true", "false"]);
    expect(readPast).toHaveBeenCalledTimes(1);

    rerender(<SiteInspector {...props} leadsPicked={{ chronos_2: 48 }} />);
    expect([pressed("6 h ahead"), pressed("48 h ahead")]).toEqual(["false", "true"]);
    expect(readPast).toHaveBeenCalledTimes(2);
    expect(readPast).toHaveBeenLastCalledWith("chronos_2", 48);

    // A lead held for another model says nothing of this one: its block opens a day ahead.
    cleanup();
    inspector({ forecasts: [forecast()], readPast, leadsPicked: { another_model: 6 }, onPickLead });
    expect(pressed("24 h ahead")).toBe("true");
  });

  it("holds the pick itself when the page does not, and still tells whoever listens", async () => {
    const readPast = vi.fn().mockResolvedValue(past());
    const onPickLead = vi.fn();
    inspector({ forecasts: [forecast()], readPast, onPickLead });
    await within(held()).findByText("118 of 160 hours · 74%");
    fireEvent.click(within(held()).getByRole("button", { name: "6 h ahead" }));
    expect(onPickLead).toHaveBeenCalledWith("chronos_2", 6);
    expect(within(held()).getByRole("button", { name: "6 h ahead" }).getAttribute("aria-pressed")).toBe("true");
    expect(readPast).toHaveBeenLastCalledWith("chronos_2", 6);
  });

  it("says that nothing can be compared yet, instead of figures", async () => {
    const none = STEPS.map(() => null);
    const empty: PastSummary = { n: 0, inside: 0, above: 0, below: 0, insideShare: null, meanGap: null, meanMeasured: null, gapShare: null, bias: null, widest: null };
    inspector({
      forecasts: [forecast()],
      readPast: vi.fn().mockResolvedValue(past({ low: none, likely: none, high: none, madeBefore: none, gap: none, gapShare: none, origins: 0, summary: empty })),
    });
    const h = within(held());
    // The state is said without a click, in three words.
    expect(await h.findByText("Nothing to compare yet.")).toBeTruthy();
    expect(h.queryByText("Measured inside the range")).toBeNull();
    // What was measured is still drawn, alone: no band, and no strip of gaps under it.
    const drawing = h.getByRole("img");
    expect(drawing.querySelectorAll("g.text-ink-body polyline")).toHaveLength(2);
    expect(drawing.querySelectorAll("g.text-scenario polygon, g.text-scenario polyline, rect")).toHaveLength(0);
    // Only what is drawn is keyed.
    expect(within(h.getByRole("list", { name: "Key of the drawing" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["measured"]);
    // Why there is nothing to compare is behind the fold, word for word. Nothing is said there of a strip that is not drawn.
    expect(h.queryByText(/has both a forecast frozen/)).toBeNull();
    openHow(held(), "the comparison with what was measured");
    expect(h.getByText("No hour of the last 7 days has both a forecast frozen 24 h before it and a reading: nothing to compare yet.")).toBeTruthy();
    expect(h.queryByText(/^Below: the gap/)).toBeNull();
  });

  it("says when what it said could not be read, and puts nothing in its place", async () => {
    inspector({ forecasts: [forecast()], readPast: vi.fn().mockRejectedValue(new Error("network")) });
    expect(await within(held()).findByText("What it said in the past could not be read.")).toBeTruthy();
    expect(within(held()).queryByRole("img")).toBeNull();
    expect(within(held()).queryByText("Measured inside the range")).toBeNull();
    // A state is said on screen, and there is nothing to explain: no fold.
    expect(folds(held())).toEqual([]);
    // Another lead can still be asked for.
    expect(within(held()).getByRole("button", { name: "6 h ahead" })).toBeTruthy();
  });

  it("shows nothing of it when the display rule no longer lets the model through", async () => {
    const readPast = vi.fn().mockResolvedValue(null);
    inspector({ forecasts: [forecast()], readPast });
    expect(held()).toBeTruthy();
    await waitFor(() => expect(noHeld()).toBeNull());
    expect(readPast).toHaveBeenCalledWith("chronos_2", 24);
    // The rest of the model's record is untouched.
    expect(within(block()).getByText("6.2 points · lowest")).toBeTruthy();
  });

  it("shows nothing of it when the page gave no way to read it, or when the horizon is too short for any lead", () => {
    inspector({ forecasts: [forecast()] });
    expect(noHeld()).toBeNull();
    cleanup();
    // Six hourly steps: no forecast of this model was ever made six hours before a step it still covered.
    const readPast = vi.fn().mockResolvedValue(past());
    const six = (from: number) => Array.from({ length: 6 }, (_, h) => from + h);
    inspector({ forecasts: [forecast({ low: six(60), likely: six(80), high: six(100) })], readPast });
    expect(noHeld()).toBeNull();
    expect(readPast).not.toHaveBeenCalled();
  });
});
