import { describe, expect, it } from "vitest";

import type { ActionType } from "../analyst-api";
import type { AroundUnit, ForecastAround, ForecastDecision, ForecastOption, ForecastOptions, ShownForecast } from "../forecast-models-api";
import type { FeedAhead } from "@/lib/platform-api";

import {
  aheadAsAlert,
  listedBy,
  aheadHead,
  aheadLine,
  aheadSummary,
  aheadText,
  alertsTab,
  aroundKey,
  aroundOnMap,
  aroundRows,
  aroundSummary,
  crossesWhen,
  instantText,
  nowSaid,
  openedText,
  optionCards,
  railLabel,
  togetherSaid,
} from "./alert-detail";
import { leverBoard, peakAhead } from "./site-levers";

const TZ = "America/Toronto";
// 09:15 in Montréal.
const NOW = Date.parse("2026-12-04T14:15:00.000Z");
const ORIGIN = Date.parse("2026-12-04T14:00:00.000Z");
// Past its threshold all along, furthest at 15:00 (20:00 UTC): 250%.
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
const RULE = { op: ">=" as const, threshold: 100 };
const PEAK = peakAhead(FORECAST, RULE, NOW)!;
const WHEN = instantText(PEAK.point.at, "hour", NOW, TZ);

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
const HERE = unitAround({ id: "hgj", name: "Hôpital général juif", km: null, now: { value: 192, ageSeconds: 3600 }, ahead: { value: 250, low: 203, high: 294, model: "Chronos-2", issuedAt: FORECAST.issuedAt }, over: { label: "Functional stretchers", value: 53 }, room: 0 });
const AROUND: ForecastAround = {
  unit: { id: "hgj", name: "Hôpital général juif" },
  metric: "occupancy",
  at: new Date(PEAK.point.at).toISOString(),
  here: HERE,
  placed: true,
  units: [
    unitAround({ id: "chum", name: "CHUM", km: 5.8, ahead: { value: 150, low: 130, high: 170, model: "Chronos-2", issuedAt: FORECAST.issuedAt }, room: 0 }),
    unitAround({ id: "verdun", name: "Hôpital de Verdun" }),
    unitAround({ id: "cardio", name: "Institut de cardiologie", km: 9.4, now: { value: 74, ageSeconds: 7200 }, ahead: null, room: 4, roomOn: "measured" }),
    unitAround({ id: "clsc", name: "CLSC", km: 12, ahead: null, over: null, room: null, roomOn: null, why: "CLSC has no reading of what “Stretcher occupancy” is counted over, so no room can be counted." }),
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
const TYPES = [
  type({ key: "divert", name: "Send ambulances elsewhere", effect: "transfer", leadHours: 0 }),
  type({ key: "overflow", name: "Open overflow stretchers", leadHours: 3 }),
  type({ key: "ward", name: "Open a closed ward", leadHours: 12 }),
  type({ key: "electives", name: "Cancel elective surgery" }),
];
const BOARD = leverBoard(TYPES, PEAK, NOW, TZ);

const follow = (value: number | null) => ({ key: "patients_beyond", label: "Patients beyond its stretchers", value, low: value, high: value, problem: value === null ? "No reading." : null });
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
const OPTIONS: ForecastOptions = {
  before: { value: 250, low: 203, high: 294, follows: [follow(80)] },
  options: [
    option({ key: "divert", name: "Send ambulances elsewhere", effect: "transfer", to: { id: "verdun", name: "Hôpital de Verdun", km: 6, room: 5, roomOn: "forecast" }, after: { value: 241, low: 194, high: 285 }, follows: [follow(75)] }),
    option({ key: "overflow", name: "Open overflow stretchers", leadHours: 3, problem: "It does not say which measure of a site its size is counted in." }),
    option({ key: "ward", name: "Open a closed ward", leadHours: 12, inTime: false, after: { value: 200, low: 160, high: 240 } }),
  ],
  together: null,
  problem: null,
};

describe("an alert opened beside the map, in words", () => {
  it("the folded explorer says how many alerts are open", () => {
    expect(railLabel(54)).toBe("Alerts · 54 · explorer · layers · views");
    // None open: the tab is still named first, without a count of zero.
    expect(railLabel(0)).toBe("Alerts · explorer · layers · views");
  });

  it("says since when it is open, and what opened it", () => {
    const opened = { createdAt: "2026-09-12T14:00:00.000Z", ruleId: "r1" };
    expect(openedText(opened, "Stretcher occupancy", NOW)).toBe("Opened 83 d ago by the rule on “Stretcher occupancy”");
    // A rule removed since: the alert says what it reads, not a rule that is gone.
    expect(openedText({ ...opened, ruleId: null }, "Stretcher occupancy", NOW)).toBe("Opened 83 d ago, on “Stretcher occupancy”");
    expect(openedText({ ruleId: "r1" }, "Stretcher occupancy", NOW)).toBe("Open by the rule on “Stretcher occupancy”");
  });

  it("gives the reading now with what it is counted over and its age, and nothing it was not given", () => {
    expect(nowSaid({ value: 190, unit: "percent", here: HERE })).toEqual({ value: "192%", over: "Counted over 53, “Functional stretchers”", read: "Read 1 h ago" });
    // Before the server answered, the page's own reading stands alone.
    expect(nowSaid({ value: 190, unit: "percent", here: null })).toEqual({ value: "190%", over: null, read: null });
    expect(nowSaid({ value: null, unit: "percent", here: null }).value).toBeNull();
    // Counted over something no measure names.
    expect(nowSaid({ value: 190, unit: "percent", here: { ...HERE, over: { label: null, value: 50 } } }).over).toBe("Counted over 50");
  });

  it("names the instant as a clock does, and now when nothing is forecast", () => {
    expect(WHEN).toBe("at 15:00");
    expect(instantText(null, "hour", NOW, TZ)).toBe("now");
    expect(instantText(Date.parse("2026-12-06T14:00:00.000Z"), "hour", NOW, TZ)).toBe("Sun 09:00");
    expect(aheadText(PEAK)).toBe("in 5 h 45 min");
  });

  it("sums up the forecast on its heading: the peak, no shortage, or no forecast", () => {
    expect(aheadSummary({ forecast: FORECAST, peak: PEAK, unit: "percent", now: NOW, timeZone: TZ })).toEqual({ text: "250% at 15:00", past: true });
    expect(aheadSummary({ forecast: FORECAST, peak: null, unit: "percent", now: NOW })).toEqual({ text: "stays under its threshold", past: false });
    expect(aheadSummary({ forecast: null, peak: null, unit: "percent", now: NOW })).toEqual({ text: "no forecast shown", past: false });
  });

  it("sums up what is around on its heading", () => {
    expect(aroundSummary(AROUND, WHEN)).toEqual({ text: "2 with room at 15:00", room: true });
    expect(aroundSummary({ ...AROUND, withRoom: 0 }, WHEN)).toEqual({ text: "none with room at 15:00", room: false });
    expect(aroundSummary({ placed: false, units: [], withRoom: 0 }, WHEN)).toEqual({ text: "no place on the map", room: false });
    expect(aroundSummary({ placed: true, units: [], withRoom: 0 }, WHEN)).toEqual({ text: "no other unit reports it", room: false });
    // Units nearby, and no room that could be counted: it is not said that there is none.
    expect(aroundSummary({ placed: true, units: [AROUND.units[3]!], withRoom: 0 }, WHEN)).toEqual({ text: "1 nearby, room not counted", room: false });
  });

  it("lists the units around in the order given, forecast and measured apart", () => {
    const rows = aroundRows(AROUND, "percent", WHEN);
    expect(rows.map((r) => r.name)).toEqual(["CHUM", "Hôpital de Verdun", "Institut de cardiologie", "CLSC"]);
    expect(rows[0]).toMatchObject({ km: "5.8 km", value: "150% at 15:00", on: "forecast", room: "no room", hasRoom: false, why: null });
    expect(rows[1]).toMatchObject({ km: "6 km", value: "79% at 15:00", on: "forecast", room: "room for 5", hasRoom: true });
    // Nothing forecasts it: its reading, said as one.
    expect(rows[2]).toMatchObject({ value: "74% now", on: "measured", room: "room for 4", hasRoom: true });
    // No room counted: the reason, and no figure in its place.
    expect(rows[3]).toMatchObject({ room: null, hasRoom: false, why: "CLSC has no reading of what “Stretcher occupancy” is counted over, so no room can be counted." });
  });

  it("an answer is kept with the unit, the measure, the instant and the forecast it was read for", () => {
    expect(aroundKey("hgj", "occupancy", PEAK.point.at, FORECAST.issuedAt)).not.toBe(aroundKey("hgj", "occupancy", PEAK.point.at, "2026-12-04T13:29:00.000Z"));
    expect(aroundKey("hgj", "occupancy", null, null)).toBe("hgj|occupancy|now|");
  });
});

describe("what an opened alert hands to the map", () => {
  const said = (more: Partial<Parameters<typeof aroundOnMap>[0]> = {}) => aroundOnMap({ unitId: "hgj", around: AROUND, unit: "percent", when: WHEN, picked: null, ...more });

  it("tags each unit around in the words of its row, and says which have room", () => {
    expect(said()).toEqual({
      from: "hgj",
      tags: [
        { unitId: "chum", text: "150% at 15:00 · no room", room: false },
        { unitId: "verdun", text: "79% at 15:00 · room for 5", room: true },
        { unitId: "cardio", text: "74% now · room for 4", room: true },
        // No room could be counted: its reading alone, and no figure in place of the room.
        { unitId: "clsc", text: "88% now", room: false },
      ],
      sent: null,
    });
    // A unit with neither a forecast nor a reading has nothing to say on the map.
    const silent = { units: [{ ...AROUND.units[3]!, now: null }] };
    expect(said({ around: silent })).toBeNull();
  });

  it("draws the transfer picked to the unit it is counted to, and no line for anything else", () => {
    expect(said({ picked: OPTIONS.options[0]! })!.sent).toEqual({ to: "verdun", text: "5 patients" });
    // Stretchers opened on the spot go nowhere.
    expect(said({ picked: OPTIONS.options[1]! })!.sent).toBeNull();
    // Before the units around are read, a transfer picked is still drawn.
    expect(said({ around: null, picked: OPTIONS.options[0]! })).toEqual({ from: "hgj", tags: [], sent: { to: "verdun", text: "5 patients" } });
    expect(said({ around: null })).toBeNull();
  });
});

describe("the response options of an alert", () => {
  const cards = (more: Partial<Parameters<typeof optionCards>[0]> = {}) =>
    optionCards({ board: BOARD, options: OPTIONS, decisions: [], forecast: FORECAST, peakAt: PEAK.point.at, unit: "percent", when: WHEN, canPick: true, ...more });

  it("sets each dated action against the peak, soonest first, with what the server counted", () => {
    const list = cards();
    // An action with no delay is not set against the peak.
    expect(list.map((c) => c.name)).toEqual(["Send ambulances elsewhere", "Open overflow stretchers", "Open a closed ward"]);
    expect(list[0]).toMatchObject({ chip: "READY NOW", tone: "ready", counted: "Counted on the forecast · 241% at 15:00 · Patients beyond its stretchers 75", says: null, canPick: true });
    // A transfer goes somewhere: the unit the server counted it to, and for how many.
    expect(list[0]!.sent).toBe("5 patients to Hôpital de Verdun · 6 km, the nearest with room");
    // Nothing else is sent anywhere.
    expect(list.slice(1).map((c) => c.sent)).toEqual([null, null]);
    // In time, and no figure: the server's reason, and nothing to pick.
    expect(list[1]).toMatchObject({ chip: "READY AT 12:15", tone: "later", counted: null, says: "It does not say which measure of a site its size is counted in.", canPick: false });
    // Too late: no figure is shown for it, even if one came back.
    expect(list[2]).toMatchObject({ chip: "TOO LATE", tone: "late", counted: null, canPick: false });
    expect(list[2]!.says).toMatch(/after the peak\.$/);
  });

  it("says no figure while nothing was counted, and offers nothing to pick", () => {
    const list = cards({ options: null });
    expect(list.map((c) => c.counted)).toEqual([null, null, null]);
    expect(list.map((c) => c.sent)).toEqual([null, null, null]);
    expect(list.every((c) => !c.canPick)).toBe(true);
    expect(list[0]).toMatchObject({ chip: "READY NOW", says: null });
  });

  it("does not offer again what was recorded on this very forecast", () => {
    const decided = { action: { key: "divert", name: "Send ambulances elsewhere" }, aimedAt: new Date(PEAK.point.at).toISOString(), stepSeconds: 3600, issuedAt: FORECAST.issuedAt } as ForecastDecision;
    expect(cards({ decisions: [decided] })[0]).toMatchObject({ canPick: false, decided: true });
    // Recorded on a forecast made before this one: its figures have changed, it can be picked again.
    expect(cards({ decisions: [{ ...decided, issuedAt: "2026-12-04T11:29:00.000Z" }] })[0]).toMatchObject({ canPick: true, decided: true });
    // A screen that cannot pick offers none.
    expect(cards({ canPick: false })[0]!.canPick).toBe(false);
  });

  it("says one patient as one, and leaves out a distance the map does not give", () => {
    const one = { ...OPTIONS, options: [{ ...OPTIONS.options[0]!, size: 1, to: { id: "verdun", name: "Hôpital de Verdun", km: null, room: 1, roomOn: "measured" as const } }] };
    expect(cards({ options: one })[0]!.sent).toBe("1 patient to Hôpital de Verdun · the nearest with room");
  });

  it("gives the count of several at once in one line, when there is one", () => {
    expect(togetherSaid(OPTIONS, "percent", WHEN)).toBeNull();
    const both = { ...OPTIONS, together: { of: ["divert", "overflow"], after: { value: 203, low: 160, high: 240 }, follows: [follow(62)], assumed: [] } };
    expect(togetherSaid(both, "percent", WHEN)).toBe("Both together: 203% at 15:00 · Patients beyond its stretchers 62.");
    const three = { ...both, together: { ...both.together, of: ["divert", "overflow", "ward"], follows: [follow(null)] } };
    // A formula that returned no number is left out of the line, not written as zero.
    expect(togetherSaid(three, "percent", WHEN)).toBe("All 3 together: 203% at 15:00.");
    expect(togetherSaid(null, "percent", WHEN)).toBeNull();
  });
});

describe("an alert raised ahead, in the words of the network page", () => {
  // 09:15 in Montréal; the forecast passes 100% at 15:00.
  const AHEAD: FeedAhead = {
    id: "h1",
    unitId: "verdun",
    unitName: "Hôpital de Verdun",
    severity: "critical",
    metric: "occupancy",
    op: ">=",
    threshold: 100,
    crossesAt: "2026-12-04T20:00:00.000Z",
    step: "hour",
    low: 94,
    likely: 104,
    high: 114,
    model: { key: "chronos_2", label: "Chronos-2" },
    issuedAt: "2026-12-04T14:00:00.000Z",
    message: "Forecast: Hôpital de Verdun — 104 %",
    recommendation: "Open the overflow",
    openedAt: "2026-12-04T13:55:00.000Z",
    noticeHours: 6.08,
  };

  it("is counted beside the open alerts on the tab and on the folded panel, and named", () => {
    expect(alertsTab(0)).toBe("Alerts");
    expect(alertsTab(53)).toBe("Alerts · 53");
    expect(alertsTab(53, 2)).toBe("Alerts · 53 · 2 ahead");
    expect(alertsTab(0, 1)).toBe("Alerts · 1 ahead");
    expect(railLabel(53, 2)).toBe("Alerts · 53 · 2 ahead · explorer · layers · views");
    expect(railLabel(0, 0)).toBe("Alerts · explorer · layers · views");
  });

  it("says when the forecast passes the threshold, to the minute, and stops promising an hour once the step runs", () => {
    expect(crossesWhen(AHEAD, NOW, TZ)).toBe("at 15:00, in 5 h 45 min");
    expect(crossesWhen(AHEAD, Date.parse("2026-12-04T20:10:00.000Z"), TZ)).toBe("in the hour running");
    expect(crossesWhen({ ...AHEAD, step: "day" }, Date.parse("2026-12-04T20:10:00.000Z"), TZ)).toBe("today");
    expect(crossesWhen({ ...AHEAD, crossesAt: "" }, NOW, TZ)).toBe("at a time that could not be read");
    expect(aheadLine(AHEAD, NOW, TZ)).toBe("likely past its threshold at 15:00, in 5 h 45 min · Chronos-2");
  });

  it("gives its heading: since when, the notice it gave, the crossing in the rule's own comparison, the range and the model", () => {
    expect(aheadHead(AHEAD, "percent", NOW, TZ)).toEqual({
      raised: "Raised ahead 20 min ago · 6 h 4 min of notice then",
      crosses: "Likely at or past 100% at 15:00, in 5 h 45 min",
      value: "104% · 94% to 114%",
      by: "Chronos-2, forecast made 15 min ago",
    });
    expect(aheadHead({ ...AHEAD, op: "<", threshold: 4 }, "count", NOW, TZ).crosses).toBe("Likely under 4 at 15:00, in 5 h 45 min");
  });

  it("is read by the detail as an alert of its unit, with no rule of a measured alert behind it", () => {
    expect(aheadAsAlert(AHEAD)).toEqual({
      id: "h1",
      unitInstanceId: "verdun",
      ruleId: null,
      severity: "critical",
      metric: "occupancy",
      value: 104,
      message: "Forecast: Hôpital de Verdun — 104 %",
      recommendation: "Open the overflow",
      status: "open",
      createdAt: "2026-12-04T13:55:00.000Z",
    });
  });
});

describe("the action types an alert lists", () => {
  const RULES = [
    { id: "r1", actionKeys: ["divert", "overflow"] },
    { id: "r2", actionKeys: null },
    { id: "r3" },
    { id: "r4", actionKeys: [] },
  ];

  it("are those its rule names, in the order the rule gives them", () => {
    expect(listedBy(RULES, "r1")).toEqual(["divert", "overflow"]);
  });

  it("are every one that applies when the rule names none, is gone, or the alert has no rule", () => {
    expect(listedBy(RULES, "r2")).toBeNull();
    // A rule read from an older server says nothing of a list.
    expect(listedBy(RULES, "r3")).toBeNull();
    expect(listedBy(RULES, "r4")).toBeNull();
    expect(listedBy(RULES, "deleted")).toBeNull();
    expect(listedBy(RULES, null)).toBeNull();
  });
});
