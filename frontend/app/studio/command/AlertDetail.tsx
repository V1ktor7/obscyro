"use client";

/**
 * One alert, opened in the explorer of the network map.
 *
 * The list of alerts points at a site. Opened, an alert gives its own account
 * in four folds a person reads in order: what is measured now, what a shown
 * model forecasts ahead, where there is room around it at that hour, and what
 * the establishment declared it can do before the peak.
 *
 * It reads and words; it decides nothing. The room around is counted by the
 * server (A19) and so is what each action would change (A16): no figure is
 * made here. An action picked here is the pick the site's panel and the
 * timeline already follow; recording the decision stays in the site's panel,
 * where each figure is given with its range. Acknowledging an alert and its
 * thresholds stay on the Response page.
 *
 * What it reads around the site, and the transfer picked, it also hands to the
 * page (`onMap`), which draws them where those units are.
 *
 * An alert raised ahead (`raisedAhead`) opens here too, with the same four folds:
 * nothing was measured past the threshold yet, and its heading says so. It is
 * the one alert a person can dismiss from this page, since it has no signal on
 * the Response page to be handled from.
 */

import Link from "next/link";
import { ArrowLeft, ChevronDown, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import type { FeedAhead, TwinAlert } from "@/lib/platform-api";

import { situationHref } from "../alert-feed-state";
import type { ForecastAround, ForecastDecision, ForecastOptions, ShownForecast } from "../forecast-models-api";
import { formatMetricValue } from "../twin-ui";
import {
  aheadHead,
  aheadSummary,
  aheadText,
  aroundKey,
  aroundOnMap,
  aroundRows,
  aroundSummary,
  instantText,
  nowSaid,
  openedText,
  optionCards,
  togetherSaid,
  type AroundHeld,
  type AroundOnMap,
  zText,
} from "./alert-detail";
import { optionsKey, type OptionsHeld } from "./forecast-options";
import { madeText, rangeText } from "./site-forecast";
import { leverBoard, peakAhead, type SiteLevers } from "./site-levers";
import type { BandRule } from "./site-metric";
import { Hint } from "../Hint";
import { calmLead } from "./network-overview";

type Unit = "percent" | "ratio" | "count" | "number" | "hours";

const SEVERITY: Record<string, string> = {
  critical: "border-danger-line bg-danger-soft text-danger-ink",
  warn: "border-warn-line bg-warn-soft text-warn-ink",
  info: "border-brand-line bg-brand-soft text-brand-deep",
};

const CHIP: Record<"ready" | "later" | "late", string> = {
  ready: "border-ok-line bg-ok-soft text-ok-ink",
  later: "border-warn-line bg-warn-soft text-warn-ink",
  late: "border-line text-ink-faint",
};

const NOTE = "m-0 text-[12px] leading-relaxed text-ink-faint";

type FoldId = "now" | "ahead" | "around" | "options";

export default function AlertDetail({
  alert,
  raisedAhead = null,
  onDismiss,
  env,
  measure,
  valueNow,
  rule,
  unitRead,
  forecastsRead,
  forecast,
  readAround,
  levers,
  readOptions,
  only = null,
  decisions = [],
  picked,
  onPick,
  onMap,
  onBack,
  now = Date.now(),
}: {
  alert: TwinAlert;
  /** Set when the alert was raised ahead: what a shown model forecast, in place of a measured crossing. */
  raisedAhead?: FeedAhead | null;
  /** Dismiss the alert raised ahead: a person says it was seen. Without it, no button is shown. */
  onDismiss?: () => Promise<void>;
  env: string | null;
  /** The measure the alert reads, in the twin's words. */
  measure: { key: string; label: string; unit: Unit };
  /** The measure at the alert's site, as the page last read it. */
  valueNow: number | null;
  /** The rule that watches the measure: what makes a forecast a shortage. */
  rule: BandRule | null;
  /** False when the site on the map counts several units: forecasts are kept unit by unit, and none is read for one alone. */
  unitRead: boolean;
  /** False while the forecasts of the unit are still being read. */
  forecastsRead: boolean;
  /** The forecast a screen may show of the measure at the unit (C6), or null. */
  forecast: ShownForecast | null;
  /** Where there is room around the unit, counted on the server (A19). `at` is null when it is asked about now. */
  readAround?: (metric: string, at: string | null) => Promise<ForecastAround>;
  /** What the establishment can do at this site (A14). */
  levers?: SiteLevers;
  /** What each action would change at the peak, counted on the server (A16). `only` restricts the list to the action types named. */
  readOptions?: (metric: string, at: string, only?: readonly string[]) => Promise<ForecastOptions>;
  /** The action types the rule of this alert names: those are listed, and no other. Null: every type that applies. */
  only?: readonly string[] | null;
  /** The decisions already recorded on the forecasts of this measure at the unit. */
  decisions?: ForecastDecision[];
  /** The action picked for this measure, if any: the pick the site's panel and the timeline follow. */
  picked: string | null;
  onPick?: (key: string | null) => void;
  /** Told what to draw on the map for this alert: the units around, and the transfer picked. Null when the alert closes. */
  onMap?: (said: AroundOnMap | null) => void;
  onBack: () => void;
  now?: number;
}) {
  // Raised ahead, the forecast is what the alert is about: its fold is the one opened.
  const [open, setOpen] = useState<Record<FoldId, boolean>>({ now: !raisedAhead, ahead: !!raisedAhead, around: false, options: true });
  const [dismissing, setDismissing] = useState<"no" | "busy" | "failed">("no");
  const head = raisedAhead ? aheadHead(raisedAhead, measure.unit, now) : null;
  const toggle = (id: FoldId) => setOpen((o) => ({ ...o, [id]: !o[id] }));

  const unit = measure.unit;
  const peak = forecast ? peakAhead(forecast, rule, now) : null;
  const peakAt = peak ? peak.point.at : null;
  const when = instantText(peakAt, forecast?.step ?? "hour", now);
  const issuedAt = forecast?.issuedAt ?? null;

  // Where there is room around: asked for the hour of the peak, or about now when no shortage is forecast.
  const [aroundHeld, setAroundHeld] = useState<AroundHeld | null>(null);
  const wantAround = !!readAround && unitRead && forecastsRead;
  const keyAround = aroundKey(alert.unitInstanceId, measure.key, peakAt, issuedAt);
  useEffect(() => {
    if (!readAround || !wantAround) return;
    let cancelled = false;
    setAroundHeld((held) => (held && held.key === keyAround ? held : { key: keyAround, state: "reading" }));
    readAround(measure.key, peakAt === null ? null : new Date(peakAt).toISOString()).then(
      (around) => !cancelled && setAroundHeld({ key: keyAround, state: "read", around }),
      () => !cancelled && setAroundHeld({ key: keyAround, state: "failed" }),
    );
    return () => {
      cancelled = true;
    };
  }, [readAround, wantAround, keyAround, measure.key, peakAt]);
  // An answer for another unit, another hour or a forecast made before this one is not shown under this one.
  const around: AroundHeld | null = wantAround ? (aroundHeld && aroundHeld.key === keyAround ? aroundHeld : { key: keyAround, state: "reading" }) : null;
  const aroundRead = around?.state === "read" ? around.around : null;

  // What each action would change at the peak: asked only once an action declares a delay, as the site's panel does.
  // The rule of the alert may name the action types to list: the others are not shown here. The site's own panel lists them all.
  const onlyKey = only ? only.join(",") : null;
  const listedTypes = useMemo(() => {
    if (levers?.state !== "read") return [];
    const named = onlyKey === null ? null : new Set(onlyKey.split(","));
    return named ? levers.types.filter((t) => named.has(t.key)) : levers.types;
  }, [levers, onlyKey]);
  const board = peak && levers?.state === "read" ? leverBoard(listedTypes, peak, now) : null;
  const wantOptions = !!readOptions && unitRead && peakAt !== null && !!board && board.rows.length > 0;
  const keyOptions = peakAt !== null && issuedAt ? `${optionsKey(measure.key, peakAt, issuedAt)}${onlyKey === null ? "" : `|only:${onlyKey}`}` : "";
  const [optionsHeld, setOptionsHeld] = useState<OptionsHeld | null>(null);
  useEffect(() => {
    if (!readOptions || !wantOptions || peakAt === null) return;
    let cancelled = false;
    setOptionsHeld((held) => (held && held.key === keyOptions ? held : { key: keyOptions, state: "reading" }));
    const at = new Date(peakAt).toISOString();
    (onlyKey === null ? readOptions(measure.key, at) : readOptions(measure.key, at, onlyKey.split(","))).then(
      (options) => !cancelled && setOptionsHeld({ key: keyOptions, state: "read", options }),
      () => !cancelled && setOptionsHeld({ key: keyOptions, state: "failed" }),
    );
    return () => {
      cancelled = true;
    };
  }, [readOptions, wantOptions, keyOptions, measure.key, peakAt, onlyKey]);
  const counted: OptionsHeld | null = wantOptions ? (optionsHeld && optionsHeld.key === keyOptions ? optionsHeld : { key: keyOptions, state: "reading" }) : null;
  const options = counted?.state === "read" ? counted.options : null;

  const said = nowSaid({ value: valueNow, unit, here: aroundRead?.here ?? null });
  const ahead = aheadSummary({ forecast, peak, unit, now });
  const aroundSaid = aroundRead ? aroundSummary(aroundRead, when) : null;
  const cards =
    board && forecast && peakAt !== null
      ? optionCards({ board, options, decisions, forecast, peakAt, unit, when, canPick: !!onPick })
      : [];
  const pickedCard = cards.find((c) => c.key === picked && c.canPick) ?? null;
  const together = togetherSaid(options, unit, when);

  // The same account, for the map: a tag under each unit around, and the line of the transfer picked.
  const pickedKey = pickedCard?.key ?? null;
  const onMapSaid = useMemo(
    () => aroundOnMap({ unitId: alert.unitInstanceId, around: aroundRead, unit, when, picked: pickedKey ? (options?.options.find((o) => o.key === pickedKey) ?? null) : null }),
    [alert.unitInstanceId, aroundRead, unit, when, pickedKey, options],
  );
  useEffect(() => {
    onMap?.(onMapSaid);
  }, [onMap, onMapSaid]);
  // Closed, the alert leaves nothing on the map.
  useEffect(() => () => onMap?.(null), [onMap]);
  const several = "The site on the map counts several units, and a forecast is kept unit by unit: none is read for this one alone.";
  const where = (
    <Link href="/studio/manager?view=actionTypes" className="text-brand hover:underline">
      Ontology, Action types
    </Link>
  );
  const whereRules = (
    <Link href="/studio/manager?view=rules" className="text-brand hover:underline">
      Ontology, Rules
    </Link>
  );
  const named = only ? `${only.length} ${only.length === 1 ? "action type" : "action types"}` : "";

  return (
    <section aria-label={`Alert: ${alert.message}`} className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="flex items-start gap-2 px-2.5 pb-2 pt-2.5">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to all alerts"
          title="Back to all alerts"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-brand-line bg-brand-soft text-brand-deep hover:border-brand"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </button>
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="m-0 text-[14px] font-semibold leading-snug text-ink">{calmLead(alert.message)}</h2>
          {head ? (
            <>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-muted">
                <span className="rounded-sm border border-scenario-line bg-scenario-soft px-1.5 py-px text-[12px] font-semibold uppercase text-scenario">Raised ahead</span>
                <span>{head.raised}</span>
              </div>
              <p className="m-0 text-[13px] leading-snug tabular-nums text-scenario">
                {head.crosses}: {head.value}
              </p>
              <p className={NOTE}>
                {head.by}. A forecast, not a measurement: “{measure.label}” has not passed the threshold. The rule that raised it is {alert.severity}.
              </p>
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-muted">
              <span>{openedText(alert, measure.label, now)}</span>
              <span className={cn("rounded-sm border px-1.5 py-px text-[12px] font-semibold uppercase", SEVERITY[alert.severity] ?? "border-line text-ink-muted")}>{alert.calm ? "calm" : alert.severity}</span>
            </div>
          )}
        </div>
      </div>

      <Fold title="Now · measured" open={open.now} onToggle={() => toggle("now")}>
        <p className="m-0 text-[13px] tabular-nums text-ink">
          {said.value ?? "No reading of it at this site"}
          {said.value && alert.usual ? <span className="text-ink-muted"> · usually {formatMetricValue(alert.usual.value, unit)}, {zText(alert.usual.z)}</span> : null}
          {said.value && rule && !alert.usual ? <span className="text-ink-muted"> · threshold {formatMetricValue(rule.threshold, unit)}</span> : null}
        </p>
        {said.read || said.over ? <p className="m-0 text-[12px] leading-snug text-ink-muted">{[said.read, said.over].filter(Boolean).join(" · ")}</p> : null}
        {alert.recommendation ? <p className="m-0 mt-1 text-[12px] leading-snug text-ink-body">{alert.recommendation}</p> : null}
      </Fold>

      <Fold title="Ahead · forecast" summary={unitRead && forecastsRead ? ahead.text : null} tone={ahead.past ? "forecast" : "plain"} open={open.ahead} onToggle={() => toggle("ahead")}>
        {!unitRead ? (
          <p className={NOTE}>{several}</p>
        ) : !forecastsRead ? (
          <p className={NOTE}>Reading the forecast…</p>
        ) : !forecast ? (
          <p className={NOTE}>No shown model forecasts “{measure.label}” at this unit. A model is shown once it has done better than the two simple rules, under Models.</p>
        ) : (
          <>
            <p className="m-0 text-[12px] font-medium uppercase tracking-[0.12em] text-scenario">Forecast · not a measurement</p>
            {peak ? (
              <div className="mt-0.5 flex items-baseline justify-between gap-2 text-[13px]">
                <span className="min-w-0 text-ink-muted">
                  Likely {peak.atTheEnd ? "at its last step" : "at its peak"}, {when}
                  {aheadText(peak) ? `, ${aheadText(peak)}` : ""}
                </span>
                <span className="shrink-0 font-medium tabular-nums text-ink">
                  {formatMetricValue(peak.point.likely, unit)} · {rangeText(peak.point, unit)}
                </span>
              </div>
            ) : (
              <p className="m-0 mt-0.5 text-[13px] leading-snug text-ink-body">
                {rule ? "Its likely value stays under the threshold over all it forecasts: no shortage is forecast." : "No alert rule watches this measure, so nothing says when a forecast is a shortage."}
              </p>
            )}
            <p className={cn(NOTE, "mt-1")}>{madeText(forecast)}</p>
          </>
        )}
      </Fold>

      <Fold title="Around it" summary={aroundSaid?.text ?? null} tone={aroundSaid?.room ? "room" : "plain"} open={open.around} onToggle={() => toggle("around")}>
        {!unitRead ? (
          <p className={NOTE}>{several}</p>
        ) : !around || around.state === "reading" ? (
          <p className={NOTE}>Reading what is around…</p>
        ) : around.state === "failed" ? (
          <p className={NOTE}>What is around could not be read. Nothing stands in for it.</p>
        ) : !around.around.placed ? (
          <p className={NOTE}>This unit has no place on the map, so the units near it cannot be named.</p>
        ) : around.around.units.length === 0 ? (
          <p className={NOTE}>No other unit on the map reports “{measure.label}”.</p>
        ) : (
          <>
            <ul className="m-0 list-none p-0">
              {aroundRows(around.around, unit, when).map((r) => (
                <li key={r.id} className="border-b border-line-faint py-1 last:border-0">
                  <div className="flex items-baseline justify-between gap-2 text-[13px]">
                    <span className="min-w-0 text-ink">{r.name}</span>
                    <span className="shrink-0 text-[12px] tabular-nums text-ink-faint">{r.km}</span>
                  </div>
                  <p className="m-0 text-[12px] tabular-nums">
                    {r.value ? <span className={r.on === "forecast" ? "text-scenario" : "text-ink-body"}>{r.value}</span> : <span className="text-ink-faint">no value</span>}
                    {r.room ? <span className={r.hasRoom ? "text-ok-ink" : "text-ink-muted"}> · {r.room}</span> : null}
                    {r.on === "measured" && r.room ? <span className="text-ink-faint"> · read, not forecast</span> : null}
                  </p>
                  {r.why ? <p className={NOTE}>{r.why}</p> : null}
                </li>
              ))}
            </ul>
            <><p className={cn(NOTE, "mt-1")}>
              The {around.around.units.length} nearest that report it, in a straight line: a reading order, not where to send anyone.</p><Hint label="How the room is read"> Room is whole units before what “{measure.label}” is counted over is full; that is
              read as it stands now, since nothing forecasts it. Each is tagged on the map.
            </Hint></>
          </>
        )}
      </Fold>

      <Fold title="Response options" open={open.options} onToggle={() => toggle("options")}>
        {!unitRead ? (
          <p className={NOTE}>{several}</p>
        ) : !forecastsRead ? (
          <p className={NOTE}>Reading the forecast…</p>
        ) : !peak ? (
          <p className={NOTE}>
            {forecast ? "No shortage is forecast at this unit: there is no peak to set an action against." : "Without a forecast there is no peak to set an action against."} What the establishment can do is listed under{" "}
            {where}.
          </p>
        ) : !levers || levers.state === "reading" ? (
          <p className={NOTE}>Reading what may be done…</p>
        ) : levers.state === "failed" ? (
          <p className={NOTE}>What may be done could not be read. It is listed under {where}.</p>
        ) : levers.types.length === 0 ? (
          <p className={NOTE}>No action type of this project applies at this site. They are set under {where}.</p>
        ) : only && listedTypes.length === 0 ? (
          <p className={NOTE}>
            The rule of this alert names {named} to list, and {only.length === 1 ? "it does not apply" : "none of them applies"} at this site. The list is set under {whereRules}.
          </p>
        ) : cards.length === 0 ? (
          <p className={NOTE}>No action type declares a delay. Delays are set under {where}.</p>
        ) : (
          <>
            {only ? (
              <p className={NOTE}>
                The rule of this alert names {named} to list: no other is shown here. The list is set under {whereRules}.
              </p>
            ) : null}
            {counted?.state === "reading" ? <p className={NOTE}>Counting them on the forecast…</p> : null}
            {counted?.state === "failed" ? <p className={NOTE}>What they would change could not be counted. Nothing stands in for it.</p> : null}
            {options && !options.before ? <p className={NOTE}>{options.problem ?? "Nothing could be counted on this forecast."}</p> : null}
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {cards.map((c) => {
                const on = pickedCard?.key === c.key;
                const body = (
                  <>
                    <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                      <span className={cn("min-w-0 text-[13px] font-semibold", c.tone === "late" ? "text-ink-faint" : "text-ink")}>{c.name}</span>
                      <span className={cn("shrink-0 rounded-sm border px-1.5 py-px text-[12px] font-semibold", CHIP[c.tone])}>{c.chip}</span>
                    </span>
                    {c.sent ? <span className="block text-[12px] leading-snug tabular-nums text-ink-body">{c.sent}</span> : null}
                    {c.counted ? <span className="block text-[14px] font-medium leading-snug tabular-nums text-ink">{c.counted}</span> : null}
                    {c.says ? <span className="block text-[12px] leading-snug text-ink-faint">{c.says}</span> : null}
                    {c.decided ? <span className="block text-[12px] text-scenario">Already decided for this peak.</span> : null}
                  </>
                );
                return (
                  <li key={c.key}>
                    {c.canPick ? (
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => onPick!(on ? null : c.key)}
                        className={cn("flex w-full flex-col gap-1 rounded border bg-canvas px-2 py-1.5 text-left", on ? "border-2 border-scenario" : "border-line-strong hover:border-brand")}
                      >
                        {body}
                      </button>
                    ) : (
                      <div className="flex flex-col gap-1 rounded border border-line-soft bg-canvas px-2 py-1.5">{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
            {together ? <p className="m-0 mt-1.5 text-[12px] leading-snug text-ink-muted">{together} No option is ranked.</p> : null}
            {board && board.undated.length > 0 ? <p className={cn(NOTE, "mt-1")}>No delay declared: {board.undated.join(", ")}.</p> : null}
            <><p className={cn(NOTE, "mt-1")}>
              A count on the forecast at its peak, not a run.</p><Hint label="What the count is"> {cards.some((c) => c.sent) ? "A transfer is counted to the nearest unit with room: where patients go is for a person to decide. " : ""}
              {pickedCard ? `“${pickedCard.name}” is picked: it is drawn on the timeline${pickedCard.sent ? " and on the map" : ""}, and not recorded. ` : ""}A decision is recorded in the site&apos;s panel, where each
              figure is given with its range.
            </Hint></>
          </>
        )}
      </Fold>

      {raisedAhead && onDismiss ? (
        <div className="mt-auto flex flex-col gap-1 border-t border-line-soft px-2.5 py-2">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={dismissing === "busy"}
              onClick={() => {
                setDismissing("busy");
                onDismiss().then(
                  () => setDismissing("no"),
                  () => setDismissing("failed"),
                );
              }}
              className="rounded border border-line-strong px-2 py-1 text-[13px] font-medium text-ink-body hover:border-brand hover:text-ink disabled:opacity-50"
            >
              {dismissing === "busy" ? "Dismissing…" : "Dismiss this alert"}
            </button>
            <Link href={situationHref({ unit: alert.unitInstanceId }, env)} className="text-[12px] text-brand hover:underline">
              Situation
            </Link>
          </div>
          {dismissing === "failed" ? <p className="m-0 text-[12px] leading-snug text-danger-ink">It could not be dismissed. It is still open.</p> : null}
          <Hint label="What dismissing does">Dismissed, it stays quiet for as long as the forecast passes the threshold. If the measure then passes it, its own alert opens all the same.</Hint>
        </div>
      ) : (
        <div className="mt-auto flex justify-end border-t border-line-soft px-2.5 py-1.5">
          {/* An alert raised ahead is not a measured alert: its card is read from its unit alone. */}
          <Link href={situationHref(raisedAhead ? { unit: alert.unitInstanceId } : { unit: alert.unitInstanceId, alert: alert.id }, env)} className="text-[12px] text-brand hover:underline">
            Situation
          </Link>
        </div>
      )}
    </section>
  );
}

/** One fold of the detail: a heading that says the gist without being opened, and what it holds. */
function Fold({
  title,
  summary = null,
  tone = "plain",
  open,
  onToggle,
  children,
}: {
  title: string;
  summary?: string | null;
  /** `forecast`: what a model said. `room`: there is room. Plain otherwise. */
  tone?: "plain" | "forecast" | "room";
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const Icon = open ? ChevronDown : ChevronRight;
  return (
    <div className="border-t border-line-soft">
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-[34px] w-full items-center gap-2 bg-canvas-raised px-2.5 text-left text-[13px] font-semibold text-ink hover:bg-surface-hover">
        <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span className="min-w-0">{title}</span>
        {summary ? (
          <span className={cn("ml-auto shrink-0 text-[12px] font-normal tabular-nums", tone === "forecast" ? "text-scenario" : tone === "room" ? "text-ok-ink" : "text-ink-faint")}>{summary}</span>
        ) : null}
      </button>
      {open ? <div className="flex flex-col gap-0.5 px-2.5 pb-2.5 pt-2">{children}</div> : null}
    </div>
  );
}
