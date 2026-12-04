import { describe, expect, it } from "vitest";

import { lookedAt, lookedAtDraft, ruleOutcomeLines, sharePct } from "./rule-outcome";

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
    expect(lookedAt({ asMeasured: true, aheadHours: null })).toBe("as measured");
    expect(lookedAt({ asMeasured: true, aheadHours: 6 })).toBe("as measured, and 6 h ahead");
    expect(lookedAt({ asMeasured: false, aheadHours: 6 })).toBe("6 h ahead only");
    // A rule read from a server that does not say: it looks at the measure, as every rule did.
    expect(lookedAt({})).toBe("as measured");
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
