// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { NetworkReplay } from "../forecast-models-api";
import { networkReplayLines } from "./forecast-past";
import NetworkSeenComing from "./NetworkSeenComing";

const fetchNetworkReplay = vi.fn();
vi.mock("../forecast-models-api", () => ({ fetchNetworkReplay: (...a: unknown[]) => fetchNetworkReplay(...a) }));

afterEach(() => {
  cleanup();
  fetchNetworkReplay.mockReset();
});

const replay = (over: Partial<NetworkReplay> = {}): NetworkReplay => ({
  model: { key: "chronos_2", label: "Chronos-2" },
  metric: "occupancy",
  step: "hour",
  leadSteps: 24,
  from: "2026-12-05T14:00:00.000Z",
  to: "2026-12-12T14:00:00.000Z",
  rule: { op: ">", threshold: 100 },
  units: 107,
  unitsRead: 105,
  unitsCrossed: 64,
  unitsAlwaysPast: 9,
  crossings: 312,
  announced: 228,
  unforecast: 12,
  notHappened: 41,
  capped: false,
  ...over,
});

const RULE = { op: ">" as const, threshold: 100 };

describe("the network's replay, in words", () => {
  it("writes the server's counts, and the share announced of the crossings a forecast was kept for", () => {
    const lines = networkReplayLines(replay(), "100%");
    expect(lines.over).toBe("107 units, the last 7 days");
    expect(lines.nothing).toBeNull();
    expect(lines.rows).toEqual([
      { label: "Passed 100%", value: "312 times · 64 units" },
      // 312 crossings, 12 with no forecast kept: 228 of the 300 judged.
      { label: "Announced 24 h before", value: "228 of 300 · 76%" },
      { label: "No forecast kept for it", value: "12 times" },
      { label: "Announced, did not happen", value: "41 times" },
      { label: "Past 100% throughout", value: "9 units" },
    ]);
    expect(lines.how).toContain("A unit with no forecast is not counted.");
    expect(lines.how).toContain("not what will be");
  });

  it("says so when nothing was passed, when nothing was read, and when the tally is capped", () => {
    const calm = networkReplayLines(replay({ crossings: 0, announced: 0, unforecast: 0, notHappened: 0, unitsCrossed: 0, unitsAlwaysPast: 0 }), "100%");
    expect(calm).toMatchObject({ nothing: "No unit passed 100% after being under it.", rows: [] });
    expect(networkReplayLines(replay({ unitsRead: 0, crossings: 0 }), "100%").nothing).toBe("No unit the model forecasts was read over the last 7 days.");
    expect(networkReplayLines(replay({ capped: true, units: 400 }), "100%").how).toContain("these figures cover 400 units only");
    // Every crossing without a forecast: none is judged, and no share is written.
    expect(networkReplayLines(replay({ crossings: 3, unforecast: 3, announced: 0 }), "100%").rows.map((r) => r.label)).not.toContain("Announced 24 h before");
  });
});

describe("what was seen coming, at the head of the alerts", () => {
  it("asks the server for the measure and the rule's own threshold, a day ahead, and writes its counts", async () => {
    fetchNetworkReplay.mockResolvedValue({ replay: replay() });
    render(<NetworkSeenComing env="mtl" metric="occupancy" rule={RULE} limit="100%" />);
    await waitFor(() => expect(screen.getByLabelText("Seen coming, across the network")).toBeTruthy());
    expect(fetchNetworkReplay).toHaveBeenCalledWith("mtl", "occupancy", 24, { op: ">", threshold: 100 });
    expect(screen.getByText("Seen coming · 107 units, the last 7 days")).toBeTruthy();
    expect(screen.getByText("228 of 300 · 76%")).toBeTruthy();
    // How it is counted stays behind the fold.
    expect(screen.queryByText(/A unit with no forecast is not counted/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /How to read/ }));
    expect(screen.getByText(/A unit with no forecast is not counted/)).toBeTruthy();
  });

  it("draws nothing when no model is shown for the measure, or when there is no rule to replay", async () => {
    fetchNetworkReplay.mockResolvedValue({ replay: null });
    const { container } = render(<NetworkSeenComing env="mtl" metric="occupancy" rule={RULE} limit="100%" />);
    await waitFor(() => expect(fetchNetworkReplay).toHaveBeenCalledTimes(1));
    expect(container.textContent).toBe("");
    cleanup();
    fetchNetworkReplay.mockClear();
    expect(render(<NetworkSeenComing env="mtl" metric="occupancy" rule={null} limit="" />).container.textContent).toBe("");
    expect(fetchNetworkReplay).not.toHaveBeenCalled();
  });

  it("says in one line when the tally could not be read", async () => {
    fetchNetworkReplay.mockRejectedValue(new Error("down"));
    render(<NetworkSeenComing env="mtl" metric="occupancy" rule={RULE} limit="100%" />);
    await waitFor(() => expect(screen.getByText("What was seen coming across the network could not be read.")).toBeTruthy());
  });
});
