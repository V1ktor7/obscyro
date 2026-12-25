import { describe, expect, it } from "vitest";

import type { AlertFeed, FeedAhead, FeedAlert } from "@/lib/platform-api";

import {
  EMPTY_FEED,
  NEW_FOR_MS,
  STALE_AFTER_MS,
  absorb,
  aheadHref,
  aheadSaid,
  ago,
  asTwinAlerts,
  crossesText,
  duration,
  expire,
  feedStatus,
  freshAhead,
  freshAlerts,
  signalHref,
  situationHref,
  unitHref,
  valueAge,
} from "./alert-feed-state";

const alert = (over: Partial<FeedAlert> = {}): FeedAlert => ({
  id: "a1",
  unitId: "u1",
  unitName: "Urgence — Hôpital A",
  severity: "critical",
  metric: "occupancy",
  value: 132,
  message: "Urgence — Hôpital A — 132 %",
  openedAt: "2026-11-19T15:00:04.000Z",
  observedAt: "2026-11-19T14:00:00.000Z",
  writtenAt: "2026-11-19T15:00:01.000Z",
  signalId: "s1",
  ...over,
});

const feed = (alerts: FeedAlert[], at = "2026-11-19T15:00:10.000Z"): AlertFeed => ({
  at,
  alerts,
  counts: { critical: alerts.filter((a) => a.severity === "critical").length, warn: alerts.filter((a) => a.severity === "warn").length, info: 0 },
  omitted: 0,
  signals: { open: alerts.length, changedAt: null },
  evaluation: { lastAt: at, lastMs: 180, everyMs: 5180 },
});

const T0 = 1_000_000;

describe("what counts as a new alert", () => {
  it("announces nothing on the first reading: those alerts were open before anybody looked", () => {
    const state = absorb(EMPTY_FEED, feed([alert(), alert({ id: "a2" })]), T0);
    expect(state.fresh).toEqual({});
    expect(state.lastOkAtMs).toBe(T0);
  });

  it("announces an alert that is in this reading and was not in the one before", () => {
    const first = absorb(EMPTY_FEED, feed([alert()]), T0);
    const opened = alert({ id: "a2", openedAt: "2026-11-19T15:00:11.000Z" });
    const second = absorb(first, feed([opened, alert()], "2026-11-19T15:00:13.000Z"), T0 + 3000);
    // On this screen two seconds after it opened, by the server's clock on both ends.
    expect(second.fresh).toEqual({ a2: { atMs: T0 + 3000, lagMs: 2000 } });
    expect(freshAlerts(second).map((a) => a.id)).toEqual(["a2"]);
  });

  it("never announces a unit quieter than usual", () => {
    const first = absorb(EMPTY_FEED, feed([alert()]), T0);
    const quiet = alert({ id: "a2", severity: "info", openedAt: "2026-11-19T15:00:11.000Z", usual: { value: 207, z: -3.8 }, calm: true });
    const second = absorb(first, feed([quiet, alert()], "2026-11-19T15:00:13.000Z"), T0 + 3000);
    expect(second.fresh).toEqual({});
    // It is in the list all the same, with what it is compared with.
    expect(asTwinAlerts(second.feed)[0]).toMatchObject({ id: "a2", calm: true, usual: { value: 207, z: -3.8 } });
  });

  it("keeps announcing it across readings, until it closes or two minutes have passed", () => {
    const first = absorb(EMPTY_FEED, feed([alert()]), T0);
    const opened = alert({ id: "a2", openedAt: "2026-11-19T15:00:11.000Z" });
    const second = absorb(first, feed([opened, alert()], "2026-11-19T15:00:13.000Z"), T0 + 3000);
    const third = absorb(second, feed([opened, alert()], "2026-11-19T15:00:16.000Z"), T0 + 6000);
    expect(third.fresh.a2).toEqual({ atMs: T0 + 3000, lagMs: 2000 });

    expect(expire(third, T0 + 3000 + NEW_FOR_MS - 1).fresh.a2).toBeDefined();
    expect(expire(third, T0 + 3000 + NEW_FOR_MS).fresh).toEqual({});
    // Resolved or acknowledged: it leaves the list, and the announcement with it.
    expect(absorb(third, feed([alert()], "2026-11-19T15:00:19.000Z"), T0 + 9000).fresh).toEqual({});
  });

  it("does not call news an old alert that only now enters the list", () => {
    const first = absorb(EMPTY_FEED, feed([alert()]), T0);
    const old = alert({ id: "a9", openedAt: "2026-11-19T12:00:00.000Z" });
    expect(absorb(first, feed([alert(), old]), T0 + 3000).fresh).toEqual({});
  });

  it("announces on waking what opened while this screen was not reading", () => {
    // 14:41, the last reading before the computer went to sleep. 14:46, an
    // emergency room goes over its threshold. 15:12, the screen wakes.
    const before = absorb(EMPTY_FEED, feed([alert()], "2026-11-19T14:41:26.000Z"), T0);
    const during = alert({ id: "a2", openedAt: "2026-11-19T14:46:08.000Z" });
    const awake = absorb(before, feed([during, alert()], "2026-11-19T15:12:13.000Z"), T0 + 31 * 60_000);
    // It is news here, and the screen says how late it is: 26 minutes.
    expect(awake.fresh.a2).toEqual({ atMs: T0 + 31 * 60_000, lagMs: 26 * 60_000 + 5000 });
    expect(freshAlerts(awake).map((a) => a.id)).toEqual(["a2"]);
    // Announced for two minutes from the moment it was seen, like any other.
    expect(expire(awake, T0 + 31 * 60_000 + NEW_FOR_MS - 1).fresh.a2).toBeDefined();
    expect(expire(awake, T0 + 31 * 60_000 + NEW_FOR_MS).fresh).toEqual({});
  });

  it("still does not announce, on waking, an alert that was open before the screen slept", () => {
    const before = absorb(EMPTY_FEED, feed([alert()], "2026-11-19T14:41:26.000Z"), T0);
    // Open since noon, absent from the reading before only because the list was cut.
    const old = alert({ id: "a9", openedAt: "2026-11-19T12:00:00.000Z" });
    expect(absorb(before, feed([alert(), old], "2026-11-19T15:12:13.000Z"), T0 + 31 * 60_000).fresh).toEqual({});
  });

  it("announces an alert written while the reading before was being made", () => {
    // Opened a moment before the previous reading's clock, and not in it.
    const first = absorb(EMPTY_FEED, feed([alert()], "2026-11-19T15:00:10.000Z"), T0);
    const racing = alert({ id: "a2", openedAt: "2026-11-19T15:00:09.900Z" });
    const second = absorb(first, feed([racing, alert()], "2026-11-19T15:00:13.000Z"), T0 + 3000);
    expect(second.fresh.a2).toEqual({ atMs: T0 + 3000, lagMs: 3100 });
  });

  it("announces nothing for an alert whose opening time cannot be read", () => {
    const first = absorb(EMPTY_FEED, feed([alert()]), T0);
    expect(absorb(first, feed([alert(), alert({ id: "a3", openedAt: "not a date" })]), T0 + 3000).fresh).toEqual({});
  });

  it("puts the worst new alert first, then the newest", () => {
    const first = absorb(EMPTY_FEED, feed([]), T0);
    const second = absorb(
      first,
      feed(
        [
          alert({ id: "w", severity: "warn", openedAt: "2026-11-19T15:00:09.000Z" }),
          alert({ id: "c1", openedAt: "2026-11-19T15:00:07.000Z" }),
          alert({ id: "c2", openedAt: "2026-11-19T15:00:08.000Z" }),
        ],
        "2026-11-19T15:00:10.000Z",
      ),
      T0 + 3000,
    );
    expect(freshAlerts(second).map((a) => a.id)).toEqual(["c2", "c1", "w"]);
  });
});

describe("whether what is on screen can be read as now", () => {
  it("is off without a project, loading before the first reading, live after it", () => {
    expect(feedStatus(EMPTY_FEED, T0, false)).toBe("off");
    expect(feedStatus(EMPTY_FEED, T0, true)).toBe("loading");
    expect(feedStatus(absorb(EMPTY_FEED, feed([]), T0), T0 + 3000, true)).toBe("live");
  });

  it("turns stale when readings stop: silence is not calm", () => {
    const state = absorb(EMPTY_FEED, feed([alert()]), T0);
    expect(feedStatus(state, T0 + STALE_AFTER_MS, true)).toBe("live");
    expect(feedStatus(state, T0 + STALE_AFTER_MS + 1, true)).toBe("stale");
    // The last list is still there to read, marked as old.
    expect(state.feed!.alerts).toHaveLength(1);
  });
});

describe("how an age is said", () => {
  it("counts on the server's clock, in the unit a person would use", () => {
    const now = "2026-11-19T15:00:10.000Z";
    expect(ago("2026-11-19T15:00:08.000Z", now)).toBe("just now");
    expect(ago("2026-11-19T14:59:28.000Z", now)).toBe("42 s ago");
    expect(ago("2026-11-19T14:23:10.000Z", now)).toBe("37 min ago");
    expect(ago("2026-11-19T12:00:10.000Z", now)).toBe("3 h ago");
    expect(ago("2026-11-16T15:00:10.000Z", now)).toBe("3 d ago");
    expect(duration(0)).toBe("0 s");
    expect(duration(5180)).toBe("5 s");
  });

  it("says nothing rather than something false when the time is unknown", () => {
    expect(ago(null, "2026-11-19T15:00:10.000Z")).toBeNull();
    expect(ago("not a date", "2026-11-19T15:00:10.000Z")).toBeNull();
  });
});

describe("how old an alert's value is, and what that age rests on", () => {
  const NOW = "2026-11-19T15:00:10.000Z";

  it("is the age itself when the source published the time", () => {
    expect(valueAge({ observedAt: "2026-11-19T14:23:10.000Z", observedBasis: "observed" }, NOW)).toEqual({
      text: "value read 37 min ago",
      why: null,
    });
  });

  it("is said as a floor when one of the sources its measure reads published no time", () => {
    // Acting on "2 h" when it may be six is the mistake this wording prevents.
    const age = valueAge({ observedAt: "2026-11-19T13:00:10.000Z", observedBasis: "partial" }, NOW);
    expect(age.text).toBe("value read at least 2 h ago");
    // The alert's age is its own value's: the reason names the measure, not the unit.
    expect(age.why).toBe("At least this old — one of the sources this measure reads published no readable time.");
  });

  it("stays unknown, with the reason, when there is no age", () => {
    const age = valueAge({ observedAt: null, observedBasis: "undeclared" }, NOW);
    expect(age.text).toBe("age of the value unknown");
    expect(age.why).toMatch(/no property of what this measure reads is declared/);
    expect(valueAge({ observedAt: null, observedBasis: "zone-unknown" }, NOW).why).toMatch(/no zone is declared/);
    expect(valueAge({ observedAt: null, observedBasis: "empty" }, NOW).why).toBe("Nothing this measure reads is linked to this unit.");
  });

  it("claims nothing about the basis of an alert that carries none", () => {
    // Alerts last evaluated before the basis was kept, or an older API.
    expect(valueAge({ observedAt: "2026-11-19T14:23:10.000Z" }, NOW)).toEqual({ text: "value read 37 min ago", why: null });
    expect(valueAge({ observedAt: null, observedBasis: null }, NOW)).toEqual({ text: "age of the value unknown", why: null });
  });

  it("does not print an age from a time it cannot read", () => {
    expect(valueAge({ observedAt: "not a date", observedBasis: "observed" }, NOW).text).toBe("age of the value unknown");
  });
});

describe("where an alert leads", () => {
  it("opens its unit and its signal, in the project it belongs to", () => {
    expect(unitHref("u-1", "mtl")).toBe("/studio/live?env=mtl&unit=u-1");
    expect(signalHref("s-1", "mtl")).toBe("/studio/response?env=mtl&signal=s-1");
    expect(unitHref("u-1", null)).toBe("/studio/live?unit=u-1");
    // A situation card is named by whatever it was opened from; the project travels with it.
    expect(situationHref({ alert: "a-1", unit: "u-1", signal: "s-1" }, "mtl")).toBe("/studio/situation?env=mtl&alert=a-1&unit=u-1&signal=s-1");
    expect(situationHref({ unit: "u-1" }, null)).toBe("/studio/situation?unit=u-1");
    expect(situationHref({ signal: "s-1", unit: null }, "mtl")).toBe("/studio/situation?env=mtl&signal=s-1");
  });
});

describe("the feed's alerts, as the twin pages draw them", () => {
  it("keeps the unit, the severity, the value and both times", () => {
    expect(asTwinAlerts(feed([alert()]))).toEqual([
      {
        id: "a1",
        unitInstanceId: "u1",
        ruleId: null,
        severity: "critical",
        metric: "occupancy",
        value: 132,
        message: "Urgence — Hôpital A — 132 %",
        recommendation: "",
        status: "open",
        observedAt: "2026-11-19T14:00:00.000Z",
        writtenAt: "2026-11-19T15:00:01.000Z",
        usual: null,
        calm: false,
        createdAt: "2026-11-19T15:00:04.000Z",
      },
    ]);
    expect(asTwinAlerts(null)).toEqual([]);
  });
});

const raisedAhead = (over: Partial<FeedAhead> = {}): FeedAhead => ({
  id: "h1",
  unitId: "u2",
  unitName: "Urgence — Hôpital B",
  severity: "critical",
  metric: "occupancy",
  op: ">",
  threshold: 100,
  crossesAt: "2026-11-19T21:00:00.000Z",
  step: "hour",
  low: 94,
  likely: 104,
  high: 114,
  model: { key: "chronos", label: "Chronos-2" },
  issuedAt: "2026-11-19T14:05:00.000Z",
  message: "Forecast: Urgence — Hôpital B — 104 %",
  recommendation: "",
  openedAt: "2026-11-19T15:00:12.000Z",
  noticeHours: 6,
  ...over,
});

describe("an alert raised ahead, as every page holds it", () => {
  const T0 = 1_000_000;
  const before = absorb(EMPTY_FEED, feed([alert()]), T0);

  it("is announced when it opens while this screen is watching, apart from the measured ones", () => {
    const next = absorb(before, { ...feed([alert()], "2026-11-19T15:00:13.000Z"), ahead: [raisedAhead()] }, T0 + 3_000);
    expect(Object.keys(next.fresh)).toEqual(["h1"]);
    expect(freshAhead(next).map((a) => a.id)).toEqual(["h1"]);
    // It is news, and it is not a new measured alert.
    expect(freshAlerts(next)).toEqual([]);
  });

  it("announces nothing for one that already stood at the first reading", () => {
    const first = absorb(EMPTY_FEED, { ...feed([]), ahead: [raisedAhead()] }, T0);
    expect(freshAhead(first)).toEqual([]);
    expect(freshAhead(absorb(first, { ...feed([], "2026-11-19T15:00:13.000Z"), ahead: [raisedAhead()] }, T0 + 3_000))).toEqual([]);
  });

  it("puts the nearest crossing first, and stops announcing one that ended", () => {
    const two = [raisedAhead({ id: "far", crossesAt: "2026-11-20T03:00:00.000Z" }), raisedAhead({ id: "near" })];
    const next = absorb(before, { ...feed([alert()], "2026-11-19T15:00:13.000Z"), ahead: two }, T0 + 3_000);
    expect(freshAhead(next).map((a) => a.id)).toEqual(["near", "far"]);
    const after = absorb(next, { ...feed([alert()], "2026-11-19T15:00:16.000Z"), ahead: [two[0]!] }, T0 + 6_000);
    expect(freshAhead(after).map((a) => a.id)).toEqual(["far"]);
  });

  it("reads a feed that carries none, from a server that does not raise them yet", () => {
    expect(freshAhead(before)).toEqual([]);
  });

  it("says when the forecast passes its threshold, on the clock of the person looking", () => {
    const TZ = "America/Toronto";
    // 16:00 in Montréal, six hours from 10:00.
    expect(crossesText(raisedAhead(), "2026-11-19T15:00:00.000Z", TZ)).toBe("at 16:00, in 6 h");
    // Another day: the weekday is said.
    expect(crossesText(raisedAhead({ crossesAt: "2026-11-21T14:00:00.000Z" }), "2026-11-19T15:00:00.000Z", TZ)).toBe("Sat 09:00, in 47 h");
    // The step has begun: it is no longer ahead, and no hour is promised.
    expect(crossesText(raisedAhead(), "2026-11-19T21:20:00.000Z", TZ)).toBe("in the hour running");
    expect(crossesText(raisedAhead({ step: "day", crossesAt: "2026-11-21T05:00:00.000Z" }), "2026-11-19T15:00:00.000Z", TZ)).toBe("on Sat, Nov 21, in 38 h");
    expect(crossesText(raisedAhead({ crossesAt: "never" }), "2026-11-19T15:00:00.000Z", TZ)).toBe("at a time that could not be read");
  });

  it("is said to be a forecast, with the model that made it, and leads to the network map", () => {
    expect(aheadSaid(raisedAhead(), "2026-11-19T15:00:00.000Z", "America/Toronto")).toBe("Forecast, not a measure: likely past its threshold at 16:00, in 6 h · Chronos-2");
    expect(aheadHref("h1", "mtl")).toBe("/studio/command?env=mtl&ahead=h1");
  });
});
