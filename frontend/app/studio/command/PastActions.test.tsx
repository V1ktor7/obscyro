// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ estimatePastAction: vi.fn(), fetchPastActions: vi.fn(), notePastAction: vi.fn(), removePastAction: vi.fn() }));
vi.mock("../past-actions-api", () => api);
const types = vi.hoisted(() => ({ fetchActionTypes: vi.fn() }));
vi.mock("../analyst-api", () => types);

import type { PastAction, PastEstimate, PastUses } from "../past-actions-api";
import { PastActions, PastUsesChip } from "./PastActions";
import { changeSaid, effectChart, localField, rangeSaid, spanSaid, usesSaid } from "./past-actions";

/**
 * Past actions on the Network page: a person notes what was done and when, the
 * server estimates what it did, and the screen says what it is and is not.
 */

const ESTIMATE: PastEstimate = {
  metric: "occ", unit: "percent", model: { key: "c", label: "Chronos-2" }, origin: "2026-11-03T14:00:00.000Z", from: "2026-11-03T15:00:00.000Z", to: "2026-11-04T15:00:00.000Z",
  steps: 24, measured: 91, forecast: 100, moved: 6.3, alike: 20, effect: -15.3, low: -17.1, high: -12.1, beyond: true,
  count: { label: "Patients on stretchers", value: -7.7, low: -8.5, high: -6.1 },
  line: { from: "2026-11-03T12:00:00.000Z", stepSeconds: 3600, measured: [100, 102, 101, 90, 88], expected: [null, null, null, 106, 107] },
  estimatedAt: "2026-11-10T00:00:00.000Z",
};
const DONE: PastAction = {
  id: "a1", unit: { id: "u", name: "Site" }, action: { key: "open", name: "Open overflow stretchers" }, startedAt: "2026-11-03T14:20:00.000Z", endedAt: null, note: null,
  recordedBy: "A person", recordedAt: "2026-11-10T00:00:00.000Z", estimates: {}, alongside: [],
};
const show = (over: Partial<Parameters<typeof PastActions>[0]> = {}) => {
  const onChanged = vi.fn();
  render(<PastActions env="e" unit={{ id: "u", name: "Site" }} metric={{ key: "occ", label: "Stretcher occupancy" }} list={[DONE]} onChanged={onChanged} {...over} />);
  return { onChanged };
};

beforeEach(() => {
  types.fetchActionTypes.mockResolvedValue({ types: [{ key: "open", name: "Open overflow stretchers", declared: true }, { key: "capacity", name: "Change capacity", declared: false }] });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("what is said of an effect", () => {
  it("gives a share in points, with its sign and its range", () => {
    expect(changeSaid(-15.34, "percent")).toBe("−15.3 pts");
    expect(changeSaid(0.44, "percent")).toBe("+0.4 pts");
    expect(changeSaid(-0.02, "percent")).toBe("0.0 pts");
    expect(changeSaid(-7.7, "count")).toBe("−7.7");
    expect(rangeSaid({ low: -17.1, high: 2 }, "percent")).toBe("−17.1 to +2.0 pts");
  });
  it("says when it was done, the day once", () => {
    expect(spanSaid({ startedAt: "2026-11-03T14:20:00.000Z", endedAt: "2026-11-03T22:00:00.000Z" }, "UTC")).toMatch(/14:20 to 22:00$/);
    expect(spanSaid({ startedAt: "2026-11-03T14:20:00.000Z", endedAt: "2026-11-04T02:00:00.000Z" }, "UTC")).toMatch(/14:20 to .*4.*02:00$/);
  });
  it("keeps a field's hour on the clock of the person", () => {
    const at = "2026-11-03T14:20:00.000Z";
    expect(new Date(localField(at)).toISOString()).toBe(at);
  });
  it("draws what was expected only from the start, and nothing with no reading", () => {
    const c = effectChart(ESTIMATE.line, DONE.startedAt)!;
    expect(c.measured).toHaveLength(1);
    expect(c.between).toHaveLength(2);
    expect(c.expected[0]!.split(" ")).toHaveLength(4);
    expect([c.low, c.high]).toEqual([88, 107]);
    expect(effectChart({ ...ESTIMATE.line, measured: [null, null], expected: [null, null] }, DONE.startedAt)).toBeNull();
  });
});

describe("the list at a site", () => {
  it("shows the effect with its range, in patients, and what it is worth", () => {
    show({ list: [{ ...DONE, estimates: { occ: ESTIMATE } }] });
    expect(screen.getByText("−15.3 pts")).toBeTruthy();
    expect(screen.getByText("−17.1 to −12.1 pts")).toBeTruthy();
    expect(screen.getByText("−7.7 (−8.5 to −6.1)")).toBeTruthy();
    expect(screen.getByText("More than similar hospitals moved")).toBeTruthy();
    expect(screen.getByText("106%")).toBeTruthy();
    expect(screen.getByRole("img", { name: /91% on average after the action, 106% expected without it/ })).toBeTruthy();
  });
  it("does not call a swing of chance an effect, nor share one effect between two actions", () => {
    show({ list: [{ ...DONE, estimates: { occ: { ...ESTIMATE, beyond: false } }, alongside: ["Divert ambulances"] }] });
    expect(screen.getByText(/No clear effect/)).toBeTruthy();
    expect(screen.getByText(/At the same time: Divert ambulances/)).toBeTruthy();
  });
  it("shows no figure of another measure than the one painted", () => {
    show({ list: [{ ...DONE, estimates: { wait: { ...ESTIMATE, metric: "wait" } } }] });
    expect(screen.queryByText("−15.3 pts")).toBeNull();
  });
  it("says why an effect could not be estimated, and when to ask again", async () => {
    api.estimatePastAction.mockResolvedValue({ estimate: null, why: "The hours after the action are not all measured yet.", ready: "2026-12-17T15:00:00.000Z" });
    const { onChanged } = show();
    fireEvent.click(screen.getByRole("button", { name: "Estimate its effect" }));
    expect(await screen.findByText(/not all measured yet\. Ask again after/)).toBeTruthy();
    expect(onChanged).not.toHaveBeenCalled();
  });
});

describe("noting one", () => {
  it("sends what was done and when, with no figure, then asks for its effect", async () => {
    api.notePastAction.mockResolvedValue({ ...DONE, id: "new" });
    api.estimatePastAction.mockResolvedValue({ estimate: ESTIMATE, why: null, ready: null });
    const { onChanged } = show({ list: [] });
    fireEvent.click(screen.getByRole("button", { name: "Note one" }));
    const form = screen.getByRole("form", { name: "Note a past action" });
    await within(form).findByRole("option", { name: "Open overflow stretchers" });
    // The project declared its own: the built-in types are not offered.
    expect(within(form).queryByRole("option", { name: "Change capacity" })).toBeNull();
    const save = within(form).getByRole("button", { name: "Note it" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(within(form).getByLabelText("What was done"), { target: { value: "open" } });
    fireEvent.change(within(form).getByLabelText("Started"), { target: { value: "2026-11-03T14:20" } });
    fireEvent.click(save);
    await waitFor(() => expect(api.estimatePastAction).toHaveBeenCalledWith("e", "new", "occ"));
    expect(api.notePastAction).toHaveBeenCalledWith("e", { unit: "u", action: "open", startedAt: new Date("2026-11-03T14:20").toISOString(), endedAt: null, note: null });
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2));
  });
  it("keeps what was typed when the server refuses, with its words", async () => {
    api.notePastAction.mockRejectedValue(new Error("down"));
    show({ list: [], draft: { action: "open", startedAt: "2026-11-03T14:20:00.000Z" } });
    const form = await screen.findByRole("form", { name: "Note a past action" });
    await within(form).findByRole("option", { name: "Open overflow stretchers" });
    fireEvent.click(within(form).getByRole("button", { name: "Note it" }));
    expect(await within(form).findByRole("alert")).toBeTruthy();
    expect((within(form).getByLabelText("What was done") as HTMLSelectElement).value).toBe("open");
    expect(api.estimatePastAction).not.toHaveBeenCalled();
  });
});

describe("beside a declared size", () => {
  const uses: PastUses = { key: "open", name: "Open", noted: 5, estimated: 4, metric: "occ", label: "Stretcher occupancy", unit: "percent", effect: { value: -12.4, low: -15, high: -9.8 }, beyond: true, count: null };
  it("says how many uses the estimate rests on", () => {
    render(<PastUsesChip uses={uses} />);
    expect(screen.getByText(/4 past uses: −12.4 pts/)).toBeTruthy();
    expect(usesSaid({ ...uses, estimated: 1, beyond: false })).toBe("1 past use: no clear effect");
  });
  it("draws nothing when no use is estimated", () => {
    const { container } = render(<PastUsesChip uses={{ ...uses, effect: null }} />);
    expect(container.innerHTML).toBe("");
  });
});
