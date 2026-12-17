"use client";

import { ChevronDown } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/cn";

import type { CountedPlans, PlanCard } from "../analyst-api";
import { clockText } from "../command/site-levers";
import { SuppliesCompared } from "../command/Supplies";
import { suppliesCompared } from "../command/supply-words";
import type { SupplyRead } from "../supplies-api";
import { formatMetricValue } from "../twin-ui";

type Unit = Parameters<typeof formatMetricValue>[1];

/**
 * The plans the program counted, as cards: what the peak becomes, by when, and
 * what that rests on. Every figure comes from the step and none from the text
 * of the analyst. Not ranked: they stand in the order they were counted.
 *
 * A card decides nothing. Its button opens the plans in Scenario mode, where a
 * person changes them, compares them and records a decision.
 */
export function PlanCards({ counted, onOpen, now = Date.now(), timeZone }: { counted: CountedPlans; onOpen?: (counted: CountedPlans, index: number) => void; now?: number; timeZone?: string }) {
  const unit = counted.metric.unit as Unit;
  return (
    <section aria-label="Plans counted on the forecast" className="flex flex-col gap-2">
      <p className="text-[13px] leading-snug text-ink-muted">
        {counted.unit.name} · {counted.metric.label}, peak {clockText(Date.parse(counted.at), now, timeZone)}. Expected, not measured. Not ranked.
      </p>
      {counted.plans.map((p, i) => (
        <Plan key={`${i}-${p.name}`} plan={p} before={formatMetricValue(counted.before.value, unit)} supplies={counted.supplies} say={(v) => formatMetricValue(v, unit)} now={now} timeZone={timeZone} onOpen={onOpen ? () => onOpen(counted, i) : undefined} />
      ))}
      {/* What was not checked is said: with nothing held against what the hospital has, nobody knows whether a plan can be carried out. */}
      {suppliesCompared(counted.supplies, undefined).length === 0 ? (
        <p className="text-[13px] leading-snug text-ink-muted">Nobody said what staff and supplies there are: whether a plan can be carried out was not checked.</p>
      ) : null}
    </section>
  );
}

function Plan({ plan, before, supplies, say, now, timeZone, onOpen }: { plan: PlanCard; before: string; /** What will be missing with nothing done. */ supplies?: SupplyRead[]; say: (v: number) => string; now: number; timeZone?: string; onOpen?: () => void }) {
  const [open, setOpen] = useState(false);
  const ready = plan.actions.reduce((t, a) => Math.max(t, Date.parse(a.readyAt)), now);
  const rests = plan.assumed.length;
  return (
    <article aria-label={plan.name} className="flex flex-col gap-1.5 rounded border border-teal/60 bg-canvas p-2.5">
      <h3 className="text-[14px] font-semibold text-ink">{plan.name}</h3>
      {plan.after ? (
        <p className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
          <span className="text-[18px] font-semibold leading-tight text-scenario">{before}</span>
          <span aria-hidden="true" className="text-ink-faint">
            →
          </span>
          <span className="text-[18px] font-semibold leading-tight text-teal">{say(plan.after.value)}</span>
          <span className="text-[13px] text-ink-muted">
            {say(plan.after.low)} to {say(plan.after.high)}
          </span>
        </p>
      ) : (
        <p className="text-[13px] text-ink-body">None of its actions could be counted.</p>
      )}
      {plan.caution ? <p className="rounded bg-warn-soft px-2 py-1 text-[13px] leading-snug text-warn-ink">{plan.caution}</p> : null}
      {plan.actions.length > 0 ? (
        <ul className="flex flex-col gap-0.5 text-[13px] text-ink-body">
          {plan.actions.map((a) => (
            <li key={a.key} className="flex items-baseline justify-between gap-2">
              <span className="min-w-0">{a.name}</span>
              <span className="shrink-0 text-ink-muted">{Date.parse(a.readyAt) <= now + 60_000 ? "at once" : `ready ${clockText(Date.parse(a.readyAt), now, timeZone)}`}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <SuppliesCompared before={supplies} after={plan.supplies} timeZone={timeZone} />
      <div className="flex flex-wrap items-center gap-1.5">
        {plan.after ? (
          <span className={cn("rounded border px-1.5 py-px text-[13px]", plan.underThreshold ? "border-ok-line bg-ok-soft text-ok-ink" : "border-line bg-surface text-ink-body")}>
            {plan.underThreshold ? "Likely under the alert threshold" : "Still over the alert threshold"}
          </span>
        ) : null}
        {plan.actions.length > 1 ? <span className="rounded border border-line bg-surface px-1.5 py-px text-[13px] text-ink-body">All in place {clockText(ready, now, timeZone)}</span> : null}
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={cn("flex items-center gap-0.5 rounded border px-1.5 py-px text-[13px]", rests > 0 ? "border-warn-line bg-warn-soft text-warn-ink" : "border-line bg-surface text-ink-body")}>
          {rests > 0 ? `Rests on ${rests} assumption${rests === 1 ? "" : "s"}` : "What follows"}
          <ChevronDown className={cn("h-3 w-3 transition-transform", !open && "-rotate-90")} aria-hidden="true" />
        </button>
      </div>
      {open ? (
        <div className="flex flex-col gap-1 text-[13px] leading-snug text-ink-muted">
          {plan.assumed.map((a) => (
            <p key={a}>Assumed: {a}</p>
          ))}
          {plan.follows.map((f) => (
            <p key={f.label} className="flex justify-between gap-2 tabular-nums">
              <span>{f.label}</span>
              <span className="text-ink-body">
                {f.before === null ? "—" : formatMetricValue(f.before, "number")} → {f.after === null ? "—" : formatMetricValue(f.after, "number")}
              </span>
            </p>
          ))}
          {plan.left.map((l) => (
            <p key={l.name}>
              Left out, {l.name}: {l.why}
            </p>
          ))}
        </div>
      ) : null}
      {onOpen && plan.actions.length > 0 ? (
        <button type="button" onClick={onOpen} className="min-h-[32px] rounded border border-teal/70 px-3 text-[13px] font-medium text-teal hover:bg-teal-soft">
          Open in Scenario
        </button>
      ) : null}
    </article>
  );
}
