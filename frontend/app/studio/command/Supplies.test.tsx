// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { AnchorHTMLAttributes } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => <a href={href} {...rest}>{children}</a> }));
const api = vi.hoisted(() => ({ fetchSupplies: vi.fn(), setLevel: vi.fn(), myZone: () => "UTC" }));
vi.mock("../supplies-api", () => api);

import type { ShiftRead, StockAhead, SupplyFill, SupplyRead } from "../supplies-api";
import { Supplies, SuppliesCompared } from "./Supplies";
import { basisSaid, detailOf, fillChange, fillSaid, headlineOf, lackAt, mayLack, orderSaid, staffBars, stockLine, suppliesCompared } from "./supply-words";

/**
 * Staff and supplies on the Network page: what will be missing is said first,
 * an example is never mistaken for a figure, and nothing is said to be enough
 * when nobody said what there is.
 */

const NOW = Date.parse("2026-12-17T14:00:00.000Z");
const HOUR = 3_600_000;
const at = (h: number) => new Date(NOW + h * HOUR).toISOString();
const shift = (key: ShiftRead["shift"], from: number, need: number, have: number | null): ShiftRead => {
  const less = (n: number) => Math.max(0, n - (have ?? 0));
  return { shift: key, from: at(from), to: at(from + 8), need: { value: need, low: need - 2, high: need + 2 }, have, added: 0, short: have === null ? null : { value: less(need), low: less(need - 2), high: less(need + 2) } };
};
const EVENING = shift("evening", 2, 10, 7);
const NURSES: SupplyRead = {
  key: "nurses", label: "Nurses needed", kind: "staff", assumed: ["one nurse for 4 patients"],
  has: { basis: "example", staff: { night: 12, day: 12, evening: 7 }, quantity: null, at: at(-3), note: null, by: "A person" },
  shifts: [shift("day", 0, 10, 12), EVENING, shift("night", 10, 9, 12)], worst: EVENING, stock: null, perHours: null, deliveryHours: null, until: at(72), problem: null,
};
const STOCK: StockAhead = {
  counted: 900, countedAt: at(-5), brought: 0, usedSince: 150, left: 750, gaps: 0, uses: { value: 900, low: 600, high: 1200 }, until: at(72),
  points: [{ at: at(24), left: 400, low: 300, high: 500 }, { at: at(50), left: 0, low: 0, high: 200 }, { at: at(72), left: 0, low: 0, high: 100 }],
  runsOut: { at: at(50), earliest: at(40), latest: null, backAt: null }, paceDays: 2.5, orderBy: { at: at(2), on: "forecast" },
};
const GOWNS: SupplyRead = { ...NURSES, key: "gowns", label: "Gowns used a shift", kind: "stock", assumed: [], has: { basis: "reported", staff: null, quantity: 900, at: at(-5), note: "Store room", by: "A person" }, shifts: [], worst: null, stock: STOCK, perHours: 8, deliveryHours: 48 };

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("what matters of a supply", () => {
  it("says the shift that is short and by how many", () => {
    expect(headlineOf(NURSES, "UTC")).toEqual({ text: "3 short Thu evening", short: true });
    expect(detailOf(NURSES, NOW, "UTC")).toBe("10 needed, 7 planned. Between 1 and 5 short over the forecast's range.");
  });
  it("names a night by the two days it joins, and counts the other shifts that are short", () => {
    const night = shift("night", 10, 14, 8);
    const s = { ...NURSES, shifts: [EVENING, night], worst: night };
    expect(headlineOf(s, "UTC").text).toBe("6 short Thu-Fri night");
    expect(detailOf(s, NOW, "UTC")).toContain("1 other shift is short too.");
  });
  it("does not say there is enough when nobody said what there is", () => {
    const unknown = { ...NURSES, has: null, worst: null, shifts: [shift("day", 0, 10, null)] };
    expect(headlineOf(unknown, "UTC")).toEqual({ text: "Nobody said what there is", short: false });
    expect(detailOf(unknown, NOW, "UTC")).toBe("At most 10 needed, Thu day.");
  });
  it("says when enough holds only at the likely value", () => {
    const tight = { ...NURSES, worst: null, shifts: [shift("day", 0, 10, 11)] };
    expect(headlineOf(tight, "UTC").text).toBe("Enough, up to 1 short if the forecast runs high");
    expect(headlineOf({ ...tight, shifts: [shift("day", 0, 10, 20)] }, "UTC").text).toBe("Enough on every shift");
  });
  it("says when a stock runs out, and the last moment to order", () => {
    expect(headlineOf(GOWNS, "UTC").text).toMatch(/^Runs out Sat.*16:00$/);
    expect(detailOf(GOWNS, NOW, "UTC")).toBe("750 left now, about 2.5 days at this pace.");
    expect(orderSaid(GOWNS, NOW, "UTC")).toEqual({ text: expect.stringMatching(/^Order before Thu.*16:00\. A delivery takes 48 h\.$/), late: false });
    expect(orderSaid(GOWNS, NOW + 3 * HOUR, "UTC")!.late).toBe(true);
    expect(orderSaid({ ...GOWNS, deliveryHours: null, stock: { ...STOCK, orderBy: null } }, NOW)).toBeNull();
  });
  it("calls an order that rests on a pace by that name", () => {
    const far = { ...GOWNS, stock: { ...STOCK, runsOut: null, orderBy: { at: at(200), on: "pace" as const } } };
    expect(headlineOf(far, "UTC").text).toBe("Lasts past the forecast");
    expect(orderSaid(far, NOW, "UTC")!.text).toContain("at this pace");
  });
  it("marks an example as one, and says who reported a real figure", () => {
    expect(basisSaid(NURSES.has!)).toEqual({ text: "Example figure, not real", example: true });
    expect(basisSaid(GOWNS.has!, "UTC").text).toMatch(/^A person reported it/);
  });
});

describe("the drawings", () => {
  it("puts what is short over what is planned", () => {
    const [day, evening, night] = staffBars(NURSES.shifts, "UTC");
    expect([day!.top, day!.isShort, day!.letter, day!.day]).toEqual(["10", false, "D", "Thu"]);
    expect([evening!.top, evening!.isShort, evening!.day]).toEqual(["−3", true, null]);
    expect(evening!.shortHeight / (evening!.coveredHeight + evening!.shortHeight)).toBeCloseTo(0.3);
    expect(night!.day).toBe("Fri");
    expect(staffBars([], "UTC")).toEqual([]);
  });
  it("marks the hour a stock runs out and the last one to order", () => {
    const c = stockLine(STOCK, NOW)!;
    expect(c.outX! > c.orderX!).toBe(true);
    expect(c.left.split(" ")).toHaveLength(4);
    expect(stockLine({ ...STOCK, points: [] }, NOW)).toBeNull();
  });
});

const show = (list: SupplyRead[], onChanged = vi.fn()) => {
  render(<Supplies env="e" unitId="u" held={{ state: "read", list }} now={NOW} onChanged={onChanged} />);
  return onChanged;
};

describe("the section of a site", () => {
  it("counts what will be short, and draws each", () => {
    show([NURSES, GOWNS]);
    expect(screen.getByText("2 will be short")).toBeTruthy();
    expect(screen.getAllByRole("img")).toHaveLength(2);
    expect(screen.getByText("Example figure, not real")).toBeTruthy();
    expect(screen.getByText("Assumed: one nurse for 4 patients")).toBeTruthy();
  });
  it("leads to the functions when nothing is held against what there is", () => {
    show([]);
    expect(screen.getByRole("link", { name: "Ontology, Functions" }).getAttribute("href")).toBe("/studio/manager?view=functions");
  });
  it("asks whether a figure is real before it can be saved, and sends it as typed", async () => {
    api.setLevel.mockResolvedValue(undefined);
    const onChanged = show([{ ...NURSES, has: null, worst: null }]);
    fireEvent.click(screen.getByRole("button", { name: /^Say what there is/ }));
    const form = screen.getByRole("form", { name: "What there is: Nurses needed" });
    fireEvent.change(within(form).getByLabelText(/^day/i), { target: { value: "12" } });
    const save = within(form).getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(within(form).getByLabelText("An example"));
    fireEvent.click(save);
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(api.setLevel).toHaveBeenCalledWith("e", { unit: "u", function: "nurses", level: { night: null, day: 12, evening: null }, basis: "example", countedAt: null, note: null });
  });
  it("takes a figure back without putting another in its place", async () => {
    api.setLevel.mockResolvedValue(undefined);
    show([GOWNS]);
    fireEvent.click(screen.getByRole("button", { name: /^Change what there is/ }));
    fireEvent.click(screen.getByRole("button", { name: "Not known any more" }));
    await waitFor(() => expect(api.setLevel).toHaveBeenCalledWith("e", expect.objectContaining({ function: "gowns", level: null, basis: "reported" })));
  });
  it("does not let a person type over what the twin reads", () => {
    show([{ ...GOWNS, has: { ...GOWNS.has!, basis: "measured" } }]);
    expect(screen.queryByRole("button", { name: /what there is/ })).toBeNull();
  });
});

const FILLED: SupplyRead = { ...NURSES, worst: null, shifts: NURSES.shifts.map((s) => (s === EVENING ? { ...s, added: 3, short: { value: 0, low: 0, high: 2 } } : s)) };
const CALL: SupplyFill = { key: "call-in", name: "Call in nurses", approver: "The head nurse", leadHours: 2, by: 3, every: false, assumed: ["3 people, the most this type declares"], with: FILLED, problem: null };

describe("what can be done about it", () => {
  const list = (fills: SupplyFill[] | undefined, over: Partial<SupplyRead> = {}) => [{ ...NURSES, ...over, fills }];
  const put = (supplies: SupplyRead[], more: Partial<Parameters<typeof Supplies>[0]> = {}) => render(<Supplies env="e" unitId="u" held={{ state: "read", list: supplies }} now={NOW} onChanged={vi.fn()} {...more} />);

  it("gives each action with what would still be missing, and records one for the shift that is short", async () => {
    const onDecide = vi.fn().mockResolvedValue(undefined);
    put(list([CALL]), { onDecide });
    const group = screen.getByRole("group", { name: "What can add to it: Nurses needed" });
    expect(group.textContent).toContain("3 people, ready in 2 h");
    expect(within(group).getByText(/evening: 3 short → covered/)).toBeTruthy();
    expect(within(group).getByText("Enough, up to 2 short if the forecast runs high")).toBeTruthy();
    fireEvent.click(within(group).getByRole("button", { name: /^Decide/ }));
    // Nothing is recorded by the first click.
    expect(onDecide).not.toHaveBeenCalled();
    fireEvent.click(within(group).getByRole("button", { name: "Record the decision" }));
    await waitFor(() => expect(onDecide).toHaveBeenCalledWith({ action: "call-in", at: EVENING.from }));
  });
  it("does not offer again what is decided, and says what is left to do", () => {
    put(list([CALL]), { onDecide: vi.fn(), decidedAt: () => at(0) });
    expect(screen.queryByRole("button", { name: /^Decide/ })).toBeNull();
    expect(screen.getByText(/Once it is arranged, change what there is/)).toBeTruthy();
  });
  it("says why an action has no figure, and where one is declared when there is none", () => {
    put(list([{ ...CALL, with: null, problem: "It declares no delay, so nothing says when it would be ready." }]), { onDecide: vi.fn() });
    expect(screen.getByText(/It declares no delay/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Decide/ })).toBeNull();
    cleanup();
    put(list([]));
    expect(screen.getByRole("link", { name: "Ontology, Action types" })).toBeTruthy();
  });
  it("lists nothing when nothing may be missing", () => {
    put(list([CALL], { worst: null, shifts: [shift("day", 0, 10, 20)] }));
    expect(screen.queryByText("What can be done")).toBeNull();
    expect([mayLack(NURSES), mayLack(GOWNS), mayLack({ ...NURSES, has: null })]).toEqual([true, true, false]);
  });
  it("says what changes on the shift it goes to, and nothing for a stock", () => {
    expect(fillChange(NURSES, CALL, "UTC")).toBe("Thu evening: 3 short → covered");
    const part = { ...FILLED, shifts: FILLED.shifts.map((s) => (s.added ? { ...s, added: 1, short: { value: 2, low: 0, high: 4 } } : s)) };
    expect(fillChange(NURSES, { ...CALL, with: part }, "UTC")).toBe("Thu evening: 3 short → 2 short");
    expect(fillChange(NURSES, { ...CALL, with: { ...FILLED, shifts: FILLED.shifts.map((s) => ({ ...s, added: 3 })) } }, "UTC")).toBe("On 3 shifts");
    expect(fillChange(GOWNS, { ...CALL, with: GOWNS }, "UTC")).toBeNull();
  });
  it("aims a stock at the hour it reaches zero, and says when a delivery brings it back", () => {
    expect(lackAt(GOWNS, NOW)).toBe(at(49));
    const back = { ...GOWNS, stock: { ...STOCK, runsOut: { ...STOCK.runsOut!, backAt: at(60) } } };
    expect(headlineOf(back, "UTC").text).toMatch(/^Runs out Sat.*16:00, back Sun.*02:00$/);
    expect(fillSaid({ ...CALL, by: 500, leadHours: 0 }, "stock")).toBe("500 brought, at once");
    expect(fillSaid({ ...CALL, by: 1, every: true }, "staff")).toBe("1 person on every shift from then, ready in 2 h");
  });
  it("draws the people added with those planned", () => {
    const bars = staffBars(FILLED.shifts, "UTC");
    expect([bars[1]!.isShort, bars[1]!.haveY]).toEqual([false, bars[1]!.coveredY]);
    expect(bars[1]!.title).toContain("7 planned, 3 added");
  });
});

describe("a scenario or a plan", () => {
  it("shows what was short and what still is, and leaves out what nobody gave a figure for", () => {
    const eased = { ...NURSES, worst: null, shifts: [shift("evening", 2, 5, 7)] };
    expect(suppliesCompared([NURSES, { ...GOWNS, has: null }], [eased], "UTC")).toEqual([{ key: "nurses", label: "Nurses needed", was: "3 short Thu evening", is: "Enough on every shift", short: false, example: true }]);
    render(<SuppliesCompared before={[NURSES]} after={[eased]} timeZone="UTC" />);
    expect(screen.getByText("Example")).toBeTruthy();
  });
  it("draws nothing when nothing was said", () => {
    const { container } = render(<SuppliesCompared before={undefined} after={undefined} />);
    expect(container.innerHTML).toBe("");
  });
});
