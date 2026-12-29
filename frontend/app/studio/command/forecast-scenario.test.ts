import { describe, expect, it } from "vitest";

import type { CountedScenario, ForecastOption, ForecastOptions, PlacedAction } from "../forecast-models-api";
import type { SupplyRead } from "../supplies-api";
import { refusalOf } from "./forecast-decisions";
import {
  dropIn,
  SCENARIOS_MOST,
  addScenario,
  applyScenario,
  refusedText,
  basisOf,
  compareRows,
  discardScenario,
  keptAs,
  keptRows,
  notOffered,
  offered,
  openKept,
  testAction,
  restsOn,
  changeSaid,
  scenarioActions,
  scenarioChart,
  scenarioTitle,
  setsOf,
  showScenario,
  shownDraft,
  startWhatIf,
  toggleAction,
  firstToDecide,
  placeAction,
  planSummary,
  staffSaid,
  toggleIn,
} from "./forecast-scenario";

const TZ = "America/Toronto";
// 09:15 in Montréal.
const NOW = Date.parse("2026-12-03T14:15:00.000Z");
const AT = "2026-12-03T19:00:00.000Z";

const option = (more: Partial<ForecastOption> & Pick<ForecastOption, "key" | "name">): ForecastOption => ({
  effect: "capacity",
  leadHours: 0,
  inTime: true,
  approver: "",
  size: 5,
  sizeUnit: "patients",
  sizedBy: null,
  changes: { measure: "occupied_stretchers", label: "Stretchers occupied", by: -5 },
  after: { value: 236.6, low: 190.6, high: 280.6 },
  follows: [],
  assumed: ["5 patients, the most this type declares"],
  problem: null,
  ...more,
});

const DIVERT = option({ key: "divert-ambulances", name: "Divert ambulances", effect: "transfer" });
const OVERFLOW = option({
  key: "open-overflow-stretchers",
  name: "Open overflow stretchers",
  leadHours: 3,
  size: 10,
  sizeUnit: "units",
  changes: { measure: "functional_stretchers", label: "Functional stretchers", by: 10 },
  assumed: ["10 units, the most this type declares"],
});
const WARD = option({
  key: "move-up-to-a-ward",
  name: "Move admitted patients up to a ward",
  effect: "release",
  leadHours: 2,
  size: 1,
  sizedBy: { key: "patients_who_can_move_up", label: "Patients who can move up" },
  changes: { measure: "occupied_stretchers", label: "Stretchers occupied", by: -1 },
  assumed: ["1 patient in 3 beyond the stretchers has a bed upstairs"],
});
const STAFF = option({ key: "call-in-staff", name: "Call in staff for the next shift", effect: "unmodelled", leadHours: 12, inTime: false, size: null, sizeUnit: null, changes: null, after: null, assumed: [], problem: "The twin does not hold what it acts on: it is listed with its delay, never with a figure." });
const LATE = option({ key: "open-a-ward", name: "Open a closed ward", leadHours: 8, inTime: false });
const UNDATED = option({ key: "cancel-electives", name: "Cancel elective surgery", leadHours: null, inTime: null });
const OPTIONS = [DIVERT, OVERFLOW, WARD, STAFF, LATE, UNDATED];

const step = (at: string, before: number, after: number, ready: string[]) => ({ at, before: { value: before, low: before - 40, high: before + 40 }, after: { value: after, low: after - 40, high: after + 40 }, ready });
const COUNTED_A: CountedScenario = {
  of: ["divert-ambulances", "open-overflow-stretchers"],
  left: [],
  after: { value: 199, low: 160.3, high: 236 },
  follows: [
    { key: "patients_beyond", label: "Patients beyond its stretchers", value: 62, low: 38, high: 86, problem: null },
    { key: "nurses_needed", label: "Nurses needed, evening shift", value: null, low: null, high: null, problem: "It reads a measure this site does not have." },
  ],
  assumed: ["5 patients, the most this type declares", "10 units, the most this type declares"],
  steps: [
    step("2026-12-03T14:00:00.000Z", 192, 182.6, ["divert-ambulances"]),
    step("2026-12-03T17:00:00.000Z", 228, 218.6, ["divert-ambulances"]),
    step("2026-12-03T18:00:00.000Z", 240, 194, ["divert-ambulances", "open-overflow-stretchers"]),
    step(AT, 246, 199, ["divert-ambulances", "open-overflow-stretchers"]),
  ],
  problem: null,
};
const counted = (scenarios: CountedScenario[]): ForecastOptions => ({
  before: { value: 246, low: 200, high: 290, follows: [{ key: "patients_beyond", label: "Patients beyond its stretchers", value: 77, low: 53, high: 101, problem: null }] },
  options: OPTIONS,
  together: null,
  scenarios,
  problem: null,
});
const EMPTY: CountedScenario = { of: [], left: [], after: null, follows: [], assumed: [], steps: [], problem: null };

describe("the scenarios a person builds", () => {
  it("starts with one empty scenario, and adds or takes out an action of the one on screen", () => {
    let w = startWhatIf();
    expect(w).toEqual({ drafts: [{ id: "s1", actions: [] }], shown: "s1" });
    w = toggleAction(toggleAction(w, "divert-ambulances"), "open-overflow-stretchers");
    expect(shownDraft(w).actions).toEqual(["divert-ambulances", "open-overflow-stretchers"]);
    expect(shownDraft(toggleAction(w, "divert-ambulances")).actions).toEqual(["open-overflow-stretchers"]);
    expect(setsOf(w)).toEqual([["divert-ambulances", "open-overflow-stretchers"]]);
  });

  it("a new scenario starts from the one on screen, and no more are built than the server counts", () => {
    let w = toggleAction(startWhatIf(), "divert-ambulances");
    w = addScenario(w);
    expect(w.shown).toBe("s2");
    expect(w.drafts[1]!.actions).toEqual(["divert-ambulances"]);
    // The copy is its own list: changing B leaves A as it was.
    w = toggleAction(w, "move-up-to-a-ward");
    expect(setsOf(w)).toEqual([["divert-ambulances"], ["divert-ambulances", "move-up-to-a-ward"]]);
    for (let i = 0; i < 10; i += 1) w = addScenario(w);
    expect(w.drafts).toHaveLength(SCENARIOS_MOST);
    expect(new Set(w.drafts.map((d) => d.id)).size).toBe(SCENARIOS_MOST);
  });

  it("discarding shows the one before, and the last one left is emptied rather than removed", () => {
    let w = addScenario(addScenario(toggleAction(startWhatIf(), "divert-ambulances")));
    expect(w.shown).toBe("s3");
    w = discardScenario(w, "s3");
    expect([w.drafts.map((d) => d.id), w.shown]).toEqual([["s1", "s2"], "s2"]);
    // Discarding one that is not on screen leaves the screen where it is.
    w = discardScenario(w, "s1");
    expect([w.drafts.map((d) => d.id), w.shown]).toEqual([["s2"], "s2"]);
    expect(discardScenario(w, "s2")).toEqual(startWhatIf());
    expect(showScenario(startWhatIf(), "nowhere").shown).toBe("s1");
  });

  it("is named by its place and its actions", () => {
    expect(scenarioTitle(0, { id: "s1", actions: [] }, OPTIONS)).toBe("A · no action yet");
    expect(scenarioTitle(0, { id: "s1", actions: ["divert-ambulances", "open-overflow-stretchers"] }, OPTIONS)).toBe("A · Divert ambulances and Open overflow stretchers");
    expect(scenarioTitle(1, { id: "s2", actions: ["divert-ambulances", "open-overflow-stretchers", "move-up-to-a-ward"] }, OPTIONS)).toBe("B · Divert ambulances and 2 more");
    // An action that left the list keeps its key rather than a made-up name.
    expect(scenarioTitle(2, { id: "s3", actions: ["close-a-ward"] }, OPTIONS)).toBe("C · close-a-ward");
  });
});

describe("what the panel says of a scenario", () => {
  it("lists each action with when it is ready, its size and where the size comes from", () => {
    expect(changeSaid({ changes: null, sizeUnit: "people", adds: { supply: "n", label: "Nurses needed", kind: "staff", by: 3, every: false } })).toBe("3 people for “Nurses needed”, on the shift furthest short");
    expect(changeSaid({ changes: null, sizeUnit: "units", adds: { supply: "g", label: "Gowns", kind: "stock", by: 500, every: false } })).toBe("500 brought to “Gowns”");
    const rows = scenarioActions({ id: "s1", actions: ["divert-ambulances", "open-overflow-stretchers", "move-up-to-a-ward"] }, OPTIONS, COUNTED_A, NOW, TZ);
    expect(rows.map((r) => [r.name, r.ready, r.atOnce, r.says])).toEqual([
      ["Divert ambulances", "Ready now", true, "5 patients taken from “Stretchers occupied”"],
      ["Open overflow stretchers", "Ready at 12:15", false, "10 units added to “Functional stretchers”"],
      ["Move admitted patients up to a ward", "Ready at 11:15", false, "1 patient taken from “Stretchers occupied”"],
    ]);
    // A declared size is assumed; a size a function gave is computed, with what that function assumed.
    expect(rows[0]!.basis).toEqual([{ kind: "assumed", text: "Assumed · 5 patients, the most this type declares" }]);
    expect(rows[2]!.basis).toEqual([
      { kind: "computed", text: "Computed · function “Patients who can move up”" },
      { kind: "assumed", text: "Assumed · 1 patient in 3 beyond the stretchers has a bed upstairs" },
    ]);
    expect(basisOf(OVERFLOW)).toHaveLength(1);
  });

  it("keeps an action the server left out in the list, with why", () => {
    const left: CountedScenario = { ...COUNTED_A, of: ["divert-ambulances"], left: [{ key: "open-a-ward", name: "Open a closed ward", why: "It needs 8 h once it is decided: too late for that instant." }] };
    const rows = scenarioActions({ id: "s1", actions: ["divert-ambulances", "open-a-ward", "close-a-ward", "call-in-staff"] }, OPTIONS, left, NOW, TZ);
    expect(rows.map((r) => [r.name, r.ready, r.left])).toEqual([
      ["Divert ambulances", "Ready now", null],
      ["Open a closed ward", null, "It needs 8 h once it is decided: too late for that instant."],
      ["close-a-ward", null, "It is no longer in this project's list, or it does not apply at this site."],
      ["Call in staff for the next shift", null, "The twin does not hold what it acts on: it is listed with its delay, never with a figure."],
    ]);
  });

  it("offers what has a figure and is ready in time, and says why the rest is not offered", () => {
    const draft = { id: "s1", actions: ["divert-ambulances"] };
    expect(offered(draft, OPTIONS).map((o) => o.key)).toEqual(["open-overflow-stretchers", "move-up-to-a-ward"]);
    expect(notOffered(draft, OPTIONS, NOW, TZ)).toEqual([
      { key: "call-in-staff", name: "Call in staff for the next shift", why: "The twin does not hold what it acts on: it is listed with its delay, never with a figure." },
      { key: "open-a-ward", name: "Open a closed ward", why: "Ready at 17:15, too late for this peak." },
      { key: "cancel-electives", name: "Cancel elective surgery", why: "It declares no delay, so it cannot be set against the peak." },
    ]);
  });

  it("compares the forecast with each scenario, in the order they were built", () => {
    const w = { drafts: [{ id: "s1", actions: ["divert-ambulances", "open-overflow-stretchers"] }, { id: "s2", actions: [] }, { id: "s3", actions: ["open-a-ward"] }, { id: "s4", actions: ["divert-ambulances"] }], shown: "s1" };
    const lateOnly: CountedScenario = { ...EMPTY, left: [{ key: "open-a-ward", name: "Open a closed ward", why: "Too late." }] };
    const refused: CountedScenario = { ...EMPTY, problem: "It would leave nothing for “Stretcher occupancy” to be counted over at Hôpital général juif." };
    const rows = compareRows(w, counted([COUNTED_A, EMPTY, lateOnly, refused]), "percent");
    expect(rows.map((r) => [r.id, r.label, r.value, r.note])).toEqual([
      [null, "Nothing done", "246%", null],
      ["s1", "A · Divert ambulances and Open overflow stretchers", "199%", null],
      ["s2", "B · no action yet", "246%", "No action yet: it is the forecast."],
      ["s3", "C · Open a closed ward", "246%", "None of its actions is counted: it is the forecast."],
      ["s4", "D · Divert ambulances", "", "It would leave nothing for “Stretcher occupancy” to be counted over at Hôpital général juif."],
    ]);
    // A formula with no figure is left out rather than shown empty.
    expect(rows[0]!.follows).toEqual([{ label: "Patients beyond its stretchers", value: "77" }]);
    expect(rows[1]!.follows).toEqual([{ label: "Patients beyond its stretchers", value: "62" }]);
    // A scenario the answer does not hold yet is being counted, and one left partly out says how much.
    expect(compareRows(w, counted([COUNTED_A]), "percent")[2]!.note).toBe("Being counted.");
    const partly = compareRows({ drafts: [w.drafts[0]!], shown: "s1" }, counted([{ ...COUNTED_A, left: [{ key: "x", name: "X", why: "Too late." }] }]), "percent");
    expect(partly[1]!.note).toBe("1 of its actions is not counted.");
    // Without a forecast there is nothing to compare.
    expect(compareRows(w, { ...counted([]), before: null }, "percent")).toEqual([]);
  });

  it("says what the figures rest on, action by action", () => {
    expect(restsOn(COUNTED_A, OPTIONS)).toEqual([
      { key: "divert-ambulances", text: "Divert ambulances: 5 patients taken from “Stretchers occupied”", basis: [{ kind: "assumed", text: "Assumed · 5 patients, the most this type declares" }] },
      { key: "open-overflow-stretchers", text: "Open overflow stretchers: 10 units added to “Functional stretchers”", basis: [{ kind: "assumed", text: "Assumed · 10 units, the most this type declares" }] },
    ]);
  });
});

describe("the chart of a scenario against the forecast", () => {
  it("draws both lines on one scale that holds the threshold, and marks where an action starts to count", () => {
    const chart = scenarioChart({ steps: COUNTED_A.steps, at: AT, threshold: 100, now: NOW, timeZone: TZ })!;
    expect(chart.before.split(" ")).toHaveLength(4);
    expect(chart.after.split(" ")).toHaveLength(4);
    // The threshold is the lowest value: it sits at the bottom of the plot, the forecast's highest at the top.
    expect(chart.thresholdY).toBeCloseTo(112);
    expect(chart.aim!.beforeY).toBeCloseTo(14);
    expect(chart.aim!.afterY).toBeGreaterThan(chart.aim!.beforeY);
    expect(chart.aim!.x).toBeCloseTo(308);
    // The ambulances count from the first step: only the stretchers start later, at 13:00.
    expect(chart.starts).toEqual([{ x: expect.closeTo(248, 0), label: "13:00" }]);
  });

  it("draws nothing without two steps, and no threshold when the measure has none", () => {
    expect(scenarioChart({ steps: COUNTED_A.steps.slice(0, 1), at: AT, threshold: 100, now: NOW })).toBeNull();
    const chart = scenarioChart({ steps: COUNTED_A.steps, at: "2026-12-04T00:00:00.000Z", threshold: null, now: NOW, timeZone: TZ })!;
    expect([chart.thresholdY, chart.aim]).toEqual([null, null]);
  });
});

describe("applying a scenario", () => {
  const refused = (code: string, message: string) => Object.assign(new Error(message), { code });

  it("records each action in turn, and goes on past one the server refuses", async () => {
    const asked: string[] = [];
    const out = await applyScenario(
      ["divert-ambulances", "open-overflow-stretchers", "move-up-to-a-ward"],
      async (key) => {
        asked.push(key);
        if (key === "open-overflow-stretchers") throw refused("ALREADY_DECIDED", "“Open overflow stretchers” is already recorded for that instant on this forecast.");
      },
      refusalOf,
    );
    expect(asked).toEqual(["divert-ambulances", "open-overflow-stretchers", "move-up-to-a-ward"]);
    expect(out).toEqual({
      recorded: ["divert-ambulances", "move-up-to-a-ward"],
      refused: [{ key: "open-overflow-stretchers", says: "“Open overflow stretchers” is already recorded for that instant on this forecast." }],
      again: false,
    });
    const name = (key: string) => OPTIONS.find((o) => o.key === key)?.name ?? key;
    expect(refusedText(out, name)).toEqual(["Not recorded, Open overflow stretchers: “Open overflow stretchers” is already recorded for that instant on this forecast."]);
    expect(refusedText({ recorded: ["a"], refused: [], again: false }, name)).toEqual([]);
  });

  it("stops when the model has forecast since: the rest would be recorded on figures nobody saw", async () => {
    const asked: string[] = [];
    const out = await applyScenario(
      ["divert-ambulances", "open-overflow-stretchers", "move-up-to-a-ward"],
      async (key) => {
        asked.push(key);
        if (key === "open-overflow-stretchers") throw refused("FORECAST_MADE_AGAIN", "The model has forecast again since.");
      },
      refusalOf,
    );
    expect(asked).toEqual(["divert-ambulances", "open-overflow-stretchers"]);
    expect([out.recorded, out.again]).toEqual([["divert-ambulances"], true]);
    expect(refusedText(out, (k) => k)).toEqual(["Not recorded, open-overflow-stretchers: The model has forecast again since.", "The model has forecast since: the rest was not recorded. Read the new figures, then decide."]);
  });
});

describe("a scenario kept on the server", () => {
  const kept = (id: string, keys: string[], more: { keptBy?: string | null; keptAt?: string } = {}) => ({
    id,
    actions: keys.map((key) => ({ key, name: `Name of ${key}` })),
    keptBy: more.keptBy ?? null,
    keptAt: more.keptAt ?? "2026-12-03T14:15:00.000Z",
  });

  it("opens in the scenario on screen while that one is still empty", () => {
    expect(openKept(startWhatIf(), ["a", "b"])).toEqual({ drafts: [{ id: "s1", actions: ["a", "b"] }], shown: "s1" });
  });

  it("opens in a new scenario when the one on screen holds something, and shows it", () => {
    const w = toggleAction(startWhatIf(), "x");
    expect(openKept(w, ["a"])).toEqual({ drafts: [{ id: "s1", actions: ["x"] }, { id: "s2", actions: ["a"] }], shown: "s2" });
  });

  it("takes the place of the one on screen when the page holds as many as the server counts", () => {
    let w = toggleAction(startWhatIf(), "x");
    for (let i = 1; i < SCENARIOS_MOST; i += 1) w = addScenario(w);
    const opened = openKept(w, ["a"]);
    expect(opened.drafts).toHaveLength(SCENARIOS_MOST);
    expect(shownDraft(opened).actions).toEqual(["a"]);
  });

  it("is the scenario on screen only when it holds the same actions in the same order", () => {
    const list = [kept("k1", ["a", "b"]), kept("k2", ["b"])];
    expect(keptAs({ id: "s1", actions: ["a", "b"] }, list)?.id).toBe("k1");
    expect(keptAs({ id: "s1", actions: ["b", "a"] }, list)).toBeNull();
    expect(keptAs({ id: "s1", actions: [] }, list)).toBeNull();
  });

  it("is listed by the names its actions had, with when it was kept and by whom, and no figure", () => {
    const now = Date.parse("2026-12-03T16:00:00.000Z");
    const rows = keptRows([kept("k1", ["a", "b"], { keptBy: "A person" }), kept("k2", ["b"], { keptAt: "2026-12-01T14:15:00.000Z" })], { id: "s1", actions: ["b"] }, now, "America/Toronto");
    expect(rows).toEqual([
      { id: "k1", title: "Name of a + Name of b", when: "Kept at 09:15 by A person", shown: false },
      { id: "k2", title: "Name of b", when: "Kept Tue 09:15", shown: true },
    ]);
  });
});

describe("a plan placed in time", () => {
  const H = 3_600_000;
  const steps = [0, 1, 2, 3].map((i) => ({ at: new Date(NOW + i * H).toISOString(), before: { value: [120, 130, 110, 90][i]!, low: 0, high: 0 }, after: { value: [120, 95, 80, 60][i]!, low: 0, high: 0 }, ready: [] }));
  it("is asked of the server by the hours of each action, and forgets them when it is taken out", () => {
    let w = toggleAction(toggleAction(startWhatIf(), "divert"), "open");
    w = placeAction(w, "open", { from: 10 * H, until: 12 * H });
    expect(setsOf(w)).toEqual([["divert", "open@600~720"]]);
    expect(setsOf(placeAction(w, "open", { from: 10 * H, until: null }))).toEqual([["divert", "open@600"]]);
    // A new scenario starts from the one on screen, hours included.
    expect(setsOf(addScenario(w))[1]).toEqual(["divert", "open@600~720"]);
    expect(setsOf(placeAction(w, "open", null))).toEqual([["divert", "open"]]);
    expect(setsOf(toggleAction(toggleAction(w, "open"), "open"))).toEqual([["divert", "open"]]);
    // Only an action of the scenario can be placed.
    expect(placeAction(w, "gone", { from: 0, until: null })).toBe(w);
  });
  it("takes an action too slow for the peak when the forecast goes further, and places it where it can be ready", () => {
    const slow = { key: "ward", name: "Open a ward", problem: null, inTime: false, leadHours: 8 } as unknown as ForecastOption;
    const draft = { id: "s1", actions: [] };
    expect([offered(draft, [slow]).length, offered(draft, [slow], NOW, NOW + 24 * H).length, offered(draft, [slow], NOW, NOW + 6 * H).length]).toEqual([0, 1, 0]);
    expect([notOffered(draft, [slow], NOW, TZ).length, notOffered(draft, [slow], NOW, TZ, NOW + 24 * H).length]).toEqual([1, 0]);
    const w = toggleIn(startWhatIf(), "ward", [slow], NOW);
    expect(shownDraft(w).placed).toEqual({ ward: { from: NOW + 8 * H, until: null } });
    expect(shownDraft(toggleIn(w, "ward", [slow], NOW)).actions).toEqual([]);
    expect(shownDraft(toggleIn(startWhatIf(), "ward", [{ ...slow, inTime: true }], NOW)).placed).toBeUndefined();
  });
  it("is summed over every hour ahead: the time past the threshold, and the worst hour left", () => {
    expect(planSummary(steps, { op: ">", threshold: 100 })).toEqual({ past: { before: 3, after: 1 }, worst: { before: { at: NOW + H, value: 130 }, after: { at: NOW, value: 120 } } });
    expect(planSummary(steps, null)!.past).toBeNull();
    expect(planSummary([], null)).toBeNull();
  });
  const placed = (over: Partial<PlacedAction> = {}): PlacedAction => ({ key: "open", name: "Open stretchers", from: new Date(NOW + 5 * H).toISOString(), until: new Date(NOW + 9 * H).toISOString(), decideBy: new Date(NOW + 2 * H).toISOString(), atInstant: true, stated: null, uses: [{ supply: "nurses", amount: 2 }], ...over });
  it("says what has to be decided first, and by when", () => {
    expect(firstToDecide([placed(), placed({ name: "Divert", decideBy: new Date(NOW).toISOString() })], NOW, TZ)).toBe("Divert: to be decided now");
    expect(firstToDecide([placed()], NOW, TZ)).toMatch(/^Open stretchers: decide by \d\d:\d\d$/);
    expect(firstToDecide(undefined, NOW)).toBeNull();
    // Of a moment that is over, it is said as it would have been.
    expect(firstToDecide([placed()], NOW, TZ, true)).toMatch(/^Open stretchers: had to be decided by \d\d:\d\d$/);
    expect(compareRows(startWhatIf(), counted([EMPTY]), "percent", true).map((r) => [r.label, r.note])).toEqual([["What happened", null], ["A · no action yet", "No action yet: it is what happened."]]);
  });
  it("checks the staff an action takes against what is planned, and says when nobody gave it", () => {
    const shift = (from: number, short: number | null) => ({ shift: "evening", from: new Date(NOW + from * H).toISOString(), to: new Date(NOW + (from + 8) * H).toISOString(), need: {}, have: short === null ? null : 5, added: 0, short: short === null ? null : { value: short, low: 0, high: 0 } });
    const supply = (shifts: unknown[], has: unknown = {}) => [{ key: "nurses", label: "Nurses", has, problem: null, shifts }] as unknown as SupplyRead[];
    const say = (supplies: SupplyRead[] | undefined) => staffSaid(placed(), supplies, NOW, TZ).map((s) => [s.state, s.text]);
    expect(say(supply([shift(0, 0), shift(8, 3), shift(16, 9)]))).toEqual([["short", expect.stringMatching(/^Takes 2 of “Nurses”\. 3 short on the evening shift from .+, with this plan\.$/)]]);
    expect(say(supply([shift(0, 0), shift(8, 0)]))).toEqual([["covered", "Takes 2 of “Nurses”. Enough are planned on every shift it touches."]]);
    // With no figure there is nothing to check, and it is not said to be fine.
    for (const none of [undefined, supply([shift(0, 0)], null)]) expect(say(none)[0]).toEqual(["unchecked", expect.stringMatching(/Not checked: nobody said how many are planned\.$/)]);
    expect(staffSaid(placed({ uses: [] }), undefined, NOW)).toEqual([]);
  });
});

describe("an action let go over the timeline", () => {
  const HOUR = 3_600_000;
  const options = [{ key: "open", leadHours: 3 }];
  it("is added at the hour it is dropped at, on the quarter hour, never before it can be ready", () => {
    const w = dropIn(startWhatIf(), "open", NOW + 10 * HOUR + 4 * 60_000, options, NOW);
    expect(shownDraft(w).actions).toEqual(["open"]);
    expect(shownDraft(w).placed!.open).toEqual({ from: Math.round((NOW + 10 * HOUR + 4 * 60_000) / 900_000) * 900_000, until: null });
    expect(shownDraft(dropIn(startWhatIf(), "open", NOW, options, NOW)).placed!.open!.from).toBe(NOW + 3 * HOUR);
  });
  it("moves one that is there already, and keeps its end while it still comes after", () => {
    const w = placeAction(toggleAction(startWhatIf(), "open"), "open", { from: NOW + 4 * HOUR, until: NOW + 12 * HOUR });
    expect(shownDraft(dropIn(w, "open", NOW + 6 * HOUR, options, NOW)).placed!.open!.until).toBe(NOW + 12 * HOUR);
    expect(shownDraft(dropIn(w, "open", NOW + 20 * HOUR, options, NOW)).placed!.open!.until).toBeNull();
    expect(shownDraft(dropIn(w, "open", NOW + 6 * HOUR, options, NOW)).actions).toEqual(["open"]);
  });
});

describe("testing by hand what was picked in the panel of a site", () => {
  it("sets it in an empty scenario, shows it again, and never touches a scenario being built", () => {
    const first = testAction(startWhatIf(), "beds");
    expect(first.drafts.map((d) => d.actions)).toEqual([["beds"]]);
    expect(testAction(first, "beds")).toEqual(first);
    expect(testAction(first, null)).toBe(first);
    const second = testAction(toggleAction(first, "ward"), "divert");
    expect(second.drafts.map((d) => d.actions)).toEqual([["beds", "ward"], ["divert"]]);
    expect(shownDraft(second).actions).toEqual(["divert"]);
  });
});
