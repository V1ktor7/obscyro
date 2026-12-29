// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { AnchorHTMLAttributes } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import type { FeedAhead, TwinAlert } from "@/lib/platform-api";

import AlertsList, { inOrder } from "./AlertsList";
import type { LastCall } from "./site-levers";

afterEach(cleanup);

const NOW = Date.parse("2026-11-24T18:00:00.000Z");
const alert = (id: string, over: Partial<TwinAlert> = {}): TwinAlert => ({
  id,
  unitInstanceId: `unit-${id}`,
  ruleId: null,
  severity: "critical",
  metric: "occupancy",
  value: 124,
  message: `${id} over capacity`,
  recommendation: "",
  status: "open",
  createdAt: "2026-11-24T15:00:00.000Z",
  ...over,
});
const ALERTS = [
  alert("verdun", { severity: "warn", createdAt: "2026-11-24T17:30:00.000Z" }),
  alert("chum", { createdAt: "2026-11-24T15:00:00.000Z" }),
  alert("hgj", { createdAt: "2026-11-24T17:00:00.000Z" }),
  alert("lab", { severity: "info", createdAt: "2026-11-22T18:00:00.000Z" }),
];
const SITES: Record<string, { id: string; name: string }> = {
  "unit-chum": { id: "site-chum", name: "CHUM" },
  "unit-hgj": { id: "site-hgj", name: "HGJ" },
  "unit-verdun": { id: "site-verdun", name: "Verdun" },
};
const pick = vi.fn();
const list = (props: Partial<Parameters<typeof AlertsList>[0]> = {}) =>
  render(<AlertsList alerts={ALERTS} siteOf={(u) => SITES[u] ?? null} env="mtl" selectedSiteId={null} onPick={pick} now={NOW} {...props} />);

describe("the open alerts beside the network map", () => {
  it("lists the most severe first, then the most recently opened", () => {
    expect(inOrder(ALERTS).map((a) => a.id)).toEqual(["hgj", "chum", "verdun", "lab"]);
    list();
    expect(screen.getByText("4 open · 2 critical. A click selects the site on the map.")).toBeTruthy();
    expect(screen.getAllByRole("listitem").map((li) => within(li).getAllByText(/over capacity/)[0]!.textContent)).toEqual([
      "hgj over capacity",
      "chum over capacity",
      "verdun over capacity",
      "lab over capacity",
    ]);
  });

  it("says how severe an alert is and how long it has been open", () => {
    list();
    expect(screen.getByText("critical · open for 3 h")).toBeTruthy();
    expect(screen.getByText("warn · open for 30 min")).toBeTruthy();
  });

  it("selects the site that counts the alert's unit, and marks the one selected", () => {
    list({ selectedSiteId: "site-hgj" });
    const row = screen.getByRole("button", { name: /chum over capacity/ });
    expect(row.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("button", { name: /hgj over capacity/ }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(row);
    expect(pick).toHaveBeenCalledWith("site-chum");
  });

  it("opens the alert whose site it selects, and says so", () => {
    const open = vi.fn();
    list({ onOpen: open });
    expect(screen.getByText("4 open · 2 critical. A click opens the alert and selects its site on the map.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /chum over capacity/ }));
    expect(pick).toHaveBeenCalledWith("site-chum");
    expect(open).toHaveBeenCalledWith("chum");
    // An alert whose unit has no site on the map selects nothing, and is not opened.
    fireEvent.click(screen.getByRole("button", { name: /lab over capacity/ }));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("says when an alert's unit has no site on the map, and still leads to its situation card", () => {
    list();
    const row = screen.getByRole("button", { name: /lab over capacity/ }) as HTMLButtonElement;
    expect(row.disabled).toBe(true);
    expect(screen.getByText("info · open for 2 d · its unit has no site on the map")).toBeTruthy();
    const links = screen.getAllByRole("link", { name: "Situation" }).map((a) => a.getAttribute("href"));
    expect(links).toHaveLength(4);
    expect(links[3]).toBe("/studio/situation?env=mtl&alert=lab&unit=unit-lab");
  });

  it("says that nothing is open, and what opens an alert", () => {
    list({ alerts: [] });
    expect(screen.getByText(/No alert is open\./)).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });
});

describe("the alerts raised ahead, beside the network map", () => {
  const AHEAD: FeedAhead = {
    id: "h1",
    unitId: "unit-verdun",
    unitName: "Verdun",
    severity: "critical",
    metric: "occupancy",
    op: ">",
    threshold: 100,
    crossesAt: "2026-11-25T00:00:00.000Z",
    step: "hour",
    low: 94,
    likely: 104,
    high: 114,
    model: { key: "chronos", label: "Chronos-2" },
    issuedAt: "2026-11-24T17:05:00.000Z",
    message: "Forecast: Verdun — 104 %",
    recommendation: "",
    openedAt: "2026-11-24T17:06:00.000Z",
    noticeHours: 6.9,
  };

  it("come first, in a group of their own, said to be a forecast, and are not counted with the open alerts", () => {
    list({ ahead: [AHEAD] });
    expect(screen.getByText("4 open · 2 critical. A click selects the site on the map.")).toBeTruthy();
    const group = screen.getByRole("region", { name: "Raised ahead" });
    expect(within(group).getByText("Raised ahead · 1 · forecast, not a measure")).toBeTruthy();
    expect(within(group).getByText("Forecast: Verdun — 104 %")).toBeTruthy();
    expect(within(group).getByText(/^likely past its threshold .*, in 6 h · Chronos-2$/)).toBeTruthy();
    // The first row of the panel is the forecast; the measured ones follow under their heading.
    expect(screen.getAllByRole("listitem")[0]!.textContent).toContain("Forecast: Verdun — 104 %");
    expect(screen.getByText("Open · measured")).toBeTruthy();
  });

  it("puts the one to decide on first at the top, with the action that would be lost", () => {
    // The later crossing is the first to decide on: what can be done there takes longer.
    const later: FeedAhead = { ...AHEAD, id: "h2", unitId: "unit-chum", message: "Forecast: CHUM — 109 %", crossesAt: "2026-11-25T06:00:00.000Z" };
    const lost: FeedAhead = { ...AHEAD, id: "h3", unitId: "unit-hgj", message: "Forecast: HGJ — 101 %", crossesAt: "2026-11-24T23:00:00.000Z" };
    const callOf = (a: FeedAhead): LastCall | null => (a.id === "h2" ? { state: "open", at: NOW + 3_600_000, name: "Call in staff" } : a.id === "h3" ? { state: "late" } : null);
    list({ ahead: [AHEAD, lost, later], callOf });
    const rows = within(screen.getByRole("region", { name: "Raised ahead" })).getAllByRole("listitem").map((li) => li.textContent);
    expect(rows[0]).toMatch(/CHUM.*Decide by .*\d\d:\d\d · Call in staff$/);
    expect(rows[1]).toMatch(/HGJ.*No action can be ready before it$/);
    // No action says how long it takes: nothing is said of a deadline.
    expect(rows[2]).toMatch(/Verdun.*Chronos-2$/);
  });

  it("selects the site and opens the alert on a click", () => {
    const open = vi.fn();
    list({ ahead: [AHEAD], onOpen: open });
    fireEvent.click(within(screen.getByRole("region", { name: "Raised ahead" })).getByRole("button"));
    expect(pick).toHaveBeenCalledWith("site-verdun");
    expect(open).toHaveBeenCalledWith("h1");
  });

  it("is listed alone when nothing is measured past a threshold, and says so", () => {
    list({ alerts: [], ahead: [AHEAD] });
    expect(screen.getByText("No alert is open on a measure. A click selects the site on the map.")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByText("Open · measured")).toBeNull();
  });

  it("cannot be opened when its unit has no site on the map, and says why", () => {
    list({ ahead: [{ ...AHEAD, unitId: "unit-nowhere" }] });
    const row = within(screen.getByRole("region", { name: "Raised ahead" })).getByRole("button") as HTMLButtonElement;
    expect(row.disabled).toBe(true);
    expect(row.textContent).toContain("its unit has no site on the map");
  });
});

describe("the alerts of a rule on the habit", () => {
  const say = (_m: string, v: number) => `${Math.round(v)}%`;
  const HOT = alert("hgj", { value: 225, usual: { value: 75, z: 3.4 } });
  const QUIET = alert("chum", { value: 103.2, severity: "info", usual: { value: 206.6, z: -3.72 }, calm: true });
  const QUIETER = alert("verdun", { value: 84, severity: "info", usual: { value: 151, z: -3.8 }, calm: true });

  it("puts the units higher than usual first, then the quieter ones, the furthest from its habit first", () => {
    list({ alerts: [QUIET, QUIETER, HOT], say });
    const high = within(screen.getByRole("region", { name: "Higher than usual" }));
    expect(high.getByText("Higher than usual · 1")).toBeTruthy();
    expect(high.getByText("HGJ")).toBeTruthy();
    expect(high.getByText("225%, usually 75% · open for 3 h")).toBeTruthy();
    expect(high.getByText("z +3.4")).toBeTruthy();
    const low = within(screen.getByRole("region", { name: "Quieter than usual" }));
    expect(low.getAllByRole("button").map((b) => b.textContent)).toEqual([expect.stringMatching(/^Verdun84%, usually 151%.*z −3\.8$/), expect.stringMatching(/^CHUM103%, usually 207%.*z −3\.7$/)]);
  });

  it("does not count a quiet unit among the open alerts", () => {
    list({ alerts: [QUIET, QUIETER, HOT], say });
    expect(screen.getByText("1 open · 1 critical · 2 quieter than usual. A click selects the site on the map.")).toBeTruthy();
  });

  it("keeps the alerts of a fixed number apart, under their own heading", () => {
    list({ alerts: [...ALERTS, QUIET], say });
    expect(screen.getByText("Past a fixed number")).toBeTruthy();
    expect(screen.getByText("hgj over capacity")).toBeTruthy();
  });
});
