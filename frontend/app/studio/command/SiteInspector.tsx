"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Building2, ChevronDown, HeartPulse, MapPin, X } from "lucide-react";

import { cn } from "@/lib/cn";
import type { TwinAlert, TwinMetric, TwinNetworkSite, TwinUnitDetail, TwinUnitHistory } from "@/lib/platform-api";

import type { ForecastDecision, ForecastFollow, ForecastOptions, ForecastPast, ShownForecast } from "../forecast-models-api";
import { BOX, historyView, windowLabel, type HistoryState } from "../live/unit-history";
import { ruleInWords } from "../live/units-list";
import { agePhrase, commonAge, commonSince, reportLines, sourceNotes, type ReportLine } from "../live/unit-trends";
import { OVERLAY_BAR } from "../map-overlay";
import { explainFreshness, formatFreshness, formatMetricValue, formatReadingAge } from "../twin-ui";
import { CHART, chartScale, chartText, forecastChart } from "./forecast-chart";
import { BESIDE_NOT_SUBTRACTED, DECISIONS_SHOWN, NOT_ITS_EFFECT, decidedFor, decisionSteps, decisionsOf, refusalOf, type Recording } from "./forecast-decisions";
import { assumedText, followFigure, followsKey, restsText, type FollowsHeld } from "./forecast-follows";
import { changeText, countedLines, namesText, optionTag, optionsKey, togetherTitle, type CountedLine, type OptionsHeld } from "./forecast-options";
import { NOTHING_YET, PAST, PAST_KEY, gapLimits, gapScale, gapsHow, gapsText, leadPicked, leadsOf, pastChart, pastHow, pastKey, pastLines, pastMissed, pastOver, pastText, replayLines, type PastHeld } from "./forecast-past";
import { DecisionSteps } from "./DecisionSteps";
import { PastUsesChip } from "./PastActions";
import { HowToRead } from "./HowToRead";
import { atText, type Moment } from "./map-moment";
import { calmName } from "./network-overview";
import { STEP_MS, againstRule, aimsOf, blindLines, blindText, defaultAim, madeBy, madeText, overText, rangeText, recordOf, saidText, whenText } from "./site-forecast";
import { clockText, countText, leverBoard, peakAhead, peakText, type Peak, type SiteLevers } from "./site-levers";
import { bandFor, ruleForMetric, type BandRule } from "./site-metric";

// ---------------------------------------------------------------------------
// One site of the network, read in full on the map.
//
// The panel used to list one line per measure and stop there. A site now says
// what it reports, how far each figure moved since the reading kept before it,
// which figures are yesterday's, what they have been on average, and where they
// come from. Nothing here knows what a stretcher is: the rows are the measures
// the organisation defined, and the source is the text it wrote on the type.
//
// Four choices, each for a reason:
//
//   alerts first   the panel grew, and an open alert must not end up under the
//                  fold;
//   no colour on   a change: twelve more people waiting is worse, twelve more
//                  stretchers is better, and the sign means "more";
//   yesterday      a figure of the day before has its own block, and is never
//                  given the age of the hour that republished it;
//   kept by unit   the change and the mean are read from the one unit the site
//                  counts. A site that counts several says so instead of adding
//                  up histories that were not kept together.
//
// And one block that is not a reading at all: the forecast of an imported
// model, when the display rule lets one through for this unit (C6). It comes
// right after the measure it forecasts and looks like nothing else in the
// panel: its own colour, its own title, "not a measurement". It says the
// instant aimed at, the likely value and its range, which model made it and
// when, how that model has done against the two rules, and what it was not
// shown. No forecast, no block: a model the rule removed leaves no trace here.
//
// When that forecast passes the alert threshold, the block also holds what the
// establishment can still do before the peak: the project's action types (A14)
// that apply at this site, each with when it would be ready if decided now. It
// is in a box of its own inside the block, because it is declared by people
// and not said by the model. An action that can be ready in time and says
// which measure of a site its size is counted in is counted on the forecast at
// its peak (A16): the measure with it, and what follows with it, beside the
// same figures as the model gave them. A count at one instant, not a run, and
// no option is ranked.
//
// A person can pick one of the actions counted, which draws it on the timeline,
// and record the decision (A17). The page names the action and the forecast on
// screen; the server counts again and keeps its own figures. What was recorded
// is listed under the forecast with what was expected of it, and, once its
// instant has come, with what the twin held then: side by side, never
// subtracted. Nothing is triggered in the establishment's systems.
//
// Between the two, the block says what follows from the value aimed at: the
// formulas the project declared that read this forecast (A15), run at this site
// for that hour. Patients beyond the stretchers, nurses needed: computed, not
// forecast by a model, each with its range, what it was computed from, and
// what was assumed in the institution's own words.
//
// Under the model's record, the block also draws what the model said in the
// past against what was measured since: for each hour of the last days, the
// latest forecast frozen at least a chosen lead before it, as a band, the
// reading of that hour as a line, and under them the gap of each hour as a
// share of what was measured. Counted on the server. An hour with no forecast
// or no reading is a hole, left out of the figures and never filled in.
//
// The forecast block is read by its drawings and its figures. Each of its
// boxes shows a drawing, figures and short labels, and keeps on screen every
// state, every refusal and every limit that changes what a person can do, or
// how a figure is to be read, now.
// The sentences that explain (what the lines are, how a comparison was put
// together, where a figure comes from) are behind one fold per box, "How to
// read", closed on arrival (HowToRead). Each drawing keeps its whole label
// for a screen reader whether the fold is open or not; what is said of no
// drawing (what a figure was computed from, what recording keeps) is read by
// opening the fold.
//
// An overlay on the map, never a side panel: it folds to its title.
// ---------------------------------------------------------------------------

/** What was read, over time, for the unit this site counts. */
export interface UnitReading {
  /**
   * `none`: the site counts no unit (a sensor that is its own reading).
   * `several`: it counts more than one, and their histories are not added up.
   */
  state: "none" | "several" | "reading" | "read" | "failed";
  detail: TwinUnitDetail | null;
  /** The readings kept for the measure painted on the map. */
  history: HistoryState | null;
}

type RuleRow = { metric: string; op: BandRule["op"]; threshold: number };

const LABEL = "text-[12px] font-medium uppercase tracking-[0.12em] text-ink-faint";
const ACTION = "flex items-center gap-1.5 rounded border border-line px-2.5 py-1.5 text-xs text-ink-body hover:border-brand";

export default function SiteInspector({
  site,
  metricDefs,
  badgeMetric,
  rules,
  alerts,
  flows,
  area,
  reading,
  forecasts = [],
  levers,
  readFollows,
  readOptions,
  readPast,
  leadsPicked: leadsBy,
  onPickLead,
  picked = null,
  onPick,
  onRecord,
  decisions = null,
  onDone,
  supplies = null,
  pastActions = null,
  moment = 0,
  onClose,
  onEditLocation,
  onDrillIn,
  folded: foldedBy,
  onFolded,
  className,
}: {
  site: TwinNetworkSite;
  /** The measures the organisation defined. */
  metricDefs: TwinMetric[];
  /** The measure the map is painting: it leads the panel. */
  badgeMetric: string;
  rules: RuleRow[];
  alerts: TwinAlert[];
  flows: { linkType: string; count: number }[];
  /** The site's drawn shape, when it has one: what it is and how large. */
  area: { kind: string; text: string } | null;
  reading: UnitReading;
  /**
   * The forecasts the display rule lets through for the unit this site counts.
   * Empty for a site that counts several units, and whenever no model has
   * earned its place: nothing is drawn then.
   */
  forecasts?: ShownForecast[];
  /**
   * What the establishment can do at this site. Set against the peak of a
   * forecast that passes its threshold; left out, nothing is listed.
   */
  levers?: SiteLevers;
  /**
   * Reads what follows from the forecast of a measure at this site's unit, for
   * an instant: the project's formulas that read that forecast, run there.
   * Left out, the block says nothing of it.
   */
  readFollows?: (metric: string, at: string) => Promise<ForecastFollow[]>;
  /**
   * Reads what each action type of the project would change on the forecast of
   * a measure at this site's unit, for an instant: a count made on the server.
   * Left out, the actions are listed with their delay and no figure.
   */
  readOptions?: (metric: string, at: string) => Promise<ForecastOptions>;
  /**
   * Reads what a model forecast for this site's unit over the last days, each
   * step with the forecast frozen at least `leadHours` before it, held against
   * what was measured: counted on the server. Null when the display rule does
   * not let the model through. Left out, the block draws nothing of the past.
   */
  readPast?: (model: string, leadHours: number) => Promise<ForecastPast | null>;
  /**
   * The lead picked for looking back at each model, in hours, by the model's
   * key, when the page holds it: the timeline draws that model's past forecasts
   * with the same lead. Left out, the panel holds the picks itself.
   */
  leadsPicked?: Readonly<Record<string, number>>;
  /** Told of each pick, whoever holds them. */
  onPickLead?: (model: string, hours: number) => void;
  /** The action picked on the forecast of a measure here and not recorded yet. The page holds it: the timeline draws it too. */
  picked?: { metric: string; key: string } | null;
  /** Left out, no action can be picked. */
  onPick?: (pick: { metric: string; key: string } | null) => void;
  /**
   * Records the decision to take the action picked. The page names the measure,
   * the instant, the action and the forecast on screen, and no figure: the
   * server counts again. Rejects with the server's refusal. Left out, an action
   * can be picked and nothing recorded.
   */
  onRecord?: (decision: { metric: string; at: string; action: string; issuedAt: string }) => Promise<unknown>;
  /** The decisions recorded on the forecasts of the unit this site counts, most recent first. Null while they are not read. */
  decisions?: ForecastDecision[] | null;
  /** A recorded decision was carried out: the page opens the note of a past action with it. Left out, nothing offers it. */
  onDone?: (decision: ForecastDecision) => void;
  /** What the forecast will ask for, held against what the site has: staff and supplies, drawn by the page under the forecast. */
  supplies?: ReactNode;
  /** What was done at this site and what it changed, drawn by the page under what was decided. */
  pastActions?: ReactNode;
  /**
   * The moment the map is painted at: the forecast block aims at the same
   * hour, so that the dot and the panel beside it say the same thing.
   */
  moment?: Moment;
  onClose: () => void;
  onEditLocation: () => void;
  onDrillIn: () => void;
  /** Folded or not, when the page decides: it folds the inspector to make room for the analyst. */
  folded?: boolean;
  onFolded?: (folded: boolean) => void;
  /** How it sits in its column. Alone, it keeps its width and does not shrink. */
  className?: string;
}) {
  const [foldedHere, setFoldedHere] = useState(false);
  const folded = foldedBy ?? foldedHere;
  const setFolded = (next: (f: boolean) => boolean) => {
    const value = next(folded);
    setFoldedHere(value);
    onFolded?.(value);
  };
  const [open, setOpen] = useState<Record<string, boolean>>({ reports: true, daily: true, day: true, other: false, from: false });
  const toggle = (key: string) => setOpen((o) => ({ ...o, [key]: !o[key] }));
  // The lead picked for looking back at a model, by the model's key. Held here and not in the forecast's block:
  // that block is made anew each time the model forecasts again, and a pick would be lost with it. When the
  // page holds the picks, it is the page's that are shown: the timeline under the map draws with the same lead.
  const [leadsHere, setLeadsHere] = useState<Record<string, number>>({});
  const leadsPicked = leadsBy ?? leadsHere;
  const pickLead = (model: string, hours: number) => {
    setLeadsHere((held) => ({ ...held, [model]: hours }));
    onPickLead?.(model, hours);
  };

  const m = site.metrics;
  const nowIso = reading.detail?.at ?? new Date().toISOString();
  const trends = reading.state === "read" ? reading.detail?.trends : null;
  const lines = reportLines(metricDefs, m, trends, nowIso);
  const badgeDef = metricDefs.find((d) => d.key === badgeMetric) ?? null;
  const badge = lines.find((l) => l.key === badgeMetric) ?? null;
  const rest = lines.filter((l) => l.key !== badgeMetric);
  const hourly = rest.filter((l) => !l.daily);
  const daily = rest.filter((l) => l.daily);
  const since = commonSince(hourly);
  // Every figure has its age: said once for the list, and on the line when it differs.
  const listAge = commonAge(hourly);

  const badgeValue = typeof m.values[badgeMetric] === "number" ? (m.values[badgeMetric] as number) : null;
  const rule = ruleForMetric(rules, badgeMetric);
  const band = bandFor(badgeValue, rule);
  const badgeAge = m.valueAges?.[badgeMetric] ?? null;
  const notes = sourceNotes(metricDefs, new Set(lines.map((l) => l.key)), reading.detail?.typeNotes);
  // The forecast of the measure the map paints comes first: it is the one being asked about.
  const forecastsShown = [...forecasts.filter((f) => f.metric === badgeMetric), ...forecasts.filter((f) => f.metric !== badgeMetric)];
  // A decision outlives the forecast it was taken on: one whose measure has no forecast on screen is still listed.
  const decidedApart = Array.from(new Set((decisions ?? []).map((d) => d.metric.key))).filter((key) => !forecasts.some((f) => f.metric === key));

  return (
    <aside className={cn(OVERLAY_BAR, "flex max-h-full w-[328px] flex-col", className ?? "shrink-0")} aria-label={`${site.name}, inspector`}>
      <div className="flex items-start gap-2 px-3 pb-2 pt-2.5">
        <span
          className={cn(
            "mt-[5px] h-2 w-2 shrink-0 rounded-full",
            site.worstAlertSeverity === "critical" ? "bg-danger" : site.worstAlertSeverity === "warn" ? "bg-warn" : "bg-ok",
          )}
        />
        <div className="min-w-0">
          <p className="m-0 text-[16px] font-medium leading-snug text-ink">{calmName(site.name)}</p>
          <p className="m-0 text-[12px] text-ink-faint">{site.kind}</p>
        </div>
        <div className="ml-auto flex shrink-0 gap-0.5">
          <button
            type="button"
            onClick={() => setFolded((f) => !f)}
            aria-expanded={!folded}
            aria-label={folded ? "Unfold the inspector" : "Fold the inspector"}
            className="flex h-[22px] w-[22px] items-center justify-center text-ink-faint hover:bg-surface-hover hover:text-ink"
          >
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", !folded && "rotate-180")} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="flex h-[22px] w-[22px] items-center justify-center text-ink-faint hover:bg-surface-hover hover:text-ink"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {folded ? null : (
        <>
          <div className="min-h-0 overflow-y-auto px-3 pb-1">
            {/* The count the ring is drawn from, so the panel and the dot beside it cannot disagree. */}
            {site.openAlertCount > 0 ? (
              <div className="mb-2.5">
                <p className={cn(LABEL, "mb-1")}>Open alerts · {site.openAlertCount}</p>
                {alerts.slice(0, 4).map((a) => (
                  <div
                    key={a.id}
                    className={cn(
                      "mb-1.5 rounded border px-2 py-1.5",
                      a.severity === "critical" ? "border-danger-line bg-danger-soft" : "border-warn-line bg-warn-soft",
                    )}
                  >
                    <p className={cn("m-0 text-[12px] font-medium", a.severity === "critical" ? "text-danger-ink" : "text-warn-ink")}>
                      {a.message}
                    </p>
                  </div>
                ))}
                {alerts.length === 0 ? (
                  <p className="m-0 text-[12px] text-ink-faint">Open, but not in the alerts fetched for this window.</p>
                ) : alerts.length > 4 ? (
                  <p className="m-0 text-[12px] text-ink-faint">{alerts.length - 4} more, not shown.</p>
                ) : null}
              </div>
            ) : null}

            {/* The measure the map paints leads, because it is the one being asked about. */}
            {badgeDef ? (
              <div className="pb-2.5">
                <div className="flex justify-between gap-2 text-[12px] text-ink-faint">
                  <span>{badgeDef.label}</span>
                  <span>{rule ? ruleInWords(rule, badgeDef) : "no alert threshold on this measure"}</span>
                </div>
                <p
                  className={cn(
                    "m-0 text-[46px] font-light leading-[1.05] tracking-[-0.02em] tabular-nums",
                    band === "over" ? "text-danger" : band === "near" ? "text-warn" : "text-ink",
                  )}
                >
                  {badgeValue === null ? "—" : formatMetricValue(badgeValue, badgeDef.unit)}
                </p>
                {badgeValue !== null && rule && badgeDef.unit === "percent" ? <Gauge value={badgeValue} rule={rule} band={band} /> : null}
                {badgeAge && badgeValue !== null ? (
                  <>
                    <p className="m-0 text-[12px] text-ink-faint">{agePhrase(badgeAge, badgeDef.unit)}</p>
                    {badgeAge.basis !== "observed" ? (
                      <p className="m-0 text-[12px] text-ink-faint">{explainFreshness(badgeAge.basis, "measure")}</p>
                    ) : null}
                  </>
                ) : null}
                {badge?.change ? <p className="m-0 text-[12px] text-ink-faint">{badge.change.says}</p> : null}
                {badge?.withheld ? <p className="m-0 text-[12px] text-ink-faint">{badge.withheld}</p> : null}
              </div>
            ) : null}

            {/* What a model says comes after what was measured, and never looks like it. */}
            {forecastsShown.map((f) => (
              <Forecast
                key={`${f.model.key}|${f.origin}`}
                forecast={f}
                measure={metricDefs.find((d) => d.key === f.metric) ?? null}
                rule={ruleForMetric(rules, f.metric)}
                measures={metricDefs}
                levers={levers}
                readFollows={readFollows}
                readOptions={readOptions}
                readPast={readPast}
                pickedLead={leadsPicked[f.model.key] ?? null}
                onPickLead={(hours) => pickLead(f.model.key, hours)}
                pickedAction={picked && picked.metric === f.metric ? picked.key : null}
                onPick={onPick ? (key) => onPick(key ? { metric: f.metric, key } : null) : undefined}
                onRecord={onRecord}
                decisions={decisionsOf(decisions, f.metric)}
                onDone={onDone}
                // The readings kept are those of the measure the map paints: only its forecast is drawn after them.
                history={f.metric === badgeMetric && reading.history?.state === "read" ? reading.history.history : null}
                moment={moment}
                now={Date.parse(nowIso)}
              />
            ))}
            {decidedApart.map((key) => {
              const list = decisionsOf(decisions, key);
              const label = metricDefs.find((d) => d.key === key)?.label ?? list[0]!.metric.label;
              return (
                <div key={key} className="mb-2.5">
                  <Decisions decisions={list} label={label} now={Date.parse(nowIso)} onDone={onDone} apart />
                </div>
              );
            })}
            {supplies}
            {pastActions}

            {hourly.length > 0 ? (
              <Section title="Also reports" open={!!open.reports} onToggle={() => toggle("reports")}>
                {hourly.map((l) => (
                  <Row key={l.key} line={l} since={since} listAge={listAge} danger={bandFor(valueOf(m.values[l.key]), ruleForMetric(rules, l.key)) === "over"} />
                ))}
                {listAge ? <p className="m-0 mt-1.5 text-[12px] text-ink-faint">Values {listAge}.</p> : null}
                {since ? <p className="m-0 text-[12px] text-ink-faint">Change since the reading of {since}.</p> : null}
              </Section>
            ) : null}

            {daily.length > 0 ? (
              <Section title="Yesterday" meta="the day before the reading" open={!!open.daily} onToggle={() => toggle("daily")}>
                {daily.map((l) => (
                  <div key={l.key} className="border-b border-line-faint py-1 last:border-0">
                    <div className="flex items-baseline justify-between gap-2 text-[13px]">
                      <span className="min-w-0 text-ink-faint">{l.label}</span>
                      <span className={cn("shrink-0 font-medium tabular-nums", l.text === null ? "text-ink-faint" : "text-ink")}>
                        {l.text ?? "no value"}
                      </span>
                    </div>
                    {l.age ? <p className="m-0 pl-2.5 text-[12px] text-ink-faint">{l.age}</p> : null}
                    {l.mean ? (
                      <div className="flex items-baseline justify-between gap-2 pl-2.5 text-[12px] text-ink-faint">
                        <span>{l.mean.label}</span>
                        <span className="shrink-0 tabular-nums text-ink-muted">{l.mean.text}</span>
                      </div>
                    ) : null}
                    {l.withheld ? <p className="m-0 text-[12px] leading-relaxed text-ink-faint">{l.withheld}</p> : null}
                  </div>
                ))}
                <p className="m-0 mt-1.5 text-[12px] leading-relaxed text-ink-faint">
                  Figures of the day before, republished with each reading: not of the last hour. An average rests on the days
                  kept, and nothing before the first of them is known.
                </p>
              </Section>
            ) : null}

            {badgeDef && reading.history ? (
              <Section
                title={`${badgeDef.label}, over time`}
                open={!!open.day}
                onToggle={() => toggle("day")}
              >
                <Kept state={reading.history} format={(v) => formatMetricValue(v, badgeDef.unit)} label={badgeDef.label} />
              </Section>
            ) : null}

            {reading.state === "several" ? (
              <p className="m-0 border-t border-line-soft py-2 text-[12px] leading-relaxed text-ink-faint">
                What a figure was earlier is kept unit by unit, and this site counts {site.contributingUnits.length}. Open the unit
                canvas to read each one&apos;s change and history.
              </p>
            ) : reading.state === "failed" ? (
              <p className="m-0 border-t border-line-soft py-2 text-[12px] leading-relaxed text-ink-faint">
                What was kept of these figures could not be read. The values above are the reading now.
              </p>
            ) : null}

            <Section title="Other readings" open={!!open.other} onToggle={() => toggle("other")}>
              <Fact label="Linked instances" value={m.linkedInstanceCount.toLocaleString()} />
              {/* The age of the reading, never the age of the download. */}
              <Fact
                label="Reading age"
                value={formatReadingAge(m.freshnessSeconds, m.freshnessBasis)}
                title={explainFreshness(m.freshnessBasis)}
                danger={(m.freshnessSeconds ?? 0) > 3 * 3600}
              />
              <Fact label="Last fetched" value={m.fetchedAgeSeconds !== null ? formatFreshness(m.fetchedAgeSeconds) : "—"} />
              {area ? <Fact label={area.kind} value={area.text} /> : null}
            </Section>

            <Section title={`Counted from · ${site.contributingUnits.length}`} open={!!open.from} onToggle={() => toggle("from")}>
              {site.contributingUnits.map((u) => (
                <div key={u.id} className="flex items-center gap-1.5 border-b border-line-faint py-1 text-[13px] text-ink-body last:border-0">
                  <span className="h-1 w-1 shrink-0 rounded-full bg-ink-ghost" />
                  <span className="min-w-0">{u.name}</span>
                </div>
              ))}
              {site.contributingUnits.length > 0 ? (
                <p className="m-0 mt-1 text-[12px] leading-relaxed text-ink-faint">
                  Units placed here. Anything inside one of them is already included.
                </p>
              ) : (
                <p className="m-0 text-[12px] leading-relaxed text-ink-faint">No unit is placed here: the site is its own reading.</p>
              )}
              {flows.length === 0 ? <Fact label="Flows" value="none" /> : flows.map((f) => <Fact key={f.linkType} label={f.linkType} value={String(f.count)} />)}
            </Section>

            {/* Where the figures come from, in the words of whoever brought them in. */}
            {notes.length > 0 ? (
              <div className="border-t border-line-soft py-2">
                <p className={cn(LABEL, "mb-1")}>About these figures</p>
                {notes.map((n) => (
                  <p key={n.type} className="m-0 text-[12px] leading-relaxed text-ink-faint">
                    <span className="text-ink-muted">{n.type}</span> · {n.text}
                  </p>
                ))}
              </div>
            ) : null}
          </div>

          <div className="flex shrink-0 flex-wrap gap-1.5 px-3 pb-3 pt-2.5">
            <button type="button" onClick={onEditLocation} className={ACTION}>
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              Edit location
            </button>
            <button
              type="button"
              onClick={onDrillIn}
              className="flex items-center gap-1.5 rounded bg-brand px-2.5 py-1.5 text-xs font-medium text-inverse hover:bg-brand-deep"
            >
              <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
              Open unit canvas
            </button>
            <Link href="/studio/flux" className={ACTION}>
              <HeartPulse className="h-3.5 w-3.5" aria-hidden="true" />
              Data health
            </Link>
          </div>
        </>
      )}
    </aside>
  );
}

const valueOf = (v: number | null | undefined): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * The forecast of one model for one measure. Not a reading: nothing in it
 * borrows the colours of a measure, and the alert threshold is a sentence.
 */
function Forecast({
  forecast: f,
  measure,
  rule,
  measures,
  levers,
  readFollows,
  readOptions,
  readPast,
  pickedLead,
  onPickLead,
  pickedAction,
  onPick,
  onRecord,
  decisions,
  onDone,
  history,
  moment,
  now,
}: {
  forecast: ShownForecast;
  measure: TwinMetric | null;
  rule: BandRule | null;
  /** The measures the organisation defined: what a formula read is named by its label. */
  measures: TwinMetric[];
  levers?: SiteLevers;
  readFollows?: (metric: string, at: string) => Promise<ForecastFollow[]>;
  readOptions?: (metric: string, at: string) => Promise<ForecastOptions>;
  readPast?: (model: string, leadHours: number) => Promise<ForecastPast | null>;
  /** The lead picked for looking back at this model, in hours; null for the one the block opens on. */
  pickedLead: number | null;
  onPickLead: (hours: number) => void;
  /** The action picked on this forecast, by its key. */
  pickedAction: string | null;
  onPick?: (key: string | null) => void;
  onRecord?: (decision: { metric: string; at: string; action: string; issuedAt: string }) => Promise<unknown>;
  /** The decisions recorded on the forecasts of this measure, most recent first. */
  decisions: ForecastDecision[];
  onDone?: (decision: ForecastDecision) => void;
  /** The readings kept of this measure for this unit, drawn before the forecast. Null when none were read. */
  history: TwinUnitHistory | null;
  /** The moment the map is painted at: the block opens on the same hour. */
  moment: Moment;
  now: number;
}) {
  const aims = aimsOf(f, now);
  // The step where the likely value is furthest past the threshold: what there is to be ready for.
  const peak = peakAhead(f, rule, now);
  const [picked, setPicked] = useState<string | null>(null);
  // A new moment on the map is a new question: what was picked here no longer holds.
  useEffect(() => setPicked(null), [moment]);
  const wanted = picked ?? (moment > 0 ? `${moment} h` : null);
  const aim = aims.find((a) => a.label === wanted) ?? defaultAim(aims);
  // What follows is asked for the step aimed at: the figures under the big number are computed from that number.
  const aimedAt = aim ? aim.point.at : null;
  const [followsHeld, setFollowsHeld] = useState<FollowsHeld | null>(null);
  useEffect(() => {
    if (!readFollows || aimedAt === null) return;
    const key = followsKey(f.metric, aimedAt, f.issuedAt);
    let cancelled = false;
    setFollowsHeld((held) => (held && held.key === key ? held : { key, state: "reading" }));
    readFollows(f.metric, new Date(aimedAt).toISOString()).then(
      (rows) => !cancelled && setFollowsHeld({ key, state: "read", rows }),
      () => !cancelled && setFollowsHeld({ key, state: "failed" }),
    );
    return () => {
      cancelled = true;
    };
  }, [readFollows, f.metric, f.issuedAt, aimedAt]);
  // An answer for another hour, or for a forecast made before this one, is not shown under this one.
  const follows =
    readFollows && aimedAt !== null ? (followsHeld && followsHeld.key === followsKey(f.metric, aimedAt, f.issuedAt) ? followsHeld : ({ key: "", state: "reading" } as FollowsHeld)) : null;
  // What an action would change is counted at the peak: what there is to be ready for.
  // Asked only once an action declares a delay: without one, nothing can be said to be in place by then.
  const peakAt = peak && levers?.state === "read" && levers.types.some((t) => t.leadHours !== null) ? peak.point.at : null;
  const [optionsHeld, setOptionsHeld] = useState<OptionsHeld | null>(null);
  useEffect(() => {
    if (!readOptions || peakAt === null) return;
    const key = optionsKey(f.metric, peakAt, f.issuedAt);
    let cancelled = false;
    setOptionsHeld((held) => (held && held.key === key ? held : { key, state: "reading" }));
    readOptions(f.metric, new Date(peakAt).toISOString()).then(
      (options) => !cancelled && setOptionsHeld({ key, state: "read", options }),
      () => !cancelled && setOptionsHeld({ key, state: "failed" }),
    );
    return () => {
      cancelled = true;
    };
  }, [readOptions, f.metric, f.issuedAt, peakAt]);
  const counted =
    readOptions && peakAt !== null ? (optionsHeld && optionsHeld.key === optionsKey(f.metric, peakAt, f.issuedAt) ? optionsHeld : ({ key: "", state: "reading" } as OptionsHeld)) : null;
  const unit = measure?.unit ?? "number";
  const label = measure?.label ?? f.metric;
  const record = recordOf(f);
  const said = saidText(f);
  const format = (v: number) => formatMetricValue(v, unit);
  // The drawing singles out the peak when there is one, the instant aimed at otherwise.
  const marked = peak?.point ?? aim?.point ?? null;
  const chart = forecastChart({ forecast: f, history, rule, mark: marked, now });
  return (
    <section aria-label={`Forecast of ${label}`} className="mb-2.5 rounded-lg bg-canvas/60 px-3 py-3">
      <p className="m-0 text-[12px] font-medium uppercase tracking-[0.12em] text-scenario">Forecast · not a measurement</p>
      {chart ? (
        <>
          <svg
            viewBox={`0 0 ${CHART.width} ${CHART.height}`}
            role="img"
            aria-label={`${label}. ${chartText(chart, format, rule)}`}
            className="mt-1 block h-auto w-full border border-line bg-surface"
          >
            {chart.thresholdY !== null && rule ? (
              <g className="text-ink-muted">
                <line x1={CHART.left} x2={CHART.width - CHART.right} y1={chart.thresholdY} y2={chart.thresholdY} stroke="currentColor" strokeWidth="1" strokeDasharray="3 3" />
                <text x={CHART.width - CHART.right} y={chart.thresholdY > CHART.top + 14 ? chart.thresholdY - 4 : chart.thresholdY + 11} textAnchor="end" fontSize="10" fill="currentColor">
                  threshold, {format(rule.threshold)}
                </text>
              </g>
            ) : null}
            <g className="text-ink-body">
              {chart.measured.map((points, i) => (
                <polyline key={i} points={points} fill="none" stroke="currentColor" strokeWidth="1.6" />
              ))}
            </g>
            <g className="text-ink-faint">
              <line x1={chart.nowX} x2={chart.nowX} y1={4} y2={CHART.height - 4} stroke="currentColor" strokeWidth="1" strokeDasharray="2 2" />
              <text x={chart.nowX > 40 ? chart.nowX - 4 : chart.nowX + 4} y={12} textAnchor={chart.nowX > 40 ? "end" : "start"} fontSize="10" fill="currentColor">
                now
              </text>
            </g>
            <g className="text-scenario">
              {chart.range ? <polygon points={chart.range} fill="currentColor" fillOpacity="0.24" /> : null}
              {chart.likely ? <polyline points={chart.likely} fill="none" stroke="currentColor" strokeWidth="1.8" /> : null}
              {chart.mark ? <circle cx={chart.mark.x} cy={chart.mark.y} r="3.5" fill="currentColor" /> : null}
            </g>
          </svg>
          {/* The span and the scale, as labels: the drawing has no axis of its own. The sentence is behind the fold, and in the drawing's label. */}
          <p className="m-0 mt-0.5 text-[12px] tabular-nums text-ink-faint">{chartScale(chart, format)}</p>
        </>
      ) : null}
      {peak ? (
        <div className="mt-1 flex items-baseline justify-between gap-2 text-[12px]">
          <span className="min-w-0 text-ink-muted">Likely {peak.atTheEnd ? "at its last step" : "at its peak"}, {atText(peak.point.at, f.step, now)}</span>
          <span className="shrink-0 font-medium tabular-nums text-ink">
            {format(peak.point.likely)} · {rangeText(peak.point, unit)}
          </span>
        </div>
      ) : null}
      {aim ? (
        <>
          <div className="mt-1 flex items-baseline justify-between gap-2 text-[12px] text-ink-muted">
            <span className="min-w-0">{label}</span>
            <span className="shrink-0">{whenText(aim.point.at, f.step)}</span>
          </div>
          <p className="m-0 text-[26px] font-light leading-[1.15] tabular-nums text-scenario">{formatMetricValue(aim.point.likely, unit)}</p>
          <p className="m-0 text-[12px] text-ink-body">
            Likely value in {aim.label}. Range: {rangeText(aim.point, unit)}.
          </p>
          {aims.length > 1 ? (
            <div role="group" aria-label="Instant aimed at" className="mt-1.5 flex flex-wrap gap-1">
              {aims.map((a) => (
                <button
                  key={a.label}
                  type="button"
                  aria-pressed={a === aim}
                  onClick={() => setPicked(a.label)}
                  className={cn(
                    "rounded border px-1.5 py-0.5 text-[12px] tabular-nums",
                    a === aim ? "border-scenario-line bg-surface font-medium text-scenario" : "border-line-soft text-ink-muted hover:text-ink",
                  )}
                >
                  in {a.label}
                </button>
              ))}
            </div>
          ) : null}
          {againstRule(aim.point, rule, { unit }) ? <p className="m-0 mt-1.5 text-[12px] leading-snug text-ink-body">{againstRule(aim.point, rule, { unit })}</p> : null}
        </>
      ) : (
        <p className="m-0 mt-1 text-[12px] leading-snug text-ink-body">{overText(f)}</p>
      )}

      {aim && follows ? <Follows held={follows} label={label} when={whenText(aim.point.at, f.step)} measures={measures} /> : null}

      {decisions.length > 0 ? <Decisions decisions={decisions} label={label} now={now} onDone={onDone} /> : null}

      {peak && levers ? (
        <Levers
          peak={peak}
          levers={levers}
          counted={counted}
          forecast={f}
          measure={{ key: f.metric, label, unit }}
          picked={pickedAction}
          onPick={onPick}
          onRecord={onRecord}
          decisions={decisions}
          now={now}
        />
      ) : null}

      {/* Who made it and when stays on screen. What it was made from, and the version that answered, are behind the fold. */}
      <p className="m-0 mt-1.5 text-[12px] leading-relaxed text-ink-muted">{madeBy(f)}</p>

      <p className="m-0 mt-1.5 text-[12px] font-medium uppercase tracking-[0.12em] text-ink-faint">Its record</p>
      {readPast ? <HeldAgainst forecast={f} readPast={readPast} rule={rule} format={format} pickedLead={pickedLead} onPickLead={onPickLead} /> : null}
      <p className="m-0 text-[12px] text-ink-muted">{record.over}</p>
      {record.lines.map((l) => (
        <div key={l.who} className="flex items-baseline justify-between gap-2 text-[12px]">
          <span className="min-w-0 text-ink-muted">{l.who}</span>
          <span className={cn("shrink-0 tabular-nums", l.best ? "font-medium text-ink" : "text-ink-muted")}>
            {l.value}
            {l.best ? " · lowest" : ""}
          </span>
        </div>
      ))}
      {record.inside ? (
        <div className="flex items-baseline justify-between gap-2 text-[12px]">
          <span className="min-w-0 text-ink-muted">Steps inside its range</span>
          <span className="shrink-0 tabular-nums text-ink-muted">{record.inside}</span>
        </div>
      ) : null}

      {/* A limit is said: what the model was shown and what the twin does not hold stay on screen, each in a line. */}
      <p className="m-0 mt-1.5 text-[12px] font-medium uppercase tracking-[0.12em] text-ink-faint">What it does not see</p>
      {blindLines(f, label).map((line) => (
        <p key={line} className="m-0 text-[12px] leading-relaxed text-ink-faint">
          {line}
        </p>
      ))}

      {/* The sentences of the block, as they were written: what the drawing shows, where the forecast comes from, how its record was counted, what it does not see. */}
      <HowToRead about="the forecast" className="mt-1.5">
        {chart ? <p>{chartText(chart, format, rule)}</p> : null}
        <p>{madeText(f)}</p>
        {said ? <p className="break-words">{said}</p> : null}
        <p>{record.says}</p>
        <p>{blindText(f, label)}</p>
      </HowToRead>
    </section>
  );
}

/**
 * What the model said in the past, held against what was measured since.
 *
 * For each step of the last days, the server keeps the latest forecast the
 * model froze at least the lead picked before that step, and hands it over
 * beside the reading of that step. The drawing keeps the two apart: what was
 * measured is a line in ink, what was forecast is a band in the colour of a
 * model, with the likely value inside it. Under them, the gap of each step as
 * a share of what was measured, in muted ink: a gap is not an alert, and takes
 * no colour of one.
 *
 * Every figure is the server's: nothing is counted here. A step with no
 * forecast or no reading is a hole in the drawing and is left out of the
 * figures. A model the display rule no longer lets through answers nothing,
 * and nothing is shown of it.
 *
 * On screen: the window, the leads, the drawing with a key of four labels,
 * and the figures. What the drawing shows, how to read the strip and how the
 * comparison was put together are behind the fold.
 */
function HeldAgainst({
  forecast: f,
  readPast,
  rule,
  format,
  pickedLead,
  onPickLead,
}: {
  forecast: ShownForecast;
  readPast: (model: string, leadHours: number) => Promise<ForecastPast | null>;
  rule: BandRule | null;
  /** A value of the measure, as the block writes it. */
  format: (v: number) => string;
  /** The lead picked, in hours, kept by the panel: it outlives this block when the model forecasts again. */
  pickedLead: number | null;
  onPickLead: (hours: number) => void;
}) {
  const leads = leadsOf(f);
  const lead = leadPicked(leads, pickedLead);
  const leadHours = lead ? lead.hours : null;
  const [held, setHeld] = useState<PastHeld | null>(null);
  // The server's comparison ends at the start of the running step of the model's clock. Once the clock is in the
  // next one it is read again, so that the drawing keeps up with the measure; what was read stays on screen meanwhile.
  // No timer: the step is seen to have turned the next time the panel is drawn.
  const through = Math.floor(Date.now() / STEP_MS[f.step]);
  useEffect(() => {
    if (leadHours === null) return;
    const key = pastKey(f.model.key, leadHours, f.issuedAt);
    let cancelled = false;
    setHeld((h) => (h && h.key === key ? h : { key, state: "reading" }));
    readPast(f.model.key, leadHours).then(
      (past) => !cancelled && setHeld({ key, state: "read", past }),
      () => !cancelled && setHeld({ key, state: "failed" }),
    );
    return () => {
      cancelled = true;
    };
  }, [readPast, f.model.key, f.issuedAt, leadHours, through]);
  // A horizon too short for any lead: there is no past forecast to hold against anything.
  if (!lead || leadHours === null) return null;
  // An answer for another lead, or for a forecast made before this one, is not shown here.
  const shown: PastHeld = held && held.key === pastKey(f.model.key, leadHours, f.issuedAt) ? held : { key: "", state: "reading" };
  const past = shown.state === "read" ? shown.past : null;
  // The display rule no longer lets the model through: it gives nothing to a screen.
  if (shown.state === "read" && !past) return null;
  const chart = past ? pastChart(past, rule) : null;
  const says = past && chart ? pastText(past, format, rule) : null;
  const figures = past ? pastLines(past) : null;
  // The same days, read as crossings of the alert threshold: which were announced the lead before.
  const replay = past && rule ? replayLines(past, rule, format(rule.threshold)) : null;
  // Limits of the drawing, each only when it applies: bars cut at the edge, steps with no bar, a run missed.
  const limits = past ? [...(chart?.gaps ? gapLimits(past, chart.gaps) : []), pastMissed(past)].filter((l): l is string => l !== null) : [];
  const scale = chart?.gaps ? gapScale(chart.gaps.most) : null;
  const plotRight = PAST.width - PAST.right;
  // Two weeks of days do not each fit a label under a drawing this narrow.
  const labelEvery = chart && chart.days.length > 8 ? 2 : 1;
  return (
    <div role="group" aria-label="Held against what was measured" className="mb-1.5 mt-0.5">
      <p className="m-0 text-[12px] text-ink-muted">
        Held against what was measured
        {past ? <span className="text-ink-faint"> · {pastOver(past)}</span> : null}
      </p>
      <div role="group" aria-label="How far ahead the forecast was made" className="mt-1 flex flex-wrap gap-1">
        {leads.map((l) => (
          <button
            key={l.hours}
            type="button"
            aria-pressed={l === lead}
            onClick={() => onPickLead(l.hours)}
            className={cn(
              "rounded border px-1.5 py-0.5 text-[12px] tabular-nums",
              l === lead ? "border-scenario-line bg-surface font-medium text-scenario" : "border-line-soft text-ink-muted hover:text-ink",
            )}
          >
            {l.label} ahead
          </button>
        ))}
      </div>
      {shown.state === "reading" ? <p className="m-0 mt-1 text-[12px] text-ink-faint">Reading what it said…</p> : null}
      {shown.state === "failed" ? <p className="m-0 mt-1 text-[12px] leading-relaxed text-ink-faint">What it said in the past could not be read.</p> : null}
      {past && chart && says ? (
        <>
          <svg
            viewBox={`0 0 ${PAST.width} ${chart.gaps ? PAST.stripBottom : PAST.height}`}
            role="img"
            aria-label={chart.gaps ? `${says} ${gapsText(past, chart.gaps)}` : says}
            className="mt-1 block h-auto w-full border border-line bg-surface"
          >
            <g className="text-ink-faint">
              {chart.days.map((d, i) => (
                <g key={d.x}>
                  <line x1={d.x} x2={d.x} y1={PAST.top} y2={chart.gaps ? PAST.stripBottom : PAST.bottom + 4} stroke="currentColor" strokeWidth="0.6" strokeOpacity="0.5" />
                  {i % labelEvery === 0 ? (
                    <text x={d.x + 2} y={PAST.height - 4} fontSize="10" fill="currentColor">
                      {d.label}
                    </text>
                  ) : null}
                </g>
              ))}
              {/* The scale of the values, in the gutter: the highest and the lowest drawn. */}
              <text x={PAST.width - 3} y={PAST.top + 7} textAnchor="end" fontSize="10" fill="currentColor">
                {format(chart.high)}
              </text>
              {chart.high > chart.low ? (
                <text x={PAST.width - 3} y={PAST.bottom} textAnchor="end" fontSize="10" fill="currentColor">
                  {format(chart.low)}
                </text>
              ) : null}
            </g>
            {chart.thresholdY !== null && rule ? (
              <g className="text-ink-muted">
                <line x1={PAST.left} x2={plotRight} y1={chart.thresholdY} y2={chart.thresholdY} stroke="currentColor" strokeWidth="1" strokeDasharray="3 3" />
                <text x={plotRight} y={chart.thresholdY > PAST.top + 12 ? chart.thresholdY - 3 : chart.thresholdY + 9} textAnchor="end" fontSize="10" fill="currentColor">
                  threshold, {format(rule.threshold)}
                </text>
              </g>
            ) : null}
            {/* What was forecast first, what was measured over it: the reading is never hidden by the band. */}
            <g className="text-scenario">
              {chart.ranges.map((points, i) => (
                <polygon key={i} points={points} fill="currentColor" fillOpacity="0.24" />
              ))}
              {chart.likely.map((points, i) => (
                <polyline key={i} points={points} fill="none" stroke="currentColor" strokeWidth="1.2" />
              ))}
            </g>
            <g className="text-ink-body">
              {chart.measured.map((points, i) => (
                <polyline key={i} points={points} fill="none" stroke="currentColor" strokeWidth="1.4" />
              ))}
            </g>
            {chart.gaps && scale ? (
              <>
                <g className="text-ink-muted">
                  <line x1={PAST.left} x2={plotRight} y1={chart.gaps.zeroY} y2={chart.gaps.zeroY} stroke="currentColor" strokeWidth="0.6" />
                  {chart.gaps.bars.map((b) => (
                    <rect key={b.x} x={b.x} y={b.y} width={b.width} height={b.height} fill="currentColor" />
                  ))}
                </g>
                <g className="text-ink-faint">
                  <text x={PAST.width - 3} y={PAST.stripTop + 7} textAnchor="end" fontSize="10" fill="currentColor">
                    {scale.top}
                  </text>
                  <text x={PAST.width - 3} y={PAST.stripBottom - 1} textAnchor="end" fontSize="10" fill="currentColor">
                    {scale.bottom}
                  </text>
                </g>
              </>
            ) : null}
          </svg>
          {/* The key, as labels, each in the colour it is drawn in: ink for what was measured, the colour of a model for what it said. */}
          <ul aria-label="Key of the drawing" className="m-0 mt-0.5 flex list-none flex-wrap gap-x-2.5 gap-y-0.5 p-0 text-[12px] text-ink-faint">
            {chart.measured.length > 0 ? (
              <li className="flex items-center gap-1">
                <span aria-hidden="true" className="h-0.5 w-3 bg-current text-ink-body" />
                {PAST_KEY.measured}
              </li>
            ) : null}
            {chart.ranges.length > 0 ? (
              <>
                <li className="flex items-center gap-1">
                  <span aria-hidden="true" className="h-2 w-3 bg-current text-scenario opacity-25" />
                  {PAST_KEY.range}
                </li>
                <li className="flex items-center gap-1">
                  <span aria-hidden="true" className="h-0.5 w-3 bg-current text-scenario" />
                  {PAST_KEY.likely}
                </li>
              </>
            ) : null}
            {chart.gaps ? (
              <li className="flex items-center gap-1">
                <span aria-hidden="true" className="h-2 w-1 bg-current text-ink-muted" />
                {PAST_KEY.gap}
              </li>
            ) : null}
          </ul>
        </>
      ) : null}
      {limits.length > 0 ? (
        <p data-past-limits="true" className="m-0 mt-0.5 text-[12px] leading-relaxed text-ink-faint">
          {limits.join(" ")}
        </p>
      ) : null}
      {figures?.nothing ? <p className="m-0 mt-1 text-[12px] leading-snug text-ink-body">{NOTHING_YET}</p> : null}
      {figures && figures.rows.length > 0 ? (
        <div className="mt-1">
          {figures.rows.map((r) => (
            <div key={r.label} className="flex items-baseline justify-between gap-2 text-[12px]">
              <span className="shrink-0 text-ink-muted">{r.label}</span>
              <span className="min-w-0 text-right tabular-nums text-ink">{r.value}</span>
            </div>
          ))}
        </div>
      ) : null}
      {figures?.bias ? <p className="m-0 text-[12px] leading-snug text-ink-body">{figures.bias}</p> : null}
      {replay && (replay.rows.length > 0 || replay.nothing) ? (
        <div data-past-replay="true" className="mt-1.5 border-t border-line-faint pt-1">
          <p className="m-0 text-[12px] font-medium uppercase tracking-wide text-ink-faint">Seen coming</p>
          {replay.nothing ? <p className="m-0 text-[12px] leading-snug text-ink-body">{replay.nothing}</p> : null}
          {replay.rows.map((r) => (
            <div key={r.label} className="flex items-baseline justify-between gap-2 text-[12px]">
              <span className="shrink-0 text-ink-muted">{r.label}</span>
              <span className="min-w-0 text-right tabular-nums text-ink">{r.value}</span>
            </div>
          ))}
        </div>
      ) : null}
      {past ? (
        <HowToRead about="the comparison with what was measured" className="mt-1">
          {says ? <p>{says}</p> : null}
          {chart?.gaps ? <p>{gapsHow(past)}</p> : null}
          {figures?.nothing ? <p>{figures.nothing}</p> : null}
          <p>{pastHow(past)}</p>
          {replay ? <p>{replay.how}</p> : null}
        </HowToRead>
      ) : null}
    </div>
  );
}

/**
 * What follows from the value aimed at: the formulas of the project that read
 * this forecast, run at this site for that hour.
 *
 * Computed by declared formulas, not said by the model: a box of its own. The
 * figures stay in ink. The one place a colour of the palette speaks is the tag
 * under each figure: `ok` when nothing was assumed, `warn` (the role of a
 * hypothesis) when something was, with what, in the institution's own words.
 *
 * On screen: each figure with its range and its tag, and one line that says
 * they are computed and not forecast. What each figure was computed from, and
 * how the range is obtained, are behind the fold.
 */
function Follows({ held, label, when, measures }: { held: FollowsHeld; label: string; when: string; measures: TwinMetric[] }) {
  const where = (
    <Link href="/studio/manager?view=functions" className="text-brand hover:underline">
      Ontology, Functions
    </Link>
  );
  return (
    <div role="group" aria-label="What follows" className="mt-2 rounded border border-line-soft bg-surface px-2 py-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <p className={LABEL}>What follows</p>
        <span className="shrink-0 text-[12px] text-ink-faint">{when}</span>
      </div>
      {held.state === "reading" ? <p className="m-0 mt-1 text-[12px] text-ink-faint">Computing what follows…</p> : null}
      {held.state === "failed" ? <p className="m-0 mt-1 text-[12px] leading-relaxed text-ink-faint">What follows could not be computed. Nothing stands in for it.</p> : null}
      {held.state === "read" && held.rows.length === 0 ? (
        <>
          {/* A limit a person can lift, with where: it stays on screen. What such a formula is, is behind the fold. */}
          <p className="m-0 mt-1 text-[12px] leading-relaxed text-ink-faint">No formula of this project follows this forecast. One is declared under {where}.</p>
          <HowToRead about="what follows" className="mt-1">
            <p>
              No formula of this project follows this forecast. One is declared under {where}: a formula with a value that reads {label} as a shown model
              forecasts it.
            </p>
          </HowToRead>
        </>
      ) : null}
      {held.state === "read" && held.rows.length > 0 ? (
        <>
          <p className="m-0 mt-0.5 text-[12px] text-ink-faint">Computed by formulas, not forecast by a model.</p>
          <ul className="m-0 mt-0.5 list-none p-0">
            {held.rows.map((r) => {
              const figure = followFigure(r);
              const tag = assumedText(r);
              return (
                <li key={r.key} className="border-b border-line-faint py-1 last:border-0">
                  <div className="flex items-baseline justify-between gap-2 text-[13px]">
                    <span className="min-w-0 text-ink-body">{r.label}</span>
                    {figure ? <span className="shrink-0 font-medium tabular-nums text-ink">{figure}</span> : <span className="shrink-0 text-[12px] text-ink-faint">no figure</span>}
                  </div>
                  {figure ? (
                    <>
                      <span
                        className={cn(
                          "mt-0.5 inline-block rounded-sm border px-1.5 py-px text-[12px] leading-snug",
                          tag.assumed ? "border-warn-line bg-warn-soft text-warn-ink" : "border-ok-line bg-ok-soft text-ok-ink",
                        )}
                      >
                        {tag.text}
                      </span>
                    </>
                  ) : (
                    <p className="m-0 text-[12px] leading-relaxed text-ink-faint">{r.problem ?? "It returned no number."}</p>
                  )}
                </li>
              );
            })}
          </ul>
          <HowToRead about="what follows" className="mt-1">
            <p>
              Computed by formulas of this project, not forecast by a model: each figure is the formula at the likely value, then at the two ends of
              the forecast&rsquo;s range. They are set under {where}.
            </p>
            {/* What each figure was computed from, so that a person can check it: one line per figure that has one. */}
            {held.rows.map((r) => {
              const rests = followFigure(r) ? restsText(r, measures) : null;
              return rests ? (
                <p key={r.key}>
                  <span className="text-ink-muted">{r.label}.</span> {rests}
                </p>
              ) : null;
            })}
          </HowToRead>
        </>
      ) : null}
    </div>
  );
}

/**
 * What may still be done before the forecast peak: the action types of the
 * project that apply here, soonest first, each with when it would be ready if
 * decided now.
 *
 * Declared by the establishment, not said by the model: a box of its own, in
 * no colour of a measure. The order is the delay, not advice.
 *
 * An action that can be ready in time is counted on the forecast at its peak
 * when the server could count it (`counted`): the measure with it and what
 * follows with it, under the same figures as the model gave them. The count is
 * the server's; nothing is computed here. An action that could not be counted
 * says why, and one that would come too late is given no figure: it cannot
 * change this peak.
 *
 * An action that has a figure can be picked: one at a time, and the page draws
 * it on the timeline. What is picked can be recorded as a decision. The page
 * sends no figure: the server counts again, and refuses when the forecast was
 * made again, when the instant has passed, or when the action would no longer
 * be ready. Its refusal is said in its own words. An action already recorded
 * for this peak on this forecast says so and is not picked a second time; on a
 * forecast made since, its figures have changed and it can be retained again.
 *
 * On screen: the peak, the list, the figures, every state and every refusal,
 * that a count is not a run, that nothing is triggered, and each limit a
 * person can lift with where to lift it (no delay declared). How the bars are
 * read, what the count is made of and what recording keeps are behind the fold.
 */
function Levers({
  peak,
  levers,
  counted,
  forecast: f,
  measure,
  picked,
  onPick,
  onRecord,
  decisions,
  now,
}: {
  peak: Peak;
  levers: SiteLevers;
  /** What each action would change at the peak, as the server counted it. Null: not asked for. */
  counted: OptionsHeld | null;
  forecast: ShownForecast;
  measure: { key: string; label: string; unit: TwinMetric["unit"] };
  picked: string | null;
  onPick?: (key: string | null) => void;
  onRecord?: (decision: { metric: string; at: string; action: string; issuedAt: string }) => Promise<unknown>;
  /** The decisions recorded on the forecasts of this measure, most recent first. */
  decisions: ForecastDecision[];
  now: number;
}) {
  const unit = measure.unit;
  const board = levers.state === "read" ? leverBoard(levers.types, peak, now) : null;
  const read = counted && counted.state === "read" ? counted.options : null;
  const before = read?.before ?? null;
  const optionOf = (key: string) => read?.options.find((o) => o.key === key) ?? null;
  const together = read?.together ?? null;
  const nameOf = (key: string) => read?.options.find((o) => o.key === key)?.name ?? key;
  const anyFigure = !!board && !!before && board.rows.some((r) => r.inTime && optionOf(r.key)?.after);
  // Only what can be ready and has a figure can be picked. A pick that no longer is one is not shown as picked.
  // What was already retained for this peak. Recorded on this very forecast, it is not picked again: it would be the same record.
  const decidedOf = (key: string) => decidedFor(decisions, key, peak.point.at);
  const onThisForecast = (d: ForecastDecision) => Date.parse(d.issuedAt) === Date.parse(f.issuedAt);
  const canPick = (r: { key: string; inTime: boolean }) => {
    const decided = decidedOf(r.key);
    return !!onPick && r.inTime && !!before && !!optionOf(r.key)?.after && !(decided && onThisForecast(decided));
  };
  const pickedRow = board?.rows.find((r) => r.key === picked && canPick(r)) ?? null;
  const [recording, setRecording] = useState<Recording>({ state: "idle" });
  // A refusal was about what was picked then: another pick starts again.
  useEffect(() => setRecording({ state: "idle" }), [picked]);
  const peakIso = new Date(peak.point.at).toISOString();
  const record = () => {
    if (!onRecord || !pickedRow) return;
    setRecording({ state: "recording" });
    onRecord({ metric: f.metric, at: peakIso, action: pickedRow.key, issuedAt: f.issuedAt }).then(
      () => setRecording({ state: "idle" }),
      (err) => setRecording(refusalOf(err)),
    );
  };
  const where = (
    <Link href="/studio/manager?view=actionTypes" className="text-brand hover:underline">
      Ontology, Action types
    </Link>
  );
  return (
    <div role="group" aria-label="What may be done before the peak" className="mt-2 rounded border border-line-soft bg-surface px-2 py-1.5">
      <p className={LABEL}>What may be done before the peak</p>
      <p className="m-0 mt-0.5 text-[12px] leading-snug text-ink-body">{peakText(peak, f, unit, now)}</p>
      {levers.state === "reading" ? <p className="m-0 mt-1 text-[12px] text-ink-faint">Reading what may be done…</p> : null}
      {levers.state === "failed" ? <p className="m-0 mt-1 text-[12px] leading-relaxed text-ink-faint">What may be done could not be read. It is listed under {where}.</p> : null}
      {board && levers.types.length === 0 ? (
        <p className="m-0 mt-1 text-[12px] leading-relaxed text-ink-faint">No action type of this project applies at this site. They are set under {where}.</p>
      ) : null}
      {board && levers.types.length > 0 && board.rows.length === 0 ? (
        <>
          {/* A limit a person can lift, with where: it stays on screen. What follows from it is behind the fold. */}
          <p className="m-0 mt-1 text-[12px] leading-relaxed text-ink-faint">No action type of this project declares a delay. Delays are set under {where}.</p>
          <HowToRead about="what may be done" className="mt-1">
            <p>No action type of this project declares a delay, so none can be set against the peak. Delays are set under {where}.</p>
          </HowToRead>
        </>
      ) : null}
      {board && board.rows.length > 0 ? (
        <>
          <p className="m-0 mt-1 text-[12px] font-medium leading-snug text-ink">{countText(board)}</p>
          {counted?.state === "reading" && board.inTime > 0 ? <p className="m-0 mt-1 text-[12px] text-ink-faint">Counting them on the forecast…</p> : null}
          {counted?.state === "failed" && board.inTime > 0 ? (
            <p className="m-0 mt-1 text-[12px] leading-relaxed text-ink-faint">What they would change could not be counted. Nothing stands in for it.</p>
          ) : null}
          {read && !before && board.inTime > 0 ? <p className="m-0 mt-1 text-[12px] leading-relaxed text-ink-faint">{read.problem ?? "Nothing could be counted on this forecast."}</p> : null}
          {before && board.inTime > 0 ? (
            <div role="group" aria-label="As forecast, with no action" className="mt-1 border-t border-line-faint pt-1">
              <p className="m-0 text-[12px] text-ink-muted">As forecast at the peak, with no action</p>
              <Counted lines={countedLines(measure, before, before.follows)} />
            </div>
          ) : null}
          <ul className="m-0 mt-0.5 list-none p-0">
            {board.rows.map((r) => (
              <li key={r.key} className={cn("border-b border-line-faint py-1 last:border-0", pickedRow?.key === r.key && "-mx-1 rounded-sm bg-scenario-soft px-1")}>
                <div className="flex items-baseline justify-between gap-2 text-[13px]">
                  <span className={cn("min-w-0", r.inTime ? "text-ink" : "text-ink-faint")}>{r.name}</span>
                  <span className="shrink-0 text-[12px] text-ink-faint">{r.delay}</span>
                </div>
                <p className={cn("m-0 text-[12px] tabular-nums", r.inTime ? "text-ink-muted" : "text-ink-faint")}>{r.says}</p>
                {/* From now to ready, with the peak marked on the same track. */}
                <div className="relative my-1 h-1 bg-line" aria-hidden="true">
                  <span className={cn("absolute inset-y-0 left-0 min-w-[3px]", r.inTime ? "bg-brand" : "bg-ink-ghost")} style={{ width: `${100 * r.bar}%` }} />
                  <span className="absolute -bottom-[2px] -top-[2px] w-0 border-l-2 border-scenario" style={{ left: `${100 * board.peakAt}%` }} />
                </div>
                {r.inTime && before ? <Option option={optionOf(r.key)} before={before} measure={measure} /> : null}
                {r.approver ? <p className="m-0 text-[12px] text-ink-faint">Can be approved by {r.approver}.</p> : null}
                {decidedOf(r.key) ? (
                  <p className="m-0 text-[12px] leading-relaxed text-scenario">
                    Decided {clockText(Date.parse(decidedOf(r.key)!.decidedAt), now)} for this peak
                    {onThisForecast(decidedOf(r.key)!) ? "." : ", on an earlier forecast."}
                  </p>
                ) : null}
                {canPick(r) ? (
                  <button
                    type="button"
                    aria-pressed={pickedRow?.key === r.key}
                    onClick={() => onPick!(pickedRow?.key === r.key ? null : r.key)}
                    className={cn(
                      "mt-1 rounded border px-1.5 py-0.5 text-[12px]",
                      pickedRow?.key === r.key ? "border-scenario-line bg-surface font-medium text-scenario" : "border-line text-ink-body hover:border-brand",
                    )}
                  >
                    {pickedRow?.key === r.key ? "Picked" : "Pick this action"}
                    <span className="sr-only">: {r.name}</span>
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
          {pickedRow ? (
            <div role="group" aria-label="Decision" className="mt-1 rounded border border-scenario-line bg-scenario-soft px-2 py-1.5">
              <p className="m-0 text-[12px] font-medium text-ink">Picked: {pickedRow.name}</p>
              <p className="m-0 text-[13px] leading-snug text-ink-muted">Not recorded yet.</p>
              {onRecord ? (
                <>
                  <button
                    type="button"
                    disabled={recording.state === "recording"}
                    onClick={record}
                    className="mt-1 rounded bg-brand px-2.5 py-1 text-[13px] font-medium text-inverse hover:bg-brand-deep disabled:opacity-60"
                  >
                    {recording.state === "recording" ? "Recording…" : "Record the decision"}
                  </button>
                  {/* What the button does not do stays beside it. What recording keeps is behind the fold. */}
                  <p className="m-0 mt-1 text-[13px] leading-snug text-ink-muted">Kept and followed here. Nothing is sent to the hospital.</p>
                </>
              ) : null}
            </div>
          ) : null}
          {recording.state === "refused" ? (
            // In ink: in this block red is what a measure crossed, and a refusal crossed nothing.
            <p role="alert" className="m-0 mt-1 text-[12px] leading-relaxed text-ink">
              <span className="font-medium">Not recorded.</span> {recording.says}
              {recording.again ? " The page is reading them again now." : ""}
            </p>
          ) : null}
          {before && together ? (
            <div role="group" aria-label={togetherTitle(together.of)} className="mt-1 border-t border-line pt-1">
              <p className="m-0 text-[12px] font-medium text-ink">{togetherTitle(together.of)}</p>
              <p className="m-0 text-[12px] leading-relaxed text-ink-faint">{namesText(together.of.map(nameOf))}, counted at once.</p>
              <Counted lines={countedLines(measure, together.after, together.follows, before)} />
              {together.assumed.length > 0 ? (
                <span className="mt-0.5 inline-block rounded-sm border border-warn-line bg-warn-soft px-1.5 py-px text-[12px] leading-snug text-warn-ink">
                  Assumed: {together.assumed.join("; ")}
                </span>
              ) : null}
            </div>
          ) : null}
          {board.undated.length > 0 ? (
            <p className="m-0 mt-1 text-[12px] leading-relaxed text-ink-faint">
              No delay declared: {board.undated.join(", ")}. Delays are set under {where}.
            </p>
          ) : null}
          {/* What the figures are, and are not: a limit, said in one line. */}
          <p className="m-0 mt-1 text-[12px] leading-relaxed text-ink-faint">
            {anyFigure
              ? "Counted on the forecast, not a run. No option is ranked."
              : "What an action would change is not counted here."}
          </p>
          <HowToRead about="what may be done" className="mt-1">
            <p>
              Each bar runs from now to when the action would be ready; the mark is the peak. The list is set under {where}.
              {anyFigure
                ? ` The figures under an action are a count on the forecast at its peak, not a run: its size is added to, or taken from, the measure of the site it names, and the formulas that follow the forecast are run again. What ${measure.label} is counted over is taken as last read. Nothing is simulated, and no option is ranked.`
                : ""}
            </p>
            {board.undated.length > 0 && before ? (
              <p>No delay declared: {board.undated.join(", ")}. Nothing says they would be in place at the peak, so they are not counted on it.</p>
            ) : null}
            {pickedRow ? <p>{pickedRow.says}. Drawn on the timeline from when it would be ready to the peak. Picked is not recorded.</p> : null}
            {pickedRow && onRecord ? (
              <p>
                Recording keeps this action, the forecast it was picked on and the figures as the server counts them again, with who decided and when.
                {pickedRow.approver ? ` It can be approved by ${pickedRow.approver}.` : ""} Nothing is triggered in the establishment&apos;s systems.
              </p>
            ) : null}
          </HowToRead>
        </>
      ) : null}
    </div>
  );
}

/**
 * The decisions recorded on the forecasts of one measure: what a person
 * retained, what was expected of it then, and, once the instant it was taken
 * for has come, what the twin held of the measure. The two are set side by
 * side and never subtracted: a change measured after a decision is not its
 * effect.
 *
 * `apart`: no forecast of the measure is on screen, so the box stands alone
 * and says so.
 *
 * On screen: each decision with what was expected and what was measured, or
 * why nothing was, and that recording one triggered nothing. What the list
 * is, and why a reading is set beside what was expected and never subtracted
 * from it, are behind the fold: said once, not under each decision.
 */
function Decisions({ decisions, label, now, onDone, apart = false }: { decisions: ForecastDecision[]; label: string; now: number; onDone?: (decision: ForecastDecision) => void; apart?: boolean }) {
  const shown = decisions.slice(0, DECISIONS_SHOWN);
  const measured = shown.some((d) => d.measured !== null && d.measured.value !== null);
  return (
    <div role="group" aria-label={`Decisions recorded on the forecast of ${label}`} className={cn("rounded border border-line-soft bg-surface px-2 py-1.5", !apart && "mt-2")}>
      <p className={LABEL}>Decisions recorded</p>
      {apart ? <p className="m-0 mt-0.5 text-[12px] leading-relaxed text-ink-faint">Taken on a forecast of {label}. No forecast of it is shown now.</p> : null}
      <ul className="m-0 list-none p-0">
        {shown.map((d) => (
          <li key={d.id} className="border-b border-line-faint py-2 last:border-0">
            <p className="m-0 mb-1 text-[14px] font-semibold text-ink">{d.action.name}</p>
            <DecisionSteps steps={decisionSteps([d], now, { amongOthers: decisions.some((o) => o.id !== d.id && o.aimedAt === d.aimedAt) })} />
            {d.counted.option.assumed.length > 0 ? (
              <span className="mt-1 inline-block rounded-sm border border-warn-line bg-warn-soft px-1.5 py-px text-[13px] leading-snug text-warn-ink">Assumed: {d.counted.option.assumed.join("; ")}</span>
            ) : null}
            {d.note ? <p className="m-0 mt-1 text-[13px] leading-snug text-ink-muted">Note: {d.note}</p> : null}
            {/* Whether it was carried out is a person's to say, once it could have been. */}
            {onDone && !d.counted.option.adds && Date.parse(d.readyAt) <= now ? (
              <button type="button" onClick={() => onDone(d)} className="mt-1 block rounded border border-line px-2 py-1 text-[13px] text-ink hover:border-brand">
                It was done: note it
                <span className="sr-only">, {d.action.name}</span>
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {decisions.length > shown.length ? <p className="m-0 mt-1 text-[12px] leading-relaxed text-ink-faint">Only the latest {DECISIONS_SHOWN} are listed here.</p> : null}
      {/* A recorded decision is not an order given, and a reading set beside what was expected is not its effect: both stay on screen. */}
      <p className="m-0 mt-1 text-[13px] leading-snug text-ink-muted">
        Nothing was sent to the hospital.{measured ? ` ${NOT_ITS_EFFECT}` : ""}
      </p>
      <HowToRead about="the decisions recorded" className="mt-0.5">
        <p>What a person decided, counted on a forecast and not run. Whether it was started is not known here: no step is marked done but the decision and the measure.</p>
        <p>Each is counted alone. What several change together is counted in Scenario mode, before deciding.</p>
        {measured ? <p>{BESIDE_NOT_SUBTRACTED}</p> : null}
      </HowToRead>
    </div>
  );
}

/** The lines of one count: the forecast measure, then what follows from it. */
function Counted({ lines }: { lines: CountedLine[] }) {
  return (
    <div>
      {lines.map((l) => (
        <p key={l.key} className="m-0 flex items-baseline justify-between gap-2 text-[12px]">
          <span className="min-w-0 text-ink-muted">{l.label}</span>
          {l.figure ? (
            <span className={cn("shrink-0 tabular-nums", l.unchanged ? "text-ink-faint" : "font-medium text-ink")}>
              {l.figure}
              {l.unchanged ? " · unchanged" : ""}
            </span>
          ) : (
            <span className="min-w-0 text-right text-[12px] text-ink-faint">{l.problem}</span>
          )}
        </p>
      ))}
    </div>
  );
}

/**
 * One action counted on the forecast at its peak: what it changes, the
 * measure with it, what follows with it, and where its size comes from. An
 * action the server could not count says why instead.
 */
function Option({
  option: o,
  before,
  measure,
}: {
  option: ForecastOptions["options"][number] | null;
  before: NonNullable<ForecastOptions["before"]>;
  measure: { key: string; label: string; unit: TwinMetric["unit"] };
}) {
  // The server lists what applies at the unit; a type it did not list is said so, never given a figure.
  if (!o) return <p className="m-0 text-[12px] leading-relaxed text-ink-faint">Not counted on the forecast: the count did not list it for this site.</p>;
  if (!o.after) return <p className="m-0 text-[12px] leading-relaxed text-ink-faint">Not counted on the forecast. {o.problem}</p>;
  const tag = optionTag(o);
  const change = changeText(o);
  return (
    <div role="group" aria-label={`${o.name}, counted on the forecast`} className="mb-0.5">
      <p className="m-0 text-[12px] text-ink-muted">Counted on the forecast{change ? ` · ${change}` : ""}</p>
      <Counted lines={countedLines(measure, o.after, o.follows, before)} />
      <span
        className={cn("mt-0.5 inline-block rounded-sm border px-1.5 py-px text-[12px] leading-snug", tag.assumed ? "border-warn-line bg-warn-soft text-warn-ink" : "border-ok-line bg-ok-soft text-ok-ink")}
      >
        {tag.text}
      </span>
      <PastUsesChip uses={o.past} className="mt-0.5" />
    </div>
  );
}

/** Where the value stands against its threshold: one scale, one mark. */
function Gauge({ value, rule, band }: { value: number; rule: BandRule; band: string }) {
  const scale = Math.max(rule.threshold * 1.5, value * 1.15, 1);
  return (
    <div className="relative my-1.5 h-1.5 bg-line" aria-hidden="true">
      <span
        className={cn("absolute inset-y-0 left-0", band === "over" ? "bg-danger" : band === "near" ? "bg-warn" : "bg-ink-muted")}
        style={{ width: `${Math.min(100, (100 * Math.max(0, value)) / scale)}%` }}
      />
      <span className="absolute -bottom-[3px] -top-[3px] w-0.5 bg-ink" style={{ left: `${(100 * rule.threshold) / scale}%` }} />
    </div>
  );
}

function Section({
  title,
  meta,
  open,
  onToggle,
  children,
}: {
  title: string;
  meta?: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section className="border-t border-line-soft">
      <button type="button" onClick={onToggle} aria-expanded={open} className="group flex w-full items-baseline gap-2 pb-1 pt-2 text-left">
        <span className={cn(LABEL, "group-hover:text-ink")}>{title}</span>
        {meta ? <span className="ml-auto text-[12px] text-ink-faint">{meta}</span> : null}
        <ChevronDown
          className={cn("h-3 w-3 shrink-0 self-center text-ink-faint transition-transform group-hover:text-ink", !meta && "ml-auto", !open && "-rotate-90")}
          aria-hidden="true"
        />
      </button>
      {open ? <div className="pb-2.5">{children}</div> : null}
    </section>
  );
}

/** One figure the site reports: its value, and how far it moved. The change has no colour. */
function Row({ line, since, listAge, danger }: { line: ReportLine; since: string | null; listAge: string | null; danger: boolean }) {
  const c = line.change;
  return (
    <div className="border-b border-line-faint py-1 last:border-0">
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-baseline gap-x-2 text-[13px]">
        <span className="min-w-0 text-ink-faint">
          {line.label}
          {line.about.length > 0 ? <span className="text-ink-faint"> · {line.about.join(", ")}</span> : null}
        </span>
        <span className={cn("font-medium tabular-nums", line.text === null ? "text-ink-faint" : danger ? "text-danger" : "text-ink")}>
          {line.text ?? "no value"}
        </span>
        <span className="min-w-[58px] whitespace-nowrap text-right font-mono text-[12px] text-ink-muted" title={c?.says}>
          {c ? (c.since && c.since !== since ? `${c.text} · ${c.since}` : c.text) : ""}
        </span>
      </div>
      {line.age && line.age !== listAge ? <p className="m-0 text-[12px] text-ink-faint">{line.age}</p> : null}
      {line.withheld ? <p className="m-0 text-[12px] leading-relaxed text-ink-faint">{line.withheld}</p> : null}
    </div>
  );
}

function Fact({ label, value, title, danger }: { label: string; value: string; title?: string; danger?: boolean }) {
  return (
    <div title={title} className="flex items-center justify-between gap-2 border-b border-line-faint py-1 text-[13px] last:border-0">
      <span className="min-w-0 truncate text-ink-faint">{label}</span>
      <span className={cn("shrink-0 font-medium", danger ? "text-danger" : "text-ink")}>{value}</span>
    </div>
  );
}

/**
 * What the twin kept of the painted measure: a staircase, each value holding
 * until the next reading kept, and what the history can and cannot say.
 */
function Kept({ state, format, label }: { state: HistoryState; format: (v: number) => string; label: string }) {
  if (state.state === "not_kept") {
    return <p className="m-0 text-[12px] leading-relaxed text-ink-faint">This count is computed on the spot and is not kept over time.</p>;
  }
  if (state.state === "reading") return <p className="m-0 text-[12px] text-ink-faint">Reading what was kept…</p>;
  if (state.state === "failed") {
    return <p className="m-0 text-[12px] leading-relaxed text-ink-faint">The history of this value could not be read.</p>;
  }
  const h = state.history;
  const view = historyView(h, format);
  return (
    <>
      {view.segments.length > 0 ? (
        <div className="flex items-stretch gap-2">
          <svg
            viewBox={`0 0 ${BOX.width} ${BOX.height}`}
            preserveAspectRatio="none"
            role="img"
            aria-label={`${label} over the last ${windowLabel(h.hours)}: ${view.lines[0] ?? ""}`}
            className="h-12 min-w-0 flex-1 border border-line bg-surface text-brand"
          >
            {view.segments.map((points, i) => (
              <polyline key={i} points={points} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
            ))}
          </svg>
          {view.high !== null && view.low !== null && view.high > view.low ? (
            <div className="flex flex-col justify-between text-[12px] tabular-nums text-ink-faint">
              <span>{format(view.high)}</span>
              <span>{format(view.low)}</span>
            </div>
          ) : null}
        </div>
      ) : null}
      <p className="m-0 mt-1 text-[12px] text-ink-faint">Last {windowLabel(h.hours)}.</p>
      {view.lines.map((line) => (
        <p key={line} className="m-0 text-[12px] leading-relaxed text-ink-faint">
          {line}
        </p>
      ))}
    </>
  );
}
