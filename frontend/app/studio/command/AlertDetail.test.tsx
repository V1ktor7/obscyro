// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { AnchorHTMLAttributes } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import type { FeedAhead, TwinAlert } from "@/lib/platform-api";

import type { ActionType } from "../analyst-api";
import type { AroundUnit, ForecastAround, ForecastOption, ForecastOptions, ShownForecast } from "../forecast-models-api";
import AlertDetail from "./AlertDetail";
import { aheadAsAlert } from "./alert-detail";
import type { SiteLevers } from "./site-levers";

afterEach(cleanup);

// 09:15 in Montréal. The clock of the test machine words the hours: they are matched loosely.
const NOW = Date.parse("2026-12-04T14:15:00.000Z");
const ORIGIN = Date.parse("2026-12-04T14:00:00.000Z");
const LIKELY = [192, 200, 215, 228, 240, 246, 250, 232, 210];
const FORECAST: ShownForecast = {
  model: { key: "chronos_2", label: "Chronos-2", source: "service", said: null },
  metric: "occupancy",
  unit: "percent",
  step: "hour",
  origin: new Date(ORIGIN).toISOString(),
  issuedAt: "2026-12-04T12:29:00.000Z",
  low: LIKELY.map((v) => v - 40),
  likely: LIKELY,
  high: LIKELY.map((v) => v + 44),
  record: { overall: { n: 1284, model: 20.9, reference: 28.7, held: 24.3, inside: 0.8 }, why: "Its error is 20.9, under both rules.", windowDays: 14 },
  shown: { historySteps: 336, companions: [] },
};
const PEAK_ISO = new Date(ORIGIN + 6 * 3_600_000).toISOString();
const RULE = { op: ">=" as const, threshold: 100 };
const MEASURE = { key: "occupancy", label: "Stretcher occupancy", unit: "percent" as const };

const ALERT: TwinAlert = {
  id: "a1",
  unitInstanceId: "hgj",
  ruleId: "r1",
  severity: "critical",
  metric: "occupancy",
  value: 192,
  message: "Hôpital général juif, over its stretchers",
  recommendation: "",
  status: "open",
  createdAt: "2026-09-12T14:00:00.000Z",
};

const unitAround = (over: Partial<AroundUnit> & Pick<AroundUnit, "id" | "name">): AroundUnit => ({
  km: 6,
  now: { value: 88, ageSeconds: 3600 },
  ahead: { value: 79, low: 70, high: 90, model: "Chronos-2", issuedAt: FORECAST.issuedAt },
  over: { label: "Functional stretchers", value: 24 },
  room: 5,
  roomOn: "forecast",
  why: null,
  ...over,
});
const AROUND: ForecastAround = {
  unit: { id: "hgj", name: "Hôpital général juif" },
  metric: "occupancy",
  at: PEAK_ISO,
  here: unitAround({ id: "hgj", name: "Hôpital général juif", km: null, now: { value: 192, ageSeconds: 3600 }, over: { label: "Functional stretchers", value: 53 }, room: 0 }),
  placed: true,
  units: [
    unitAround({ id: "verdun", name: "Hôpital de Verdun" }),
    unitAround({ id: "cardio", name: "Institut de cardiologie", km: 9.4, now: { value: 74, ageSeconds: 7200 }, ahead: null, room: 4, roomOn: "measured" }),
    unitAround({ id: "chum", name: "CHUM", km: 5.8, ahead: { value: 150, low: 130, high: 170, model: "Chronos-2", issuedAt: FORECAST.issuedAt }, room: 0 }),
  ],
  withRoom: 2,
};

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
const LEVERS: SiteLevers = {
  state: "read",
  types: [type({ key: "divert", name: "Send ambulances elsewhere", effect: "transfer", leadHours: 0 }), type({ key: "overflow", name: "Open overflow stretchers", leadHours: 3 }), type({ key: "electives", name: "Cancel elective surgery" })],
};
const option = (more: Partial<ForecastOption> & Pick<ForecastOption, "key" | "name">): ForecastOption => ({
  effect: "capacity",
  leadHours: 0,
  inTime: true,
  approver: "",
  size: 5,
  sizeUnit: "patients",
  sizedBy: null,
  changes: null,
  after: null,
  follows: [],
  assumed: [],
  problem: null,
  ...more,
});
const beyond = (value: number) => ({ key: "patients_beyond", label: "Patients beyond its stretchers", value, low: value, high: value, problem: null });
const OPTIONS: ForecastOptions = {
  before: { value: 250, low: 210, high: 294, follows: [beyond(80)] },
  options: [
    option({ key: "divert", name: "Send ambulances elsewhere", effect: "transfer", to: { id: "verdun", name: "Hôpital de Verdun", km: 6, room: 5, roomOn: "forecast" }, after: { value: 241, low: 201, high: 285 }, follows: [beyond(75)] }),
    option({ key: "overflow", name: "Open overflow stretchers", leadHours: 3, after: { value: 210, low: 177, high: 247 }, follows: [beyond(70)] }),
  ],
  together: { of: ["divert", "overflow"], after: { value: 203, low: 170, high: 240 }, follows: [beyond(65)], assumed: [] },
  problem: null,
};

const readAround = vi.fn<(metric: string, at: string | null) => Promise<ForecastAround>>(() => Promise.resolve(AROUND));
const readOptions = vi.fn<(metric: string, at: string, only?: readonly string[]) => Promise<ForecastOptions>>(() => Promise.resolve(OPTIONS));
const back = vi.fn();
const pick = vi.fn();

async function detail(props: Partial<Parameters<typeof AlertDetail>[0]> = {}) {
  const out = render(
    <AlertDetail
      alert={ALERT}
      env="mtl"
      measure={MEASURE}
      valueNow={190}
      rule={RULE}
      unitRead
      forecastsRead
      forecast={FORECAST}
      readAround={readAround}
      levers={LEVERS}
      readOptions={readOptions}
      picked={null}
      onPick={pick}
      onBack={back}
      now={NOW}
      {...props}
    />,
  );
  // What the server counted arrives after the first paint.
  await act(async () => {});
  return out;
}

const fold = (name: RegExp) => screen.getByRole("button", { name });

describe("an alert opened beside the network map", () => {
  afterEach(() => vi.clearAllMocks());

  it("says what it is, since when, and goes back to the list", async () => {
    await detail();
    const panel = screen.getByRole("region", { name: "Alert: Hôpital général juif, over its stretchers" });
    expect(within(panel).getByRole("heading", { name: "Hôpital général juif, over its stretchers" })).toBeTruthy();
    expect(within(panel).getByText("Opened 83 d ago by the rule on “Stretcher occupancy”")).toBeTruthy();
    expect(within(panel).getByText("critical")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Back to all alerts" }));
    expect(back).toHaveBeenCalledTimes(1);
    // Acknowledging stays on the Response side: the detail links to the situation.
    expect(within(panel).getByRole("link", { name: "Situation" }).getAttribute("href")).toContain("alert=a1");
  });

  it("opens on what is measured and what may be done, with the forecast and the room summed up on their headings", async () => {
    await detail();
    expect(fold(/^Now · measured/).getAttribute("aria-expanded")).toBe("true");
    expect(fold(/^Response options/).getAttribute("aria-expanded")).toBe("true");
    // Folded, each still says its gist.
    const ahead = fold(/^Ahead · forecast/);
    expect(ahead.getAttribute("aria-expanded")).toBe("false");
    expect(ahead.textContent).toMatch(/250% at \d\d:00/);
    const around = fold(/^Around it/);
    expect(around.getAttribute("aria-expanded")).toBe("false");
    expect(around.textContent).toMatch(/2 with room at \d\d:00/);
    // The reading is the server's once it answered, with what it is counted over.
    expect(screen.getByText("192%")).toBeTruthy();
    expect(screen.getByText(/threshold 100%/)).toBeTruthy();
    expect(screen.getByText("Read 1 h ago · Counted over 53, “Functional stretchers”")).toBeTruthy();
  });

  it("asks the server about the hour of the peak, once, and never computes the room itself", async () => {
    await detail();
    expect(readAround).toHaveBeenCalledTimes(1);
    expect(readAround).toHaveBeenCalledWith("occupancy", PEAK_ISO);
    expect(readOptions).toHaveBeenCalledTimes(1);
    expect(readOptions).toHaveBeenCalledWith("occupancy", PEAK_ISO);
  });

  it("gives the forecast as a forecast when its fold is opened", async () => {
    await detail();
    fireEvent.click(fold(/^Ahead · forecast/));
    expect(screen.getByText("Forecast · not a measurement")).toBeTruthy();
    expect(screen.getByText(/^Likely at its peak, at \d\d:00, in 5 h 45 min$/)).toBeTruthy();
    expect(screen.getByText("250% · 210% to 294%")).toBeTruthy();
    expect(screen.getByText(/by Chronos-2/)).toBeTruthy();
  });

  it("lists the units around nearest first as the server gave them, forecast and read apart", async () => {
    await detail();
    fireEvent.click(fold(/^Around it/));
    // A row gives a distance and then a value; the card of a transfer names a distance too, and is not one.
    const rows = screen.getAllByRole("listitem").filter((li) => / km\d/.test(li.textContent ?? ""));
    expect(rows.map((li) => li.textContent)).toEqual([
      expect.stringMatching(/^Hôpital de Verdun6 km79% at \d\d:00 · room for 5$/),
      // Nothing forecasts it: its reading, said as one.
      "Institut de cardiologie9.4 km74% now · room for 4 · read, not forecast",
      expect.stringMatching(/^CHUM5\.8 km150% at \d\d:00 · no room$/),
    ]);
    expect(screen.getByText(/a reading order, not where to send anyone/)).toBeTruthy();
  });

  it("sets the declared actions against the peak with what was counted, and picks one", async () => {
    await detail();
    const divert = screen.getByRole("button", { name: /Send ambulances elsewhere/ });
    expect(divert.textContent).toMatch(/READY NOW/);
    expect(divert.textContent).toMatch(/Counted on the forecast · 241% at \d\d:00 · Patients beyond its stretchers 75/);
    expect(divert.getAttribute("aria-pressed")).toBe("false");
    // A transfer names the unit the server counted it to, and the screen says that choice is a person's.
    expect(divert.textContent).toMatch(/5 patients to Hôpital de Verdun · 6 km, the nearest with room/);
    expect(screen.getByText(/A transfer is counted to the nearest unit with room: where patients go is for a person to decide\./)).toBeTruthy();
    const overflow = screen.getByRole("button", { name: /Open overflow stretchers/ });
    expect(overflow.textContent).not.toMatch(/patients to/);
    expect(overflow.textContent).toMatch(/READY AT \d\d:15/);
    expect(screen.getByText(/^Both together: 203% at \d\d:00 · Patients beyond its stretchers 65\. No option is ranked\.$/)).toBeTruthy();
    expect(screen.getByText("No delay declared: Cancel elective surgery.")).toBeTruthy();
    fireEvent.click(divert);
    expect(pick).toHaveBeenCalledWith("divert");
  });

  it("shows the pick the page holds, and a second click takes it back", async () => {
    await detail({ picked: "divert" });
    const divert = screen.getByRole("button", { name: /Send ambulances elsewhere/ });
    expect(divert.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(/“Send ambulances elsewhere” is picked: it is drawn on the timeline and on the map, and not recorded\./)).toBeTruthy();
    fireEvent.click(divert);
    expect(pick).toHaveBeenCalledWith(null);
  });

  it("hands the map the units around and the transfer picked, and nothing once it is closed", async () => {
    const onMap = vi.fn();
    const first = await detail({ onMap });
    expect(onMap).toHaveBeenLastCalledWith({
      from: "hgj",
      tags: [
        { unitId: "verdun", text: expect.stringMatching(/^79% at \d\d:00 · room for 5$/), room: true },
        { unitId: "cardio", text: "74% now · room for 4", room: true },
        { unitId: "chum", text: expect.stringMatching(/^150% at \d\d:00 · no room$/), room: false },
      ],
      sent: null,
    });
    first.unmount();
    expect(onMap).toHaveBeenLastCalledWith(null);

    // A transfer picked is drawn to the unit it is counted to; stretchers opened on the spot draw no line.
    const second = await detail({ onMap, picked: "divert" });
    expect(onMap.mock.lastCall![0].sent).toEqual({ to: "verdun", text: "5 patients" });
    second.unmount();
    await detail({ onMap, picked: "overflow" });
    expect(onMap.mock.lastCall![0].sent).toBeNull();
  });

  it("says what is missing when no action declares a delay, and counts nothing", async () => {
    await detail({ levers: { state: "read", types: [type({ key: "electives", name: "Cancel elective surgery" })] } });
    expect(screen.getByText(/No action type of this project declares a delay, so none can be set against the peak/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ontology, Action types" }).getAttribute("href")).toBe("/studio/manager?view=actionTypes");
    expect(readOptions).not.toHaveBeenCalled();
  });

  it("without a forecast, asks about now and sets no action against a peak that is not there", async () => {
    await detail({ forecast: null });
    expect(readAround).toHaveBeenCalledWith("occupancy", null);
    expect(readOptions).not.toHaveBeenCalled();
    expect(fold(/^Ahead · forecast/).textContent).toMatch(/no forecast shown/);
    expect(fold(/^Around it/).textContent).toMatch(/2 with room now/);
    expect(screen.getByText(/Without a forecast there is no peak to set an action against\./)).toBeTruthy();
    fireEvent.click(fold(/^Ahead · forecast/));
    expect(screen.getByText(/No shown model forecasts “Stretcher occupancy” at this unit\./)).toBeTruthy();
  });

  it("a site that counts several units reads nothing for one alone, and says so", async () => {
    await detail({ unitRead: false });
    expect(readAround).not.toHaveBeenCalled();
    expect(readOptions).not.toHaveBeenCalled();
    // The page's own reading still stands.
    expect(screen.getByText("190%")).toBeTruthy();
    expect(screen.getByText(/counts several units, and a forecast is kept unit by unit/)).toBeTruthy();
  });

  it("lists only the action types the rule of the alert names, and asks the server for those alone", async () => {
    // The server answers for what it was asked: one action, so no total.
    readOptions.mockResolvedValueOnce({ ...OPTIONS, options: OPTIONS.options.filter((o) => o.key === "divert"), together: null });
    await detail({ only: ["divert"] });

    expect(readOptions).toHaveBeenCalledWith("occupancy", PEAK_ISO, ["divert"]);
    expect(screen.getByRole("button", { name: /Send ambulances elsewhere/ })).toBeTruthy();
    // The others are not listed here, with or without a delay.
    expect(screen.queryByRole("button", { name: /Open overflow stretchers/ })).toBeNull();
    expect(screen.queryByText("No delay declared: Cancel elective surgery.")).toBeNull();
    expect(screen.queryByText(/^Both together/)).toBeNull();
    // And the screen says the list is a rule's, and where it is set.
    expect(screen.getByText(/The rule of this alert names 1 action type to list: no other is shown here\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ontology, Rules" }).getAttribute("href")).toBe("/studio/manager?view=rules");
  });

  it("says so when none of the action types the rule names applies at the site", async () => {
    await detail({ only: ["gone", "elsewhere"] });

    expect(screen.getByText(/The rule of this alert names 2 action types to list, and none of them applies at this site\./)).toBeTruthy();
    expect(readOptions).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /Send ambulances elsewhere/ })).toBeNull();
  });

  it("lists every action type that applies when the rule names none, and says nothing of a list", async () => {
    await detail({ only: null });

    expect(readOptions).toHaveBeenCalledWith("occupancy", PEAK_ISO);
    expect(screen.getByRole("button", { name: /Open overflow stretchers/ })).toBeTruthy();
    expect(screen.queryByText(/The rule of this alert names/)).toBeNull();
  });

  it("a read that fails is said, and nothing stands in for it", async () => {
    await detail({ readAround: () => Promise.reject(new Error("down")), readOptions: () => Promise.reject(new Error("down")) });
    expect(screen.getByText("What they would change could not be counted. Nothing stands in for it.")).toBeTruthy();
    fireEvent.click(fold(/^Around it/));
    expect(screen.getByText("What is around could not be read. Nothing stands in for it.")).toBeTruthy();
    // No figure of room on the heading.
    expect(fold(/^Around it/).textContent).toBe("Around it");
  });
});

describe("an alert raised ahead, opened beside the network map", () => {
  afterEach(() => vi.clearAllMocks());

  // The forecast passes 100% from its first step; the rule asked for notice, and the alert opened earlier.
  const AHEAD: FeedAhead = {
    id: "h1",
    unitId: "hgj",
    unitName: "Hôpital général juif",
    severity: "critical",
    metric: "occupancy",
    op: ">=",
    threshold: 100,
    crossesAt: new Date(ORIGIN + 6 * 3_600_000).toISOString(),
    step: "hour",
    low: 94,
    likely: 104,
    high: 114,
    model: { key: "chronos_2", label: "Chronos-2" },
    issuedAt: "2026-12-04T14:00:00.000Z",
    message: "Forecast: Hôpital général juif — 104 %",
    recommendation: "",
    openedAt: "2026-12-04T13:55:00.000Z",
    noticeHours: 6.08,
  };
  const dismiss = vi.fn(() => Promise.resolve());
  // The unit is under its threshold now: that is what "ahead" means.
  const calm = vi.fn<(metric: string, at: string | null) => Promise<ForecastAround>>(() =>
    Promise.resolve({ ...AROUND, here: unitAround({ id: "hgj", name: "Hôpital général juif", km: null, now: { value: 92, ageSeconds: 3600 }, over: { label: "Functional stretchers", value: 53 }, room: 4 }) }),
  );
  const ahead = (props: Partial<Parameters<typeof AlertDetail>[0]> = {}) =>
    detail({ alert: aheadAsAlert(AHEAD), raisedAhead: AHEAD, onDismiss: dismiss, valueNow: 92, readAround: calm, ...props });

  it("says it was raised ahead, on a forecast and not on a measure, with the crossing, the range and the model", async () => {
    await ahead();
    const panel = screen.getByRole("region", { name: "Alert: Forecast: Hôpital général juif — 104 %" });
    expect(within(panel).getByText("Raised ahead")).toBeTruthy();
    expect(within(panel).getByText("Raised ahead 20 min ago · 6 h 4 min of notice then")).toBeTruthy();
    expect(within(panel).getByText(/^Likely at or past 100% .*, in 5 h 45 min: 104% · 94% to 114%$/)).toBeTruthy();
    expect(within(panel).getByText(/^Chronos-2, forecast made 15 min ago\. A forecast, not a measurement: “Stretcher occupancy” has not passed the threshold\./)).toBeTruthy();
    // It never says it was opened by a measure.
    expect(within(panel).queryByText(/^Opened /)).toBeNull();
  });

  it("opens on its forecast rather than on the measure, which it still gives", async () => {
    await ahead();
    expect(fold(/^Ahead · forecast/).getAttribute("aria-expanded")).toBe("true");
    expect(fold(/^Now · measured/).getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(fold(/^Now · measured/));
    expect(screen.getByText("92%")).toBeTruthy();
  });

  it("is dismissed by a person, and says what dismissing does and does not do", async () => {
    await ahead();
    expect(screen.getByText(/^Dismissed, it stays quiet for as long as the forecast passes the threshold\. If the measure then passes it, its own alert opens all the same\.$/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Dismiss this alert" }));
    });
    expect(dismiss).toHaveBeenCalledTimes(1);
    // Its situation is read from its unit: it is not a measured alert the card could look up.
    const href = screen.getByRole("link", { name: "Situation" }).getAttribute("href")!;
    expect(href).toContain("unit=hgj");
    expect(href).not.toContain("alert=");
  });

  it("says so when it could not be dismissed, and leaves it open", async () => {
    await ahead({ onDismiss: () => Promise.reject(new Error("offline")) });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Dismiss this alert" }));
    });
    expect(screen.getByText("It could not be dismissed. It is still open.")).toBeTruthy();
  });

  it("offers no dismissal for a measured alert: that is acknowledged on the Response side", async () => {
    await detail();
    expect(screen.queryByRole("button", { name: "Dismiss this alert" })).toBeNull();
  });
});
