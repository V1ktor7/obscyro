// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ActionType } from "../analyst-api";
import type { ForecastDecision, ForecastOption, ForecastOptions, ShownForecast } from "../forecast-models-api";
import type { SupplyRead } from "../supplies-api";
import { DecideNow, type DecideNowProps } from "./DecideNow";
import { aheadSaid, followedNow, fromTo, inPlaceSince, inSentence, optionRows, stageOf } from "./decide-now";
import type { OptionsHeld } from "./forecast-options";
import { peakAhead } from "./site-levers";

const HOUR = 3_600_000;
const NOW = Date.parse("2026-12-26T17:00:00.000Z");
const iso = (hours: number) => new Date(NOW + hours * HOUR).toISOString();
const RULE = { op: ">" as const, threshold: 100 };

/** A forecast by the hour, from the hour running now. */
const forecast = (likely: number[]): ShownForecast => ({
  model: { key: "chronos_2", label: "Chronos-2", source: "service", said: null },
  metric: "occupancy",
  unit: "percent",
  step: "hour",
  origin: iso(0),
  issuedAt: iso(-1),
  low: likely.map((v) => v - 6),
  likely,
  high: likely.map((v) => v + 6),
  record: { overall: { n: 600, model: 6.2, reference: 9.4, held: 8.3, inside: 0.8 }, why: "", windowDays: 14 },
  shown: { historySteps: 336, companions: [] },
});
// Under 100% now, over it in two hours, 111% in three, and back under.
const CLIMBS = forecast([94, 98, 104, 111, 106, 97, 92]);
const PEAK = peakAhead(CLIMBS, RULE, NOW)!;

const type = (over: Partial<ActionType> & Pick<ActionType, "key" | "name">): ActionType => ({ description: "", effect: "capacity", bounds: {}, leadHours: null, firstRunDay: null, sizedBy: null, runs: true, approver: "", active: true, builtIn: false, declared: true, missing: null, ...over }) as ActionType;
const TYPES = [
  type({ key: "divert", name: "Divert ambulances", effect: "transfer", leadHours: 0 }),
  type({ key: "beds", name: "Open 4 stretchers", leadHours: 1, approver: "Director of nursing", stated: "example" } as Partial<ActionType> & { key: string; name: string }),
  type({ key: "ward", name: "Move patients up", effect: "release", leadHours: 2 }),
  type({ key: "staff", name: "Call in staff", effect: "unmodelled", leadHours: 12 }),
];
const LEVERS = { state: "read" as const, types: TYPES };

const base: Omit<ForecastOption, "key" | "name" | "effect"> = { leadHours: 0, inTime: true, approver: "", size: 1, sizeUnit: "units", sizedBy: null, changes: null, after: null, follows: [], assumed: [], problem: null };
const after = (value: number) => ({ value, low: value - 6, high: value + 6 });
const DIVERT: ForecastOption = { ...base, key: "divert", name: "Divert ambulances", effect: "transfer", to: { id: "u2", name: "SITE RHO", km: 4, room: 3, roomOn: "forecast" }, after: after(104) };
const BEDS: ForecastOption = { ...base, key: "beds", name: "Open 4 stretchers", effect: "capacity", leadHours: 1, uses: [{ supply: "nurses", amount: 2 }], after: after(102), assumed: ["4 units, the most this type declares"] };
const WARD: ForecastOption = { ...base, key: "ward", name: "Move patients up", effect: "release", leadHours: 2, problem: "It does not say which measure its size is counted in." };
const ANSWER: ForecastOptions = { before: { ...after(111), follows: [] }, options: [BEDS, DIVERT, WARD], together: null, problem: null };
const READ: OptionsHeld = { key: "k", state: "read", options: ANSWER };

const decision = (over: Partial<ForecastDecision> = {}): ForecastDecision => ({
  id: "d-1",
  unit: { id: "u1", name: "Site Sigma" },
  metric: { key: "occupancy", label: "Stretcher occupancy", unit: "percent" },
  aimedAt: iso(3),
  stepSeconds: 3600,
  model: "Chronos-2",
  issuedAt: CLIMBS.issuedAt,
  action: { key: "beds", name: "Open 4 stretchers", approver: "Director of nursing", leadHours: 1 },
  counted: { before: ANSWER.before!, option: BEDS },
  note: null,
  decidedBy: "A person",
  decidedAt: iso(-0.1),
  readyAt: iso(0.9),
  measured: null,
  closedAt: null,
  ...over,
});

describe("what there is to do at a site now, worded", () => {
  const said = (over: Partial<Parameters<typeof aheadSaid>[0]> = {}) => aheadSaid({ forecast: CLIMBS, rule: RULE, peak: PEAK, valueNow: 94, unit: "percent", now: NOW, timeZone: "UTC", ...over });

  it("says when the threshold is passed, then the worst the forecast holds, and always that it is a forecast", () => {
    expect(said()).toEqual({ lead: "Over 100% at 19:00", detail: "Forecast peak 111% at 20:00, in 3 h" });
    expect(said({ valueNow: 105 })).toEqual({ lead: "Over 100% now", detail: "Forecast peak 111% at 20:00, in 3 h" });
    // Rounded down to the hour, and to the minute in the last one: never more time than there is.
    expect(said({ now: NOW + 0.1 * HOUR, peak: peakAhead(CLIMBS, RULE, NOW + 0.1 * HOUR) }).detail).toBe("Forecast peak 111% at 20:00, in 2 h");
    // Where being low is the shortage, the words turn with the rule.
    expect(said({ rule: { op: "<", threshold: 95 }, peak: peakAhead(CLIMBS, { op: "<", threshold: 95 }, NOW), valueNow: 98 }).lead).toBe("Under 95% within the hour");
  });

  it("says what is missing instead of a peak: no threshold, no forecast, one that is over, one that stays under", () => {
    expect(said({ rule: null, peak: null }).lead).toBe("No alert threshold on this measure");
    expect(said({ forecast: null, peak: null }).lead).toBe("No forecast of this measure here");
    expect(said({ forecast: null, peak: null, valueNow: 105 })).toEqual({ lead: "Over 100% now", detail: "No forecast of this measure here" });
    expect(said({ now: NOW + 30 * HOUR, peak: null }).lead).toBe("Its last forecast is over");
    const calm = forecast([80, 82, 84]);
    expect(said({ forecast: calm, peak: peakAhead(calm, RULE, NOW) }).lead).toBe("Forecast does not pass 100% in the next 3 h");
  });

  it("writes a figure from the forecast to the option, and an action inside a sentence", () => {
    expect(fromTo(111.2, 104.4, "percent")).toBe("111 → 104%");
    expect(fromTo(111.2, 111.4, "percent")).toBe("111%, no change");
    expect(inSentence("Divert ambulances")).toBe("divert ambulances");
    expect(inSentence("ICU overflow")).toBe("ICU overflow");
  });

  it("gives one short line to what weakens an option, in the order of the delay", () => {
    const rows = (over: Partial<Parameters<typeof optionRows>[0]> = {}) => optionRows({ levers: LEVERS, peak: PEAK, held: READ, decisions: [], issuedAt: CLIMBS.issuedAt, unit: "percent", now: NOW, supplyName: () => "nurses", timeZone: "UTC", ...over });
    expect(rows()).toEqual([
      { key: "divert", name: "Divert ambulances", figure: "111 → 104%", ready: "ready now", weak: { text: "To Site Rho, room for 3", tone: "plain" }, can: true },
      { key: "beds", name: "Open 4 stretchers", figure: "111 → 102%", ready: "ready 18:00", weak: { text: "Needs 2 nurses · example figures", tone: "warn" }, can: true },
      // Not counted, it has no figure and cannot be decided on; too late, it cannot change this peak.
      { key: "ward", name: "Move patients up", figure: null, ready: "ready 19:00", weak: { text: "Its effect is not counted", tone: "plain" }, can: false },
      { key: "staff", name: "Call in staff", figure: null, ready: "ready Sun 05:00, too late", weak: null, can: false },
    ]);
    // While it is being counted nothing is said of an effect, and nothing can be decided.
    expect(rows({ held: { key: "", state: "reading" } }).map((r) => [r.weak, r.can])).toEqual(Array(4).fill([null, false]));
    // With the staff planned read for the one picked, a shift that would be short is said on its row.
    const nurses = { key: "nurses", label: "Nurses", kind: "staff", has: true, problem: null, shifts: [{ shift: "evening", from: iso(0), to: iso(6), short: { value: 1, low: 0, high: 2 } }] } as unknown as SupplyRead;
    expect(rows({ picked: { key: "beds", supplies: [nurses] } })[1]!.weak!.text).toBe("Needs 2 nurses, short on a shift · example figures");
    // Decided on this forecast, it is not decided twice; on one made since, its figures are others and it can be.
    expect(rows({ decisions: [decision()] })[1]).toMatchObject({ weak: { text: "Decided at 16:54", tone: "decided" }, can: false });
    expect(rows({ decisions: [decision({ issuedAt: iso(-7) })] })[1]).toMatchObject({ weak: { text: "Decided at 16:54, on an earlier forecast" }, can: true });
  });

  it("follows a decision until a day after its peak, unless someone closed it", () => {
    const old = decision({ id: "old", aimedAt: iso(-25) });
    const closed = decision({ id: "closed", aimedAt: iso(-1), closedAt: iso(-0.5) });
    const adds = decision({ id: "adds", counted: { before: ANSWER.before!, option: { ...BEDS, adds: { supply: "nurses", label: "Nurses", kind: "staff", by: 2, every: false } } } });
    const past = decision({ id: "past", aimedAt: iso(-2) });
    expect(followedNow([decision(), adds, closed, past, old], NOW).map((d) => d.id)).toEqual(["d-1", "past"]);
    expect([stageOf(null, NOW), stageOf(decision(), NOW), stageOf(past, NOW)]).toEqual(["decide", "follow", "close"]);
    // In place: noted for the same action, from the minute it was decided on.
    const d = decision({ decidedAt: "2026-12-26T16:54:40.000Z" });
    expect(inPlaceSince(d, [{ action: { key: "beds" }, startedAt: "2026-12-26T16:54:00.000Z" }])).toBe(Date.parse("2026-12-26T16:54:00.000Z"));
    expect(inPlaceSince(d, [{ action: { key: "beds" }, startedAt: iso(-30) }, { action: { key: "divert" }, startedAt: iso(0) }])).toBeNull();
  });
});

describe("the steps at the top of a site's panel", () => {
  afterEach(cleanup);
  const panel = (over: Partial<DecideNowProps> = {}) => {
    const props: DecideNowProps = { forecast: CLIMBS, peak: PEAK, unit: "percent", levers: LEVERS, counted: READ, picked: null, onPick: vi.fn(), onRecord: vi.fn(() => Promise.resolve()), decisions: [], now: NOW, ...over };
    return { props, ...render(<DecideNow {...props} />) };
  };
  const step = () => screen.getByRole("list", { name: "Steps" }).querySelector("[aria-current]")!.textContent;
  const lines = () => Array.from(screen.getByLabelText("Where it stands").children).map((el) => el.textContent);

  it("lists the options and picks none for the person: one button, that waits for a pick", () => {
    const { props } = panel();
    expect(step()).toBe("Decide");
    const list = screen.getByRole("list", { name: "Options before the peak" });
    // Two can be decided on; the other two are listed, and are no button.
    expect(within(list).getAllByRole("listitem")).toHaveLength(4);
    expect(within(list).getAllByRole("button").map((b) => [b.getAttribute("aria-pressed"), b.querySelector("span span")!.textContent])).toEqual([["false", "Divert ambulances"], ["false", "Open 4 stretchers"]]);
    expect((screen.getByRole("button", { name: "Pick an option" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("forecast peak, counted")).toBeTruthy();
    expect(screen.getByText("Nothing is sent to the hospital.")).toBeTruthy();
    fireEvent.click(within(list).getByRole("button", { name: /^Open 4 stretchers/ }));
    expect(props.onPick).toHaveBeenCalledWith("beds");
  });

  it("records the one picked by its names, with no figure, and unpicks it when it is clicked again", async () => {
    const { props } = panel({ picked: "beds" });
    expect(screen.getByText("Approval: Director of nursing. Nothing is sent to the hospital.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Decide: open 4 stretchers" }));
    expect(props.onRecord).toHaveBeenCalledWith({ metric: "occupancy", at: iso(3), action: "beds", issuedAt: CLIMBS.issuedAt });
    expect((screen.getByRole("button", { name: "Recording…" }) as HTMLButtonElement).disabled).toBe(true);
    await screen.findByRole("button", { name: "Decide: open 4 stretchers" });
    fireEvent.click(screen.getByRole("button", { name: /^Open 4 stretchers/ }));
    expect(props.onPick).toHaveBeenCalledWith(null);
  });

  it("says a refusal in the server's words, and forgets it when another option is picked", async () => {
    const refusal = Object.assign(new Error("The model has forecast again since these figures were shown."), { code: "FORECAST_MADE_AGAIN" });
    const { props, rerender } = panel({ picked: "beds", onRecord: vi.fn().mockRejectedValue(refusal) });
    fireEvent.click(screen.getByRole("button", { name: "Decide: open 4 stretchers" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Not recorded. The model has forecast again since these figures were shown. The page is reading them again now.");
    rerender(<DecideNow {...props} picked="divert" />);
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("does not take as picked what cannot be decided on: too late, not counted, or already decided", () => {
    for (const key of ["staff", "ward"]) {
      panel({ picked: key });
      expect(screen.getByRole("button", { name: "Pick an option" })).toBeTruthy();
      cleanup();
    }
    // Decided on this very forecast: the panel follows it, whatever is still picked.
    panel({ picked: "beds", decisions: [decision()] });
    expect(step()).toBe("Follow");
  });

  it("says why there is no option, with where to set one", () => {
    const text = () => screen.getByRole("region", { name: "What to do now" }).textContent;
    panel({ levers: { state: "reading", types: [] } });
    expect(text()).toContain("Reading what can be done…");
    cleanup();
    panel({ levers: { state: "failed", types: [] } });
    expect(text()).toContain("What can be done could not be read.");
    cleanup();
    panel({ levers: { state: "read", types: [] } });
    expect(text()).toContain("No action is set for this site. Set one in Ontology, Action types.");
    cleanup();
    panel({ levers: { state: "read", types: [type({ key: "x", name: "Undated" })] } });
    expect(text()).toContain("No action has a delay yet. Set one in Ontology, Action types.");
    cleanup();
    // No peak past the threshold and nothing followed: there is nothing to do, and no step is shown.
    expect(panel({ peak: null }).container.textContent).toBe("");
  });

  it("lists five options at most, and says how many are in the details", () => {
    const many = Array.from({ length: 8 }, (_, i) => type({ key: `a${i}`, name: `Action ${i}`, leadHours: 1 }));
    panel({ levers: { state: "read", types: many } });
    expect(within(screen.getByRole("list", { name: "Options before the peak" })).getAllByRole("listitem")).toHaveLength(5);
    expect(screen.getByText("3 more in the details.")).toBeTruthy();
  });

  it("follows what was decided until the peak: when it is due, who approves, what is expected, and one button", async () => {
    let kept: () => void = () => undefined;
    const onInPlace = vi.fn(() => new Promise<void>((resolve) => (kept = resolve)));
    const d = decision();
    const { props, rerender } = panel({ decisions: [d], onInPlace, now: NOW });
    expect(step()).toBe("Follow");
    expect(lines().map((l) => l!.replace(/\d\d:\d\d/g, "hh:mm"))).toEqual(["Readyhh:mm", "ApprovalDirector of nursing", "Peak hh:mm111 → 102% expected", "Measuredafter the peak"]);
    fireEvent.click(screen.getByRole("button", { name: "It is in place" }));
    expect(onInPlace).toHaveBeenCalledWith(d);
    expect((screen.getByRole("button", { name: "Noting…" }) as HTMLButtonElement).disabled).toBe(true);
    kept();
    await screen.findByRole("button", { name: "It is in place" });
    // Noted, it says since when, and there is nothing left to press until the peak.
    rerender(<DecideNow {...props} done={[{ action: { key: "beds" }, startedAt: iso(0) }]} />);
    expect(lines()[0]).toMatch(/^In placesince /);
    expect(screen.queryByRole("button", { name: "It is in place" })).toBeNull();
    // Its hour passed and nobody said it was done: that is said.
    rerender(<DecideNow {...props} now={NOW + HOUR} />);
    expect(lines()[0]).toMatch(/^Readywas due /);
  });

  it("goes back to the options and to what is followed, on one click each", () => {
    const { props } = panel({ decisions: [decision()] });
    fireEvent.click(screen.getByRole("button", { name: "Change option" }));
    expect(step()).toBe("Decide");
    fireEvent.click(screen.getByRole("button", { name: "Back to open 4 stretchers" }));
    expect(step()).toBe("Follow");
    expect(props.onPick).toHaveBeenLastCalledWith(null);
  });

  it("opens on the options when one is picked elsewhere while something is followed", () => {
    panel({ decisions: [decision()], picked: "divert" });
    expect(step()).toBe("Decide");
    expect(screen.getByRole("button", { name: "Decide: divert ambulances" })).toBeTruthy();
  });

  it("closes a decision once its peak came: measured beside expected, no difference, and no claim that it is its effect", async () => {
    const d = decision({ aimedAt: iso(-1), decidedAt: iso(-5), readyAt: iso(-4), measured: { value: 106, recordedAt: iso(-1.2) } });
    const onCloseDecision = vi.fn().mockRejectedValueOnce(new Error("That decision is not in this project.")).mockResolvedValue(d);
    const onDone = vi.fn();
    panel({ decisions: [d], onCloseDecision, onDone, forecast: null, peak: null });
    expect(step()).toBe("Close");
    expect(lines()[0]).toMatch(/^Measured106%read /);
    expect(lines().slice(1)).toEqual(["Expected with it102%", "Forecast without it111%", "In placenobody noted it"]);
    expect(screen.getByText("A change measured after a decision is not its effect.")).toBeTruthy();
    expect(screen.getByRole("region", { name: "What to do now" }).textContent).not.toMatch(/\b(gap|difference|saved|avoided|points?)\b/i);
    // Nobody noted it in place: when it started is typed in the note of a past action.
    fireEvent.click(screen.getByRole("button", { name: "It was done: note it" }));
    expect(onDone).toHaveBeenCalledWith(d);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Not kept. That decision is not in this project.");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(onCloseDecision).toHaveBeenCalledTimes(2);
  });

  it("tests by hand what is picked, or starts from nothing", () => {
    const onTest = vi.fn();
    const { rerender, props } = panel({ onTest });
    fireEvent.click(screen.getByRole("button", { name: "Test" }));
    expect(onTest).toHaveBeenLastCalledWith(null);
    rerender(<DecideNow {...props} picked="beds" />);
    fireEvent.click(screen.getByRole("button", { name: "Test" }));
    expect(onTest).toHaveBeenLastCalledWith("beds");
    // Testing records nothing.
    expect(props.onRecord).not.toHaveBeenCalled();
    cleanup();
    panel();
    expect(screen.queryByRole("button", { name: "Test" })).toBeNull();
  });

  it("estimates the effect of what was noted in place, and says why when it cannot", async () => {
    const d = decision({ aimedAt: iso(-1), decidedAt: iso(-5), readyAt: iso(-4), measured: { value: 106, recordedAt: iso(-1.2) } });
    const noted = { id: "p-1", action: { key: "beds" }, startedAt: iso(-4), alongside: [], estimates: {} };
    const onEstimate = vi.fn().mockResolvedValue({ estimate: null, why: "The hours after the action are not all measured yet.", ready: null });
    const { props, rerender } = panel({ decisions: [d], done: [noted], onEstimate });
    fireEvent.click(screen.getByRole("button", { name: "Estimate its effect" }));
    expect(onEstimate).toHaveBeenCalledWith("p-1", "occupancy");
    expect((await screen.findByRole("status")).textContent).toBe("The hours after the action are not all measured yet.");
    expect(screen.getByText("A change measured after a decision is not its effect.")).toBeTruthy();
    const estimate = { unit: "percent", effect: -12.4, low: -17.1, high: -8, beyond: true } as never;
    rerender(<DecideNow {...props} done={[{ ...noted, alongside: ["Divert ambulances"], estimates: { occupancy: estimate } }]} />);
    const text = screen.getByRole("group", { name: "Estimated effect" }).textContent;
    expect(text).toContain("−12.4 pts");
    expect(text).toContain("−17.1 to −8.0 pts");
    expect(text).toContain("More than similar hospitals moved");
    expect(text).toContain("Together with Divert ambulances");
    expect(screen.queryByRole("button", { name: "Estimate its effect" })).toBeNull();
    // Nobody noted it in place: there is nothing to estimate.
    rerender(<DecideNow {...props} done={[]} />);
    expect(screen.queryByRole("button", { name: "Estimate its effect" })).toBeNull();
  });

  it("says why nothing is set beside what was expected, and names what else was decided", () => {
    panel({ decisions: [decision({ aimedAt: iso(-1), decidedAt: iso(-5), readyAt: iso(-4) }), decision({ id: "d-2", action: { key: "divert", name: "Divert ambulances", approver: "", leadHours: 0 } })] });
    expect(lines()[0]).toBe("Measuredno reading was kept");
    expect(screen.getByText("Also decided: Divert ambulances")).toBeTruthy();
    // A new peak is forecast: the options are one click away.
    fireEvent.click(screen.getByRole("button", { name: "Next peak" }));
    expect(step()).toBe("Decide");
  });
});
