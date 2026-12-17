// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { AnchorHTMLAttributes, ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import type { CountedScenario, ForecastOption, ForecastOptions } from "../forecast-models-api";
import { ScenarioResult, WhatIfPanel, type Applying } from "./ScenarioPanels";
import type { DecisionStep } from "./forecast-decisions";
import { scenarioChart } from "./forecast-scenario";

afterEach(cleanup);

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
const OPTIONS = [
  option({ key: "divert-ambulances", name: "Divert ambulances", effect: "transfer" }),
  option({ key: "open-overflow-stretchers", name: "Open overflow stretchers", leadHours: 3, size: 10, sizeUnit: "units", changes: { measure: "functional_stretchers", label: "Functional stretchers", by: 10 }, assumed: ["10 units, the most this type declares"] }),
  option({ key: "move-up-to-a-ward", name: "Move admitted patients up to a ward", effect: "release", leadHours: 2, size: 20, changes: { measure: "occupied_stretchers", label: "Stretchers occupied", by: -20 }, assumed: ["20 patients, the most this type declares"] }),
  option({ key: "call-in-staff", name: "Call in staff for the next shift", leadHours: 12, inTime: false }),
];
const step = (at: string, before: number, after: number, ready: string[]) => ({ at, before: { value: before, low: before - 40, high: before + 40 }, after: { value: after, low: after - 40, high: after + 40 }, ready });
const A: CountedScenario = {
  of: ["divert-ambulances", "open-overflow-stretchers"],
  left: [],
  after: { value: 199, low: 160.3, high: 236 },
  follows: [{ key: "patients_beyond", label: "Patients beyond its stretchers", value: 62, low: 38, high: 86, problem: null }],
  assumed: [],
  steps: [step("2026-12-03T14:00:00.000Z", 192, 182.6, ["divert-ambulances"]), step("2026-12-03T18:00:00.000Z", 240, 194, ["divert-ambulances", "open-overflow-stretchers"]), step(AT, 246, 199, ["divert-ambulances", "open-overflow-stretchers"])],
  problem: null,
};
const EMPTY: CountedScenario = { of: [], left: [], after: null, follows: [], assumed: [], steps: [], problem: null };
const BEFORE = { value: 246, low: 200, high: 290, follows: [{ key: "patients_beyond", label: "Patients beyond its stretchers", value: 77, low: 53, high: 101, problem: null }] };
const counted = (scenarios: CountedScenario[], more: Partial<ForecastOptions> = {}): ForecastOptions => ({ before: BEFORE, options: OPTIONS, together: null, scenarios, problem: null, ...more });

const WHAT_IF = { drafts: [{ id: "s1", actions: ["divert-ambulances", "open-overflow-stretchers"] }, { id: "s2", actions: [] }], shown: "s1" };

function panel(over: Partial<ComponentProps<typeof WhatIfPanel>> = {}) {
  const calls = { toggled: [] as string[], sites: [] as string[] };
  render(
    <WhatIfPanel
      open
      onToggle={() => {}}
      siteName="Hôpital général juif"
      blocked={null}
      candidates={[]}
      onPickSite={(id) => calls.sites.push(id)}
      head="Network read at 09:15 · forecast made at 07:29"
      whatIf={WHAT_IF}
      counted={counted([A, EMPTY])}
      failed={false}
      unit="percent"
      peakSaid="at 14:00"
      now={NOW}
      onToggleAction={(key) => calls.toggled.push(key)}
      timeZone={TZ}
      {...over}
    />,
  );
  return calls;
}

describe("the what-if panel of the Network page in Scenario mode", () => {
  it("lists the actions of the scenario on screen, each with when it is ready, its size and where the size comes from", () => {
    const calls = panel();
    expect(screen.getByText("Network read at 09:15 · forecast made at 07:29")).toBeTruthy();
    const actions = screen.getByRole("button", { name: /Actions in scenario A/ });
    expect(actions.getAttribute("aria-expanded")).toBe("true");
    expect(actions.textContent).toMatch(/2$/);
    expect(screen.getByText("Ready now")).toBeTruthy();
    expect(screen.getByText("Ready at 12:15")).toBeTruthy();
    expect(screen.getByText("10 units added to “Functional stretchers”")).toBeTruthy();
    // A declared size is assumed, and says so on the action itself; from where is one click away.
    const from = screen.getByRole("button", { name: "Where the size of Open overflow stretchers comes from: assumed" });
    expect(from.textContent).toBe("Assumed");
    expect(screen.queryByText("Assumed · 10 units, the most this type declares")).toBeNull();
    fireEvent.click(from);
    expect(screen.getByText("Assumed · 10 units, the most this type declares")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Take Divert ambulances out of scenario A" }));
    expect(calls.toggled).toEqual(["divert-ambulances"]);
  });

  it("offers what would be ready before the peak, and says why the rest is not offered", () => {
    const calls = panel();
    expect(screen.queryByRole("button", { name: /Move admitted patients up to a ward/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add an action" }));
    fireEvent.click(screen.getByRole("button", { name: /Move admitted patients up to a ward/ }));
    expect(calls.toggled).toEqual(["move-up-to-a-ward"]);
    // What cannot be done is counted on screen, and named with its reason on a click.
    fireEvent.click(screen.getByRole("button", { name: "1 not offered" }));
    expect(screen.getByText("Call in staff for the next shift.").parentElement!.textContent).toBe("Call in staff for the next shift. Ready at 21:15, too late for this peak.");
  });

  it("compares the forecast with each scenario at the peak, marks the one on screen and ranks none", () => {
    panel();
    const compare = screen.getByRole("button", { name: "Compare, at 14:00" });
    const rows = within(compare.parentElement!);
    expect(rows.getByText("Nothing done").parentElement!.textContent).toBe("Nothing done246%");
    const shown = rows.getByText("A · Divert ambulances and Open overflow stretchers");
    expect(shown.parentElement!.textContent).toMatch(/199%$/);
    expect(shown.closest("[data-shown]")).not.toBeNull();
    expect(rows.getByText("B · no action yet").closest("[data-shown]")).toBeNull();
    expect(rows.getByText("No action yet: it is the forecast.")).toBeTruthy();
    // One bar each, on one scale: the longest is the highest figure.
    const bars = Array.from(compare.parentElement!.querySelectorAll<HTMLElement>("[style]")).map((b) => Math.round(parseFloat(b.style.width)));
    expect(bars).toEqual([100, 81, 100]);
    expect(rows.getByText("Expected, not measured.")).toBeTruthy();
  });

  it("says what stands in the way of a scenario, and lists the sites one can start from", () => {
    const calls = panel({
      siteName: null,
      blocked: "Pick a site on the map, or one below.",
      candidates: [
        { siteId: "s-hgj", name: "Hôpital général juif", says: "246% at 14:00" },
        { siteId: "s-chum", name: "CHUM", says: "188% at 16:00" },
      ],
      counted: null,
    });
    expect(screen.getByText("Pick a site on the map, or one below.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Actions in scenario/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /CHUM/ }));
    expect(calls.sites).toEqual(["s-chum"]);
    // A list of forecasts, said as such, and not an order of what to do.
    expect(screen.getByText("A forecast, not a measurement. Highest first.")).toBeTruthy();
  });

  it("shows no figure while the count is not there, nor when it failed, and says the server's refusal as it is", () => {
    panel({ counted: null });
    expect(screen.getByText("Counting…")).toBeTruthy();
    cleanup();
    panel({ counted: null, failed: true });
    expect(screen.getByRole("alert").textContent).toMatch(/Not counted: the server did not answer/);
    cleanup();
    panel({ counted: counted([], { before: null, options: [], problem: "No model is shown for “Stretcher occupancy” at Hôpital général juif." }) });
    expect(screen.getByText("No model is shown for “Stretcher occupancy” at Hôpital général juif.")).toBeTruthy();
    cleanup();
    // A project that declared nothing usable is told where that is set.
    panel({ whatIf: { drafts: [{ id: "s1", actions: [] }], shown: "s1" }, counted: counted([EMPTY], { options: [] }) });
    expect(screen.getByText("No action has a figure here and can be ready before the peak. Delays and sizes are set under Ontology, Action types.")).toBeTruthy();
  });
});

describe("the scenarios kept on the server, in the what-if panel", () => {
  const KEPT = [
    { id: "k1", title: "Divert ambulances + Open overflow stretchers", when: "Kept at 09:15 by A person", shown: true },
    { id: "k2", title: "Open overflow stretchers", when: "Kept Tue 09:15", shown: false },
  ];

  it("draws no section when nothing is kept", () => {
    panel();
    expect(screen.queryByRole("button", { name: /^Kept/ })).toBeNull();
  });

  it("lists each by its actions, marks the one on screen, opens another and says it carries no figure", () => {
    const opened: string[] = [];
    panel({ kept: KEPT, onOpenKept: (id) => opened.push(id) });
    expect(screen.getByRole("button", { name: /^Kept/ }).textContent).toContain("2");
    const on = within(screen.getByRole("group", { name: "Kept scenario: Divert ambulances + Open overflow stretchers" }));
    expect(on.getByText("Kept at 09:15 by A person")).toBeTruthy();
    expect((on.getByRole("button", { name: "On screen" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(screen.getByRole("group", { name: "Kept scenario: Open overflow stretchers" })).getByRole("button", { name: "Open" }));
    expect(opened).toEqual(["k2"]);
    fireEvent.click(screen.getByRole("button", { name: "What is kept" }));
    expect(screen.getByText(/The list of actions, with no figure/)).toBeTruthy();
  });

  it("removes one only once a person confirmed, and has the list read again", async () => {
    const removed: string[] = [];
    let changed = 0;
    panel({ kept: KEPT, onRemoveKept: async (id) => void removed.push(id), onKeptChanged: () => (changed += 1) });
    fireEvent.click(screen.getByRole("button", { name: "Delete kept scenario Open overflow stretchers" }));
    expect(removed).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Delete it" }));
    await screen.findByRole("button", { name: "Delete kept scenario Open overflow stretchers" }).catch(() => null);
    expect(removed).toEqual(["k2"]);
    expect(changed).toBe(1);
  });
});

const TO_RECORD: Applying = { busy: false, recorded: [], left: 2, steps: [], refused: [], earlier: false, unread: false, elsewhere: [] };
/** A scenario that counts no action. */
const NOTHING: Applying = { ...TO_RECORD, left: 0 };

function result(over: Partial<ComponentProps<typeof ScenarioResult>> = {}) {
  const calls = { applied: 0, discarded: 0 };
  render(
    <ScenarioResult
      open
      onToggle={() => {}}
      letter="A"
      where="Hôpital général juif · at 14:00, in 4 h 45 min"
      atSaid="At 14:00"
      unit="percent"
      before={BEFORE}
      counted={A}
      options={OPTIONS}
      chart={scenarioChart({ steps: A.steps, at: AT, threshold: 100, now: NOW, timeZone: TZ })}
      thresholdSaid="threshold, 100%"
      applying={TO_RECORD}
      onApply={() => (calls.applied += 1)}
      onDiscard={() => (calls.discarded += 1)}
      {...over}
    />,
  );
  return calls;
}

describe("a scenario against the forecast", () => {
  it("sets the scenario beside the forecast, says it is expected and not measured, and draws both lines", () => {
    result();
    expect(screen.getByRole("button", { name: "Scenario A, against the forecast" })).toBeTruthy();
    const figures = screen.getByRole("group", { name: "At 14:00: 246% as forecast, 199% in scenario A. Expected, not a measurement." });
    expect(figures.textContent).toBe("Forecast246%→With A199%expected, not measured");
    fireEvent.click(screen.getByRole("button", { name: "How it was counted" }));
    expect(screen.getByText(/In A, between 160% and 236%: the count made at both ends of the model's range\./)).toBeTruthy();
    const chart = screen.getByRole("img");
    expect(chart.getAttribute("aria-label")).toMatch(/At 14:00: 246% as forecast, 199% in scenario A\. The line of the threshold, 100% is drawn\.$/);
    // The forecast in the colour of what a model says, dashed; the scenario in teal, the colour of the copy.
    const [forecast, scenario] = Array.from(chart.querySelectorAll("polyline"));
    expect([forecast!.getAttribute("class"), forecast!.getAttribute("stroke-dasharray")]).toEqual(["stroke-scenario", "5 3"]);
    expect([scenario!.getAttribute("class"), scenario!.getAttribute("stroke-dasharray")]).toEqual(["stroke-teal", null]);
    // What follows, before and with: 77 patients beyond as forecast, 62 with the scenario.
    expect(screen.getByText("Patients beyond its stretchers").parentElement!.textContent).toBe("Patients beyond its stretchers77 → 62");
  });

  it("says what the figures rest on and what is not counted", () => {
    result({ counted: { ...A, left: [{ key: "call-in-staff", name: "Call in staff for the next shift", why: "It needs 12 h once it is decided: too late for that instant." }] } });
    // That something was assumed is read without a click; what, and what is left out, with one.
    expect(screen.getByText("Rests on 2 assumptions")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "How it was counted" }));
    expect(screen.getByText("Open overflow stretchers: 10 units added to “Functional stretchers”")).toBeTruthy();
    expect(screen.getByText("Assumed · 5 patients, the most this type declares")).toBeTruthy();
    expect(screen.getByText("Not counted, Call in staff for the next shift: It needs 12 h once it is decided: too late for that instant.")).toBeTruthy();
    expect(screen.getByText(/The staff an action takes when its type names none, the supplies it uses, and ward beds: nothing here says them\..*not a run of the engine\./)).toBeTruthy();
  });

  it("records only a scenario that counts something, says before the click what it does not do, and after it what happens next", () => {
    const calls = result();
    expect(screen.getByText("Kept and followed here. Nothing is sent to the hospital.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Decide: record these 2 actions" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard scenario A" }));
    expect(calls).toEqual({ applied: 1, discarded: 1 });
    cleanup();
    result({ applying: { ...TO_RECORD, busy: true } });
    expect((screen.getByRole("button", { name: "Recording…" }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    let live = 0;
    const steps: DecisionStep[] = [
      { key: "decided", label: "Decided", value: "at 09:15 by A person", state: "done" },
      { key: "start", label: "Start it with your team", value: "nothing is sent from here", state: "now" },
    ];
    result({ applying: { ...NOTHING, recorded: ["Open overflow stretchers", "Move up"], steps }, onSeeLive: () => (live += 1) });
    const done = within(screen.getByRole("status"));
    expect(done.getByText("2 decisions recorded")).toBeTruthy();
    expect(within(done.getByRole("list", { name: "What happens next" })).getAllByRole("listitem").map((li) => [li.getAttribute("data-state"), li.textContent])).toEqual([
      ["done", "Decidedat 09:15 by A person"],
      ["now", "Start it with your teamnothing is sent from here"],
    ]);
    // Where each step stands is said in words too, not by a dot alone.
    expect(done.getAllByRole("img").map((d) => d.getAttribute("aria-label"))).toEqual(["Done", "To do now"]);
    // It is recorded: the button that records it is gone, and the next gesture leads to where it is followed.
    expect(screen.queryByRole("button", { name: /^Decide/ })).toBeNull();
    fireEvent.click(done.getByRole("button", { name: "Follow them on the live map" }));
    expect(live).toBe(1);
    cleanup();
    // Everything was refused: nothing is said to be recorded, and it can be tried again.
    result({ applying: { ...TO_RECORD, refused: ["Not recorded, Move up: too late."] } });
    expect(screen.getByText("Not recorded, Move up: too late.")).toBeTruthy();
    expect(screen.queryByText(/recorded$/)).toBeNull();
    expect(screen.getByRole("button", { name: /^Decide/ })).toBeTruthy();
    cleanup();
    // Part of it was refused: what is recorded is named, and the rest can still be recorded.
    const again = result({ applying: { ...NOTHING, recorded: ["Open overflow stretchers"], left: 1, steps, refused: ["Not recorded, Move up: the server did not answer."] } });
    expect(screen.getByText("Recorded: Open overflow stretchers")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Decide: record the 1 not recorded" }));
    expect(again.applied).toBe(1);
    cleanup();
    // With nothing counted the scenario is the forecast: there is nothing to record, and no chart of a difference.
    result({ counted: EMPTY, chart: null, applying: NOTHING });
    expect(screen.getByText(/No action yet: scenario A is the forecast, 246% at 14:00\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Decide/ })).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("says what a person could not guess of what is recorded: an earlier forecast, another hour, a list not read", () => {
    const step: DecisionStep = { key: "decided", label: "Decided", value: "at 09:15", state: "done" };
    result({ applying: { ...NOTHING, recorded: ["Move up"], steps: [step], earlier: true } });
    expect(screen.getByText("Decided on an earlier forecast, with the figures it gave then.")).toBeTruthy();
    cleanup();
    // The peak moved: the button is for the new hour, and what was decided for the other is said beside it.
    result({ applying: { ...TO_RECORD, unread: true, elsewhere: ["Already decided for the peak at 15:00: Move up."] } });
    expect(screen.getByText("Already decided for the peak at 15:00: Move up.")).toBeTruthy();
    expect(screen.getByText("The decisions already recorded here are not read yet.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Decide: record these 2 actions" })).toBeTruthy();
    cleanup();
    // Too late to start now, and decided in time: what was recorded stays.
    result({ counted: { ...EMPTY, left: [{ key: "up", name: "Move up", why: "It needs 3 h once it is decided: too late for that instant." }] }, chart: null, applying: { ...NOTHING, recorded: ["Move up"], steps: [step] } });
    expect(screen.getByText("Decided now, none of its actions would be ready in time. What was recorded is below.")).toBeTruthy();
    expect(screen.getByText("Decision recorded")).toBeTruthy();
  });

  it("keeps the scenario on screen on a click, says when it is kept, and the server's words when it refuses", () => {
    let kept = 0;
    result({ keep: { state: "no", says: null, onKeep: () => (kept += 1) } });
    // That it would be lost is said while it can still be kept.
    expect(screen.getByText("Scenario A is not kept: it is lost when you leave this page.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep scenario A" }));
    expect(kept).toBe(1);
    cleanup();
    result({ keep: { state: "yes", says: null, onKeep: () => (kept += 1) } });
    expect((screen.getByRole("button", { name: "Scenario A is kept" }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    // A scenario with no action is the forecast: there is nothing to keep.
    result({ counted: EMPTY, keep: { state: "no", says: "“x” is not one of this project's action types.", onKeep: null } });
    expect((screen.getByRole("button", { name: "Keep scenario A" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toBe("“x” is not one of this project's action types.");
    cleanup();
    result();
    expect(screen.queryByRole("button", { name: /Keep scenario/ })).toBeNull();
  });

  it("gives no figure while the scenario is being counted, and the server's words when it refuses", () => {
    result({ counted: null, chart: null });
    expect(screen.getByText("Being counted.")).toBeTruthy();
    expect(screen.queryByText("With A")).toBeNull();
    cleanup();
    result({ counted: { ...EMPTY, problem: "It would leave nothing for “Stretcher occupancy” to be counted over at Hôpital général juif." }, chart: null });
    expect(screen.getByText(/It would leave nothing for “Stretcher occupancy” to be counted over/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /^Decide/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});
