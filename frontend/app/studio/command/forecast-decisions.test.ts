import { describe, expect, it } from "vitest";

import type { ActionType } from "../analyst-api";
import type { ForecastDecision } from "../forecast-models-api";
import { BESIDE_NOT_SUBTRACTED, OTHER_ROWS, decidedFor, decisionLanes, decisionSteps, decisionsOf, lanesText, moreText, partDecided, refusalOf, timelinePlan } from "./forecast-decisions";
import type { SiteLevers } from "./site-levers";

const TZ = "America/Toronto";
// 09:10 in Montréal.
const NOW = Date.parse("2026-12-03T14:10:00.000Z");
const HOUR = 3_600_000;

const decision = (more: Partial<ForecastDecision> = {}): ForecastDecision => ({
  id: "d-1",
  unit: { id: "u-1", name: "Hôpital général juif" },
  metric: { key: "occupancy", label: "Stretcher occupancy", unit: "percent" },
  aimedAt: "2026-12-03T20:00:00.000Z",
  stepSeconds: 3600,
  model: "Chronos-2",
  issuedAt: "2026-12-03T13:26:00.000Z",
  action: { key: "open-stretchers", name: "Open overflow stretchers", approver: "Head nurse on duty", leadHours: 3 },
  counted: {
    before: { value: 260, low: 240, high: 280, follows: [] },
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
      after: { value: 218.7, low: 201.9, high: 235.6 },
      follows: [],
      assumed: ["10 units, the most this type declares"],
      problem: null,
    },
  },
  note: null,
  decidedBy: "A person",
  decidedAt: "2026-12-03T14:05:00.000Z",
  readyAt: "2026-12-03T17:05:00.000Z",
  measured: null,
  ...more,
});

describe("what happens once a decision is recorded", () => {
  const said = (steps: ReturnType<typeof decisionSteps>) => steps.map((s) => [s.label, s.value, s.state]);

  it("follows what adds staff for what it adds, and says who has to change the figure", () => {
    const call = decision();
    call.counted = { ...call.counted, option: { ...call.counted.option, changes: null, after: { value: 260, low: 240, high: 280 }, adds: { supply: "nurses", label: "Nurses needed", kind: "staff", by: 3, every: false } } };
    // The peak is left as it is: nothing is said to be expected of it.
    expect(said(decisionSteps([call], NOW, { timeZone: TZ })).slice(2)).toEqual([
      ["Should be in place", "at 12:05", "ahead"],
      ["Adds", "3 people for “Nurses needed”", "ahead"],
      ["Then change what there is", "nothing here knows whether it came", "ahead"],
    ]);
  });
  it("says who decided and when, that a person starts it, when it should be in place, and what is expected at the peak", () => {
    expect(said(decisionSteps([decision()], NOW, { timeZone: TZ }))).toEqual([
      ["Decided", "at 09:05 by A person", "done"],
      ["Start it with your team", `approval: ${decision().action.approver}`, "now"],
      ["Should be in place", "at 12:05", "ahead"],
      ["Peak at 15:00", "260% → 219% expected, 202% to 236%", "ahead"],
      ["Measured", "shown here after the peak", "ahead"],
    ]);
    // No approver declared: what the page does not do is said instead. An account that is gone leaves no name.
    const alone = decision({ decidedBy: null });
    alone.action = { ...alone.action, approver: "" };
    expect(said(decisionSteps([alone], NOW, { timeZone: TZ })).slice(0, 2)).toEqual([
      ["Decided", "at 09:05", "done"],
      ["Start it with your team", "nothing is sent from here", "now"],
    ]);
  });

  it("marks done only what it knows: past its hour an action is not said to have been started, nor in place", () => {
    const later = Date.parse("2026-12-03T20:30:00.000Z");
    const steps = decisionSteps([decision({ measured: { value: 231.4, recordedAt: "2026-12-03T19:42:00.000Z" } })], later, { timeZone: TZ });
    expect(steps.map((s) => s.state)).toEqual(["done", "passed", "passed", "passed", "done"]);
    expect(steps[2]!.label).toBe("Should be in place");
    // What was measured stands beside what was expected, and no difference is written.
    expect(steps[4]!.value).toBe("231%, read at 14:42");
    expect(BESIDE_NOT_SUBTRACTED).toBe("What was measured is set beside what was expected, not subtracted from it: a change measured after a decision is not its effect.");
    expect(steps.map((s) => s.value).join(" ")).not.toMatch(/\b(gap|difference|less than|more than|points? (above|below))\b/i);
    // The instant came and the twin kept nothing, or kept that the measure had no value: said, not filled in.
    expect(decisionSteps([decision()], later, { timeZone: TZ })[4]).toMatchObject({ value: "no reading was kept", state: "passed" });
    expect(decisionSteps([decision({ measured: { value: null, recordedAt: "2026-12-03T19:42:00.000Z" } })], later, { timeZone: TZ })[4]!.value).toBe("the measure had no value then");
    // The peak has just come: the page reads the decisions again within minutes, and says nothing is missing before that.
    expect(decisionSteps([decision()], Date.parse("2026-12-03T20:02:00.000Z"), { timeZone: TZ })[4]).toMatchObject({ value: "being read", state: "ahead" });
  });

  it("does not tick a reading older than the decision: the feed had stopped, or the peak was already running", () => {
    const later = Date.parse("2026-12-03T20:30:00.000Z");
    const old = decision({ measured: { value: 231.4, recordedAt: "2026-12-03T13:00:00.000Z" } });
    expect(decisionSteps([old], later, { timeZone: TZ })[4]).toMatchObject({ value: "231%, read at 08:00, before the decision", state: "passed" });
  });

  it("keeps an action that is ready at once to start until its peak, or for an hour when the peak is running", () => {
    const atOnce = decision({ readyAt: "2026-12-03T14:05:00.000Z" });
    const start = (d: ReturnType<typeof decision>, at: string) => decisionSteps([d], Date.parse(at), { timeZone: TZ })[1]!.state;
    expect([start(atOnce, "2026-12-03T14:06:00.000Z"), start(atOnce, "2026-12-03T19:59:00.000Z"), start(atOnce, "2026-12-03T20:30:00.000Z")]).toEqual(["now", "now", "passed"]);
    const running = decision({ aimedAt: "2026-12-03T14:00:00.000Z", readyAt: "2026-12-03T14:05:00.000Z" });
    expect([start(running, "2026-12-03T14:06:00.000Z"), start(running, "2026-12-03T15:06:00.000Z")]).toEqual(["now", "passed"]);
  });

  it("follows the decisions of one scenario together, first ready first, and adds up no figure of its own", () => {
    const divert = decision({ id: "d2", readyAt: "2026-12-03T14:05:00.000Z" });
    divert.action = { ...divert.action, key: "divert", name: "Divert ambulances", approver: "" };
    const both = decisionSteps([decision(), divert], NOW, { expected: { before: "260%", after: "199%", range: "180% to 214%" }, timeZone: TZ });
    expect(both.map((s) => s.label)).toEqual(["Decided", "Start it with your team", "Divert ambulances", "Open overflow stretchers", "Peak at 15:00", "Measured"]);
    expect([both[2]!.value, both[3]!.value, both[4]!.value]).toEqual(["due at once", "due at 12:05", "260% → 199% expected, 180% to 214%"]);
    // One of several taken for the same peak says its figure is its own.
    expect(decisionSteps([decision()], NOW, { amongOthers: true, timeZone: TZ })[3]!.value).toBe("260% → 219% expected with it alone, 202% to 236%");
    // Only part of the scenario was recorded: nothing counted says what that part would give.
    expect(decisionSteps([decision(), divert], NOW, { timeZone: TZ })[4]!.value).toBe("");
    expect(decisionSteps([], NOW, { timeZone: TZ })).toEqual([]);
  });

  it("gives each hour with the name that goes with it when a scenario was decided in two goes", () => {
    const ann = decision({ decidedBy: "Ann", decidedAt: "2026-12-03T14:00:00.000Z", readyAt: "2026-12-03T15:00:00.000Z" });
    const bob = decision({ id: "d2", decidedBy: "Bob", decidedAt: "2026-12-03T16:00:00.000Z", readyAt: "2026-12-03T16:00:00.000Z" });
    bob.action = { ...bob.action, key: "divert", name: "Divert ambulances" };
    const steps = decisionSteps([bob, ann], Date.parse("2026-12-03T16:05:00.000Z"), { timeZone: TZ });
    expect(steps[0]!.value).toBe("at 09:00 by Ann, at 11:00 by Bob");
    // "At once" is said of the one that was, and not of one whose hour came before the second was taken.
    expect([steps[2]!.value, steps[3]!.value]).toEqual(["due at 10:00", "due at once"]);
  });

  it("parts the actions of a scenario between what is recorded for its peak and what is left", () => {
    const at = Date.parse("2026-12-03T20:00:00.000Z");
    expect(partDecided(["divert", "open-stretchers"], [decision()], at)).toEqual({ recorded: [decision()], left: ["divert"] });
    // Another peak is another decision: nothing is recorded for it.
    expect(partDecided(["open-stretchers"], [decision()], at + 2 * HOUR)).toEqual({ recorded: [], left: ["open-stretchers"] });
    expect(partDecided([], [decision()], at)).toEqual({ recorded: [], left: [] });
  });

  it("keeps the decisions of the measure asked for, and of no other", () => {
    const all = [decision(), decision({ id: "d-2", metric: { key: "waiting", label: "Waiting to be seen", unit: "count" } })];
    expect(decisionsOf(all, "occupancy").map((d) => d.id)).toEqual(["d-1"]);
    expect(decisionsOf(all, "stay")).toEqual([]);
    expect(decisionsOf(null, "occupancy")).toEqual([]);
  });
});

describe("what the page gives the timeline for the measure it draws", () => {
  // Hourly, from 09:00 in Montréal: 150% now, rising to 260% at 15:00, then back down. The threshold is 100%.
  const LIKELY = [150, 170, 190, 210, 230, 250, 260, 240, 220];
  const FORECAST = { origin: "2026-12-03T14:00:00.000Z", step: "hour" as const, low: LIKELY.map((v) => v - 20), likely: LIKELY, high: LIKELY.map((v) => v + 20) };
  const RULE = { metric: "occupancy", op: ">" as const, threshold: 100 };
  const type = (key: string, name: string, leadHours: number | null): ActionType =>
    ({ key, name, description: "", effect: "capacity", bounds: {}, leadHours, firstRunDay: null, sizedBy: null, runs: true, approver: "", active: true, builtIn: false, declared: true, missing: null }) as unknown as ActionType;
  const LEVERS: SiteLevers = {
    state: "read",
    types: [type("staff", "Call in staff", 12), type("overflow", "Open overflow stretchers", 3), type("divert", "Divert ambulances", 0), type("ward", "Move patients up", null)],
  };
  const PEAK_AT = Date.parse("2026-12-03T20:00:00.000Z");

  it("gives the peak, the action picked and the others that would be ready before it, soonest first", () => {
    const plan = timelinePlan({ forecast: FORECAST, rule: RULE, levers: LEVERS, picked: "overflow", decisions: [decision()], now: NOW });
    expect(plan.peak).toEqual({ at: PEAK_AT, stepMs: HOUR });
    expect(plan.picked).toEqual({ key: "overflow", name: "Open overflow stretchers", readyAt: NOW + 3 * HOUR, leadMs: 3 * HOUR, decideBy: PEAK_AT - 3 * HOUR });
    // Twelve hours is past the peak, and a type with no delay cannot be set against it: neither is given.
    expect(plan.others).toEqual([{ key: "divert", name: "Divert ambulances", readyAt: NOW, leadMs: 0, decideBy: PEAK_AT }]);
    expect(plan.decisions.map((d) => d.id)).toEqual(["d-1"]);
    // Nothing picked: all that would be ready are the others.
    expect(timelinePlan({ forecast: FORECAST, rule: RULE, levers: LEVERS, picked: null, decisions: [], now: NOW }).others.map((o) => o.key)).toEqual(["divert", "overflow"]);
    // A daily forecast holds its instant for a day.
    expect(timelinePlan({ forecast: { ...FORECAST, step: "day" }, rule: RULE, levers: LEVERS, picked: null, decisions: [], now: NOW }).peak!.stepMs).toBe(24 * HOUR);
  });

  it("draws the forecast with the action picked, step by step, and only while it is picked and counted", () => {
    const steps = [{ at: new Date(NOW).toISOString(), after: { value: 250 } }, { at: new Date(NOW + HOUR).toISOString(), after: { value: 219 } }];
    const plan = (over: { picked: string | null; pickedSteps?: typeof steps | null }) => timelinePlan({ forecast: FORECAST, rule: RULE, levers: LEVERS, decisions: [], now: NOW, ...over });
    expect(plan({ picked: "divert", pickedSteps: steps }).curve).toEqual({ stepMs: HOUR, points: [{ at: NOW, value: 250 }, { at: NOW + HOUR, value: 219 }] });
    expect(plan({ picked: "divert", pickedSteps: null }).curve).toBeUndefined();
    expect(plan({ picked: null, pickedSteps: steps }).curve).toBeUndefined();
    // Too late for the peak, it is not picked: no line is drawn for it.
    expect(plan({ picked: "staff", pickedSteps: steps }).curve).toBeUndefined();
  });

  it("in Scenario mode gives the actions of the scenario on screen, in the order they were added, and no pick", () => {
    const plan = timelinePlan({ forecast: FORECAST, rule: RULE, levers: LEVERS, picked: "divert", decisions: [decision()], scenario: { letter: "B", actions: ["overflow", "divert", "staff", "ward", "gone"] }, now: NOW });
    expect(plan.scenario).toBe("B");
    expect(plan.picked).toBeNull();
    // Too late, without a delay, or no longer in the list: not drawn. The panel says why.
    expect(plan.others).toEqual([
      { key: "overflow", name: "Open overflow stretchers", readyAt: NOW + 3 * HOUR, until: null, leadMs: 3 * HOUR, decideBy: NOW },
      { key: "divert", name: "Divert ambulances", readyAt: NOW, until: null, leadMs: 0, decideBy: NOW },
    ]);
    // Placed by the person, each stands at its hours, and never before it can be ready. Who is missing is said on the block.
    const placed = timelinePlan({ forecast: FORECAST, rule: RULE, levers: LEVERS, picked: null, decisions: [], scenario: { letter: "B", actions: ["overflow", "divert"], placed: { overflow: { from: NOW, until: null }, divert: { from: NOW + 2 * HOUR, until: NOW + 4 * HOUR } }, short: ["divert"] }, now: NOW });
    expect(placed.others.map((o) => [o.readyAt, o.until, o.decideBy, o.short])).toEqual([[NOW + 3 * HOUR, null, NOW, undefined], [NOW + 2 * HOUR, NOW + 4 * HOUR, NOW + 2 * HOUR, true]]);
    // One already decided for that peak is drawn as the decision, and not a second time as an action of the scenario.
    const held = timelinePlan({ forecast: FORECAST, rule: RULE, levers: LEVERS, picked: null, decisions: [decision({ action: { key: "overflow", name: "Open overflow stretchers", approver: "", leadHours: 3 } })], scenario: { letter: "B", actions: ["overflow", "divert"] }, now: NOW });
    expect(held.others.map((o) => o.key)).toEqual(["divert"]);
    expect(held.decisions).toHaveLength(1);
    // What was decided stays drawn: a scenario does not hide it.
    expect(plan.decisions.map((d) => d.id)).toEqual(["d-1"]);
    expect(timelinePlan({ forecast: FORECAST, rule: RULE, levers: LEVERS, picked: null, decisions: [], scenario: { letter: "A", actions: [] }, now: NOW }).others).toEqual([]);
  });

  it("gives the line of a scenario that counts an action, step by step, and none for one that counts nothing", () => {
    const steps = [
      { at: new Date(NOW).toISOString(), after: { value: 240 } },
      { at: new Date(NOW + HOUR).toISOString(), after: { value: 200 } },
    ];
    const ask = (counted: { of: string[]; steps: typeof steps } | null) =>
      timelinePlan({ forecast: FORECAST, rule: RULE, levers: LEVERS, picked: null, decisions: [], scenario: { letter: "A", actions: ["overflow"], counted }, now: NOW });
    expect(ask({ of: ["overflow"], steps }).curve).toEqual({ stepMs: HOUR, points: [{ at: NOW, value: 240 }, { at: NOW + HOUR, value: 200 }] });
    // An empty scenario is the forecast itself: no line of its own.
    expect(ask({ of: [], steps }).curve).toBeNull();
    expect(ask(null).curve).toBeNull();
    // Outside Scenario mode there is no such line at all.
    expect(timelinePlan({ forecast: FORECAST, rule: RULE, levers: LEVERS, picked: null, decisions: [], now: NOW }).curve).toBeUndefined();
  });

  it("no longer lists among the others an action already decided for the step of the peak", () => {
    const decided = decision({ action: { key: "overflow", name: "Open overflow stretchers", approver: "", leadHours: 3 } });
    const plan = timelinePlan({ forecast: FORECAST, rule: RULE, levers: LEVERS, picked: null, decisions: [decided], now: NOW });
    expect(plan.others.map((o) => o.key)).toEqual(["divert"]);
    // Decided for another hour, it is still one of the actions for this peak.
    const earlier = decision({ aimedAt: "2026-12-03T18:00:00.000Z", action: decided.action });
    expect(timelinePlan({ forecast: FORECAST, rule: RULE, levers: LEVERS, picked: null, decisions: [earlier], now: NOW }).others.map((o) => o.key)).toEqual(["divert", "overflow"]);
    // The step of an instant holds every moment of that hour, and the latest decision is the one given.
    expect(decidedFor([decided], "overflow", PEAK_AT + 40 * 60_000)?.id).toBe("d-1");
    expect(decidedFor([decided], "overflow", PEAK_AT + HOUR)).toBeNull();
    expect(decidedFor([decided], "divert", PEAK_AT)).toBeNull();
    expect(decidedFor([decision({ id: "d-2", action: decided.action }), decided], "overflow", PEAK_AT)?.id).toBe("d-2");
  });

  it("gives no pick that would come too late, and none while the list is not read", () => {
    expect(timelinePlan({ forecast: FORECAST, rule: RULE, levers: LEVERS, picked: "staff", decisions: [], now: NOW }).picked).toBeNull();
    for (const levers of [undefined, { state: "reading", types: [] } as SiteLevers, { state: "failed", types: [] } as SiteLevers]) {
      const plan = timelinePlan({ forecast: FORECAST, rule: RULE, levers, picked: "overflow", decisions: [], now: NOW });
      expect([plan.picked, plan.others]).toEqual([null, []]);
      expect(plan.peak).toEqual({ at: PEAK_AT, stepMs: HOUR });
    }
  });

  it("keeps only what was decided when there is no peak to be ready for", () => {
    const calm = { ...FORECAST, likely: LIKELY.map(() => 80) };
    for (const a of [{ forecast: calm, rule: RULE }, { forecast: FORECAST, rule: null }, { forecast: null, rule: RULE }]) {
      const plan = timelinePlan({ ...a, levers: LEVERS, picked: "overflow", decisions: [decision()], now: NOW });
      expect([plan.peak, plan.picked, plan.others]).toEqual([null, null, []]);
      expect(plan.decisions).toHaveLength(1);
    }
  });
});

describe("a recording the server refused", () => {
  const refusal = (code: string, message: string) => Object.assign(new Error(message), { status: 400, code });

  it("is said in the server's words, and says when the figures are being read again", () => {
    expect(refusalOf(refusal("ACTION_NOT_IN_TIME", "“Open a unit” takes 8 hours before it can apply: decided now, it would not be ready by that instant."))).toEqual({
      state: "refused",
      says: "“Open a unit” takes 8 hours before it can apply: decided now, it would not be ready by that instant.",
      again: false,
    });
    expect(refusalOf(refusal("FORECAST_MADE_AGAIN", "The model has forecast again since these figures were shown. Read them again, then record the decision.")).again).toBe(true);
  });

  it("says nothing was kept when the server did not answer, and never shows the browser's own words", () => {
    const lost = refusalOf(new TypeError("Failed to fetch"));
    expect(lost.says).toBe("The decision could not be recorded: the server did not answer. Nothing was kept.");
    expect(lost.again).toBe(false);
    expect(refusalOf("nope").says).toBe(lost.says);
  });
});

describe("what was picked and decided, on the timeline's axis", () => {
  // An axis from 03:10 to 21:10 in Montréal, drawn from 100 to 1000: fifty to the hour, now at 400.
  const AXIS = { start: NOW - 6 * HOUR, end: NOW + 12 * HOUR, now: NOW, x0: 100, x1: 1000, timeZone: TZ };
  const PEAK = { at: Date.parse("2026-12-03T20:00:00.000Z"), stepMs: HOUR };
  const none = { peak: PEAK, picked: null, others: [], decisions: [] };

  it("draws nothing when nothing is picked, decided, or can still be ready", () => {
    expect(decisionLanes({ ...AXIS, ...none })).toBeNull();
    // Without a peak there is nothing to be ready for: a pick and the other actions are not drawn.
    expect(decisionLanes({ ...AXIS, peak: null, picked: { key: "a", name: "A", readyAt: NOW }, others: [{ key: "b", name: "B", readyAt: NOW }], decisions: [] })).toBeNull();
  });

  it("runs a pick from when it would be ready to the peak, and says it is not recorded", () => {
    const lanes = decisionLanes({ ...AXIS, ...none, picked: { key: "open-stretchers", name: "Open overflow stretchers", readyAt: NOW + 3 * HOUR } })!;
    expect(lanes.picked).toHaveLength(1);
    const [bar] = lanes.picked;
    expect(bar).toMatchObject({ kind: "picked", x: 550, label: "Open overflow stretchers" });
    // The peak starts 5 h 50 min from now: 291.67 past the mark of now.
    expect(bar!.x + bar!.width).toBeCloseTo(691.67, 1);
    expect(bar!.title).toBe("Open overflow stretchers: picked, not recorded. Ready at 12:10, before the peak at 15:00.");
    expect(lanes.peakX).toBeCloseTo(691.67, 1);
    expect(lanes.others).toEqual([]);
  });

  it("runs a decision from when its action is ready to its instant, then holds its review over the step", () => {
    const lanes = decisionLanes({ ...AXIS, ...none, decisions: [decision()] })!;
    expect(lanes.picked.map((b) => b.kind)).toEqual(["decided", "review"]);
    const [decided, review] = lanes.picked;
    // Ready at 12:05, for 15:00.
    expect(decided!.x).toBeCloseTo(545.83, 1);
    expect(decided!.x + decided!.width).toBeCloseTo(691.67, 1);
    expect(decided!.title).toBe("Open overflow stretchers: decided at 09:05, ready at 12:05, for the forecast at 15:00.");
    expect(review!.x).toBeCloseTo(691.67, 1);
    expect(review!.width).toBeCloseTo(50, 1);
    expect(review!.label).toBe("Review");
    expect(review!.title).toBe("Review at 15:00: what is measured then is set beside what was expected with Open overflow stretchers.");
    // Once measured, the review says both, side by side.
    const measured = decisionLanes({ ...AXIS, ...none, decisions: [decision({ measured: { value: 231.4, recordedAt: "2026-12-03T19:42:00.000Z" } })] })!;
    expect(measured.picked[1]!.title).toBe(
      "Review at 15:00: 231% measured, beside 219% expected with Open overflow stretchers. Not subtracted: a change after a decision is not its effect.",
    );
  });

  it("never lets the name of a decision run into its review, nor a label into the bar that starts after it", () => {
    // Ready at 14:05 for 15:00: 45.8 of bar, 18 of it the round ends: room for four characters.
    const short = decision({ readyAt: "2026-12-03T19:05:00.000Z", action: { key: "open-stretchers", name: "Open overflow stretchers", approver: "", leadHours: 5 } });
    const lanes = decisionLanes({ ...AXIS, ...none, decisions: [short] })!;
    const [decided, review] = lanes.picked;
    expect(decided!.label).toBe("Ope…");
    expect(decided!.x + 11 + decided!.label.length * 4.9).toBeLessThanOrEqual(review!.x);
    // Nothing starts after the review: its word is whole, and the whole name stays in the title.
    expect(review!.label).toBe("Review");
    expect(decided!.title).toContain("Open overflow stretchers: decided");
    // A pick that starts before a decision is cut where the decision starts.
    const both = decisionLanes({ ...AXIS, ...none, decisions: [short], picked: { key: "divert", name: "Divert ambulances from the south shore", readyAt: NOW + 4 * HOUR } })!;
    const pick = both.picked.find((b) => b.kind === "picked")!;
    // 45.8 before the decision starts, the round ends taken off: four characters.
    expect(pick.label).toBe("Div…");
  });

  it("leaves out a decision whose instant is behind the axis, and draws a pick over the decisions", () => {
    const old = decision({ id: "d-0", aimedAt: "2026-12-02T20:00:00.000Z", readyAt: "2026-12-02T17:05:00.000Z", decidedAt: "2026-12-02T14:05:00.000Z" });
    expect(decisionLanes({ ...AXIS, ...none, decisions: [old] })).toBeNull();
    const lanes = decisionLanes({ ...AXIS, ...none, decisions: [decision(), old], picked: { key: "divert", name: "Divert ambulances", readyAt: NOW } })!;
    expect(lanes.picked.map((b) => b.kind)).toEqual(["decided", "review", "picked"]);
  });

  it("runs the other actions from when each would be ready to the end, one row each, and counts what it leaves out", () => {
    const others = ["Divert ambulances", "Move patients up", "Open a unit", "Call the on-call team"].map((name, i) => ({ key: `o${i}`, name, readyAt: NOW + i * HOUR }));
    const lanes = decisionLanes({ ...AXIS, ...none, others })!;
    expect(lanes.others).toHaveLength(OTHER_ROWS);
    expect(lanes.more).toBe(1);
    expect(lanes.others[0]).toMatchObject({ kind: "other", x: 400, width: 600, label: "Divert ambulances · ready at 09:10" });
    expect(lanes.others[1]!.title).toBe("Move patients up: not picked. Ready at 10:10 if it were decided now; ready at 10:10 to be in place at the peak.");
    expect(lanesText(lanes)).toBe(
      " Under the forecast: the actions that can be ready in time are in grey, from when each would be ready (1 more not drawn); none is picked. A person decides: nothing is triggered in the establishment's systems.",
    );
    // Beside a pick, they are the others.
    const beside = decisionLanes({ ...AXIS, ...none, others: others.slice(0, 1), picked: { key: "p", name: "Open a unit", readyAt: NOW } })!;
    expect(lanesText(beside)).toBe(
      " Under the forecast: the action picked runs from when it would be ready to the peak; the other actions that can be ready in time are in grey, from when each would be ready. A person decides: nothing is triggered in the establishment's systems.",
    );
  });

  it("draws the actions of a scenario as its own, and says none of them is decided", () => {
    const others = [
      { key: "divert", name: "Divert ambulances", readyAt: NOW },
      { key: "overflow", name: "Open overflow stretchers", readyAt: NOW + 3 * HOUR },
    ];
    const lanes = decisionLanes({ ...AXIS, ...none, others, scenario: "A" })!;
    expect(lanes.scenario).toBe("A");
    expect(lanes.others.map((b) => [b.key, b.kind, b.x, b.width])).toEqual([
      ["scenario:divert", "scenario", 400, 600],
      ["scenario:overflow", "scenario", 550, 450],
    ]);
    expect(lanes.others[1]!.title).toBe("Open overflow stretchers: in scenario A, not decided. In place from 12:10: ready at 12:10.");
    expect(lanesText(lanes)).toBe(
      " Under the forecast: the actions of scenario A run from when each is in place, and a block can be dragged to another hour or stretched by its end; none of them is decided. A person decides: nothing is triggered in the establishment's systems.",
    );
    // A scenario with no action to draw is not named on the lane.
    expect(decisionLanes({ ...AXIS, ...none, decisions: [decision()], scenario: "A" })!.scenario).toBeNull();
  });

  it("cuts a label to the room the axis leaves it, and writes none where there is no room", () => {
    const late = decisionLanes({ ...AXIS, ...none, picked: { key: "a", name: "Open ten overflow stretchers on the second floor", readyAt: NOW + 5 * HOUR } })!;
    // 336 of room at 6.1 a character: 55 characters, the whole name fits.
    expect(late.picked[0]!.label).toBe("Open ten overflow stretchers on the second floor");
    const tight = decisionLanes({ ...AXIS, ...none, x1: 700, picked: { key: "a", name: "Open ten overflow stretchers on the second floor", readyAt: NOW + 5 * HOUR } })!;
    // 215 of room: 35 characters, the last of them the mark that it was cut.
    expect(tight.picked[0]!.label).toBe("Open ten overflow stretchers on th…");
    const none_ = decisionLanes({ ...AXIS, ...none, x1: 420, picked: { key: "a", name: "Open ten overflow stretchers", readyAt: NOW + 11 * HOUR } })!;
    expect(none_.picked[0]!.label).toBe("");
  });

  it("says on screen how many actions the lane does not draw, and nothing when it draws them all", () => {
    expect(moreText({ more: 0 })).toBeNull();
    expect(moreText({ more: 1 })).toBe("1 more action that can be ready is not drawn.");
    expect(moreText({ more: 3 })).toBe("3 more actions that can be ready are not drawn.");
  });

  it("says what the lanes hold, and that a person decides", () => {
    const lanes = decisionLanes({ ...AXIS, ...none, decisions: [decision()], picked: { key: "divert", name: "Divert ambulances", readyAt: NOW } })!;
    expect(lanesText(lanes)).toBe(
      " Under the forecast: the action picked runs from when it would be ready to the peak; a recorded decision runs from when its action is ready to the instant it was taken for, then its review sets what is measured beside what was expected. A person decides: nothing is triggered in the establishment's systems.",
    );
  });
});
