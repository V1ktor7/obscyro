import { describe, expect, it } from "vitest";

import type { CountedFollow, ForecastOptions } from "../forecast-models-api";
import { changeText, countedLines, namesText, optionTag, optionsKey, togetherTitle } from "./forecast-options";

const OCCUPANCY = { key: "occupancy", label: "Stretcher occupancy", unit: "percent" as const };
const follow = (key: string, label: string, value: number | null, low: number | null, high: number | null, problem: string | null = null): CountedFollow => ({ key, label, value, low, high, problem });
const BEFORE: NonNullable<ForecastOptions["before"]> = {
  value: 260,
  low: 240,
  high: 280,
  follows: [follow("patients_beyond", "Patients beyond its stretchers", 85, 74, 95), follow("nurses_needed", "Nurses needed, evening shift", 28, 26, 30)],
};

describe("the figures of a count, as the network page words them", () => {
  it("gives the forecast measure first, in its own unit, then each formula that follows it, each with its range", () => {
    expect(countedLines(OCCUPANCY, BEFORE, BEFORE.follows)).toEqual([
      { key: "occupancy", label: "Stretcher occupancy", figure: "260% · 240% to 280%", unchanged: false, problem: null },
      { key: "patients_beyond", label: "Patients beyond its stretchers", figure: "85 · 74 to 95", unchanged: false, problem: null },
      { key: "nurses_needed", label: "Nurses needed, evening shift", figure: "28 · 26 to 30", unchanged: false, problem: null },
    ]);
  });

  it("marks a figure an action leaves as the forecast gave it, and only that one", () => {
    // Ten stretchers more: the occupancy and the patients beyond move, the nurses needed do not.
    const lines = countedLines(
      OCCUPANCY,
      { value: 218.7, low: 201.9, high: 235.6 },
      [follow("patients_beyond", "Patients beyond its stretchers", 75, 64, 85), follow("nurses_needed", "Nurses needed, evening shift", 28, 26, 30)],
      BEFORE,
    );
    expect(lines.map((l) => [l.figure, l.unchanged])).toEqual([
      ["219% · 202% to 236%", false],
      ["75 · 64 to 85", false],
      ["28 · 26 to 30", true],
    ]);
    // Without the forecast to hold it against, nothing is said to be unchanged.
    expect(countedLines(OCCUPANCY, BEFORE, BEFORE.follows).some((l) => l.unchanged)).toBe(false);
    // A formula the forecast did not have is not "unchanged": there is nothing it stayed equal to.
    expect(countedLines(OCCUPANCY, BEFORE, [follow("new", "New", 4, 4, 4)], BEFORE)[1]!.unchanged).toBe(false);
  });

  it("says a range once when both ends give the same figure, as it is shown", () => {
    expect(countedLines(OCCUPANCY, { value: 99.6, low: 99.5, high: 100.4 }, [])[0]!.figure).toBe("100%");
    expect(countedLines(OCCUPANCY, BEFORE, [follow("n", "Nurses", 27, 27, 27)])[1]!.figure).toBe("27");
    expect(countedLines(OCCUPANCY, BEFORE, [follow("n", "Nurses", 27, null, null)])[1]!.figure).toBe("27");
  });

  it("gives no figure for a formula that could not be run again, and says why", () => {
    const lines = countedLines(OCCUPANCY, BEFORE, [follow("n", "Nurses", null, null, null, "“functional” has no value here."), follow("m", "Other", null, null, null)], BEFORE);
    expect(lines.slice(1)).toEqual([
      { key: "n", label: "Nurses", figure: null, unchanged: false, problem: "“functional” has no value here." },
      { key: "m", label: "Other", figure: null, unchanged: false, problem: "It returned no number." },
    ]);
  });
});

describe("what an option changes, and where its size comes from", () => {
  it("says the size added to, or taken from, the measure it is counted in", () => {
    expect(changeText({ sizeUnit: "units", changes: { measure: "functional", label: "Functional stretchers", by: 10 } })).toBe("10 units added to “Functional stretchers”");
    expect(changeText({ sizeUnit: "patients", changes: { measure: "occupied", label: "Patients on stretchers", by: -20 } })).toBe("20 patients taken from “Patients on stretchers”");
    expect(changeText({ sizeUnit: "patients", changes: { measure: "occupied", label: "Patients on stretchers", by: -1 } })).toBe("1 patient taken from “Patients on stretchers”");
    // Units closed are units taken away.
    expect(changeText({ sizeUnit: "units", changes: { measure: "functional", label: "Functional stretchers", by: -1 } })).toBe("1 unit taken from “Functional stretchers”");
    expect(changeText({ sizeUnit: null, changes: null })).toBeNull();
  });

  it("names the function that gave the size, and says a declared size is an assumption", () => {
    expect(optionTag({ sizedBy: { key: "can_move_up", label: "Patients who can move up" }, assumed: [] })).toEqual({ assumed: false, text: "Sized by “Patients who can move up” · nothing assumed" });
    expect(optionTag({ sizedBy: null, assumed: ["10 units, the most this type declares"] })).toEqual({ assumed: true, text: "Assumed: 10 units, the most this type declares" });
    expect(optionTag({ sizedBy: { key: "f", label: "Room upstairs" }, assumed: ["1 bed in 10 is free", "no discharge is delayed"] })).toEqual({
      assumed: true,
      text: "Sized by “Room upstairs” · assumed: 1 bed in 10 is free; no discharge is delayed",
    });
    expect(optionTag({ sizedBy: null, assumed: [] })).toEqual({ assumed: false, text: "Nothing assumed" });
  });

  it("names several options counted at once, without ranking them", () => {
    expect(togetherTitle(["a", "b"])).toBe("Both together");
    expect(togetherTitle(["a", "b", "c"])).toBe("All 3 together");
    expect(namesText(["Divert ambulances"])).toBe("Divert ambulances");
    expect(namesText(["Divert ambulances", "Move patients up"])).toBe("Divert ambulances and Move patients up");
    expect(namesText(["Divert ambulances", "Move patients up", "Open overflow stretchers"])).toBe("Divert ambulances, Move patients up and Open overflow stretchers");
    expect(namesText([])).toBe("");
  });

  it("tells a count from another by its measure, its instant and the forecast it was made on", () => {
    const made = "2026-12-03T14:26:00.000Z";
    expect(optionsKey("occupancy", 1_000, made)).toBe(optionsKey("occupancy", 1_000, made));
    expect(optionsKey("occupancy", 1_000, made)).not.toBe(optionsKey("occupancy", 2_000, made));
    expect(optionsKey("occupancy", 1_000, made)).not.toBe(optionsKey("waiting", 1_000, made));
    expect(optionsKey("occupancy", 1_000, made)).not.toBe(optionsKey("occupancy", 1_000, "2026-12-03T15:26:00.000Z"));
  });
});
