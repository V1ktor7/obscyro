import { describe, expect, it } from "vitest";

import type { ActionType, TwinOffer } from "../analyst-api";
import {
  EFFECTS,
  SIZED,
  blankForm,
  boundsLines,
  delayLabel,
  delayText,
  draftOf,
  effectLabel,
  effectRuns,
  formOf,
  measuresFor,
  modesFor,
  sizeLabel,
  sizersFor,
  suppliesFor,
  standingOf,
  unitsText,
  withEffect,
  allOpenText,
  noticeBoard,
  noticeCount,
  staffOf,
  usesLines,
} from "./action-types";

const OFFER: TwinOffer = {
  activities: ["civiere", "lit"],
  layers: ["ecole", "menage"],
  sites: [
    { id: "site:lake", name: "Lakeshore", activities: ["lit"] },
    { id: "site:north", name: "Nord", activities: ["lit"] },
    { id: "site:clinic", name: "Clinique Pointe", activities: ["civiere"] },
  ],
  catchments: [{ id: "pop:west", name: "Ouest-de-l'Île" }],
  routes: [{ source: "site:lake", target: "site:north" }],
  responses: [{ id: "load-balance", name: "Transfer when full" }],
  modes: { lit: [{ mode: "standard", leadDays: 14 }, { mode: "rush", leadDays: 3 }], civiere: [{ mode: "rush", leadDays: 1 }] },
  functions: [
    { key: "room_at_site", label: "Room at the receiving site", active: true, givesSize: true },
    { key: "can_move_up", label: "Patients who can move up", active: false, givesSize: true },
    { key: "closed_beds", label: "Closed beds", active: true, givesSize: false },
  ],
  measures: [
    { key: "functional_stretchers", label: "Functional stretchers", counts: true },
    { key: "occupied_stretchers", label: "Patients on stretchers", counts: true },
    { key: "occupancy", label: "Stretcher occupancy", counts: false },
  ],
};

const base = { description: "", leadHours: null, firstRunDay: null, sizedBy: null, runs: true, approver: "", active: true, builtIn: false, declared: true, missing: null };
const overflow: ActionType = {
  ...base,
  key: "overflow-beds",
  name: "Open overflow beds",
  effect: "capacity",
  bounds: { activity: "lit", minUnits: 10, maxUnits: 60, sites: ["site:lake", "site:north"], mode: "rush", measure: null },
  leadHours: 48,
  firstRunDay: 2,
  approver: "Director of nursing",
};
const builtIn: ActionType = { ...base, key: "capacity", name: "Add or close capacity", effect: "capacity", bounds: { activity: null, minUnits: null, maxUnits: null, sites: null, mode: null, measure: null }, builtIn: true, declared: false };
const release: ActionType = {
  ...base,
  key: "move-up",
  name: "Move admitted patients up to a ward",
  effect: "release",
  runs: false,
  bounds: { activity: "civiere", maxPatients: 20, sites: null, measure: null },
  leadHours: 2,
  firstRunDay: 1,
  sizedBy: "can_move_up",
  approver: "Bed manager",
};
const staff: ActionType = { ...base, key: "call-in-staff", name: "Call in staff for the next shift", effect: "unmodelled", runs: false, bounds: { lacks: "It holds no roster by shift." }, leadHours: 12, firstRunDay: 1 };

describe("an action type, in sentences", () => {
  it("says a range of units the way a person would", () => {
    expect(unitsText(null, null)).toBe("any number of units");
    expect(unitsText(10, 60)).toBe("10 to 60 units");
    expect(unitsText(20, 20)).toBe("20 units");
    expect(unitsText(10, null)).toBe("10 units or more");
    expect(unitsText(null, 40)).toBe("40 units or fewer");
    expect(unitsText(-20, -1)).toBe("-20 to -1 units");
  });

  it("gives the bounds of a capacity type with the names the twin gives its sites", () => {
    expect(boundsLines(overflow, OFFER)).toEqual(["On lit", "10 to 60 units", "At Lakeshore, Nord", "Opened in mode “rush” of the price list"]);
    // Without the twin, a site is its id rather than nothing.
    expect(boundsLines(overflow, null)[2]).toBe("At site:lake, site:north");
  });

  it("says an unbounded type in as few lines, with no number nobody declared", () => {
    expect(boundsLines(builtIn, OFFER)).toEqual(["On any activity a site provides", "At any site that provides it"]);
  });

  it("gives the bounds of a measure, a transfer and a response", () => {
    const measure: ActionType = { ...base, key: "m", name: "Close schools", effect: "measure", bounds: { layers: [{ layer: "ecole", minFactor: 0, maxFactor: 0.5 }], maxDays: 14, catchments: ["pop:west"] } };
    expect(boundsLines(measure, OFFER)).toEqual(["ecole, factor 0 to 0.5", "14 days at most", "In Ouest-de-l'Île"]);
    const transfer: ActionType = { ...base, key: "t", name: "Divert", effect: "transfer", bounds: { maxPerDay: 1, from: ["site:lake"], to: null, measure: null } };
    expect(boundsLines(transfer, OFFER)).toEqual(["1 patient a day at most", "From Lakeshore", "To any site a route reaches"]);
    const response: ActionType = { ...base, key: "r", name: "Approved plans", effect: "response", bounds: { responses: ["load-balance"] } };
    expect(boundsLines(response, OFFER)).toEqual(["Only Transfer when full"]);
    expect(boundsLines({ ...response, bounds: { responses: null } }, OFFER)).toEqual(["Any recorded response"]);
  });

  it("gives the bounds of a release, and none for what the twin does not hold", () => {
    expect(boundsLines(release, OFFER)).toEqual(["On civiere", "20 patients at most", "At any site that provides it"]);
    expect(boundsLines({ ...release, bounds: { activity: null, maxPatients: 1, sites: ["site:lake"], measure: null } }, OFFER)).toEqual(["On any activity a site provides", "1 patient at most", "At Lakeshore"]);
    // Nothing of the twin says how much staff there is: there is no bound to say.
    expect(boundsLines(staff, OFFER)).toEqual([]);
  });

  it("says which measure of a site a size is counted in, by the label the twin gives it", () => {
    const counted = { ...overflow, bounds: { ...overflow.bounds, measure: "functional_stretchers" } } as ActionType;
    expect(boundsLines(counted, OFFER).at(-1)).toBe("Counted on a forecast in “Functional stretchers”");
    expect(boundsLines({ ...release, bounds: { ...release.bounds, measure: "occupied_stretchers" } } as ActionType, OFFER).at(-1)).toBe("Counted on a forecast in “Patients on stretchers”");
    const transfer: ActionType = { ...base, key: "t", name: "Divert", effect: "transfer", bounds: { maxPerDay: 5, from: null, to: null, measure: "occupied_stretchers" } };
    expect(boundsLines(transfer, OFFER).at(-1)).toBe("Counted on a forecast in “Patients on stretchers”");
    // A measure the twin no longer defines is said by its key, and one the twin could not give too.
    expect(boundsLines({ ...counted, bounds: { ...counted.bounds, measure: "gone" } } as ActionType, OFFER).at(-1)).toBe("Counted on a forecast in “gone”");
    expect(boundsLines(counted, null).at(-1)).toBe("Counted on a forecast in “functional_stretchers”");
    // A type that names none says nothing of it.
    expect(boundsLines(overflow, OFFER).some((l) => l.startsWith("Counted"))).toBe(false);
  });

  it("shortens a long list of sites, and says how many it left out", () => {
    const many: ActionType = { ...overflow, bounds: { ...overflow.bounds, sites: ["a", "b", "c", "d", "e", "f"] } } as ActionType;
    expect(boundsLines(many, null)[2]).toBe("At a, b, c, d and 2 more");
  });

  it("says where a type comes from, and whether a run applies it", () => {
    expect(standingOf(builtIn)).toBe("built-in");
    expect(standingOf({ ...builtIn, declared: true })).toBe("built-in, changed here");
    expect(standingOf(overflow)).toBe("this project's");
    expect(effectLabel("response")).toBe("Recorded response");
    expect(effectLabel("release")).toBe("Release");
    expect(effectLabel("unmodelled")).toBe("No figure");
    expect(EFFECTS.map((e) => [e.key, effectRuns(e.key)])).toEqual([
      ["capacity", true],
      ["measure", true],
      ["transfer", true],
      ["response", true],
      ["release", false],
      ["supply", false],
      ["unmodelled", false],
    ]);
  });
});

describe("the delay of an action type", () => {
  it("is said in hours, and in days when it is whole days", () => {
    expect([0, 1, 3, 24, 36, 48].map(delayText)).toEqual(["0 hours", "1 hour", "3 hours", "1 day", "36 hours", "2 days"]);
    expect(delayLabel({ ...overflow, leadHours: 0 })).toBe("Ready at once");
    expect(delayLabel({ ...overflow, leadHours: 3 })).toBe("Takes 3 hours");
    expect(delayLabel(overflow)).toBe("Takes 2 days");
    // No delay declared is not "ready at once": the list says neither.
    expect(delayLabel(builtIn)).toBeNull();
  });

});

describe("the size of an action type", () => {
  it("names the function that gives it, by the label a person gave it", () => {
    expect(sizeLabel(release, OFFER)).toBe("Sized by “Patients who can move up”");
    // Without the list of functions, the key rather than nothing.
    expect(sizeLabel(release, null)).toBe("Sized by “can_move_up”");
    expect(sizeLabel({ ...overflow, sizedBy: "gone" }, OFFER)).toBe("Sized by “gone”");
  });

  it("says a size nobody computes is the one declared, and that what the twin lacks has no number", () => {
    expect(sizeLabel(overflow, OFFER)).toBe("No function: the size is the one declared");
    // A type that bounds nothing declares no size either: the line does not promise one.
    expect(sizeLabel(builtIn, OFFER)).toBe("No function, and no size declared");
    expect(sizeLabel({ ...base, key: "t", name: "Divert", effect: "transfer", bounds: { maxPerDay: null, from: null, to: null, measure: null } }, OFFER)).toBe("No function, and no size declared");
    expect(sizeLabel({ ...base, key: "t", name: "Divert", effect: "transfer", bounds: { maxPerDay: 5, from: null, to: null, measure: null } }, OFFER)).toBe("No function: the size is the one declared");
    expect(sizeLabel({ ...release, sizedBy: null, bounds: { activity: null, maxPatients: null, sites: null, measure: null } }, OFFER)).toBe("No function, and no size declared");
    expect(sizeLabel(staff, OFFER)).toBe("Listed with its delay, never with a number");
    // A measure and a recorded response have no size a function could give.
    expect(sizeLabel({ ...base, key: "m", name: "m", effect: "measure", bounds: { layers: null, maxDays: null, catchments: null } }, OFFER)).toBeNull();
    expect(sizeLabel({ ...base, key: "r", name: "r", effect: "response", bounds: { responses: null } }, OFFER)).toBeNull();
    expect([...SIZED]).toEqual(["capacity", "transfer", "release", "supply"]);
  });

  it("offers the functions that return a size, and keeps the one a type names whatever became of it", () => {
    expect(sizersFor(OFFER, "")).toEqual([
      { key: "room_at_site", label: "Room at the receiving site", note: null },
      { key: "can_move_up", label: "Patients who can move up", note: "switched off" },
    ]);
    expect(sizersFor(OFFER, "closed_beds").at(-1)).toEqual({ key: "closed_beds", label: "Closed beds", note: "does not return a size" });
    expect(sizersFor(OFFER, "gone").at(-1)).toEqual({ key: "gone", label: "gone", note: "not in this project any more" });
    expect(sizersFor(null, "room_at_site")).toEqual([{ key: "room_at_site", label: "room_at_site", note: "not listed: the twin could not be read" }]);
    expect(sizersFor(null, "")).toEqual([]);
  });
});

describe("the measure a size is counted in", () => {
  it("offers the measures that are a count, and keeps the one a type names whatever became of it", () => {
    expect(measuresFor(OFFER, "")).toEqual([
      { key: "functional_stretchers", label: "Functional stretchers", note: null },
      { key: "occupied_stretchers", label: "Patients on stretchers", note: null },
    ]);
    // Units cannot be added to a percentage: a ratio is offered only to a type that already names it.
    expect(measuresFor(OFFER, "occupancy").at(-1)).toEqual({ key: "occupancy", label: "Stretcher occupancy", note: "not a count: a size cannot be counted in it" });
    expect(measuresFor(OFFER, "gone").at(-1)).toEqual({ key: "gone", label: "gone", note: "not a measure of the twin any more" });
    expect(measuresFor(null, "functional_stretchers")).toEqual([{ key: "functional_stretchers", label: "functional_stretchers", note: "not listed: the twin could not be read" }]);
    expect(measuresFor(null, "")).toEqual([]);
    // A list written before measures were offered reads as none.
    expect(measuresFor({ ...OFFER, measures: undefined } as unknown as TwinOffer, "")).toEqual([]);
  });

  it("reads the measure into the form and back, for the three effects that have a size", () => {
    const counted = { ...overflow, bounds: { ...overflow.bounds, measure: "functional_stretchers" } } as ActionType;
    expect(formOf(counted).measure).toBe("functional_stretchers");
    expect(draftOf(formOf(counted)).draft.bounds.measure).toBe("functional_stretchers");
    expect(draftOf(formOf({ ...release, bounds: { ...release.bounds, measure: "occupied_stretchers" } } as ActionType)).draft.bounds.measure).toBe("occupied_stretchers");
    expect(draftOf({ ...blankForm("transfer"), name: "Divert", measure: "occupied_stretchers" }).draft.bounds.measure).toBe("occupied_stretchers");
    // None picked is sent as none, never as an empty name.
    expect(draftOf(formOf(overflow)).draft.bounds.measure).toBeNull();
    // A type written before the field existed reads as none.
    const old = { ...overflow, bounds: { activity: "lit", minUnits: 10, maxUnits: 60, sites: null, mode: null } } as unknown as ActionType;
    expect(formOf(old).measure).toBe("");
  });

  it("keeps the measure only where a size still means something", () => {
    const filled = { ...blankForm("capacity"), name: "Beds", measure: "functional_stretchers" };
    expect(withEffect(filled, "release").measure).toBe("functional_stretchers");
    expect(withEffect(filled, "measure").measure).toBe("");
    expect(withEffect(filled, "unmodelled").measure).toBe("");
    expect("measure" in draftOf({ ...blankForm("measure"), name: "Close schools", measure: "functional_stretchers" }).draft.bounds).toBe(false);
    expect("measure" in draftOf({ ...blankForm("unmodelled"), name: "Call in staff", measure: "functional_stretchers" }).draft.bounds).toBe(false);
  });
});

describe("the form of an action type", () => {
  it("reads a type into the form and back into the same type", () => {
    const { draft, problems } = draftOf(formOf(overflow));
    expect(problems).toEqual([]);
    expect(draft).toEqual({
      name: "Open overflow beds",
      description: "",
      effect: "capacity",
      bounds: { activity: "lit", minUnits: 10, maxUnits: 60, sites: ["site:lake", "site:north"], mode: "rush", measure: null },
      leadHours: 48,
      sizedBy: null,
      approver: "Director of nursing",
      uses: [],
      stated: null,
      active: true,
    });
  });

  it("reads a release and what the twin does not hold into the form and back", () => {
    expect(draftOf(formOf(release))).toEqual({
      draft: {
        name: "Move admitted patients up to a ward",
        description: "",
        effect: "release",
        bounds: { activity: "civiere", maxPatients: 20, sites: null, measure: null },
        leadHours: 2,
        sizedBy: "can_move_up",
        approver: "Bed manager",
        uses: [],
        stated: null,
        active: true,
      },
      problems: [],
    });
    const back = draftOf(formOf(staff)).draft;
    expect([back.effect, back.bounds, back.leadHours, back.sizedBy]).toEqual(["unmodelled", { lacks: "It holds no roster by shift." }, 12, null]);
  });

  it("shows whole days in days and anything else in hours, and sends hours either way", () => {
    expect([formOf(overflow).lead, formOf(overflow).leadUnit]).toEqual(["2", "days"]);
    expect([formOf(release).lead, formOf(release).leadUnit]).toEqual(["2", "hours"]);
    expect([formOf({ ...overflow, leadHours: 36 }).lead, formOf({ ...overflow, leadHours: 36 }).leadUnit]).toEqual(["36", "hours"]);
    // Ready at once is a zero in hours, never an empty box.
    expect([formOf({ ...overflow, leadHours: 0 }).lead, formOf({ ...overflow, leadHours: 0 }).leadUnit]).toEqual(["0", "hours"]);
    expect(formOf(builtIn).lead).toBe("");
    expect(draftOf({ ...blankForm("capacity"), name: "Beds", lead: "3", leadUnit: "hours" }).draft.leadHours).toBe(3);
    expect(draftOf({ ...blankForm("capacity"), name: "Beds", lead: "3", leadUnit: "days" }).draft.leadHours).toBe(72);
  });

  it("reads an empty box as no bound, never as a zero", () => {
    const { draft, problems } = draftOf({ ...blankForm("capacity"), name: "Beds" });
    expect(problems).toEqual([]);
    expect(draft.bounds).toEqual({ activity: null, minUnits: null, maxUnits: null, sites: null, mode: null, measure: null });
    expect(draft.leadHours).toBeNull();
    expect(draft.sizedBy).toBeNull();
    // A zero typed is a zero.
    expect(draftOf({ ...blankForm("capacity"), name: "Beds", lead: "0" }).draft.leadHours).toBe(0);
  });

  it("says what to correct before anything is sent", () => {
    const bad = draftOf({ ...blankForm("capacity"), name: " ", minUnits: "60", maxUnits: "10", lead: "soon", sites: [] });
    expect(bad.problems).toEqual([
      "Give the action type a name, in your own words.",
      "The time before it can apply has to be a whole number, or left empty for no delay.",
      "The fewest units (60) is above the most (10).",
      "Pick at least one site, or allow any site.",
    ]);
    expect(draftOf({ ...blankForm("capacity"), name: "Beds", minUnits: "2.5" }).problems).toEqual(["The fewest units has to be a whole number, or left empty for no bound."]);
    expect(draftOf({ ...blankForm("capacity"), name: "Beds", lead: "-1" }).problems).toEqual(["The time before it can apply cannot be negative."]);
    expect(draftOf({ ...blankForm("capacity"), name: "Beds", lead: "400", leadUnit: "days" }).problems).toEqual(["The time before it can apply is a year at most."]);
  });

  it("checks a measure's factors, its days and what it covers", () => {
    const form = { ...blankForm("measure"), name: "Close schools", layers: [{ layer: "ecole", minFactor: "0,8", maxFactor: "0.2" }], maxDays: "0", catchments: [] };
    expect(draftOf(form).problems).toEqual([
      "On ecole, the lowest factor (0.8) is above the highest (0.2).",
      "A measure lasts at least one day.",
      "Pick at least one catchment, or allow any catchment.",
    ]);
    const ok = draftOf({ ...blankForm("measure"), name: "Close schools", layers: [{ layer: "ecole", minFactor: "0", maxFactor: "0.5" }], maxDays: "14" });
    expect(ok.problems).toEqual([]);
    expect(ok.draft.bounds).toEqual({ layers: [{ layer: "ecole", minFactor: 0, maxFactor: 0.5 }], maxDays: 14, catchments: null });
    expect(draftOf({ ...blankForm("measure"), name: "x", layers: [] }).problems).toEqual(["Pick at least one contact layer, or allow any layer."]);
  });

  it("checks a transfer and a response", () => {
    expect(draftOf({ ...blankForm("transfer"), name: "Divert", maxPerDay: "0", from: [], to: [] }).problems).toEqual([
      "A transfer sends at least one patient a day.",
      "Pick at least one site to send from, or allow any.",
      "Pick at least one site to send to, or allow any.",
    ]);
    expect(draftOf({ ...blankForm("transfer"), name: "Divert", maxPerDay: "5", to: ["site:north"] }).draft.bounds).toEqual({ maxPerDay: 5, from: null, to: ["site:north"], measure: null });
    expect(draftOf({ ...blankForm("response"), name: "Plans", responses: [] }).problems).toEqual(["Pick at least one recorded response, or allow any."]);
    expect(draftOf({ ...blankForm("response"), name: "Plans", responses: ["load-balance"] }).draft.bounds).toEqual({ responses: ["load-balance"] });
  });

  it("checks a release, and takes what the twin lacks as it was written", () => {
    expect(draftOf({ ...blankForm("release"), name: "Move up", maxPatients: "0", sites: [] }).problems).toEqual(["A release frees at least one place.", "Pick at least one site, or allow any site."]);
    expect(draftOf({ ...blankForm("release"), name: "Move up", activity: "civiere", maxPatients: "20" }).draft.bounds).toEqual({ activity: "civiere", maxPatients: 20, sites: null, measure: null });
    expect(draftOf({ ...blankForm("unmodelled"), name: "Call in staff", lacks: "  It holds no roster by shift. " }).draft.bounds).toEqual({ lacks: "It holds no roster by shift." });
  });

  it("declares what adds staff or supplies: to what, how much, on which shifts", () => {
    const offer: TwinOffer = {
      ...OFFER,
      functions: [
        { key: "nurses", label: "Nurses needed", active: true, givesSize: true, held: "staff" },
        { key: "gowns", label: "Gowns a shift", active: true, givesSize: true, held: "stock" },
        { key: "plain", label: "Plain", active: true, givesSize: true, held: null },
      ],
    };
    // Only what is held against what a hospital has can be added to; what a type names stays on the list.
    expect(suppliesFor(offer, "").map((s) => s.key)).toEqual(["nurses", "gowns"]);
    expect(suppliesFor(offer, "gone").map((s) => [s.key, s.held])).toContainEqual(["gone", null]);
    expect(draftOf({ ...blankForm("supply"), name: "Call in" }).problems).toEqual(["Pick the staff or the stock it adds to.", "Say how much it adds, or pick the function that gives it."]);
    const form = { ...blankForm("supply"), name: "Call in 3 nurses", supply: "nurses", maxAmount: "3", lead: "4" };
    const { draft, problems } = draftOf(form);
    expect([problems, draft.leadHours, draft.bounds]).toEqual([[], 4, { supply: "nurses", maxAmount: 3, every: false, sites: null }]);
    const type = { ...base, key: "call-in", name: "Call in 3 nurses", effect: "supply", leadHours: 4, sizedBy: null, bounds: { supply: "nurses", maxAmount: 3, every: false, sites: null } } as ActionType;
    expect(draftOf(formOf(type)).draft.bounds).toEqual(draft.bounds);
    expect(boundsLines(type, offer)).toEqual(["Adds to “Nurses needed”", "3 at most", "On the one shift furthest short", "At any site"]);
    expect(boundsLines({ ...type, bounds: { supply: "gowns", maxAmount: 500, every: false, sites: null } } as ActionType, offer)).toEqual(["Adds to “Gowns a shift”", "500 at most", "At any site"]);
  });

  it("sends the function only where a size means something", () => {
    expect(draftOf({ ...blankForm("transfer"), name: "Divert", sizedBy: "room_at_site" }).draft.sizedBy).toBe("room_at_site");
    expect(draftOf({ ...blankForm("measure"), name: "Close schools", sizedBy: "room_at_site" }).draft.sizedBy).toBeNull();
    expect(draftOf({ ...blankForm("unmodelled"), name: "Call in staff", sizedBy: "room_at_site" }).draft.sizedBy).toBeNull();
  });

  it("keeps what a type is when what it changes is changed, and starts its bounds again", () => {
    const filled = { ...blankForm("capacity"), name: "Divert", description: "d", approver: "Coordinator", lead: "3", leadUnit: "hours" as const, sizedBy: "room_at_site", active: false, minUnits: "5", sites: ["site:lake"] };
    const next = withEffect(filled, "transfer");
    expect([next.effect, next.name, next.description, next.approver, next.lead, next.leadUnit, next.sizedBy, next.active]).toEqual(["transfer", "Divert", "d", "Coordinator", "3", "hours", "room_at_site", false]);
    expect([next.minUnits, next.sites]).toEqual(["", null]);
    // A measure has no size: the function does not follow it there.
    expect(withEffect(filled, "measure").sizedBy).toBe("");
  });

  it("offers the modes the price list holds for the activity, or for any, each once with its shortest delay", () => {
    expect(modesFor(OFFER, "lit")).toEqual([{ mode: "standard", leadDays: 14 }, { mode: "rush", leadDays: 3 }]);
    expect(modesFor(OFFER, "")).toEqual([{ mode: "standard", leadDays: 14 }, { mode: "rush", leadDays: 1 }]);
    expect(modesFor(OFFER, "soins_intensifs")).toEqual([]);
    expect(modesFor(null, "lit")).toEqual([]);
  });
});

describe("what the hours of notice buy", () => {
  // Two hours, twelve hours, two days, and one that declares no delay.
  const types = [overflow, staff, builtIn, release];

  it("sets the dated actions against a peak supposed six hours ahead, soonest first", () => {
    const board = noticeBoard(types, 6);
    expect(board.rows.map((r) => [r.name, r.inTime, r.says])).toEqual([
      [release.name, true, "Ready 4 hours before the peak"],
      [staff.name, false, "Ready 6 hours after the peak begins"],
      [overflow.name, false, "Ready 42 hours after the peak begins"],
    ]);
    expect(board.inTime).toBe(1);
    expect(board.undated).toEqual([builtIn.name]);
    expect(noticeCount(board, 6)).toBe("With 6 hours of notice, 1 of the 3 dated actions can be in place before the peak.");
  });

  it("opens more of the list as the notice grows, and says from when it is all open", () => {
    expect(noticeBoard(types, 1).inTime).toBe(0);
    expect(noticeCount(noticeBoard(types, 1), 1)).toBe("With 1 hour of notice, none of the 3 dated actions can be in place before the peak.");
    const twelve = noticeBoard(types, 12);
    expect(twelve.rows.find((r) => r.name === staff.name)!.says).toBe("Ready as the peak begins");
    expect(twelve.inTime).toBe(2);
    const two = noticeBoard(types, 48);
    expect(noticeCount(two, 48)).toBe("With 2 days of notice, all 3 dated actions can be in place before the peak.");
    expect(two.allOpenAt).toBe(48);
    expect(allOpenText(two)).toBe("The whole list stays open from 2 days of notice.");
  });

  it("draws every bar on one track, with the peak on it, and never lets a long delay flatten the rest", () => {
    const board = noticeBoard(types, 6);
    // The track stops at three times the notice: 18 hours.
    expect(board.peakAt).toBeCloseTo(6 / 18);
    expect(board.rows[0]!.bar).toBeCloseTo(2 / 18);
    expect(board.rows[2]!.bar).toBe(1);
  });

  it("leaves out an action that is switched off, and says nothing of a list with no delay", () => {
    const board = noticeBoard([{ ...release, active: false }, builtIn], 6);
    expect(board.rows).toEqual([]);
    expect(board.allOpenAt).toBeNull();
    expect(allOpenText(board)).toBeNull();
    expect(noticeCount(noticeBoard([release], 1), 1)).toBe("With 1 hour of notice, the one dated action cannot be in place before the peak.");
    expect(allOpenText(noticeBoard([{ ...release, leadHours: 0 }], 6))).toBe("Every dated action is ready at once.");
  });
});

describe("the staff a type takes, and where its figures come from", () => {
  const offer = { functions: [{ key: "nurses", label: "Nurses needed", active: true, givesSize: true, held: "staff" }, { key: "gowns", label: "Gowns", active: true, givesSize: true, held: "stock" }] } as unknown as TwinOffer;
  it("offers the staff formulas of the project alone, and nothing written here", () => {
    expect(staffOf(offer)).toEqual([{ key: "nurses", label: "Nurses needed" }]);
    expect(staffOf(null)).toEqual([]);
    expect([blankForm().uses, blankForm().stated]).toEqual([[], ""]);
  });
  it("is written as it was filled in, and refused when it is not whole", () => {
    const form = { ...blankForm("unmodelled"), name: "Open a room", lacks: "x", uses: [{ supply: "nurses", amount: "2" }], stated: "example" as const };
    expect(draftOf(form).draft).toMatchObject({ uses: [{ supply: "nurses", amount: 2 }], stated: "example" });
    expect(draftOf({ ...form, uses: [{ supply: "", amount: "2" }] }).problems.join()).toMatch(/pick which and say how many/);
    expect(draftOf({ ...form, uses: [{ supply: "nurses", amount: "0" }] }).problems.join()).toMatch(/whole number from 1/);
    expect(draftOf({ ...form, uses: [...form.uses, ...form.uses] }).problems.join()).toMatch(/named twice/);
    expect(usesLines({ uses: [{ supply: "nurses", amount: 2 }, { supply: "gone", amount: 1 }] }, offer)).toEqual(["Takes 2 of “Nurses needed” while it is in place", "Takes 1 of “gone” while it is in place"]);
  });
});
