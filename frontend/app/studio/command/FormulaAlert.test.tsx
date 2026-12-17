// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { FeedAhead } from "@/lib/platform-api";

import { blankRule, onFormula, ruleBody, ruleScope } from "../manager/alert-rules";
import { aheadAsAlert } from "./alert-detail";
import { FormulaAlert } from "./FormulaAlert";

/** A rule on a formula: how it is written, and what its alert says. */

const NOW = Date.parse("2026-12-17T14:00:00.000Z");
const ALERT: FeedAhead = {
  id: "a", unitId: "u", unitName: "Site A", severity: "critical", metric: "short:nurses", formula: "Nurses needed", op: ">=", threshold: 1,
  crossesAt: "2026-12-18T05:00:00.000Z", step: "hour", low: 1, likely: 3, high: 5, model: { key: "c", label: "Chronos-2" }, issuedAt: "2026-12-17T13:00:00.000Z",
  message: "Forecast: Site A: 3 short", recommendation: "", openedAt: "2026-12-17T13:30:00.000Z", noticeHours: 15.5,
};

afterEach(cleanup);

describe("a rule on a formula", () => {
  it("is looked at the way the formula can be, and starts a shortage at one person", () => {
    const short = onFormula(blankRule("occupancy"), { metric: "short:nurses", looks: "ahead" });
    expect(ruleBody(short).body).toMatchObject({ metric: "short:nurses", op: ">=", threshold: 1, asMeasured: false, aheadHours: 6, messageTemplate: "{unit}: {value} short" });
    expect(ruleBody(onFormula(short, { metric: "left:gowns", looks: "ahead" })).body).toMatchObject({ op: "<=", threshold: 0 });
    expect(ruleBody(onFormula(blankRule("occupancy"), { metric: "fn:free", looks: "measured" })).body).toMatchObject({ asMeasured: true, aheadHours: null, threshold: 90 });
  });
  it("is said to be on a formula, and says when the formula is gone", () => {
    const rule = { metric: "short:nurses", unitKind: null, asMeasured: false, aheadHours: 6 };
    expect(ruleScope(rule, "a formula")).toMatch(/^On a formula · 6 hours ahead/);
    expect(ruleScope(rule, null)).toMatch(/^On a formula this project no longer has/);
  });
});

describe("its alert", () => {
  it("says how many, when, on what it rests, and leads to the site", async () => {
    const [onSite, onDismiss] = [vi.fn(), vi.fn().mockRejectedValue(new Error("down"))];
    render(<FormulaAlert alert={aheadAsAlert(ALERT)} ahead={ALERT} unitName="Site A" onBack={vi.fn()} onSite={onSite} onDismiss={onDismiss} now={NOW} />);
    expect(screen.getByText("Forecast: Site A: 3 short")).toBeTruthy();
    expect(screen.getByText(/Likely at or past 1 .*in 15 h/)).toBeTruthy();
    expect(screen.getByText(/Nurses needed, people short/)).toBeTruthy();
    expect(screen.getByText(/under “Staff and supplies”/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "See the site" }));
    expect(onSite).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});
