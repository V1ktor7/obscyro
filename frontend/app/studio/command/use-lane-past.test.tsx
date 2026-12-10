// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ForecastPast } from "../forecast-models-api";
import { laneAsk, type LaneAsk } from "./forecast-past";
import { KEPT_MOST, useLanePast } from "./use-lane-past";

afterEach(cleanup);

// ---------------------------------------------------------------------------
// What the page reads for the timeline, and when.
//
// What matters: one request per thing asked and per step of the model's clock,
// none on a timer, and an answer that is only ever shown under what it was
// read for.
// ---------------------------------------------------------------------------

const SHOWN = {
  model: { key: "chronos_2", label: "Chronos-2", source: "service" as const, said: null },
  origin: "2026-12-09T12:00:00.000Z",
  step: "hour" as const,
  likely: Array.from({ length: 72 }, () => 1),
};
// 14:20, two hours into the forecast on screen.
const NOW = Date.parse("2026-12-09T14:20:00.000Z");
const HOUR = 3_600_000;
const ask = (over: Partial<Parameters<typeof laneAsk>[0]> = {}) => laneAsk({ env: "mtl", open: true, unitId: "u1", forecast: SHOWN, leadsPicked: {}, windowHours: 72, now: NOW, ...over });
/** An answer that names what it was read for, so that a test can tell one from another. */
const answer = (label: string) => ({ model: { key: "chronos_2", label } }) as ForecastPast;
/** A reader whose answers the test gives, one request at a time. */
function reader() {
  const pending: { ask: LaneAsk; resolve: (p: ForecastPast | null) => void; reject: (e: Error) => void }[] = [];
  const read = vi.fn(
    (a: LaneAsk) =>
      new Promise<ForecastPast | null>((resolve, reject) => {
        pending.push({ ask: a, resolve, reject });
      }),
  );
  return { read, pending };
}
const hook = (read: (a: LaneAsk) => Promise<ForecastPast | null>, first: LaneAsk | null) => renderHook(({ a }: { a: LaneAsk | null }) => useLanePast(a, read), { initialProps: { a: first } });

describe("what the page reads for the timeline of a model's past forecasts", () => {
  it("reads nothing while nothing is asked: the timeline folded, or no model shown", () => {
    const { read } = reader();
    const { result, rerender } = hook(read, ask({ open: false }));
    expect(result.current).toBeNull();
    rerender({ a: ask({ forecast: null }) });
    expect(result.current).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });

  it("asks once with the unit, the model, the lead and the days, and shows the answer once it is there", async () => {
    const { read, pending } = reader();
    const { result } = hook(read, ask());
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith({ key: "mtl|u1|chronos_2|24|2026-12-09T12:00:00.000Z|3", through: Math.floor(NOW / HOUR), unitId: "u1", model: "chronos_2", leadHours: 24, days: 3 });
    expect(result.current).toEqual({ state: "reading" });
    const past = answer("u1, 24 h, 3 days");
    await act(async () => pending[0]!.resolve(past));
    expect(result.current).toEqual({ state: "read", past });
  });

  it("does not ask again for the same thing: not at a render, not when the timeline is folded and opened, not when a window is come back to", async () => {
    const { read, pending } = reader();
    const { result, rerender } = hook(read, ask());
    const three = answer("3 days");
    await act(async () => pending[0]!.resolve(three));
    // The page renders again and again within the hour, each time with a new object that asks the same.
    for (let i = 0; i < 5; i++) rerender({ a: ask({ now: NOW + i * 60_000 }) });
    expect(read).toHaveBeenCalledTimes(1);

    // Folded: nothing is shown. Opened again: what was read is there at once, and the server is not asked.
    rerender({ a: ask({ open: false }) });
    expect(result.current).toBeNull();
    rerender({ a: ask() });
    expect(result.current).toEqual({ state: "read", past: three });
    expect(read).toHaveBeenCalledTimes(1);

    // Another window is another request, once; coming back to the first one is none.
    rerender({ a: ask({ windowHours: 168 }) });
    expect(read).toHaveBeenCalledTimes(2);
    await act(async () => pending[1]!.resolve(answer("7 days")));
    rerender({ a: ask() });
    await waitFor(() => expect(result.current).toEqual({ state: "read", past: three }));
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("reads again once the hour has turned, and keeps what was read on screen meanwhile: the band keeps up with the measure", async () => {
    const { read, pending } = reader();
    const { result, rerender } = hook(read, ask());
    const first = answer("through 14:00");
    await act(async () => pending[0]!.resolve(first));

    // 15:01. The server's comparison now ends an hour later: the same thing is read once more.
    const later = ask({ now: NOW + 41 * 60_000 })!;
    rerender({ a: later });
    expect(read).toHaveBeenCalledTimes(2);
    expect(read).toHaveBeenLastCalledWith(later);
    // Same unit, model, lead and window: what was read an hour ago is still that comparison, and stays.
    expect(result.current).toEqual({ state: "read", past: first });
    const second = answer("through 15:00");
    await act(async () => pending[1]!.resolve(second));
    expect(result.current).toEqual({ state: "read", past: second });

    // The rest of that hour: nothing more is read.
    for (let i = 42; i < 100; i += 10) rerender({ a: ask({ now: NOW + i * 60_000 }) });
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("says so when the read of a later hour fails: what stood there is no longer up to date", async () => {
    const { read, pending } = reader();
    const { result, rerender } = hook(read, ask());
    await act(async () => pending[0]!.resolve(answer("through 14:00")));
    rerender({ a: ask({ now: NOW + HOUR }) });
    await act(async () => pending[1]!.reject(new Error("network")));
    expect(result.current).toEqual({ state: "failed" });
    // The hour after, it is asked again.
    rerender({ a: ask({ now: NOW + 2 * HOUR }) });
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("keeps a bounded number of answers: past it, all are let go and read again when asked", async () => {
    const { read, pending } = reader();
    const { rerender } = hook(read, ask());
    await act(async () => pending[0]!.resolve(answer("u1")));
    // As many other units as it takes to fill what is kept.
    for (let i = 1; i < KEPT_MOST; i++) rerender({ a: ask({ unitId: `other-${i}` }) });
    expect(read).toHaveBeenCalledTimes(KEPT_MOST);
    // Still kept: coming back to the first asks nothing.
    rerender({ a: ask() });
    expect(read).toHaveBeenCalledTimes(KEPT_MOST);
    // One more new thing lets all of them go: the first is read again when it is come back to.
    rerender({ a: ask({ unitId: "one-more" }) });
    rerender({ a: ask() });
    expect(read).toHaveBeenCalledTimes(KEPT_MOST + 2);
  });

  it("never leaves an answer on screen after the unit, the lead or the window changes", async () => {
    const { read, pending } = reader();
    const { result, rerender } = hook(read, ask());
    await act(async () => pending[0]!.resolve(answer("u1, 24 h, 3 days")));

    const changes = [
      { a: ask({ unitId: "u2" }), label: "u2, 24 h, 3 days" },
      { a: ask({ unitId: "u2", leadsPicked: { chronos_2: 6 } }), label: "u2, 6 h, 3 days" },
      { a: ask({ unitId: "u2", leadsPicked: { chronos_2: 6 }, windowHours: 720 }), label: "u2, 6 h, 30 days" },
    ];
    for (let i = 0; i < changes.length; i++) {
      const change = changes[i]!;
      rerender({ a: change.a });
      // In the very render the question changes, what was read for the one before is gone.
      expect(result.current).toEqual({ state: "reading" });
      expect(read).toHaveBeenCalledTimes(i + 2);
      expect(read).toHaveBeenLastCalledWith(change.a);
      const past = answer(change.label);
      await act(async () => pending[i + 1]!.resolve(past));
      expect(result.current).toEqual({ state: "read", past });
    }
    expect(read.mock.calls.map(([a]) => [a.unitId, a.leadHours, a.days])).toEqual([["u1", 24, 3], ["u2", 24, 3], ["u2", 6, 3], ["u2", 6, 30]]);
  });

  it("drops an answer that comes back after the question has changed", async () => {
    const { read, pending } = reader();
    const { result, rerender } = hook(read, ask());
    rerender({ a: ask({ leadsPicked: { chronos_2: 6 } }) });
    // The answer for 24 h comes back late: the lane asks for 6 h now, and keeps waiting for it.
    await act(async () => pending[0]!.resolve(answer("24 h")));
    expect(result.current).toEqual({ state: "reading" });
    const six = answer("6 h");
    await act(async () => pending[1]!.resolve(six));
    expect(result.current).toEqual({ state: "read", past: six });
  });

  it("says a read failed, and reads again the next time the same thing is asked", async () => {
    const { read, pending } = reader();
    const { result, rerender } = hook(read, ask());
    await act(async () => pending[0]!.reject(new Error("network")));
    expect(result.current).toEqual({ state: "failed" });
    // No retry on its own: the key of the service is shared.
    rerender({ a: ask() });
    expect(read).toHaveBeenCalledTimes(1);
    // Folded and opened: it is asked again, and nothing of the failure stays while it is read.
    rerender({ a: ask({ open: false }) });
    rerender({ a: ask() });
    expect(read).toHaveBeenCalledTimes(2);
    expect(result.current).toEqual({ state: "reading" });
    const past = answer("second try");
    await act(async () => pending[1]!.resolve(past));
    expect(result.current).toEqual({ state: "read", past });
  });

  it("shows nothing when the display rule no longer lets the model through, and nothing without a way to read", async () => {
    const { read, pending } = reader();
    const { result } = hook(read, ask());
    await act(async () => pending[0]!.resolve(null));
    expect(result.current).toBeNull();
    // The page has no project to read yet.
    const none = renderHook(() => useLanePast(ask(), null));
    expect(none.result.current).toBeNull();
  });
});
