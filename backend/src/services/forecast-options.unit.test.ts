import assert from "node:assert/strict";
import { test } from "node:test";

import type { ActionType } from "./action-types.js";
import { ONLY_MOST, appliesAt, changedReads, optionsOf, partOf, readOnly, unitsAround, type Receiver } from "./forecast-options.js";
import { readSets, scenarioOf, setsReadable, type Asked } from "./forecast-scenario.js";
import { functionTypeDraft, readFunctionDraft, type ForecastRead, type FunctionReads, type FunctionType } from "./function-types.js";

/**
 * What a declared action would change on a forecast.
 *
 * One emergency room: 53 functional stretchers, read an hour ago, and a shown
 * model that forecasts its occupancy at 246% at 14:00 (19:00 UTC), between
 * 200% and 290%: 130.38 patients forecast on 53 stretchers. The project
 * declares what it can do, and two formulas that follow the forecast.
 */
const NOW = new Date("2026-12-03T14:15:00.000Z");
const AT = new Date("2026-12-03T19:00:00.000Z");
const UNIT = { id: "u-hgj", name: "Hôpital général juif" };
const AROUND = new Set([UNIT.id, "u-ciusss"]);

const FORECAST: ForecastRead = {
  model: "Chronos-2",
  step: "hour",
  origin: "2026-12-03T14:00:00.000Z",
  issuedAt: "2026-12-03T12:29:00.000Z",
  low: [160, 170, 180, 190, 195, 200, 203],
  likely: [192, 200, 215, 228, 240, 246, 250],
  high: [230, 240, 255, 270, 280, 290, 294],
};

const sum = (property: string) => ({ ofType: "Urgence", agg: "sum" as const, property });
const DEFS = [
  { key: "occupancy", label: "Stretcher occupancy", unit: "percent" as const, numerator: sum("occupied"), denominator: sum("functional") },
  { key: "functional_stretchers", label: "Functional stretchers", unit: "count" as const, numerator: sum("functional") },
  { key: "occupied_stretchers", label: "Stretchers occupied", unit: "count" as const, numerator: sum("occupied") },
  { key: "waiting", label: "Waiting to be seen", unit: "count" as const, numerator: sum("waiting") },
  { key: "waiting_share", label: "Share waiting", unit: "ratio" as const, numerator: sum("waiting"), denominator: sum("present") },
  // A figure that is already an average when it arrives, and a mean: neither adds up.
  { key: "stay", label: "Average stay on a stretcher", unit: "hours" as const, numerator: { ofType: "Urgence", agg: "only" as const, property: "stay" } },
  { key: "mean_waiting", label: "Mean waiting by room", unit: "number" as const, numerator: { ofType: "Urgence", agg: "mean" as const, property: "waiting" } },
];

const NOW_READ: Record<string, number> = { functional_stretchers: 53, occupied_stretchers: 102, occupancy: (102 / 53) * 100, waiting: 31 };

function reads(over: Partial<FunctionReads> = {}): FunctionReads {
  const never = async (): Promise<never> => {
    throw new Error("not read when an option is counted");
  };
  return {
    objects: never,
    units: async () => [UNIT],
    standing: never,
    metrics: async () => [],
    history: never,
    datasets: never,
    rows: never,
    measureNow: async (unitId, metric) => (unitId === UNIT.id && metric in NOW_READ ? { value: NOW_READ[metric]!, ageSeconds: 3600 } : null),
    forecast: async (unitId, metric) => (unitId === UNIT.id && metric === "occupancy" ? FORECAST : null),
    ...over,
  };
}

const SITE_AND_HOURS = [
  { name: "site", kind: "text", says: "The site, by its name." },
  { name: "hours_ahead", kind: "number", says: "How many hours ahead of now.", min: 0, max: 72 },
];
const AHEAD = { unit: { input: "site" }, hoursAhead: { input: "hours_ahead" } };
const READ = [
  { name: "functional", measure: "functional_stretchers", at: "latest" },
  { name: "occupancy_ahead", measure: "occupancy", at: "ahead" },
];
const declare = (key: string, over: Record<string, unknown>): FunctionType =>
  readFunctionDraft(key, functionTypeDraft.parse({ label: key, description: "Read at a site, at an hour ahead of now.", inputs: SITE_AND_HOURS, block: "formula", ...over }), new Set());

const BEYOND = declare("patients_beyond", {
  label: "Patients beyond its stretchers",
  config: { values: READ, expression: "round(occupancy_ahead / 100 * functional - functional)", as: "patients_beyond", ...AHEAD },
});
const NURSES = declare("nurses_needed", {
  label: "Nurses needed, evening shift",
  config: { values: [...READ, { name: "patients_per_nurse", assumed: 5, says: "1 nurse for 5 patients" }], expression: "ceil(occupancy_ahead / 100 * functional / patients_per_nurse)", as: "nurses", ...AHEAD },
});
/** A third of the patients forecast beyond the stretchers can move up, the establishment assumes. */
const CAN_MOVE = declare("patients_who_can_move_up", {
  label: "Patients who can move up",
  config: { values: [...READ, { name: "share", assumed: 3, says: "1 patient in 3 beyond the stretchers has a bed upstairs" }], expression: "(occupancy_ahead / 100 * functional - functional) / share", as: "can_move", ...AHEAD },
});
/** The two that follow the forecast on screen, then those with the one an action is sized by: it reads the forecast, so it follows it too. */
const FOLLOW = [BEYOND, NURSES];
const FUNCTIONS = [...FOLLOW, CAN_MOVE];

const common = { description: "", sizedBy: null, approver: "", uses: [], stated: null, active: true, builtIn: false, declared: true };
const OVERFLOW: ActionType = {
  ...common,
  key: "open-overflow-stretchers",
  name: "Open overflow stretchers",
  effect: "capacity",
  bounds: { activity: null, minUnits: 5, maxUnits: 10, sites: [UNIT.id], mode: null, measure: "functional_stretchers" },
  leadHours: 3,
  approver: "Director of nursing",
};
const WARD: ActionType = {
  ...common,
  key: "move-up-to-a-ward",
  name: "Move admitted patients up to a ward",
  effect: "release",
  bounds: { activity: null, maxPatients: 20, sites: null, measure: "occupied_stretchers" },
  leadHours: 2,
};
const DIVERT: ActionType = {
  ...common,
  key: "divert-ambulances",
  name: "Divert ambulances",
  effect: "transfer",
  bounds: { maxPerDay: 5, from: null, to: null, measure: "occupied_stretchers" },
  leadHours: 0,
};
const STAFF: ActionType = { ...common, key: "call-in-staff", name: "Call in staff for the next shift", effect: "unmodelled", bounds: { lacks: "no roster by shift" }, leadHours: 12 };
const BUILT_IN: ActionType = { ...common, key: "capacity", name: "Add or close capacity", effect: "capacity", bounds: { activity: null, minUnits: null, maxUnits: null, sites: null, mode: null, measure: null }, leadHours: null, builtIn: true, declared: false };

/**
 * Around it at that hour, nearest first: the CHUM is full, Verdun is forecast
 * at 79% of 24 stretchers and has room for 5, LaSalle has room for 3 on its
 * last reading. Verdun and LaSalle are of one establishment.
 */
const CHUM: Receiver = { id: "u-chum", name: "CHUM", km: 5.8, room: 0, roomOn: "forecast", around: new Set(["u-chum"]) };
const VERDUN: Receiver = { id: "u-verdun", name: "Hôpital de Verdun", km: 6, room: 5, roomOn: "forecast", around: new Set(["u-verdun", "u-ciusss-sud"]) };
const LASALLE: Receiver = { id: "u-lasalle", name: "Hôpital de LaSalle", km: 9.4, room: 3, roomOn: "measured", around: new Set(["u-lasalle", "u-ciusss-sud"]) };
const NEAR = [CHUM, VERDUN, LASALLE];
const SENT = "sent to Hôpital de Verdun (6 km), the nearest unit with room at that instant";

const ask = (actions: ActionType[], over: Partial<Parameters<typeof optionsOf>[0]> = {}) =>
  optionsOf({ actions, functions: FOLLOW, defs: DEFS, unit: UNIT, around: AROUND, metric: "occupancy", at: AT, reads: reads(), receivers: async () => NEAR, now: NOW, ...over });
const near = (got: number | null | undefined, want: number) => assert.ok(got !== null && got !== undefined && Math.abs(got - want) < 0.005, `${got} is not ${want}`);
const figures = (follows: { key: string; value: number | null; low: number | null; high: number | null }[]) => Object.fromEntries(follows.map((f) => [f.key, [f.value, f.low, f.high]]));

test("a size counted in a measure reaches another through the twin's own definitions", () => {
  // The stretchers are what the occupancy is counted over, the patients on them what it is counted from.
  assert.equal(partOf(DEFS, "functional_stretchers", "occupancy"), "denominator");
  assert.equal(partOf(DEFS, "occupied_stretchers", "occupancy"), "numerator");
  // A count is changed by a size counted in it, and by no other.
  assert.equal(partOf(DEFS, "waiting", "waiting"), "itself");
  assert.equal(partOf(DEFS, "waiting", "occupied_stretchers"), null);
  // People waiting are not what the occupancy of the stretchers is made of.
  assert.equal(partOf(DEFS, "waiting", "occupancy"), null);
  // A size is a count: it is not added to a ratio, nor counted in one.
  assert.equal(partOf(DEFS, "occupancy", "occupancy"), null);
  assert.equal(partOf(DEFS, "occupancy", "functional_stretchers"), null);
  // Nor to a mean, nor to a figure that arrives as an average: units do not add up in either, not even in itself.
  assert.equal(partOf(DEFS, "stay", "stay"), null);
  assert.equal(partOf(DEFS, "mean_waiting", "mean_waiting"), null);
  // A plain count of objects adds up as a total does.
  const counted = [...DEFS, { key: "rooms", label: "Rooms", unit: "count" as const, numerator: { ofType: "Urgence", agg: "count" as const } }];
  assert.equal(partOf(counted, "rooms", "rooms"), "itself");
  // A measure the organisation does not define reaches nothing.
  assert.equal(partOf(DEFS, "ward_beds", "occupancy"), null);
  // The same selection written another way is the same selection.
  const loose = [DEFS[0]!, { ...DEFS[1]!, key: "f2", numerator: { ofType: "Urgence", ofRole: null, where: [], inUse: false, agg: "sum" as const, property: "functional" } }];
  assert.equal(partOf(loose, "f2", "occupancy"), "denominator");
});

test("a change is counted on the reading and on every step of the forecast, and on nothing else", async () => {
  const changed = changedReads(reads(), DEFS, UNIT, [{ measure: "functional_stretchers", by: 10 }]);
  assert.deepEqual(await changed.measureNow(UNIT.id, "functional_stretchers"), { value: 63, ageSeconds: 3600, changedBy: 10 });
  // The patients are who they were: only what they are counted over moved.
  assert.deepEqual(await changed.measureNow(UNIT.id, "occupied_stretchers"), { value: 102, ageSeconds: 3600 });
  near((await changed.measureNow(UNIT.id, "occupancy"))!.value, (102 / 63) * 100);
  const f = (await changed.forecast(UNIT.id, "occupancy"))!;
  assert.equal(f.changed, true);
  near(f.likely[5], (246 * 53) / 63);
  near(f.low[5], (200 * 53) / 63);
  near(f.high[0], (230 * 53) / 63);
  // Another unit is read as it is, and so is everything when nothing changes.
  assert.equal(await changed.measureNow("u-other", "functional_stretchers"), null);
  const same = reads();
  assert.equal(changedReads(same, DEFS, UNIT, [{ measure: "functional_stretchers", by: 0 }]), same);

  // Patients taken from the stretchers: the forecast loses them, and never goes under zero.
  const fewer = changedReads(reads(), DEFS, UNIT, [{ measure: "occupied_stretchers", by: -5 }]);
  near((await fewer.forecast(UNIT.id, "occupancy"))!.likely[5], ((130.38 - 5) / 53) * 100);
  const none = changedReads(reads(), DEFS, UNIT, [{ measure: "occupied_stretchers", by: -1000 }]);
  assert.equal((await none.forecast(UNIT.id, "occupancy"))!.likely[5], 0);
  // Closing every stretcher leaves nothing to count an occupancy over.
  const closed = changedReads(reads(), DEFS, UNIT, [{ measure: "functional_stretchers", by: -53 }]);
  await assert.rejects(closed.forecast(UNIT.id, "occupancy"), /It would leave nothing for “Stretcher occupancy” to be counted over at Hôpital général juif/);
});

test("with no measure of what a ratio is counted over, it is what it is counted from divided by the ratio", async () => {
  const defs = DEFS.filter((d) => d.key !== "functional_stretchers");
  const fewer = changedReads(reads(), defs, UNIT, [{ measure: "occupied_stretchers", by: -5 }]);
  near((await fewer.forecast(UNIT.id, "occupancy"))!.likely[5], ((130.38 - 5) / 53) * 100);
  // Without a reading of either, nothing stands in for it.
  const blind = changedReads(reads({ measureNow: async () => null }), defs, UNIT, [{ measure: "occupied_stretchers", by: -5 }]);
  await assert.rejects(blind.forecast(UNIT.id, "occupancy"), /has no reading of what “Stretcher occupancy” is counted over/);
});

test("an action type applies at a unit through its bounds, and at the units around it", () => {
  const nodes = [
    { id: "u-ciusss", parentId: null },
    { id: "u-hgj", parentId: "u-ciusss" },
    { id: "u-er", parentId: "u-hgj" },
    { id: "u-other", parentId: "u-ciusss" },
  ];
  assert.deepEqual([...unitsAround(nodes, "u-hgj")].sort(), ["u-ciusss", "u-er", "u-hgj"]);
  // A twin whose links loop does not hang the request.
  assert.deepEqual([...unitsAround([{ id: "a", parentId: "b" }, { id: "b", parentId: "a" }], "a")].sort(), ["a", "b"]);
  assert.equal(appliesAt(OVERFLOW, AROUND), true);
  assert.equal(appliesAt(OVERFLOW, new Set(["u-other"])), false);
  assert.equal(appliesAt({ ...OVERFLOW, active: false }, AROUND), false);
  // Bounded to no site, or not bounded to sites at all.
  assert.equal(appliesAt(WARD, new Set(["u-other"])), true);
  assert.equal(appliesAt(STAFF, new Set(["u-other"])), true);
  // A transfer is kept by where patients leave from.
  assert.equal(appliesAt({ ...DIVERT, bounds: { ...DIVERT.bounds, from: ["u-other"], to: [UNIT.id] } } as ActionType, AROUND), false);
});

test("each action type is counted on the forecast: its size, the measure after it, and every formula that follows", async () => {
  const out = await ask([OVERFLOW, WARD, DIVERT]);
  assert.equal(out.problem, null);
  // The forecast as the model gave it: 246% of 53 stretchers is 130.38 patients, 77 beyond.
  assert.deepEqual([out.before!.value, out.before!.low, out.before!.high], [246, 200, 290]);
  assert.deepEqual(figures(out.before!.follows), { patients_beyond: [77, 53, 101], nurses_needed: [27, 22, 31] });

  const [overflow, ward, divert] = out.options;
  // Ten stretchers more: the same patients, counted over 63.
  assert.deepEqual(
    { ...overflow, after: null, follows: [] },
    {
      key: "open-overflow-stretchers",
      name: "Open overflow stretchers",
      effect: "capacity",
      leadHours: 3,
      inTime: true,
      approver: "Director of nursing",
      size: 10,
      sizeUnit: "units",
      sizedBy: null,
      changes: { measure: "functional_stretchers", label: "Functional stretchers", by: 10 },
      // Only a transfer goes somewhere.
      to: null,
      after: null,
      follows: [],
      // No function gave the size: it is the most the type declares, and that is said.
      assumed: ["10 units, the most this type declares"],
      problem: null,
    },
  );
  near(overflow!.after!.value, 130.38 / 0.63);
  near(overflow!.after!.low, 106 / 0.63);
  near(overflow!.after!.high, 153.7 / 0.63);
  // Fewer beyond the stretchers, and as many nurses: nobody left.
  assert.deepEqual(figures(overflow!.follows), { patients_beyond: [67, 43, 91], nurses_needed: [27, 22, 31] });

  // Twenty patients fewer on the same 53 stretchers.
  assert.deepEqual([ward!.size, ward!.sizeUnit, ward!.changes, ward!.assumed], [20, "patients", { measure: "occupied_stretchers", label: "Stretchers occupied", by: -20 }, ["20 patients, the most this type declares"]]);
  near(ward!.after!.value, (110.38 / 53) * 100);
  assert.deepEqual(figures(ward!.follows), { patients_beyond: [57, 33, 81], nurses_needed: [23, 18, 27] });

  // Five sent elsewhere, ready at once: to Verdun, the nearest with room, which has room for the five.
  assert.deepEqual([divert!.size, divert!.inTime, divert!.changes!.by], [5, true, -5]);
  assert.deepEqual(divert!.to, { id: "u-verdun", name: "Hôpital de Verdun", km: 6, room: 5, roomOn: "forecast" });
  assert.deepEqual(divert!.assumed, ["5 patients, the most this type declares", SENT]);
  near(divert!.after!.value, (125.38 / 53) * 100);
  assert.deepEqual(figures(divert!.follows), { patients_beyond: [72, 48, 96], nurses_needed: [26, 21, 30] });

  // The three at once: 25 patients fewer, counted over 63 stretchers.
  assert.deepEqual(out.together!.of, ["open-overflow-stretchers", "move-up-to-a-ward", "divert-ambulances"]);
  near(out.together!.after.value, (105.38 / 63) * 100);
  assert.deepEqual(figures(out.together!.follows), { patients_beyond: [42, 18, 66], nurses_needed: [22, 17, 26] });
  assert.deepEqual(out.together!.assumed, ["10 units, the most this type declares", "20 patients, the most this type declares", "5 patients, the most this type declares", SENT]);
});

test("a transfer is counted to the nearest unit with room, and never for more than the room there", async () => {
  const divert = (bounds: Partial<{ maxPerDay: number | null; to: string[] | null }>, key = "divert-ambulances") => ({ ...DIVERT, key, bounds: { ...DIVERT.bounds, ...bounds } }) as ActionType;
  const one = async (t: ActionType, over: Partial<Parameters<typeof optionsOf>[0]> = {}) => (await ask([t], over)).options[0]!;

  // Twelve a day at most, and room for five where they would go: five. The CHUM is nearer and full.
  const capped = await one(divert({ maxPerDay: 12 }));
  assert.deepEqual([capped.size, capped.sizedBy, capped.changes!.by, capped.to!.name], [5, null, -5, "Hôpital de Verdun"]);
  assert.deepEqual(capped.assumed, [SENT, "5 patients, the room counted there on its forecast"]);
  near(capped.after!.value, (125.38 / 53) * 100);

  // A type that sends to one site only goes there, and says what its room was counted on.
  const lasalle = await one(divert({ to: ["u-lasalle"] }));
  assert.deepEqual([lasalle.size, lasalle.to], [3, { id: "u-lasalle", name: "Hôpital de LaSalle", km: 9.4, room: 3, roomOn: "measured" }]);
  assert.deepEqual(lasalle.assumed, ["sent to Hôpital de LaSalle (9.4 km), the nearest unit with room at that instant", "3 patients, the room counted there on its last reading"]);
  // Bounded to an establishment, it goes to the nearest of its units.
  assert.equal((await one(divert({ to: ["u-ciusss-sud"] }))).to!.id, "u-verdun");

  // Nowhere to go: no figure, and why.
  const refused = async (t: ActionType, over: Partial<Parameters<typeof optionsOf>[0]> = {}) => {
    const o = await one(t, over);
    assert.deepEqual([o.size, o.to, o.after, o.follows], [null, null, null, []]);
    return o.problem!;
  };
  assert.match(await refused(divert({ to: ["u-elsewhere"] })), /This type does not send patients to any of the 3 units nearest to Hôpital général juif/);
  assert.match(await refused(DIVERT, { receivers: async () => [] }), /No unit near Hôpital général juif reports “Stretcher occupancy”, so nothing says where the patients would go/);
  assert.match(await refused(DIVERT, { receivers: async () => [CHUM, { ...VERDUN, room: 0 }] }), /None of the 2 nearest units it can send to has room at that instant/);
  assert.match(await refused(divert({ to: ["u-chum"] })), /The nearest unit it can send to has no room at that instant/);
  assert.match(await refused(DIVERT, { receivers: async () => [{ ...CHUM, room: null, roomOn: null }, { ...VERDUN, room: null, roomOn: null }] }), /Room could not be counted at any of the 2 nearest units it can send to/);
  assert.match(await refused(DIVERT, { receivers: undefined }), /Nothing here says where the patients would go/);

  // The units around are read once for a list, and not at all when it holds no transfer.
  let asked = 0;
  const counting = async () => (asked++, NEAR);
  await ask([DIVERT, divert({}, "send-by-taxi"), OVERFLOW], { receivers: counting });
  assert.equal(asked, 1);
  await ask([OVERFLOW, WARD], { receivers: counting });
  assert.equal(asked, 1);
});

test("a transfer is sized where the patients arrive, and two transfers never count the same room", async () => {
  // The room at a site, as an establishment would declare it: what is left of its stretchers at the hour.
  const room = declare("room_at_the_site", { label: "Room at the receiving site", config: { values: READ, expression: "functional * (1 - occupancy_ahead / 100)", as: "room", ...AHEAD } });
  const there: Partial<FunctionReads> = {
    measureNow: async (unitId, metric) => (unitId === UNIT.id && metric in NOW_READ ? { value: NOW_READ[metric]!, ageSeconds: 3600 } : unitId === "u-verdun" && metric === "functional_stretchers" ? { value: 24, ageSeconds: 600 } : null),
    forecast: async (unitId, metric) => (metric !== "occupancy" ? null : unitId === UNIT.id ? FORECAST : unitId === "u-verdun" ? { ...FORECAST, low: FORECAST.low.map(() => 70), likely: FORECAST.likely.map(() => 79), high: FORECAST.high.map(() => 90) } : null),
  };
  const sized = { ...DIVERT, sizedBy: "room_at_the_site", bounds: { ...DIVERT.bounds, maxPerDay: 20 } } as ActionType;
  // Run at Verdun, not at the site patients leave: 24 stretchers at 79% leave 5.04, five whole patients.
  const [o] = (await ask([sized], { functions: [...FOLLOW, room], reads: reads(there) })).options;
  assert.deepEqual([o!.size, o!.sizedBy, o!.assumed, o!.problem], [5, { key: "room_at_the_site", label: "Room at the receiving site" }, [SENT], null]);
  // A function that gives more than the room counted there does not send more: the size is that room, and no longer the function's.
  const more = declare("ambulances_an_hour", { label: "Ambulances an hour", config: { values: [{ name: "k", assumed: 8, says: "8 ambulances an hour" }], expression: "k", as: "ambulances", unit: null, hoursAhead: null }, inputs: [] });
  const [over] = (await ask([{ ...sized, sizedBy: "ambulances_an_hour" } as ActionType], { functions: [...FOLLOW, more] })).options;
  assert.deepEqual([over!.size, over!.sizedBy, over!.assumed], [5, null, [SENT, "5 patients, the room counted there on its forecast"]]);

  // Two transfers: the second is counted on the room the first leaves, so it goes further.
  const taxi = { ...DIVERT, key: "send-by-taxi", name: "Send walk-ins by taxi", bounds: { ...DIVERT.bounds, maxPerDay: 4 } } as ActionType;
  const both = await ask([DIVERT, taxi]);
  assert.deepEqual(
    both.options.map((x) => [x.key, x.size, x.to?.name]),
    [
      ["divert-ambulances", 5, "Hôpital de Verdun"],
      ["send-by-taxi", 3, "Hôpital de LaSalle"],
    ],
  );
  // Together they take eight patients, and no room is counted twice.
  near(both.together!.after.value, (122.38 / 53) * 100);
  // With nowhere else to go, the second has no figure, and says the room is taken.
  const alone = await ask([DIVERT, taxi], { receivers: async () => [CHUM, VERDUN] });
  assert.match(alone.options[1]!.problem!, /None of the 2 nearest units it can send to has room left at that instant/);
  // A transfer that has no figure takes no room: the one after it keeps Verdun.
  const kept = await ask([{ ...DIVERT, bounds: { ...DIVERT.bounds, measure: "waiting" } } as ActionType, taxi]);
  assert.deepEqual([kept.options[0]!.after, kept.options[1]!.size, kept.options[1]!.to!.name], [null, 4, "Hôpital de Verdun"]);
});

test("a size comes from the function the type is sized by, run at the site and the hour on screen", async () => {
  const sized = { ...WARD, sizedBy: "patients_who_can_move_up" } as ActionType;
  const [o] = (await ask([sized], { functions: FUNCTIONS })).options;
  // (130.38 - 53) / 3 is 25.79: 25 whole patients, and the type allows 20 at most.
  assert.deepEqual([o!.size, o!.sizedBy, o!.assumed, o!.problem], [20, { key: "patients_who_can_move_up", label: "Patients who can move up" }, ["1 patient in 3 beyond the stretchers has a bed upstairs"], null]);
  const [free] = (await ask([{ ...sized, bounds: { ...WARD.bounds, maxPatients: null } } as ActionType], { functions: FUNCTIONS })).options;
  assert.equal(free!.size, 25);
  near(free!.after!.value, (105.38 / 53) * 100);
  // The function reads the forecast, so it follows it: with 25 patients gone, a third of the 52.38 left beyond.
  near(free!.follows.find((f) => f.key === "patients_who_can_move_up")!.value, 52.38 / 3);

  // A function that is gone, switched off, or that returns nothing here gives no size, and no figure.
  const refused = async (t: ActionType, functions: FunctionType[] = FUNCTIONS, over: Partial<FunctionReads> = {}) => {
    const [x] = (await ask([t], { functions, reads: reads(over) })).options;
    assert.deepEqual([x!.size, x!.after, x!.follows], [null, null, []]);
    return x!.problem!;
  };
  assert.match(await refused({ ...sized, sizedBy: "gone" } as ActionType), /The function it is sized by \("gone"\) is no longer in this project/);
  assert.match(await refused(sized, [BEYOND, { ...CAN_MOVE, active: false } as FunctionType]), /“Patients who can move up”, is switched off, so its size cannot be read/);
  // Fewer patients than stretchers: nobody is beyond them, so there is nobody to move.
  const calm: ForecastRead = { ...FORECAST, low: FORECAST.low.map(() => 60), likely: FORECAST.likely.map(() => 80), high: FORECAST.high.map(() => 95) };
  assert.match(await refused(sized, FUNCTIONS, { forecast: async () => calm }), /“Patients who can move up”, which sizes it, gives -3\.5\d* here: there is nothing to size it on/);
  // Under the fewest units the type allows.
  const three = declare("stretchers_to_open", { label: "Stretchers to open", config: { values: [{ name: "k", assumed: 3, says: "3 spare stretchers in the corridor" }], expression: "k", as: "to_open", unit: null, hoursAhead: null }, inputs: [] });
  assert.match(await refused({ ...OVERFLOW, sizedBy: "stretchers_to_open" } as ActionType, [...FUNCTIONS, three]), /gives 3 here, under the fewest units this type allows \(5\)/);
  // A function that asks for more than a screen has to give.
  const asks = declare("beds_upstairs", {
    label: "Beds upstairs",
    inputs: [{ name: "ward", kind: "text", says: "The ward, by its name." }],
    config: { values: [{ name: "k", assumed: 4, says: "4 beds" }], expression: "k", as: "beds", unit: null, hoursAhead: null },
  });
  assert.match(await refused({ ...WARD, sizedBy: "beds_upstairs" } as ActionType, [...FUNCTIONS, asks]), /takes "ward": this screen has only the site and the hour to give/);
});

test("what cannot be counted is listed with why, and carries no figure", async () => {
  const out = await ask([BUILT_IN, STAFF, { ...WARD, bounds: { ...WARD.bounds, measure: "waiting" } } as ActionType, { ...WARD, key: "w2", bounds: { ...WARD.bounds, measure: "ward_beds" } } as ActionType, { ...WARD, key: "w3", bounds: { ...WARD.bounds, maxPatients: null } } as ActionType, { ...WARD, key: "w4", bounds: { ...WARD.bounds, measure: "stay" } } as ActionType]);
  const said = out.options.map((o) => [o.key, o.inTime, o.after, o.problem]);
  assert.equal(said.length, 6);
  // Patients are not taken from an average stay: it is not a count, and the refusal says so rather than "not counted from".
  assert.equal(said[5]![2], null);
  assert.match(String(said[5]![3]), /Its size is counted in “Average stay on a stretcher”, which is not a count nor a total: a size cannot be added to it/);
  assert.deepEqual(said[0]!.slice(0, 3), ["capacity", null, null]);
  assert.match(String(said[0]![3]), /It does not say which measure of a site its size is counted in/);
  // Staff are not in the twin: a delay, and never a figure. Twelve hours is too late for an instant under five hours away.
  assert.deepEqual(said[1]!.slice(0, 3), ["call-in-staff", false, null]);
  assert.match(String(said[1]![3]), /The twin does not hold what it acts on/);
  assert.match(String(said[2]![3]), /Its size is counted in “Waiting to be seen”, which “Stretcher occupancy” is not counted from/);
  assert.match(String(said[3]![3]), /a measure \("ward_beds"\) the organisation no longer defines/);
  assert.match(String(said[4]![3]), /It has no size here: it names no function, and its bounds declare no most/);
  // Nothing is ready with a figure: nothing is counted together.
  assert.equal(out.together, null);
});

test("only what is ready in time is counted together, and one option alone is not a total", async () => {
  // Decided an hour before the instant: three hours of stretchers and two of ward moves come too late.
  const late = await ask([OVERFLOW, WARD, DIVERT], { now: new Date("2026-12-03T18:00:00.000Z") });
  assert.deepEqual(
    late.options.map((o) => [o.key, o.inTime]),
    [
      ["open-overflow-stretchers", false],
      ["move-up-to-a-ward", false],
      ["divert-ambulances", true],
    ],
  );
  // They keep their figure: the screen says they are too late, the count is still the count.
  assert.equal(late.options[0]!.problem, null);
  assert.equal(late.together, null);
  const two = await ask([OVERFLOW, DIVERT]);
  assert.deepEqual(two.together!.of, ["open-overflow-stretchers", "divert-ambulances"]);
  // A type that is off, or bounded to another site, is not listed at all.
  const none = await ask([{ ...OVERFLOW, active: false } as ActionType, { ...WARD, bounds: { ...WARD.bounds, sites: ["u-other"] } } as ActionType]);
  assert.deepEqual(none.options, []);
});

test("a list may be restricted to the action types a rule names, and its total counts no other", async () => {
  // The keys are read as they were sent: separated by commas, each once. Nothing sent restricts nothing.
  assert.deepEqual(readOnly(undefined), []);
  assert.deepEqual(readOnly(""), []);
  assert.deepEqual(readOnly("divert-ambulances, open-overflow-stretchers,divert-ambulances,"), ["divert-ambulances", "open-overflow-stretchers"]);
  assert.equal(ONLY_MOST, 24);

  const all = [OVERFLOW, WARD, DIVERT];
  const full = await ask(all);
  // No key names every type, as before.
  assert.deepEqual((await ask(all, { only: [] })).options.map((o) => o.key), full.options.map((o) => o.key));

  // The two named are listed, in the order of the project's list and not of the keys, and counted together.
  const out = await ask(all, { only: ["divert-ambulances", "open-overflow-stretchers"] });
  assert.deepEqual(out.options.map((o) => o.key), ["open-overflow-stretchers", "divert-ambulances"]);
  assert.deepEqual(out.together!.of, ["open-overflow-stretchers", "divert-ambulances"]);
  // 5 patients fewer, counted over 63 stretchers: the 20 of the ward moves are not in it.
  near(out.together!.after.value, (125.38 / 63) * 100);
  // The forecast it is counted on is the same.
  assert.deepEqual(out.before, full.before);

  // One action alone is not a total; a key that names no type lists nothing.
  const one = await ask(all, { only: ["divert-ambulances"] });
  assert.deepEqual([one.options.map((o) => o.key), one.together], [["divert-ambulances"], null]);
  const gone = await ask(all, { only: ["gone"] });
  assert.deepEqual([gone.options, gone.together, gone.problem], [[], null, null]);
});

test("the figure of an action is the same whether or not the list is restricted", async () => {
  const taxi = { ...DIVERT, key: "send-by-taxi", name: "Send by taxi" } as ActionType;
  const receivers = async () => [CHUM, VERDUN];
  const full = await ask([DIVERT, taxi], { receivers });
  // Listed alone, the second transfer is still counted on the room the first leaves: here, none.
  const alone = await ask([DIVERT, taxi], { receivers, only: ["send-by-taxi"] });
  assert.deepEqual(alone.options.map((o) => o.key), ["send-by-taxi"]);
  assert.deepEqual(alone.options[0], full.options[1]);
  assert.match(alone.options[0]!.problem!, /has room left at that instant/);
});

test("with no forecast a screen may show at that instant, nothing is counted", async () => {
  const none = await ask([OVERFLOW], { reads: reads({ forecast: async () => null }) });
  assert.deepEqual([none.before, none.options, none.together], [null, [], null]);
  assert.match(none.problem!, /No model is shown for “Stretcher occupancy” at Hôpital général juif/);
  const past = await ask([OVERFLOW], { at: new Date("2026-12-05T20:00:00.000Z") });
  assert.match(past.problem!, /gives no value for that instant/);
  // A failure of ours is not passed off as a refusal.
  const broken = reads({
    forecast: async () => {
      throw new Error("connection lost");
    },
  });
  await assert.rejects(ask([OVERFLOW], { reads: broken }), /connection lost/);
});

// ---------------------------------------------------------------------------
// A scenario: several of those actions, chosen by a person and counted at once.
// ---------------------------------------------------------------------------

const scenario = async (actions: ActionType[], asked: (string | Asked)[], over: { now?: Date; reads?: FunctionReads } = {}) => {
  const now = over.now ?? NOW;
  const through = over.reads ?? reads();
  const options = await ask(actions, { now, reads: through });
  return scenarioOf({ options, asked, functions: FOLLOW, defs: DEFS, unit: UNIT, metric: "occupancy", at: AT, reads: through, now });
};

test("the sets a request names are read as scenarios, an empty one included", () => {
  assert.deepEqual(readSets(undefined), []);
  assert.deepEqual(readSets("a,b|c"), [[{ key: "a" }, { key: "b" }], [{ key: "c" }]]);
  // A scenario with no action yet is still a scenario, and a key named twice is one action.
  assert.deepEqual(readSets(""), [[]]);
  assert.deepEqual(readSets("a,a,|"), [[{ key: "a" }], []]);
  // Placed in time, in whole minutes: from, and to.
  assert.deepEqual(readSets("a@10~20,b@30"), [[{ key: "a", from: 600_000, until: 1_200_000 }, { key: "b", from: 1_800_000 }]]);
  assert.deepEqual(["", "a,b-c|d", "a@10~20,b@30"].map(setsReadable), [true, true, true]);
  assert.deepEqual(["a@", "a~3", "a@1~2~3", "@5", "a@1234567890"].map(setsReadable), [false, false, false, false, false]);
});

test("a scenario counts its actions at once, each from the step it would be ready at", async () => {
  const out = await scenario([OVERFLOW, WARD, DIVERT, STAFF], ["divert-ambulances", "open-overflow-stretchers"]);
  assert.equal(out.problem, null);
  assert.deepEqual(out.of, ["divert-ambulances", "open-overflow-stretchers"]);
  assert.deepEqual(out.left, []);
  // At the instant: five patients fewer, counted over 63 stretchers.
  near(out.after!.value, (125.38 / 63) * 100);
  near(out.after!.low, (101 / 63) * 100);
  near(out.after!.high, (148.7 / 63) * 100);
  assert.deepEqual(figures(out.follows), { patients_beyond: [62, 38, 86], nurses_needed: [26, 21, 30] });
  assert.deepEqual(out.assumed, ["5 patients, the most this type declares", SENT, "10 units, the most this type declares"]);

  // Step by step, from the one in progress: the ambulances at once, the stretchers three hours after the decision.
  assert.deepEqual(
    out.steps.map((s) => [s.at.slice(11, 16), s.ready.length]),
    [
      ["14:00", 1],
      ["15:00", 1],
      ["16:00", 1],
      ["17:00", 1],
      ["18:00", 2],
      ["19:00", 2],
      ["20:00", 2],
    ],
  );
  assert.deepEqual(out.steps[0]!.ready, ["divert-ambulances"]);
  assert.deepEqual(out.steps[0]!.before, { value: 192, low: 160, high: 230 });
  near(out.steps[0]!.after.value, ((1.92 * 53 - 5) / 53) * 100);
  near(out.steps[3]!.after.value, ((2.28 * 53 - 5) / 53) * 100);
  // From 18:00 both are counted: the same patients less five, over ten stretchers more.
  near(out.steps[4]!.after.value, ((2.4 * 53 - 5) / 63) * 100);
  near(out.steps[5]!.after.value, out.after!.value);
  assert.deepEqual(out.steps[5]!.before, { value: 246, low: 200, high: 290 });
});

test("an action that cannot be counted, or would come too late, is left out and said", async () => {
  const out = await scenario([OVERFLOW, WARD, DIVERT, STAFF], ["move-up-to-a-ward", "call-in-staff", "close-a-ward", "move-up-to-a-ward"]);
  assert.deepEqual(out.of, ["move-up-to-a-ward"]);
  assert.deepEqual(
    out.left.map((l) => [l.key, l.name]),
    [
      ["call-in-staff", "Call in staff for the next shift"],
      ["close-a-ward", null],
    ],
  );
  assert.match(out.left[0]!.why, /The twin does not hold what it acts on/);
  assert.match(out.left[1]!.why, /not in this project's list/);
  near(out.after!.value, (110.38 / 53) * 100);

  // Decided an hour before the instant, three hours of stretchers come too late: the scenario is the ambulances alone.
  const late = await scenario([OVERFLOW, DIVERT], ["open-overflow-stretchers", "divert-ambulances"], { now: new Date("2026-12-03T18:00:00.000Z") });
  assert.deepEqual(late.of, ["divert-ambulances"]);
  assert.deepEqual(late.left, [{ key: "open-overflow-stretchers", name: "Open overflow stretchers", why: "It needs 3 h once it is decided: too late for that instant." }]);
  // A type that declares no delay cannot be said to be ready.
  const undated = await scenario([{ ...WARD, leadHours: null } as ActionType], ["move-up-to-a-ward"]);
  assert.deepEqual(undated.of, []);
  assert.match(undated.left[0]!.why, /declares no delay/);
});

test("a scenario with nothing counted has no figure of its own, and none without a forecast", async () => {
  const empty = await scenario([OVERFLOW, DIVERT], []);
  assert.deepEqual(empty, { of: [], left: [], placed: [], after: null, follows: [], assumed: [], steps: [], problem: null });
  const none = await scenario([OVERFLOW], ["open-overflow-stretchers"], { reads: reads({ forecast: async () => null }) });
  assert.equal(none.after, null);
  assert.match(none.problem!, /No model is shown/);
  // A change that would leave nothing to count over is refused in words, not thrown.
  const closing: ActionType = { ...OVERFLOW, key: "close-stretchers", name: "Close stretchers", bounds: { ...OVERFLOW.bounds, minUnits: null, maxUnits: 10 } } as ActionType;
  const options = await ask([closing]);
  const shut = await scenarioOf({
    options: { ...options, options: options.options.map((o) => ({ ...o, changes: { ...o.changes!, by: -53 } })) },
    asked: ["close-stretchers"],
    functions: FOLLOW,
    defs: DEFS,
    unit: UNIT,
    metric: "occupancy",
    at: AT,
    reads: reads(),
    now: NOW,
  });
  assert.equal(shut.after, null);
  assert.match(shut.problem!, /would leave nothing for “Stretcher occupancy” to be counted over/);
});

test("an action placed in time counts from its hour to its end, and never before it can be ready", async () => {
  const at = (hour: number) => Date.parse(`2026-12-03T${hour}:00:00.000Z`);
  const ready = (out: Awaited<ReturnType<typeof scenario>>) => out.steps.map((s) => s.ready.length);
  // The stretchers can be ready three hours after the decision. Asked for at 16:00, they start when they can; asked for at 19:00, at 19:00.
  const soon = await scenario([OVERFLOW], [{ key: "open-overflow-stretchers", from: at(16) }]);
  const later = await scenario([OVERFLOW], [{ key: "open-overflow-stretchers", from: at(19) }]);
  assert.equal(Date.parse(soon.placed[0]!.from), NOW.getTime() + 3 * 3_600_000);
  assert.deepEqual([ready(soon), ready(later)], [[0, 0, 0, 0, 1, 1, 1], [0, 0, 0, 0, 0, 1, 1]]);
  // What it must be decided by is its hour less its delay.
  assert.deepEqual([later.placed[0]!.decideBy, later.placed[0]!.until, later.placed[0]!.atInstant], [new Date(at(16)).toISOString(), null, true]);

  // Stopped before the instant, it counts on the hours it held and not at the instant.
  const short = await scenario([DIVERT], [{ key: "divert-ambulances", from: at(15), until: at(17) }]);
  assert.deepEqual(ready(short), [0, 1, 1, 0, 0, 0, 0]);
  assert.deepEqual([short.of, short.placed[0]!.atInstant, short.after!.value], [[], false, short.steps[5]!.before.value]);
  // Placed after the instant, an action too slow for it still counts on the hours that follow.
  const slow = { ...OVERFLOW, leadHours: 6 } as ActionType;
  assert.match((await scenario([slow], ["open-overflow-stretchers"])).left[0]!.why, /too late for that instant/);
  assert.deepEqual(ready(await scenario([slow], [{ key: "open-overflow-stretchers", from: at(20) }])).at(-1), 0);
  // An end that comes before it can be in place leaves nothing to count.
  assert.match((await scenario([OVERFLOW], [{ key: "open-overflow-stretchers", from: at(15), until: at(16) }])).left[0]!.why, /end before it can be in place/);
});

test("an action carries the staff it keeps busy and where its figures come from, and says nothing nobody said", async () => {
  const said = { ...DIVERT, uses: [{ supply: "nurses", amount: 2 }], stated: "example" } as ActionType;
  const out = await scenario([said, OVERFLOW], ["divert-ambulances", "open-overflow-stretchers"]);
  assert.deepEqual(out.placed.map((p) => [p.stated, p.uses]), [["example", [{ supply: "nurses", amount: 2 }]], [null, []]]);
  assert.ok(!("stated" in (await ask([OVERFLOW])).options[0]!));
});
