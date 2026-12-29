"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";

import type { ForecastDecision, ShownForecast } from "../forecast-models-api";
import type { EstimateAnswer, PastAction } from "../past-actions-api";
import type { SupplyRead } from "../supplies-api";
import { formatMetricValue } from "../twin-ui";
import { OPTIONS_SHOWN, followedNow, fromTo, inPlaceSince, inSentence, notedFor, optionRows, stageOf, type OptionRow, type Stage } from "./decide-now";
import { dragged } from "./drag";
import { NOT_ITS_EFFECT, decisionSteps, refusalOf, type Recording } from "./forecast-decisions";
import type { OptionsHeld } from "./forecast-options";
import { changeSaid, rangeSaid, verdictSaid } from "./past-actions";
import { clockText, type Peak, type SiteLevers } from "./site-levers";

/**
 * What a person has to do at a site now: decide before a forecast peak, follow
 * what was decided, close it once the peak was measured. One step at a time,
 * one main button per step. Everything that explains is in the details of the
 * panel; what stays here is what a person needs to act, and each limit that
 * changes the act: a figure is a count on a forecast, what is assumed is said,
 * and nothing is sent to the hospital.
 */

type Unit = "percent" | "ratio" | "count" | "number" | "hours";
const MAIN = "h-10 w-full rounded-full bg-brand px-4 text-[14px] text-inverse hover:bg-brand-deep disabled:bg-surface-hover disabled:text-ink-faint";
const SECOND = "h-10 w-full rounded-full border border-scenario-line px-4 text-[14px] text-scenario hover:bg-scenario-soft disabled:opacity-50";
const SIDE = "text-[13px] text-ink-muted hover:text-ink hover:underline";
const STAGES: readonly { key: Stage; label: string }[] = [
  { key: "decide", label: "Decide" },
  { key: "follow", label: "Follow" },
  { key: "close", label: "Close" },
];

export interface DecideNowProps {
  /** The forecast of the measure, when a model is shown for it. What was decided is followed without one. */
  forecast: ShownForecast | null;
  peak: Peak | null;
  unit: Unit;
  levers?: SiteLevers;
  /** What each action would change at the peak, as the server counted it. Null: not asked for. */
  counted: OptionsHeld | null;
  /** The action picked on this measure, by its key. The page holds it: the timeline and the map draw it. */
  picked: string | null;
  onPick?: (key: string | null) => void;
  onRecord?: (decision: { metric: string; at: string; action: string; issuedAt: string }) => Promise<unknown>;
  /** Opens Scenario mode on this forecast, with the action picked already set in it, or none. */
  onTest?: (key: string | null) => void;
  /** What will be missing with the action picked in place, once the page has it counted. */
  pickedSupplies?: readonly SupplyRead[];
  supplyName?: (key: string) => string;
  /** The decisions recorded on the forecasts of this measure, most recent first. */
  decisions: readonly ForecastDecision[];
  /** The actions noted as done at this unit. */
  done?: readonly (Pick<PastAction, "startedAt"> & { action: { key: string } } & Partial<Pick<PastAction, "id" | "estimates" | "alongside">>)[];
  /** Has the server estimate what a noted action changed. The answer is kept with the action. */
  onEstimate?: (id: string, metric: string) => Promise<EstimateAnswer>;
  /** Notes that a decided action is in place, now. */
  onInPlace?: (decision: ForecastDecision) => Promise<unknown>;
  /** Opens the note of a past action for a decision: when it really started is a person's to type. */
  onDone?: (decision: ForecastDecision) => void;
  /** Closes a decision: it stays in the list and is no longer followed. */
  onCloseDecision?: (decision: ForecastDecision) => Promise<unknown>;
  now: number;
}

export function DecideNow(props: DecideNowProps) {
  const { forecast: f, peak, unit, levers, counted, picked, decisions, now } = props;
  const followed = followedNow(decisions, now);
  const main = followed[0] ?? null;
  // A person can go back to the options while something is followed. A pick made elsewhere, on the timeline, does the same.
  const [choosing, setChoosing] = useState(false);
  const canDecide = !!f && !!peak && !!levers;
  const rows =
    f && peak && levers
      ? optionRows({ levers, peak, held: counted, decisions, issuedAt: f.issuedAt, unit, now, picked: picked ? { key: picked, supplies: props.pickedSupplies } : null, supplyName: props.supplyName })
      : [];
  const pickedRow = props.onPick ? (rows.find((r) => r.key === picked && r.can) ?? null) : null;
  const stage: Stage = canDecide && (choosing || pickedRow) ? "decide" : stageOf(main, now);
  // Nothing followed and no peak to be ready for: there is nothing to do here, and no step to show.
  if (stage === "decide" && !canDecide) return null;
  return (
    <section aria-label="What to do now" className="border-t border-line-soft pb-4 pt-3">
      <ol aria-label="Steps" className="m-0 mb-3 flex list-none gap-1.5 p-0">
        {STAGES.map((s) => (
          <li
            key={s.key}
            aria-current={s.key === stage ? "step" : undefined}
            className={cn("flex-1 border-t-2 pt-1 text-[13px]", s.key === stage ? "border-brand text-ink" : "border-line text-ink-faint")}
          >
            {s.label}
          </li>
        ))}
      </ol>
      {stage === "decide" ? (
        <Decide
          {...props}
          forecast={f!}
          peak={peak!}
          levers={levers!}
          rows={rows}
          pickedRow={pickedRow}
          counting={counted?.state === "reading"}
          onRecorded={() => setChoosing(false)}
          back={
            main ? (
              <button
                type="button"
                onClick={() => {
                  setChoosing(false);
                  props.onPick?.(null);
                }}
                className={SIDE}
              >
                Back to {inSentence(main.action.name)}
              </button>
            ) : null
          }
        />
      ) : (
        <Followed
          key={main!.id}
          {...props}
          decision={main!}
          others={followed.slice(1)}
          closing={stage === "close"}
          onChange={canDecide && props.onPick ? () => setChoosing(true) : undefined}
        />
      )}
    </section>
  );
}

/** The options before the peak, and the one button that records the one picked. */
function Decide({
  forecast: f,
  peak,
  levers,
  rows,
  pickedRow,
  counting,
  onPick,
  onTest,
  onRecord,
  onRecorded,
  back,
}: DecideNowProps & { forecast: ShownForecast; peak: Peak; levers: SiteLevers; rows: OptionRow[]; pickedRow: OptionRow | null; counting: boolean; onRecorded: () => void; back: ReactNode }) {
  const [recording, setRecording] = useState<Recording>({ state: "idle" });
  const pickedKey = pickedRow?.key ?? null;
  // A refusal was about what was picked then: another pick starts again.
  useEffect(() => setRecording({ state: "idle" }), [pickedKey]);
  const record = () => {
    if (!onRecord || !pickedRow) return;
    setRecording({ state: "recording" });
    onRecord({ metric: f.metric, at: new Date(peak.point.at).toISOString(), action: pickedRow.key, issuedAt: f.issuedAt }).then(
      () => {
        setRecording({ state: "idle" });
        onRecorded();
      },
      (err) => setRecording(refusalOf(err)),
    );
  };
  const where = (
    <Link href="/studio/manager?view=actionTypes" className="text-brand hover:underline">
      Ontology, Action types
    </Link>
  );
  if (levers.state !== "read" || rows.length === 0) {
    return (
      <>
        <p className="m-0 text-[13px] leading-snug text-ink-muted">
          {levers.state === "reading" ? (
            "Reading what can be done…"
          ) : levers.state === "failed" ? (
            "What can be done could not be read."
          ) : (
            <>
              {levers.types.length === 0 ? "No action is set for this site." : "No action has a delay yet."} Set one in {where}.
            </>
          )}
        </p>
        {back}
      </>
    );
  }
  const shown = rows.filter((r, i) => i < OPTIONS_SHOWN || r.key === pickedKey);
  const approver = levers.types.find((t) => t.key === pickedKey)?.approver.trim() ?? "";
  const busy = recording.state === "recording";
  return (
    <>
      <div className="mb-1 flex items-baseline justify-between gap-2 text-[13px] text-ink-muted">
        <span>Options</span>
        <span>{counting ? "counting…" : "forecast peak, counted"}</span>
      </div>
      <ul aria-label="Options before the peak" className="m-0 flex list-none flex-col gap-1.5 p-0">
        {shown.map((r) => (
          <li key={r.key} {...(r.can && onPick ? dragged({ kind: "action", id: r.key, label: r.name }) : {})}>
            {r.can && onPick ? (
              <button
                type="button"
                aria-pressed={r.key === pickedKey}
                disabled={busy}
                onClick={() => onPick(r.key === pickedKey ? null : r.key)}
                className={cn("block w-full rounded-lg border px-3 py-2 text-left", r.key === pickedKey ? "border-scenario-line bg-scenario-soft" : "border-line-soft hover:border-line-strong")}
              >
                <RowText row={r} />
              </button>
            ) : (
              <div className="rounded-lg border border-line-faint px-3 py-2">
                <RowText row={r} />
              </div>
            )}
          </li>
        ))}
      </ul>
      {rows.length > shown.length ? <p className="m-0 mt-1.5 text-[13px] text-ink-faint">{rows.length - shown.length} more in the details.</p> : null}
      {onPick && onRecord ? (
        <button type="button" disabled={!pickedRow || busy} onClick={record} className={cn(MAIN, "mt-3")}>
          {busy ? "Recording…" : pickedRow ? `Decide: ${inSentence(pickedRow.name)}` : "Pick an option"}
        </button>
      ) : null}
      {onTest ? (
        <button type="button" disabled={busy} onClick={() => onTest(pickedKey)} className={cn(SECOND, "mt-2")}>
          Test
        </button>
      ) : null}
      {recording.state === "refused" ? (
        // In ink: here red is what a measure crossed, and a refusal crossed nothing.
        <p role="alert" className="m-0 mt-1.5 text-[13px] leading-snug text-ink">
          <span className="font-medium">Not recorded.</span> {recording.says}
          {recording.again ? " The page is reading them again now." : ""}
        </p>
      ) : null}
      <p className="m-0 mt-1.5 text-[13px] leading-snug text-ink-faint">
        {approver ? `Approval: ${approver}. ` : ""}Nothing is sent to the hospital.
      </p>
      {back}
    </>
  );
}

function RowText({ row: r }: { row: OptionRow }) {
  return (
    <>
      <span className="flex items-baseline justify-between gap-2 text-[14px]">
        <span className={cn("min-w-0", r.can || r.weak?.tone === "decided" ? "text-ink" : "text-ink-muted")}>{r.name}</span>
        {r.figure ? <span className="shrink-0 tabular-nums text-scenario">{r.figure}</span> : null}
      </span>
      <span className="flex items-baseline justify-between gap-2 text-[13px]">
        <span className={cn("min-w-0", r.weak?.tone === "warn" ? "text-warn-ink" : r.weak?.tone === "decided" ? "text-scenario" : "text-ink-faint")}>{r.weak?.text ?? ""}</span>
        <span className="shrink-0 tabular-nums text-ink-faint">{r.ready}</span>
      </span>
    </>
  );
}

/** A decision in hand: until its peak, when it is due and what is expected; after, what was measured beside it. */
function Followed({
  decision: d,
  others,
  closing,
  done = [],
  onInPlace,
  onDone,
  onCloseDecision,
  onEstimate,
  onChange,
  now,
}: DecideNowProps & { decision: ForecastDecision; others: ForecastDecision[]; closing: boolean; onChange?: () => void }) {
  const [act, setAct] = useState<"idle" | "busy" | { says: string }>("idle");
  const run = (does: Promise<unknown>) => {
    setAct("busy");
    does.then(
      () => setAct("idle"),
      (err: unknown) => setAct({ says: err instanceof Error && err.message ? err.message : "The server did not answer. Nothing was kept." }),
    );
  };
  const clock = (t: number) => clockText(t, now).replace(/^at /, "");
  const unit = d.metric.unit as Unit;
  const [ready, since] = [Date.parse(d.readyAt), inPlaceSince(d, done)];
  const { before, option } = d.counted;
  // The steps already word what was measured, when it was read, and why there is nothing.
  const measured = decisionSteps([d], now).find((s) => s.key === "measured")!;
  const figure = d.measured?.value ?? null;
  const noted = closing ? notedFor(d, done) : null;
  const effect = noted?.estimates?.[d.metric.key] ?? null;
  const placed: Line = since !== null ? { label: "In place", value: `since ${clock(since)}` } : ready <= Date.parse(d.decidedAt) ? { label: "Ready", value: "at once" } : { label: "Ready", value: ready < now ? `was due ${clock(ready)}` : clock(ready), warn: ready < now };
  const lines: Line[] = closing
    ? [
        ...(option.after ? [{ label: "Expected with it", value: formatMetricValue(option.after.value, unit) }] : []),
        { label: "Forecast without it", value: formatMetricValue(before.value, unit) },
        since !== null ? placed : { label: "In place", value: "nobody noted it", warn: true },
      ]
    : [
        placed,
        ...(d.action.approver ? [{ label: "Approval", value: d.action.approver }] : []),
        { label: `Peak ${clock(Date.parse(d.aimedAt))}`, value: option.after ? `${fromTo(before.value, option.after.value, unit)} expected` : `${formatMetricValue(before.value, unit)} forecast` },
        { label: "Measured", value: "after the peak" },
      ];
  return (
    <>
      <p className="m-0 text-[16px] leading-snug text-ink">{d.action.name}</p>
      <p className="m-0 mb-2 text-[13px] text-ink-faint">
        Decided {clockText(Date.parse(d.decidedAt), now)}
        {d.decidedBy ? ` by ${d.decidedBy}` : ""}
      </p>
      <dl aria-label="Where it stands" className="m-0">
        {closing ? (
          <div className="flex items-baseline justify-between gap-2 border-b border-line-faint py-1.5">
            <dt className="text-[13px] text-ink-muted">Measured</dt>
            <dd className="m-0 text-right tabular-nums text-ink">
              {figure !== null ? <span className="block text-[26px] font-light leading-none">{formatMetricValue(figure, unit)}</span> : null}
              <span className="text-[13px] text-ink-faint">{figure !== null ? measured.value.slice(measured.value.indexOf(", ") + 2) : measured.value}</span>
            </dd>
          </div>
        ) : null}
        {lines.map((l) => (
          <div key={l.label} className="flex items-baseline justify-between gap-2 border-b border-line-faint py-1.5 text-[13px] last:border-0">
            <dt className="shrink-0 text-ink-muted">{l.label}</dt>
            <dd className={cn("m-0 min-w-0 text-right tabular-nums", l.warn ? "text-warn-ink" : "text-ink")}>{l.value}</dd>
          </div>
        ))}
      </dl>
      {noted?.id && (effect || onEstimate) ? (
        <Effect key={noted.id} effect={effect} alongside={noted.alongside ?? []} onEstimate={onEstimate ? () => onEstimate(noted.id!, d.metric.key) : undefined} />
      ) : null}
      {!closing && since === null && onInPlace ? (
        <button type="button" disabled={act === "busy"} onClick={() => run(onInPlace(d))} className={cn(MAIN, "mt-2")}>
          {act === "busy" ? "Noting…" : "It is in place"}
        </button>
      ) : null}
      {closing && onCloseDecision ? (
        <button type="button" disabled={act === "busy"} onClick={() => run(onCloseDecision(d))} className={cn(MAIN, "mt-2")}>
          {act === "busy" ? "Closing…" : "Close"}
        </button>
      ) : null}
      {typeof act === "object" ? (
        <p role="alert" className="m-0 mt-1.5 text-[13px] leading-snug text-ink">
          <span className="font-medium">Not kept.</span> {act.says}
        </p>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        {onChange ? (
          <button type="button" onClick={onChange} className={SIDE}>
            {closing ? "Next peak" : "Change option"}
          </button>
        ) : null}
        {closing && since === null && onDone ? (
          <button type="button" onClick={() => onDone(d)} className={SIDE}>
            It was done: note it
          </button>
        ) : null}
      </div>
      {others.length > 0 ? (
        <p className="m-0 mt-2 text-[13px] leading-snug text-ink-muted">
          Also decided: {others.map((o) => o.action.name).join(", ")}
        </p>
      ) : null}
      <p className="m-0 mt-1.5 text-[13px] leading-snug text-ink-faint">{closing ? (effect ? "Estimated, and kept with the action for next time." : NOT_ITS_EFFECT) : "Nothing was sent to the hospital."}</p>
    </>
  );
}

/** What the action changed, as the server estimated it: what similar hospitals moved by is taken out. */
function Effect({ effect: e, alongside, onEstimate }: { effect: PastAction["estimates"][string] | null; alongside: readonly string[]; onEstimate?: () => Promise<EstimateAnswer> }) {
  const [asked, setAsked] = useState<"idle" | "busy" | { says: string }>("idle");
  const ask = () => {
    setAsked("busy");
    onEstimate!().then(
      (out) => setAsked(out.estimate === null ? { says: out.ready ? `${out.why} Ask again after ${clockText(Date.parse(out.ready), Date.now()).replace(/^at /, "")}.` : out.why } : "idle"),
      () => setAsked({ says: "It could not be estimated. Try again." }),
    );
  };
  if (e) {
    return (
      <div role="group" aria-label="Estimated effect" className="mt-2 rounded-lg bg-canvas-raised px-3 py-2.5">
        <p className="m-0 flex items-baseline justify-between gap-2">
          <span className="text-[13px] text-ink-muted">Estimated effect</span>
          <span className="text-[20px] font-light leading-none tabular-nums text-ink">{changeSaid(e.effect, e.unit)}</span>
        </p>
        <p className="m-0 mt-1 text-right text-[13px] tabular-nums text-ink-faint">{rangeSaid(e, e.unit)}</p>
        <p className={cn("m-0 mt-1 text-[13px] leading-snug", e.beyond ? "text-ok-ink" : "text-ink-body")}>{verdictSaid(e)}</p>
        {alongside.length > 0 ? <p className="m-0 mt-1 text-[13px] leading-snug text-warn-ink">Together with {alongside.join(", ")}</p> : null}
      </div>
    );
  }
  return (
    <>
      <button type="button" disabled={asked === "busy"} onClick={ask} className={cn(SECOND, "mt-2")}>
        {asked === "busy" ? "Estimating, up to a minute…" : "Estimate its effect"}
      </button>
      {typeof asked === "object" ? (
        <p role="status" className="m-0 mt-1.5 text-[13px] leading-snug text-ink-body">
          {asked.says}
        </p>
      ) : null}
    </>
  );
}

interface Line {
  label: string;
  value: string;
  warn?: boolean;
}
