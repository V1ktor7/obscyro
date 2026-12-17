"use client";

/**
 * An alert raised by a rule on a formula: people short on a shift, a stock
 * that runs low, or any figure the project computes.
 *
 * It has no forecast of its own to draw and no action to count on a peak: what
 * will be missing, and what can be done about it, are in the panel of the
 * site, under "Staff and supplies". This says what was raised, for when, and
 * leads there.
 */

import { ArrowLeft } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/cn";
import type { FeedAhead, TwinAlert } from "@/lib/platform-api";

import { aheadHead } from "./alert-detail";

export function FormulaAlert({
  alert,
  ahead,
  unitName,
  onDismiss,
  onBack,
  onSite,
  now = Date.now(),
}: {
  alert: Pick<TwinAlert, "message" | "recommendation" | "severity" | "metric">;
  /** The alert as it was raised on a forecast. Null for one on what is measured. */
  ahead: FeedAhead | null;
  unitName: string;
  onDismiss?: () => Promise<void>;
  onBack: () => void;
  /** Unfolds the panel of the site. */
  onSite: () => void;
  now?: number;
}) {
  const [state, setState] = useState<"no" | "busy" | "failed">("no");
  // People and whole quantities are said whole: "3", not "3.0".
  const whole = ahead && [ahead.low, ahead.likely, ahead.high, ahead.threshold].every(Number.isInteger);
  const head = ahead ? aheadHead(ahead, whole ? "count" : "number", now) : null;
  const supplies = /^(short|left):/.test(alert.metric);
  return (
    <section aria-label={`Alert: ${alert.message}`} className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3 text-[12px] leading-snug text-ink-body">
      <button type="button" onClick={onBack} className="flex items-center gap-1 self-start text-ink-muted hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        All alerts
      </button>
      <p className="m-0 text-ink-muted">{unitName}</p>
      <p className={cn("m-0 text-[14px] font-semibold", alert.severity === "critical" ? "text-danger-ink" : "text-ink")}>{alert.message}</p>
      {head && ahead ? (
        <>
          <p className="m-0 font-medium text-ink">{head.crosses}</p>
          {ahead.formula ? (
            <p className="m-0">
              {ahead.formula}
              {ahead.metric.startsWith("short:") ? ", people short" : ahead.metric.startsWith("left:") ? ", quantity left" : ""}: <span className="tabular-nums text-ink">{head.value}</span>
            </p>
          ) : null}
          <p className="m-0 text-ink-muted">
            Computed by a formula on the forecast of {head.by}. {head.raised}.
          </p>
        </>
      ) : null}
      {alert.recommendation ? <p className="m-0">{alert.recommendation}</p> : null}
      {supplies ? <p className="m-0">What is missing and what can be done are in the panel of the site, under “Staff and supplies”.</p> : null}
      <div className="flex flex-wrap gap-1.5">
        <button type="button" onClick={onSite} className="rounded bg-brand px-2.5 py-1 font-medium text-inverse hover:bg-brand-deep">
          See the site
        </button>
        {onDismiss ? (
          <button
            type="button"
            disabled={state === "busy"}
            onClick={() => {
              setState("busy");
              onDismiss().catch(() => setState("failed"));
            }}
            className="rounded border border-line px-2 py-1 text-ink hover:border-brand disabled:opacity-50"
          >
            {state === "busy" ? "Dismissing…" : "Dismiss"}
          </button>
        ) : null}
      </div>
      {state === "failed" ? <p role="alert">It could not be dismissed. Check the connection and try again.</p> : null}
    </section>
  );
}
