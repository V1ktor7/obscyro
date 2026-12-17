// @vitest-environment jsdom

import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TwinNetworkSite, TwinReadings } from "@/lib/platform-api";

import { NetworkOverview } from "./NetworkOverview";
import { SiteCards } from "./SiteCards";
import { SiteThen } from "./SiteThen";
import { TimeCursor } from "./TimeCursor";
import { followedAt, followedBy, followedTo, hoursBefore, momentOf, overBehind, pastOf, readingAt, sitesAt } from "./map-past";
import { runsOf } from "./network-overview";
import { newWidget } from "./site-cards";
import { usePast } from "./use-past";

/** The network as it was: what was read then, and nothing of now in its place. */

const api = vi.hoisted(() => ({ fetchTwinReadings: vi.fn() }));
vi.mock("@/lib/platform-api", async (real) => ({ ...(await real<typeof import("@/lib/platform-api")>()), ...api }));

const HOUR = 3_600_000;
const NOW = Date.parse("2026-12-17T15:00:00.000Z");
const FROM = NOW - 72 * HOUR;
const ago = (h: number) => NOW - h * HOUR;
const m = (h: number) => (ago(h) - FROM) / 60_000;
// A: 90 from before the window, 120 ten hours ago, 95 five hours ago. B: 130, then nothing from eight hours ago on.
const ANSWER: TwinReadings = { at: new Date(NOW).toISOString(), metric: "occ", hours: 72, from: new Date(FROM).toISOString(), units: [{ unit: "u-A", t: [-30, m(10), m(5)], v: [90, 120, 95] }, { unit: "u-B", t: [m(40), m(8)], v: [130, null] }], caughtUpTo: null };
const READ = pastOf(ANSWER);
const RULE = { op: ">" as const, threshold: 100 };
const site = (id: string, units = 1): TwinNetworkSite => ({ id, name: `Hospital ${id}`, contributingUnits: Array.from({ length: units }, () => ({ id: `u-${id}`, name: id })), openAlertCount: 2, worstAlertSeverity: "critical", metrics: { values: { occ: 99, wait: 7 } } }) as unknown as TwinNetworkSite;
const SITES = [site("A"), site("B"), site("C", 2)];
const OCC = { key: "occ", label: "Occupancy", unit: "percent" as const };

beforeEach(() => {
  api.fetchTwinReadings.mockReset();
});
afterEach(cleanup);

describe("a moment behind now", () => {
  it("gives the reading in force then: the last one before it, and none where the measure had none", () => {
    expect([readingAt(READ, "u-A", ago(11))?.value, readingAt(READ, "u-A", ago(10))?.value, readingAt(READ, "u-A", ago(1))?.value]).toEqual([90, 120, 95]);
    expect(readingAt(READ, "u-A", ago(9))?.at).toBe(ago(10));
    expect([readingAt(READ, "u-B", ago(50)), readingAt(READ, "u-B", ago(3)), readingAt(READ, "u-Z", ago(3)), readingAt(undefined, "u-A", ago(3))]).toEqual([null, null, null, null]);
  });
  it("puts nothing of now in the past: no value that was not read, no open alert", () => {
    const [a, b, c] = sitesAt(SITES, new Map([["occ", READ]]), ago(9));
    expect([a!.metrics.values, b!.metrics.values, a!.openAlertCount, a!.worstAlertSeverity]).toEqual([{ occ: 120 }, { occ: 130 }, 0, null]);
    expect(a!.metrics.valueAges?.occ?.seconds).toBe(3600);
    // A site that counts several units has no reading of its own.
    expect(c!.metrics.values).toEqual({ occ: null });
  });
  it("counts the sites past the threshold at each hour, out of those read then", () => {
    const counts = overBehind(SITES, READ, RULE, NOW);
    const at = (h: number) => counts.find((x) => x.at === ago(h));
    expect([at(60), at(20), at(9), at(2)].map((x) => [x!.over, x!.of])).toEqual([[0, 1], [1, 2], [2, 2], [0, 1]]);
    expect(overBehind(SITES, READ, null, NOW)).toEqual([]);
  });
  it("draws hours that were not read as a hole, never as a calm network", () => {
    const h = (over: number, of: number) => ({ at: 0, over, of });
    expect(runsOf([h(40, 107), h(42, 107), h(0, 0), h(1, 20), h(41, 106)])).toEqual([[0, 1], [4]]);
    expect(runsOf([])).toEqual([]);
  });
  it("ends the hours of a card at the moment itself", () => {
    const { values, first } = hoursBefore(SITES[0]!, READ, ago(10) + 60_000, 4);
    expect([values, first]).toEqual([[90, 90, 90, 120], ago(13)]);
  });
  it("keeps the cursor in the window, and comes back to now when it is close", () => {
    expect([momentOf(NOW - 60_000, FROM, NOW), momentOf(FROM - HOUR, FROM, NOW), momentOf(ago(3) + 4 * 60_000, FROM, NOW)]).toEqual([null, FROM, ago(3)]);
  });
});

describe("the cursor", () => {
  const cursor = (at: number | null, onMove = vi.fn()) => {
    const { container } = render(<div><TimeCursor at={at} start={FROM} end={NOW} now={NOW} x0={70} x1={790} top={100} onMove={onMove} onReach={vi.fn()} /></div>);
    container.firstElementChild!.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 124 }) as DOMRect;
    return { onMove, strip: container.querySelector("[data-past-strip]")!, slider: screen.getByRole("slider") };
  };
  it("is dragged along the window: 720 pixels for 72 hours", () => {
    const { onMove, strip, slider } = cursor(null);
    expect(slider.getAttribute("aria-valuetext")).toBe("now");
    fireEvent.pointerMove(slider, { clientX: 400 });
    expect(onMove).not.toHaveBeenCalled();
    fireEvent(strip, new MouseEvent("pointerdown", { bubbles: true, clientX: 690, button: 0 }));
    expect(onMove).toHaveBeenLastCalledWith(ago(10));
    fireEvent(strip, new MouseEvent("pointermove", { bubbles: true, clientX: 590 }));
    expect(onMove).toHaveBeenLastCalledWith(ago(20));
    fireEvent(strip, new MouseEvent("pointerup", { bubbles: true }));
    fireEvent(strip, new MouseEvent("pointermove", { bubbles: true, clientX: 300 }));
    expect(onMove).toHaveBeenCalledTimes(2);
  });
  it("moves by the hour with the arrows, and comes back with Escape", () => {
    const { onMove, slider } = cursor(ago(10));
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    expect(onMove).toHaveBeenLastCalledWith(ago(11));
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(onMove).toHaveBeenLastCalledWith(ago(9));
    fireEvent.keyDown(slider, { key: "Escape" });
    expect(onMove).toHaveBeenLastCalledWith(null);
  });
});

describe("the read", () => {
  it("asks once for each measure, and only once the past is wanted", async () => {
    api.fetchTwinReadings.mockResolvedValue(ANSWER);
    const { result, rerender } = renderHook(({ on }) => usePast("mtl", ["occ", "wait"], 72, on), { initialProps: { on: false } });
    expect(api.fetchTwinReadings).not.toHaveBeenCalled();
    rerender({ on: true });
    expect(result.current.reading).toBe(true);
    await waitFor(() => expect(result.current.reads.size).toBe(2));
    expect(result.current.reading).toBe(false);
    expect(api.fetchTwinReadings.mock.calls).toEqual([["mtl", "occ", 72], ["mtl", "wait", 72]]);
  });
  it("says when it failed", async () => {
    api.fetchTwinReadings.mockRejectedValue(new Error("no"));
    const { result } = renderHook(() => usePast("mtl", ["occ"], 72, true));
    await waitFor(() => expect(result.current.failed).toBe(true));
  });
});

describe("on the page", () => {
  const reads = new Map([["occ", READ]]);
  const then = sitesAt(SITES, reads, ago(9));
  it("says the counts and the cards are of then, measured", () => {
    render(
      <NetworkOverview sites={then} forecasts={new Map()} measure={OCC} rule={RULE} now={NOW} past={{ at: ago(9), said: "Thu, Dec 17, 06:00", counts: overBehind(SITES, READ, RULE, NOW) }}>
        <SiteCards env={null} sites={then} map={{ measure: OCC, rule: RULE, forecasts: new Map() }} measures={[OCC]} rules={[]} widgets={[newWidget()]} onWidgets={vi.fn()} selectedId={null} now={NOW} past={{ at: ago(9), reads, reading: false }} onPick={vi.fn()} />
      </NetworkOverview>,
    );
    expect(screen.getByText("of 2 sites past 100% then")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Sites measured past the threshold, hour by hour. Thu, Dec 17, 06:00: 2 of 2." })).toBeTruthy();
    expect(screen.getByText("bars: measured peak by shift, before")).toBeTruthy();
    expect(screen.getByText("Furthest past the threshold")).toBeTruthy();
    const card = screen.getByRole("button", { name: /Hospital A/ });
    expect(card.textContent).toMatch(/Read at .*Over then120%/);
    expect(document.body.textContent).not.toMatch(/forecast/i);
  });
  it("gives a site as it was beside what it is now, and the way back", () => {
    const onNow = vi.fn();
    render(<SiteThen then={then[0]!} now={SITES[0]!} figures={[OCC, { key: "wait", label: "Waiting", unit: "count" }]} ruleOf={() => RULE} at={ago(9)} said="Thu, Dec 17, 06:00" reading={false} onNow={onNow} onClose={vi.fn()} />);
    const said = screen.getByRole("complementary").textContent!;
    for (const words of ["Thu, Dec 17, 06:00, measured", "120%", "99% now", "No reading of it then · 7 now"]) expect(said).toContain(words);
    fireEvent.click(screen.getByRole("button", { name: "Back to now" }));
    expect(onNow).toHaveBeenCalled();
  });
});

describe("a plan from a moment behind now", () => {
  it("stands on what was measured after it, three days at most, in the shape of a forecast", () => {
    expect([followedTo(ago(200), NOW), followedTo(ago(10), NOW + 20 * 60_000)]).toEqual([ago(128), NOW]);
    const f = followedBy(READ, "u-A", "occ", ago(11), NOW)!;
    // Hour by hour, what was read by its end; a reading has no range, and the name of a model is not used for it.
    expect(f.likely).toEqual([90, 120, 120, 120, 120, 120, 95, 95, 95, 95, 95].map((v, i) => (i === 0 ? 90 : v)));
    expect([f.low === f.likely, f.high === f.likely, f.model.label, f.origin, f.issuedAt]).toEqual([true, true, "what was measured", new Date(ago(11)).toISOString(), new Date(ago(11)).toISOString()]);
    expect(followedBy(READ, "u-B", "occ", ago(5), NOW)).toBeNull();
    expect(followedBy(undefined, "u-A", "occ", ago(5), NOW)).toBeNull();
  });
  it("can start at the sites read through one unit", () => {
    expect(Array.from(followedAt(SITES, READ, "occ", ago(20), NOW).keys())).toEqual(["A", "B"]);
  });
});

describe("the cursor over an axis drawn around a past moment", () => {
  it("runs past the moment, to where the axis stops, and says when the hand takes it and lets it go", () => {
    const [onMove, onHold] = [vi.fn(), vi.fn()];
    const { container } = render(<div><TimeCursor at={ago(30)} start={ago(50)} end={ago(10)} now={NOW} x0={0} x1={400} top={100} onMove={onMove} onHold={onHold} onReach={vi.fn()} /></div>);
    container.firstElementChild!.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 124 }) as DOMRect;
    const strip = container.querySelector("[data-past-strip]")!;
    // Forty hours over 400 pixels: ten pixels an hour.
    fireEvent.pointerDown(strip, { button: 0, clientX: 300 });
    expect(onMove).toHaveBeenLastCalledWith(ago(20));
    expect(onHold).toHaveBeenLastCalledWith(true);
    fireEvent.pointerUp(strip);
    expect(onHold).toHaveBeenLastCalledWith(false);
  });
});
