// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/auth";
import type { TwinAlertRule, TwinMetric } from "@/lib/platform-api";

import type { ActionType } from "../analyst-api";
import type { SignalType } from "../signals-api";

const api = vi.hoisted(() => ({
  listTwinAlertRules: vi.fn(),
  listTwinMetrics: vi.fn(),
  createTwinAlertRule: vi.fn(),
  updateTwinAlertRule: vi.fn(),
  deleteTwinAlertRule: vi.fn(),
  tryTwinAlertRule: vi.fn(),
}));
vi.mock("@/lib/platform-api", async (orig) => ({ ...(await orig<typeof import("@/lib/platform-api")>()), ...api }));

const signals = vi.hoisted(() => ({
  getCommandBoard: vi.fn(),
  setSignalTypeAlertMetric: vi.fn(),
}));
vi.mock("../signals-api", async (orig) => ({ ...(await orig<typeof import("../signals-api")>()), ...signals }));

const analyst = vi.hoisted(() => ({ fetchDeclaredActionTypes: vi.fn() }));
vi.mock("../analyst-api", async (orig) => ({ ...(await orig<typeof import("../analyst-api")>()), ...analyst }));

import { AlertRulesPage } from "./AlertRules";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

const metric = (key: string, label: string): TwinMetric =>
  ({ id: `m-${key}`, organizationId: "o1", key, label, objectType: "Installation", unit: "percent", numerator: {} }) as unknown as TwinMetric;

const OCCUPANCY = metric("occupancy", "Occupation des civières");
const WAIT = metric("wait_hours", "Séjour moyen");

const rule = (id: string, more: Partial<TwinAlertRule> = {}): TwinAlertRule => ({
  id,
  environmentId: "e1",
  unitKind: null,
  metric: "occupancy",
  op: ">",
  threshold: 100,
  severity: "critical",
  messageTemplate: "{unit} is at {value}%",
  recommendationTemplate: "",
  asMeasured: true,
  aheadHours: null,
  signals: { raised: 0, open: 0, closed: 0, falsePositives: 0, clearedOnOwn: 0 },
  ...more,
});

const OVERFLOW: SignalType = {
  id: "st1",
  organizationId: "o1",
  key: "ed_overflow",
  name: "Emergency overflow",
  domain: "Emergency",
  workflowId: "w1",
  defaultSeverity: "critical",
  description: null,
  active: true,
  alertMetric: "occupancy",
} as SignalType;

const LONG_STAY: SignalType = { ...OVERFLOW, id: "st2", key: "long_stay", name: "Long stays", domain: "Flow", alertMetric: null };

const action = (key: string, name: string, active = true): ActionType => ({ key, name, active }) as unknown as ActionType;
const OPEN = action("open-overflow-stretchers", "Open overflow stretchers");
const DIVERT = action("divert-ambulances", "Send ambulances elsewhere");
const ORDER = action("order-supplies", "Order supplies", false);

const FIXED = { enough: true, days: 28, units: 107, readings: 60000, newPerDay: 49.46, openAtOnce: 44.1, openNow: { high: 36, low: 0 }, usual: null };
const HABIT = {
  ...FIXED,
  newPerDay: 2.32,
  openAtOnce: 2,
  openNow: { high: 1, low: 9 },
  usual: { limits: { low: -2.99, high: 3.05 }, most: 99.9, spread: Array.from({ length: 50 }, (_, i) => (i > 5 && i < 45 ? 100 : 1)) },
};

/** What the page reads on arrival. */
type Served = { metrics?: TwinMetric[]; signalTypes?: SignalType[]; actionTypes?: ActionType[] | null };

function served(rules: TwinAlertRule[], more: Served = {}) {
  api.listTwinAlertRules.mockResolvedValue({ rules });
  api.listTwinMetrics.mockResolvedValue({ metrics: more.metrics ?? [OCCUPANCY, WAIT] });
  signals.getCommandBoard.mockResolvedValue({ signalTypes: more.signalTypes ?? [OVERFLOW, LONG_STAY] });
  if (more.actionTypes === null) analyst.fetchDeclaredActionTypes.mockRejectedValue(new Error("no action types"));
  else analyst.fetchDeclaredActionTypes.mockResolvedValue(more.actionTypes ?? [OPEN, DIVERT, ORDER]);
}

async function page(rules: TwinAlertRule[], more: Served = {}) {
  served(rules, more);
  render(<AlertRulesPage env="demo" />);
  await screen.findByRole("heading", { name: "When to raise an alert" });
  return within(screen.getByRole("region", { name: "Rules" }));
}

const card = (title: string) => within(screen.getByRole("listitem", { name: title }));
const form = () => within(screen.getByRole("form"));

beforeEach(() => {
  api.createTwinAlertRule.mockResolvedValue({});
  api.updateTwinAlertRule.mockResolvedValue({});
  api.deleteTwinAlertRule.mockResolvedValue({});
  api.tryTwinAlertRule.mockImplementation(async (_env: string, r: { usual?: unknown }) => (r.usual ? HABIT : FIXED));
  signals.setSignalTypeAlertMetric.mockResolvedValue({});
});

describe("the rules of a project, under Ontology", () => {
  it("names each rule the way a person says it, with its severity and what it is read on", async () => {
    const list = await page([rule("r1"), rule("r2", { metric: "wait_hours", op: ">=", threshold: 12.5, severity: "warn", unitKind: "hospital" })]);

    const first = card("Occupation des civières over 100");
    expect(first.getByText("critical")).toBeTruthy();
    expect(first.getByText("On Installation · as measured only · lists every action that fits")).toBeTruthy();
    // A rule that only looks at the measure carries no tag of a forecast.
    expect(first.queryByText("Also ahead")).toBeNull();

    const second = card("Séjour moyen at or over 12.5");
    expect(second.getByText("warn")).toBeTruthy();
    expect(second.getByText("On Installation, units of kind hospital only · as measured only · lists every action that fits")).toBeTruthy();

    // The count beside the heading is the count of rules.
    expect(list.getByText("2")).toBeTruthy();
  });

  it("tags a rule that looks ahead, in the colour of a forecast, and says where its alert is read", async () => {
    await page([rule("r1", { aheadHours: 6 }), rule("r2", { metric: "wait_hours", asMeasured: false, aheadHours: 24 })]);

    const both = card("Occupation des civières over 100");
    const tag = both.getByText("Also ahead");
    expect(tag.className).toContain("text-scenario");
    expect(tag.className).not.toContain("danger");
    expect(both.getByText("On Installation · as measured, and 6 hours ahead on a shown forecast · lists every action that fits")).toBeTruthy();
    expect(both.getByText("Raised ahead, an alert is read on the Network page. It is never counted as measured and raises no signal.")).toBeTruthy();

    const only = card("Séjour moyen over 100");
    expect(only.getByText("Ahead only")).toBeTruthy();
    expect(only.getByText("On Installation · 24 hours ahead on a shown forecast, not as measured · lists every action that fits")).toBeTruthy();
  });

  it("says where a measured alert leads, and warns when it reaches nobody", async () => {
    await page([rule("r1"), rule("r2", { metric: "wait_hours" })]);

    expect(card("Occupation des civières over 100").getByText("Measured, its alert reaches Response as “Emergency overflow”, in Emergency.")).toBeTruthy();
    expect(card("Séjour moyen over 100").getByRole("alert").textContent).toContain("Its alerts reach nobody: no signal type claims this measure.");
  });

  it("does not warn about signals for a rule that only looks ahead: it raises none", async () => {
    await page([rule("r1", { metric: "wait_hours", asMeasured: false, aheadHours: 6 })]);

    const only = card("Séjour moyen over 100");
    expect(only.queryByRole("alert")).toBeNull();
    expect(only.queryByText(/reaches Response/)).toBeNull();
    // Nor is it told that it "has raised no signal yet": it never will.
    expect(only.queryByRole("group", { name: "What became of its signals" })).toBeNull();
  });

  it("keeps the signals of a rule that looked at the measure before it only looked ahead", async () => {
    await page([rule("r1", { asMeasured: false, aheadHours: 6, signals: { raised: 12, open: 0, closed: 12, falsePositives: 1, clearedOnOwn: 0 } })]);

    const outcomes = within(card("Occupation des civières over 100").getByRole("group", { name: "What became of its signals" }));
    expect(outcomes.getByText("12 signals raised: 0 open, 12 closed.")).toBeTruthy();
  });

  it("says what became of the signals a rule raised", async () => {
    await page([rule("r1", { signals: { raised: 2878, open: 46, closed: 2832, falsePositives: 3, clearedOnOwn: 2810 } })]);

    const outcomes = within(card("Occupation des civières over 100").getByRole("group", { name: "What became of its signals" }));
    expect(outcomes.getByText("2,878 signals raised: 46 open, 2,832 closed.")).toBeTruthy();
    expect(outcomes.getByText("3 of the 2,832 closed were dismissed as false positives: 0.1%.")).toBeTruthy();
  });

  it("says what became of the alerts a rule raised ahead, apart from its signals", async () => {
    await page([
      rule("r1", {
        aheadHours: 6,
        signals: { raised: 4, open: 1, closed: 3, falsePositives: 0, clearedOnOwn: 0 },
        ahead: { raised: 7, open: 1, dismissed: 1, ended: 5, endedAs: { measured: 2, cleared: 1, notShown: 1, rule: 1 } },
      }),
    ]);

    const shown = card("Occupation des civières over 100");
    const ahead = within(shown.getByRole("group", { name: "What became of its alerts raised ahead" }));
    expect(ahead.getByText("7 alerts raised ahead: 1 open, 1 dismissed, 5 ended.")).toBeTruthy();
    expect(ahead.getByText("2 ended when the measure passed the threshold itself.")).toBeTruthy();
    // A forecast that stopped passing the threshold is said as that, and never called a false alarm.
    expect(ahead.getByText(/^1 ended when the forecast no longer passed the threshold\. That is not a false alarm/)).toBeTruthy();
    expect(ahead.getByText("· forecasts, counted apart")).toBeTruthy();
    // The signals keep their own count: nothing raised ahead is in it.
    const ofSignals = within(shown.getByRole("group", { name: "What became of its signals" }));
    expect(ofSignals.getByText("4 signals raised: 1 open, 3 closed.")).toBeTruthy();
    expect(ofSignals.queryByText(/raised ahead/)).toBeNull();
  });

  it("says a rule that looks ahead has raised none yet, and nothing of it for a rule that does not look ahead", async () => {
    const none = { raised: 0, open: 0, dismissed: 0, ended: 0, endedAs: { measured: 0, cleared: 0, notShown: 0, rule: 0 } };
    await page([rule("r1", { aheadHours: 6, ahead: none }), rule("r2", { metric: "wait_hours", ahead: none })]);

    const looking = within(card("Occupation des civières over 100").getByRole("group", { name: "What became of its alerts raised ahead" }));
    expect(looking.getByText(/^This rule has raised no alert ahead yet\./)).toBeTruthy();
    expect(card("Séjour moyen over 100").queryByRole("group", { name: "What became of its alerts raised ahead" })).toBeNull();
  });

  it("keeps the count of a rule that no longer looks ahead, and claims nothing when the server does not count them", async () => {
    await page([
      rule("r1", { ahead: { raised: 3, open: 0, dismissed: 0, ended: 3, endedAs: { measured: 0, cleared: 0, notShown: 0, rule: 3 } } }),
      rule("r2", { metric: "wait_hours", aheadHours: 6 }),
    ]);

    const kept = within(card("Occupation des civières over 100").getByRole("group", { name: "What became of its alerts raised ahead" }));
    expect(kept.getByText("3 ended when the rule stopped looking ahead, or stopped covering the unit.")).toBeTruthy();
    // An older server says nothing of them: no count, so no sentence.
    expect(card("Séjour moyen over 100").queryByRole("group", { name: "What became of its alerts raised ahead" })).toBeNull();
  });

  it("names a rule whose measure is gone by the key it kept, and says so", async () => {
    await page([rule("r1", { metric: "old_key" })]);

    expect(card("old_key over 100").getByText("On a measure this project no longer defines · as measured only · lists every action that fits")).toBeTruthy();
  });

  it("says what a rule that looks ahead sets off, down to a person deciding", async () => {
    await page([rule("r1")]);

    const steps = Array.from(screen.getByRole("button", { name: "What a rule that looks ahead sets off" }).parentElement!.querySelectorAll("li"));
    expect(steps).toHaveLength(5);
    expect(steps[1]!.textContent).toBe("An alert opens on the Network page, marked as raised ahead.");
    expect(steps[4]!.textContent).toBe("A person compares them and records a decision. Nothing is applied on its own.");
  });

  it("says when there is no rule, and when there is no measure a rule could watch", async () => {
    const list = await page([], { metrics: [] });

    expect(list.getByText("No rule yet: nothing the twin measures can raise an alert.")).toBeTruthy();
    expect(list.getByText(/This project defines no measure yet/)).toBeTruthy();
    expect((list.getByRole("button", { name: "Add a rule" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("says why the rules could not be read", async () => {
    api.listTwinAlertRules.mockRejectedValue(new ApiError(503, "unavailable", "The twin is not answering."));
    api.listTwinMetrics.mockResolvedValue({ metrics: [] });
    signals.getCommandBoard.mockResolvedValue({ signalTypes: [] });
    analyst.fetchDeclaredActionTypes.mockResolvedValue([]);
    render(<AlertRulesPage env="demo" />);

    expect((await screen.findByRole("alert")).textContent).toBe("The rules could not be read: The twin is not answering.");
  });

  it("still lists the rules when the signal types cannot be read", async () => {
    api.listTwinAlertRules.mockResolvedValue({ rules: [rule("r1", { asMeasured: false, aheadHours: 6 })] });
    api.listTwinMetrics.mockResolvedValue({ metrics: [OCCUPANCY] });
    signals.getCommandBoard.mockRejectedValue(new Error("no board"));
    analyst.fetchDeclaredActionTypes.mockRejectedValue(new Error("no action types"));
    render(<AlertRulesPage env="demo" />);

    expect(await screen.findByRole("listitem", { name: "Occupation des civières over 100" })).toBeTruthy();
  });
});

describe("changing a rule", () => {
  it("opens the rule beside the list, as the server holds it", async () => {
    await page([rule("r1", { aheadHours: 6 })]);
    expect(screen.getByText("Choose a rule to change it, or add one.")).toBeTruthy();

    fireEvent.click(card("Occupation des civières over 100").getByRole("button", { name: "Edit" }));

    expect(screen.getByRole("form", { name: "The rule: Occupation des civières over 100" })).toBeTruthy();
    expect(card("Occupation des civières over 100").getByText("Being edited")).toBeTruthy();
    expect((form().getByLabelText("Measure or formula") as HTMLSelectElement).value).toBe("occupancy");
    expect((form().getByLabelText("is") as HTMLSelectElement).value).toBe(">");
    expect((form().getByLabelText("Threshold") as HTMLInputElement).value).toBe("100");
    expect((form().getByLabelText("Hours of notice") as HTMLInputElement).value).toBe("6");
    expect((form().getByLabelText(/^As measured/) as HTMLInputElement).checked).toBe(true);
    expect((form().getByLabelText(/^Ahead, when a shown forecast/) as HTMLInputElement).checked).toBe(true);
    // Read on the object type its measure reads.
    expect(form().getByText(/Read on Installation\./)).toBeTruthy();
  });

  it("watches a formula in place of a measure, only the way it can be looked at", async () => {
    served([rule("r1")]);
    api.listTwinAlertRules.mockResolvedValue({ rules: [rule("r1")], formulas: [{ metric: "short:nurses", label: "Nurses needed: people short", looks: "ahead" }] });
    render(<AlertRulesPage env="demo" />);
    await screen.findByText("Choose a rule to change it, or add one.");
    fireEvent.click(card("Occupation des civières over 100").getByRole("button", { name: "Edit" }));
    fireEvent.change(form().getByLabelText("Measure or formula"), { target: { value: "short:nurses" } });
    const [measured, ahead] = [form().getByLabelText(/^As measured/), form().getByLabelText(/^Ahead, when a shown forecast/)] as HTMLInputElement[];
    expect([measured!.checked, measured!.disabled, ahead!.checked, ahead!.disabled]).toEqual([false, true, true, true]);
    expect((form().getByLabelText("Threshold") as HTMLInputElement).value).toBe("1");
    expect(form().getByText(/Rests on a forecast: looked at ahead only/)).toBeTruthy();
  });

  it("offers the comparison in words", async () => {
    await page([rule("r1")]);
    fireEvent.click(card("Occupation des civières over 100").getByRole("button", { name: "Edit" }));

    const options = within(form().getByLabelText("is")).getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["over", "at or over", "under", "at or under", "equal to"]);
  });

  it("saves a rule that now looks six hours ahead, and reads the list again", async () => {
    await page([rule("r1")]);
    fireEvent.click(card("Occupation des civières over 100").getByRole("button", { name: "Edit" }));

    fireEvent.click(form().getByLabelText(/^Ahead, when a shown forecast/));
    fireEvent.click(form().getByRole("button", { name: "Save" }));

    await waitFor(() => expect(api.updateTwinAlertRule).toHaveBeenCalledTimes(1));
    expect(api.updateTwinAlertRule).toHaveBeenCalledWith("demo", "r1", {
      metric: "occupancy",
      op: ">",
      threshold: 100,
      severity: "critical",
      unitKind: null,
      messageTemplate: "{unit} is at {value}%",
      recommendationTemplate: undefined,
      asMeasured: true,
      aheadHours: 6,
      actionKeys: null,
      usual: null,
    });
    await waitFor(() => expect(screen.queryByRole("form")).toBeNull());
    expect(api.listTwinAlertRules).toHaveBeenCalledTimes(2);
  });

  it("refuses a rule that looks at nothing, without calling the server", async () => {
    await page([rule("r1")]);
    fireEvent.click(card("Occupation des civières over 100").getByRole("button", { name: "Edit" }));

    fireEvent.click(form().getByLabelText(/^As measured/));
    fireEvent.click(form().getByRole("button", { name: "Save" }));

    expect((await form().findByRole("alert")).textContent).toBe("A rule looks at the measure, at a shown forecast, or at both. Tick one at least.");
    expect(api.updateTwinAlertRule).not.toHaveBeenCalled();
  });

  it("says why a rule was not saved, and keeps the form open", async () => {
    api.updateTwinAlertRule.mockRejectedValue(new ApiError(400, "invalid", "The threshold is out of range."));
    await page([rule("r1")]);
    fireEvent.click(card("Occupation des civières over 100").getByRole("button", { name: "Edit" }));
    fireEvent.click(form().getByRole("button", { name: "Save" }));

    expect((await form().findByRole("alert")).textContent).toBe("The threshold is out of range.");
    expect(screen.getByRole("form")).toBeTruthy();
  });

  it("adds a rule on the first measure of the project", async () => {
    const list = await page([]);
    fireEvent.click(list.getByRole("button", { name: "Add a rule" }));

    expect(screen.getByRole("form", { name: "The rule: New rule" })).toBeTruthy();
    fireEvent.change(form().getByLabelText("Threshold"), { target: { value: "95" } });
    fireEvent.click(form().getByRole("button", { name: "Save" }));

    await waitFor(() => expect(api.createTwinAlertRule).toHaveBeenCalledTimes(1));
    expect(api.createTwinAlertRule.mock.calls[0]![1]).toMatchObject({ metric: "occupancy", op: ">=", threshold: 95, severity: "critical", asMeasured: true, aheadHours: null });
  });

  it("closes the form without saving on Cancel", async () => {
    await page([rule("r1")]);
    fireEvent.click(card("Occupation des civières over 100").getByRole("button", { name: "Edit" }));
    fireEvent.click(form().getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("form")).toBeNull();
    expect(api.updateTwinAlertRule).not.toHaveBeenCalled();
  });

  it("shows the wiring of a measured rule, and none for a rule that only looks ahead", async () => {
    await page([rule("r1"), rule("r2", { metric: "wait_hours" })]);

    fireEvent.click(card("Occupation des civières over 100").getByRole("button", { name: "Edit" }));
    expect(form().getByText(/Reaches Response as/)).toBeTruthy();
    fireEvent.click(form().getByRole("button", { name: "Cancel" }));

    fireEvent.click(card("Séjour moyen over 100").getByRole("button", { name: "Edit" }));
    expect(form().getByText("This alert will reach nobody.")).toBeTruthy();

    // A rule that no longer looks at the measure raises no signal: there is no wiring to show.
    fireEvent.click(form().getByLabelText(/^As measured/));
    expect(form().queryByText("This alert will reach nobody.")).toBeNull();
  });

  it("wires a measure to a signal type from the form", async () => {
    await page([rule("r2", { metric: "wait_hours" })]);
    fireEvent.click(card("Séjour moyen over 100").getByRole("button", { name: "Edit" }));

    fireEvent.change(form().getByLabelText("Raise it as"), { target: { value: "long_stay" } });
    fireEvent.click(form().getByRole("button", { name: "Wire it" }));

    await waitFor(() => expect(signals.setSignalTypeAlertMetric).toHaveBeenCalledWith("demo", "long_stay", "wait_hours", false));
    // The signal types are read again, so the notice follows.
    await waitFor(() => expect(signals.getCommandBoard).toHaveBeenCalledTimes(2));
  });
});

describe("the actions a rule lists", () => {
  const lists = () => within(form().getByRole("group", { name: "The actions to list" }));

  it("says on the card which actions a rule names, by their name, and which keys name nothing any more", async () => {
    await page([rule("r1", { actionKeys: ["divert-ambulances", "open-overflow-stretchers", "old-key"] }), rule("r2", { metric: "wait_hours", actionKeys: ["old-key"] })]);

    const first = card("Occupation des civières over 100");
    expect(first.getByText("On Installation · as measured only · lists only 3 actions")).toBeTruthy();
    expect(first.getByText("Listed when it raises an alert: Send ambulances elsewhere, Open overflow stretchers. No longer declared: old-key.")).toBeTruthy();
    expect(card("Séjour moyen over 100").getByText("None of the actions it names is declared any more: its alerts list nothing to do.")).toBeTruthy();
  });

  it("lists every action unless told otherwise, and shows no action type to tick until then", async () => {
    await page([rule("r1")]);
    fireEvent.click(card("Occupation des civières over 100").getByRole("button", { name: "Edit" }));

    expect((lists().getByLabelText("Every action that applies at the site") as HTMLInputElement).checked).toBe(true);
    expect((lists().getByLabelText("Only these actions") as HTMLInputElement).checked).toBe(false);
    expect(lists().queryByRole("list", { name: "Action types" })).toBeNull();
    expect(lists().getByText(/The rule lists\. It applies nothing: a person decides, on the Network page\./)).toBeTruthy();
  });

  it("saves the actions ticked, in the order they were ticked", async () => {
    await page([rule("r1")]);
    fireEvent.click(card("Occupation des civières over 100").getByRole("button", { name: "Edit" }));

    fireEvent.click(lists().getByLabelText("Only these actions"));
    // A type that is switched off can be named: it is said that it will not be listed while it is off.
    expect(lists().getByLabelText(/^Order supplies · switched off, so not listed/)).toBeTruthy();
    fireEvent.click(lists().getByLabelText("Send ambulances elsewhere"));
    fireEvent.click(lists().getByLabelText("Open overflow stretchers"));
    fireEvent.click(form().getByRole("button", { name: "Save" }));

    await waitFor(() => expect(api.updateTwinAlertRule).toHaveBeenCalledTimes(1));
    expect(api.updateTwinAlertRule.mock.calls[0]![2]).toMatchObject({ actionKeys: ["divert-ambulances", "open-overflow-stretchers"] });
  });

  it("refuses only these actions with none ticked", async () => {
    await page([rule("r1")]);
    fireEvent.click(card("Occupation des civières over 100").getByRole("button", { name: "Edit" }));
    fireEvent.click(lists().getByLabelText("Only these actions"));
    fireEvent.click(form().getByRole("button", { name: "Save" }));

    expect((await form().findByRole("alert")).textContent).toBe("Tick one action at least, or list every action that applies.");
    expect(api.updateTwinAlertRule).not.toHaveBeenCalled();
  });

  it("opens a rule that names some with them ticked, a key that names nothing included, and unticks it", async () => {
    await page([rule("r1", { actionKeys: ["divert-ambulances", "old-key"] })]);
    fireEvent.click(card("Occupation des civières over 100").getByRole("button", { name: "Edit" }));

    expect((lists().getByLabelText("Only these actions") as HTMLInputElement).checked).toBe(true);
    expect((lists().getByLabelText("Send ambulances elsewhere") as HTMLInputElement).checked).toBe(true);
    expect((lists().getByLabelText("Open overflow stretchers") as HTMLInputElement).checked).toBe(false);
    const goneBox = lists().getByLabelText(/^old-key · no longer declared, so not listed/) as HTMLInputElement;
    expect(goneBox.checked).toBe(true);

    fireEvent.click(goneBox);
    fireEvent.click(form().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.updateTwinAlertRule).toHaveBeenCalledTimes(1));
    expect(api.updateTwinAlertRule.mock.calls[0]![2]).toMatchObject({ actionKeys: ["divert-ambulances"] });
  });

  it("lists every action again when told so, and sends null", async () => {
    await page([rule("r1", { actionKeys: ["divert-ambulances"] })]);
    fireEvent.click(card("Occupation des civières over 100").getByRole("button", { name: "Edit" }));
    fireEvent.click(lists().getByLabelText("Every action that applies at the site"));
    fireEvent.click(form().getByRole("button", { name: "Save" }));

    await waitFor(() => expect(api.updateTwinAlertRule).toHaveBeenCalledTimes(1));
    expect(api.updateTwinAlertRule.mock.calls[0]![2]).toMatchObject({ actionKeys: null });
  });

  it("says when the action types cannot be read, and keeps what the rule names", async () => {
    await page([rule("r1", { actionKeys: ["divert-ambulances", "open-overflow-stretchers"] })], { actionTypes: null });

    // The card names them by key: it is all there is to say.
    expect(card("Occupation des civières over 100").getByText("Listed when it raises an alert: divert-ambulances, open-overflow-stretchers.")).toBeTruthy();
    fireEvent.click(card("Occupation des civières over 100").getByRole("button", { name: "Edit" }));
    expect(lists().getByText(/could not be read: the list cannot be changed here\. The rule keeps the 2 it names\./)).toBeTruthy();
    fireEvent.click(form().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.updateTwinAlertRule).toHaveBeenCalledTimes(1));
    expect(api.updateTwinAlertRule.mock.calls[0]![2]).toMatchObject({ actionKeys: ["divert-ambulances", "open-overflow-stretchers"] });
  });

  it("says when the project declares no action type", async () => {
    await page([rule("r1")], { actionTypes: [] });
    fireEvent.click(card("Occupation des civières over 100").getByRole("button", { name: "Edit" }));
    fireEvent.click(lists().getByLabelText("Only these actions"));

    expect(lists().getByText("This project declares no action type. They are set under Ontology, Action types.")).toBeTruthy();
  });
});

describe("deleting a rule", () => {
  it("asks first, saying what goes with it, and deletes on a yes", async () => {
    const asked = vi.spyOn(window, "confirm").mockReturnValue(true);
    await page([rule("r1", { aheadHours: 6 })]);

    fireEvent.click(card("Occupation des civières over 100").getByRole("button", { name: "Delete" }));

    expect(asked.mock.calls[0]![0]).toContain("Delete the rule “Occupation des civières over 100”?");
    expect(asked.mock.calls[0]![0]).toContain("The alerts it raised ahead, on a forecast, go with it.");
    await waitFor(() => expect(api.deleteTwinAlertRule).toHaveBeenCalledWith("demo", "r1"));
    await waitFor(() => expect(api.listTwinAlertRules).toHaveBeenCalledTimes(2));
  });

  it("deletes nothing on a no", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    await page([rule("r1")]);

    fireEvent.click(card("Occupation des civières over 100").getByRole("button", { name: "Delete" }));

    expect(api.deleteTwinAlertRule).not.toHaveBeenCalled();
  });
});

describe("a rule that compares each unit with its own habit", () => {
  const edit = async () => {
    await page([rule("r1")]);
    fireEvent.click(card("Occupation des civières over 100").getByRole("button", { name: "Edit" }));
  };
  const toUsual = () => fireEvent.change(form().getByLabelText("Compare with"), { target: { value: "usual" } });

  it("shows what it would have raised beside the fixed number, before it is saved", async () => {
    await edit();
    toUsual();
    const box = within(form().getByRole("region", { name: "On the last 28 days" }));
    await box.findByText("2.3 new a day · 2 open at once · 10 now");
    expect(box.getByText("49 new a day · 44 open at once · 36 now")).toBeTruthy();
    expect(box.getByRole("img", { name: "Distances from the habit, in spreads. Too far: under -3.0 or over 3.0." })).toBeTruthy();
    // Each of the two rules was asked about once.
    expect(api.tryTwinAlertRule).toHaveBeenCalledTimes(2);
    expect(api.updateTwinAlertRule).not.toHaveBeenCalled();
  });

  it("takes a confidence that is written, and one that is clicked", async () => {
    await edit();
    toUsual();
    const field = form().getByLabelText("Confidence, %") as HTMLInputElement;
    fireEvent.click(form().getByRole("button", { name: "95" }));
    expect(field.value).toBe("95");
    fireEvent.change(field, { target: { value: "99,5" } });
    fireEvent.change(form().getByLabelText("Alert when"), { target: { value: "high" } });
    fireEvent.change(form().getByLabelText("Readings in a row"), { target: { value: "3" } });
    fireEvent.click(form().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.updateTwinAlertRule).toHaveBeenCalledTimes(1));
    expect(api.updateTwinAlertRule.mock.calls[0]![2]).toMatchObject({ op: ">", threshold: 100, asMeasured: true, aheadHours: null, usual: { confidence: 99.5, side: "high", readings: 3 } });
  });

  it("refuses 100% as it is typed, and saves nothing", async () => {
    await edit();
    toUsual();
    fireEvent.change(form().getByLabelText("Confidence, %"), { target: { value: "100" } });
    expect(form().getByRole("alert").textContent).toBe("At 100%, no alert could ever open. Highest here: 99.9%.");
    // Nothing to try either: the box waits for a confidence that holds.
    expect(form().queryByRole("region", { name: "On the last 28 days" })).toBeNull();
    fireEvent.click(form().getByRole("button", { name: "Save" }));
    expect(api.updateTwinAlertRule).not.toHaveBeenCalled();
  });

  it("does not offer to look ahead: a habit is kept of readings, not of forecasts", async () => {
    await edit();
    expect(form().getByRole("group", { name: "Looked at" })).toBeTruthy();
    toUsual();
    expect(form().queryByRole("group", { name: "Looked at" })).toBeNull();
  });

  it("says so when the past could not be counted, and still lets the rule be saved", async () => {
    api.tryTwinAlertRule.mockRejectedValue(new Error("down"));
    await edit();
    await form().findByText("could not be counted");
    expect((form().getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("is listed by what it looks for", async () => {
    await page([rule("r1", { usual: { confidence: 99, side: "both", readings: 2 } })]);
    const c = card("Occupation des civières unusually high or low here");
    expect(c.getByText(/against each unit's own habit, 99% sure, 2 readings in a row/)).toBeTruthy();
  });
});
