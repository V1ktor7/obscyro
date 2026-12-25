import { describe, expect, it } from "vitest";

import type { TwinAlertRule } from "@/lib/platform-api";

import { RULE_ACTIONS_MOST, aheadTag, blankRule, confidenceOf, draftOfRule, listedNames, listsSaid, lookedAt, lookedAtDraft, onFormula, opWords, ruleAheadLines, ruleBody, ruleOutcomeLines, ruleScope, ruleTitle, sharePct } from "./alert-rules";

describe("what became of the signals a rule raised", () => {
  it("gives the share of false positives among the signals that were closed", () => {
    expect(ruleOutcomeLines({ raised: 2878, open: 46, closed: 2832, falsePositives: 3, clearedOnOwn: 2810 })).toEqual([
      "2,878 signals raised: 46 open, 2,832 closed.",
      "3 of the 2,832 closed were dismissed as false positives: 0.1%.",
      "2,810 were closed after the alert cleared on its own, with nobody having had to act.",
    ]);
  });

  it("gives no share while no signal is closed: an open signal has not been judged", () => {
    expect(ruleOutcomeLines({ raised: 12, open: 12, closed: 0, falsePositives: 0, clearedOnOwn: 0 })).toEqual([
      "12 signals raised: 12 open, 0 closed.",
      "None is closed yet, so there is no share of false positives to give.",
    ]);
  });

  it("says when a rule has raised nothing, and why that can be", () => {
    expect(ruleOutcomeLines({ raised: 0, open: 0, closed: 0, falsePositives: 0, clearedOnOwn: 0 })).toEqual([
      "This rule has raised no signal yet. An alert only becomes a signal when a signal type claims its measure.",
    ]);
  });

  it("writes one signal as one signal", () => {
    expect(ruleOutcomeLines({ raised: 1, open: 0, closed: 1, falsePositives: 1, clearedOnOwn: 0 })).toEqual([
      "1 signal raised: 0 open, 1 closed.",
      "1 of the 1 closed was dismissed as a false positive: 100%.",
    ]);
  });

  it("claims nothing when the API said nothing of the rule's signals", () => {
    expect(ruleOutcomeLines(undefined)).toEqual([]);
    expect(ruleOutcomeLines(null)).toEqual([]);
  });
});

describe("what became of the alerts a rule raised ahead", () => {
  const NONE = { raised: 0, open: 0, dismissed: 0, ended: 0, endedAs: { measured: 0, cleared: 0, notShown: 0, rule: 0 } };

  it("counts them in their three states, then says why the ended ones ended", () => {
    expect(ruleAheadLines({ raised: 1207, open: 2, dismissed: 1, ended: 1204, endedAs: { measured: 1100, cleared: 90, notShown: 13, rule: 1 } }, true)).toEqual([
      "1,207 alerts raised ahead: 2 open, 1 dismissed, 1,204 ended.",
      "1,100 ended when the measure passed the threshold itself.",
      "90 ended when the forecast no longer passed the threshold. That is not a false alarm: nothing says whether the forecast was wrong or whether something was done in time.",
      "13 ended when no shown model forecast the measure any more.",
      "1 ended when the rule stopped looking ahead, or stopped covering the unit.",
    ]);
  });

  it("leaves out a reason no alert ended for, and gives no share of anything", () => {
    const lines = ruleAheadLines({ raised: 3, open: 0, dismissed: 0, ended: 3, endedAs: { measured: 3, cleared: 0, notShown: 0, rule: 0 } }, true);
    expect(lines).toEqual(["3 alerts raised ahead: 0 open, 0 dismissed, 3 ended.", "3 ended when the measure passed the threshold itself."]);
    expect(lines.join(" ")).not.toMatch(/%|false positive/);
  });

  it("says when none has ended yet, and writes one alert as one alert", () => {
    expect(ruleAheadLines({ ...NONE, raised: 1, open: 1 }, true)).toEqual(["1 alert raised ahead: 1 open, 0 dismissed, 0 ended.", "None has ended yet."]);
  });

  it("says a rule that looks ahead has raised none yet, and nothing for a rule that does not look ahead", () => {
    expect(ruleAheadLines(NONE, true)).toEqual(["This rule has raised no alert ahead yet. One is raised when a shown forecast passes the threshold with the notice asked for."]);
    expect(ruleAheadLines(NONE, false)).toEqual([]);
  });

  it("keeps the count of a rule that no longer looks ahead", () => {
    expect(ruleAheadLines({ ...NONE, raised: 2, ended: 2, endedAs: { ...NONE.endedAs, rule: 2 } }, false)).toEqual([
      "2 alerts raised ahead: 0 open, 0 dismissed, 2 ended.",
      "2 ended when the rule stopped looking ahead, or stopped covering the unit.",
    ]);
  });

  it("claims nothing when the API said nothing of them", () => {
    expect(ruleAheadLines(undefined, true)).toEqual([]);
    expect(ruleAheadLines(null, true)).toEqual([]);
  });
});

describe("a share a person can read", () => {
  it("is never rounded to zero when it is not zero", () => {
    expect(sharePct(0, 2832)).toBe("0%");
    expect(sharePct(1, 2832)).toBe("less than 0.1%");
    expect(sharePct(3, 2832)).toBe("0.1%");
    expect(sharePct(12, 300)).toBe("4%");
    expect(sharePct(45, 300)).toBe("15%");
    expect(sharePct(7, 7)).toBe("100%");
  });

  it("gives no share of nothing", () => {
    expect(sharePct(0, 0)).toBe("0%");
  });
});

describe("what a rule looks at", () => {
  it("is said in the list: the measure, a forecast with its hours of notice, or both", () => {
    expect(lookedAt({ asMeasured: true, aheadHours: null })).toBe("as measured only");
    expect(lookedAt({ asMeasured: true, aheadHours: 6 })).toBe("as measured, and 6 hours ahead on a shown forecast");
    expect(lookedAt({ asMeasured: false, aheadHours: 6 })).toBe("6 hours ahead on a shown forecast, not as measured");
    expect(lookedAt({ asMeasured: true, aheadHours: 1 })).toBe("as measured, and 1 hour ahead on a shown forecast");
    // A rule read from a server that does not say: it looks at the measure, as every rule did.
    expect(lookedAt({})).toBe("as measured only");
  });

  it("is a tag on a rule that looks at a forecast, and none on one that does not", () => {
    expect(aheadTag({ asMeasured: true, aheadHours: 6 })).toBe("Also ahead");
    expect(aheadTag({ asMeasured: false, aheadHours: 6 })).toBe("Ahead only");
    expect(aheadTag({ asMeasured: true, aheadHours: null })).toBeNull();
    expect(aheadTag({})).toBeNull();
  });

  it("is checked before it is sent: one of the two at least, and whole hours from 1 to 336", () => {
    expect(lookedAtDraft(true, false, "6")).toEqual({ aheadHours: null, problem: null });
    expect(lookedAtDraft(true, true, " 6 ")).toEqual({ aheadHours: 6, problem: null });
    expect(lookedAtDraft(false, true, "336")).toEqual({ aheadHours: 336, problem: null });
    expect(lookedAtDraft(false, false, "6").problem).toBe("A rule looks at the measure, at a shown forecast, or at both. Tick one at least.");
    for (const bad of ["", "0", "337", "2.5", "six"]) {
      expect(lookedAtDraft(true, true, bad)).toEqual({ aheadHours: null, problem: "The hours of notice are a whole number from 1 to 336." });
    }
  });
});

const RULE: TwinAlertRule = {
  id: "r1",
  environmentId: "e1",
  unitKind: null,
  metric: "occupancy",
  op: ">",
  threshold: 100,
  severity: "critical",
  messageTemplate: "{unit} is at {value}%",
  recommendationTemplate: "",
  asMeasured: true,
  aheadHours: 6,
};

describe("a rule, the way a person says it", () => {
  it("is named by its measure, its comparison in words and its threshold", () => {
    expect(ruleTitle(RULE, "Occupation des civières")).toBe("Occupation des civières over 100");
    expect(ruleTitle({ metric: "occupancy", op: ">=", threshold: 92.5 }, "Occupancy")).toBe("Occupancy at or over 92.5");
    // A measure the project no longer defines: the rule is named by the key it kept.
    expect(ruleTitle({ metric: "old_key", op: "<", threshold: 3 }, null)).toBe("old_key under 3");
  });

  it("says every comparison in words, and leaves one it does not know as written", () => {
    expect([">", ">=", "<", "<=", "=="].map(opWords)).toEqual(["over", "at or over", "under", "at or under", "equal to"]);
    expect(opWords("!=")).toBe("!=");
  });

  it("says what it is read on, on which units, and what it looks at", () => {
    expect(ruleScope(RULE, "Installation")).toBe("On Installation · as measured, and 6 hours ahead on a shown forecast · lists every action that fits");
    expect(ruleScope({ unitKind: "hospital", asMeasured: true, aheadHours: null }, "Installation")).toBe("On Installation, units of kind hospital only · as measured only · lists every action that fits");
    expect(ruleScope({ unitKind: null }, null)).toBe("On a measure this project no longer defines · as measured only · lists every action that fits");
    // What it lists is said last: every action, or only those it names.
    expect(ruleScope({ unitKind: null, actionKeys: ["divert", "overflow"] }, "Installation")).toBe("On Installation · as measured only · lists only 2 actions");
  });

  it("says what it lists when it raises an alert", () => {
    expect(listsSaid({})).toBe("lists every action that fits");
    expect(listsSaid({ actionKeys: null })).toBe("lists every action that fits");
    expect(listsSaid({ actionKeys: ["divert"] })).toBe("lists only 1 action");
    expect(listsSaid({ actionKeys: ["divert", "overflow"] })).toBe("lists only 2 actions");
  });

  it("names the actions it lists in the words of the project, and sets apart the keys that name nothing any more", () => {
    const types = [
      { key: "overflow", name: "Open overflow stretchers" },
      { key: "divert", name: "Send ambulances elsewhere" },
    ];
    // In the order the rule gives them.
    expect(listedNames(["divert", "overflow"], types)).toEqual({ names: ["Send ambulances elsewhere", "Open overflow stretchers"], gone: [] });
    expect(listedNames(["divert", "old-key"], types)).toEqual({ names: ["Send ambulances elsewhere"], gone: ["old-key"] });
    // The action types could not be read: the keys are all there is to say, and none is called gone.
    expect(listedNames(["divert", "old-key"], null)).toEqual({ names: ["divert", "old-key"], gone: [] });
  });
});

describe("the form of a rule", () => {
  it("starts a new rule on the first measure, as measured, without looking ahead", () => {
    expect(blankRule("occupancy")).toEqual({
      metric: "occupancy",
      op: ">=",
      threshold: "90",
      severity: "critical",
      unitKind: "",
      message: "{unit} — {value}",
      recommendation: "",
      asMeasured: true,
      lookAhead: false,
      aheadHours: "6",
      listOnly: false,
      actionKeys: [],
      // One number, unless a person turns it to the habit: these are then what is proposed.
      compare: "fixed",
      confidence: "99",
      side: "both",
      readings: 2,
    });
  });

  it("opens a rule as the server holds it, and sends it back unchanged", () => {
    const draft = draftOfRule(RULE);
    expect(draft).toEqual({
      metric: "occupancy",
      op: ">",
      threshold: "100",
      severity: "critical",
      unitKind: "",
      message: "{unit} is at {value}%",
      recommendation: "",
      asMeasured: true,
      lookAhead: true,
      aheadHours: "6",
      listOnly: false,
      actionKeys: [],
      compare: "fixed",
      confidence: "99",
      side: "both",
      readings: 2,
    });
    expect(ruleBody(draft)).toEqual({
      body: {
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
      },
      problem: null,
    });
  });

  it("opens a rule of an older server as one that looks at the measure only", () => {
    const old: TwinAlertRule = { ...RULE };
    delete old.asMeasured;
    delete old.aheadHours;
    expect(draftOfRule(old)).toMatchObject({ asMeasured: true, lookAhead: false, aheadHours: "6" });
  });

  it("sends null for the hours of a rule that stops looking ahead", () => {
    const sent = ruleBody({ ...draftOfRule(RULE), lookAhead: false });
    expect(sent.body?.aheadHours).toBeNull();
    expect(sent.body?.asMeasured).toBe(true);
  });

  it("refuses a rule with no measure, no threshold, a threshold that is not a number, or no message", () => {
    const good = draftOfRule(RULE);
    const problem = "A measure, a numeric threshold and a message are required.";
    for (const bad of [{ metric: "" }, { threshold: "" }, { threshold: "  " }, { threshold: "high" }, { message: "   " }]) {
      expect(ruleBody({ ...good, ...bad })).toEqual({ body: null, problem });
    }
  });

  it("refuses a rule that looks at nothing, or asks for hours that are not whole", () => {
    const good = draftOfRule(RULE);
    expect(ruleBody({ ...good, asMeasured: false, lookAhead: false }).problem).toBe("A rule looks at the measure, at a shown forecast, or at both. Tick one at least.");
    expect(ruleBody({ ...good, aheadHours: "2.5" }).problem).toBe("The hours of notice are a whole number from 1 to 336.");
  });

  it("limits a rule to a kind of unit when one is chosen, and trims what was typed", () => {
    const sent = ruleBody({ ...draftOfRule(RULE), unitKind: "hospital", message: "  {unit} full  ", recommendation: "  Divert  " });
    expect(sent.body).toMatchObject({ unitKind: "hospital", messageTemplate: "{unit} full", recommendationTemplate: "Divert" });
  });
});

describe("a rule that compares each unit with its own habit", () => {
  const usual = { confidence: 99.5, side: "both", readings: 2 } as const;

  it("reads a confidence the way a person writes it", () => {
    for (const [typed, value] of [["99", 99], ["99,5", 99.5], [" 99.7 % ", 99.7], ["90", 90], ["99.9", 99.9]] as const) expect(confidenceOf(typed)).toEqual({ value, problem: null });
  });

  it("refuses 100, and says why", () => {
    expect(confidenceOf("100").problem).toBe("At 100%, no alert could ever open. Highest here: 99.9%.");
    expect(confidenceOf("99.95").problem).toMatch(/^Too few past readings to go that high/);
    expect(confidenceOf("80").problem).toMatch(/^Too low: over 1 reading in 10/);
    for (const nothing of ["", "  ", "abc", "%"]) expect(confidenceOf(nothing).problem).toBe("Write a number, such as 99.");
  });

  it("goes to the form and back as it was", () => {
    const draft = draftOfRule({ ...RULE, aheadHours: null, usual });
    expect(draft).toMatchObject({ compare: "usual", confidence: "99.5", side: "both", readings: 2 });
    expect(ruleBody(draft).body?.usual).toEqual(usual);
  });

  it("looks at the measure, never ahead, whatever was ticked before", () => {
    const sent = ruleBody({ ...draftOfRule(RULE), compare: "usual", asMeasured: false, lookAhead: true });
    expect(sent.body).toMatchObject({ asMeasured: true, aheadHours: null, usual: { confidence: 99, side: "both", readings: 2 } });
  });

  it("does not send a confidence that cannot hold, and forgets it once the rule is back to a number", () => {
    const bad = { ...draftOfRule(RULE), compare: "usual" as const, confidence: "100" };
    expect(ruleBody(bad)).toEqual({ body: null, problem: "At 100%, no alert could ever open. Highest here: 99.9%." });
    expect(ruleBody({ ...bad, compare: "fixed" }).body?.usual).toBeNull();
  });

  it("is named by what it looks for, and says how sure it is", () => {
    expect(ruleTitle({ ...RULE, usual }, "Occupancy")).toBe("Occupancy unusually high or low here");
    expect(ruleTitle({ ...RULE, usual: { ...usual, side: "high" } }, "Occupancy")).toBe("Occupancy unusually high here");
    expect(lookedAt({ usual })).toBe("against each unit's own habit, 99.5% sure, 2 readings in a row");
  });

  it("goes back to a number on a formula: no past is kept of one", () => {
    expect(onFormula({ ...draftOfRule(RULE), compare: "usual" }, { metric: "fn:score", looks: "measured" }).compare).toBe("fixed");
  });
});

describe("the actions a rule lists, in its form", () => {
  it("opens a rule that names some with the choice on and those ticked", () => {
    const draft = draftOfRule({ ...RULE, actionKeys: ["divert", "overflow"] });
    expect([draft.listOnly, draft.actionKeys]).toEqual([true, ["divert", "overflow"]]);
    expect(ruleBody(draft).body?.actionKeys).toEqual(["divert", "overflow"]);
  });

  it("sends null when every action is listed, whatever was ticked before", () => {
    const sent = ruleBody({ ...draftOfRule(RULE), listOnly: false, actionKeys: ["divert"] });
    expect(sent.body?.actionKeys).toBeNull();
  });

  it("refuses only these actions with none ticked, and more than a rule may name", () => {
    const good = draftOfRule(RULE);
    expect(ruleBody({ ...good, listOnly: true, actionKeys: [] })).toEqual({ body: null, problem: "Tick one action at least, or list every action that applies." });
    const many = Array.from({ length: RULE_ACTIONS_MOST + 1 }, (_, i) => `action-${i}`);
    expect(ruleBody({ ...good, listOnly: true, actionKeys: many }).problem).toBe("A rule names at most 24 actions.");
    expect(ruleBody({ ...good, listOnly: true, actionKeys: many.slice(0, RULE_ACTIONS_MOST) }).problem).toBeNull();
  });
});
