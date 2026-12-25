"use client";

/**
 * A rule, tried on the days that were, before it is saved.
 *
 * Whether a rule is noise used to be found out by living with it. The server
 * walks the last 28 days with the rule as it stands in the form, the same way
 * it raises alerts, and this says how many it would have opened. A rule that
 * compares with the habit is shown beside the fixed number it replaces.
 *
 * It says what would have been raised, never whether it would have been right:
 * nothing on file says which of those alerts somebody needed.
 */

import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/cn";
import { tryTwinAlertRule, type RuleTrial, type TwinAlertRuleInput } from "@/lib/platform-api";

import { opWords, worrySide } from "./alert-rules";

export type TriedRule = Pick<TwinAlertRuleInput, "metric" | "unitKind" | "op" | "threshold" | "usual">;

/** Long enough that typing "99.5" asks once. */
export const TRIAL_WAIT_MS = 500;

type Held = RuleTrial | "failed";

/** The trial of a rule, once the person stops typing. A rule tried once is not asked for again. */
function useTrials(env: string, rules: (TriedRule | null)[]): (Held | null)[] {
  const [held, setHeld] = useState<Record<string, Held>>({});
  const keys = rules.map((r) => (r ? JSON.stringify(r) : null));
  const missing = keys.filter((k, i): k is string => k !== null && !(k in held) && keys.indexOf(k) === i).join("\n");
  // Two rules are asked about at once: the answer to one must not drop or repeat the other.
  const asked = useRef(new Set<string>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!missing) return;
    const wait = setTimeout(() => {
      for (const key of missing.split("\n")) {
        if (asked.current.has(key)) continue;
        asked.current.add(key);
        const keep = (answer: Held) => mounted.current && setHeld((h) => ({ ...h, [key]: answer }));
        tryTwinAlertRule(env, JSON.parse(key) as TriedRule).then(keep, () => keep("failed"));
      }
    }, TRIAL_WAIT_MS);
    return () => clearTimeout(wait);
  }, [env, missing]);
  return keys.map((k) => (k ? (held[k] ?? null) : null));
}

const few = (x: number): string => (x >= 10 ? String(Math.round(x)) : (Math.round(x * 10) / 10).toString());

function Line({ label, trial, strong }: { label: string; trial: Held | null; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-[13px]">
      <span className={strong ? "text-ink" : "text-ink-muted"}>{label}</span>
      <span className={cn("text-right tabular-nums", strong ? "font-medium text-ink" : "text-ink-muted")}>
        {trial === null
          ? "counting…"
          : trial === "failed"
            ? "could not be counted"
            : !trial.enough
              ? "too few past readings to say"
              : `${few(trial.newPerDay)} new a day · ${few(trial.openAtOnce)} open at once · ${trial.openNow.high + trial.openNow.low} now`}
      </span>
    </div>
  );
}

export function RuleTrialBox({ env, rule }: { env: string; rule: TriedRule | null }) {
  const fixed = rule?.usual ? { ...rule, usual: null } : null;
  const [mine, other] = useTrials(env, [rule, fixed]);
  if (!rule) return null;
  const read = mine && mine !== "failed" && mine.enough ? mine : null;
  const over = `${opWords(rule.op)} ${rule.threshold.toLocaleString("en-CA", { maximumFractionDigits: 2 })}`;
  return (
    <section aria-label="On the last 28 days" className="flex flex-col gap-1.5 rounded border border-line-soft bg-canvas-raised px-3 py-2">
      <p className="text-[12px] font-medium uppercase tracking-wide text-ink-faint">
        On the last 28 days{read ? <span className="normal-case tracking-normal"> · {read.units} {read.units === 1 ? "unit" : "units"}</span> : null}
      </p>
      <Line label={rule.usual ? "What is usual here" : `A fixed number, ${over}`} trial={mine ?? null} strong />
      {fixed ? <Line label={`A fixed number, ${over}`} trial={other ?? null} /> : null}
      {read?.usual && rule.usual ? (
        <>
          <Spread spread={read.usual.spread} limits={read.usual.limits} side={rule.usual.side} worry={worrySide(rule.op)} />
          {rule.usual.confidence > read.usual.most ? (
            <p className="text-[13px] text-warn-ink">Too few past readings for {rule.usual.confidence}%: counted at {read.usual.most}%.</p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

const W = 440;
const H = 64;
const at = (z: number) => ((Math.max(-5, Math.min(5, z)) + 5) / 10) * W;

/**
 * How far the readings were from the habit of their unit, and where the two
 * limits fall. Drawn on a square-root scale: on a plain one the readings past
 * the limits, which are what it is for, would be a hair.
 */
function Spread({ spread, limits, side, worry }: { spread: number[]; limits: { low: number; high: number }; side: "high" | "low" | "both"; worry: "high" | "low" | null }) {
  const most = Math.sqrt(Math.max(1, ...spread));
  const width = W / spread.length;
  const watched = { low: side !== "high", high: side !== "low" };
  const colour = (s: "high" | "low") => (worry !== null && worry !== s ? "fill-brand" : "fill-danger");
  const said = [watched.low ? `under ${limits.low.toFixed(1)}` : "", watched.high ? `over ${limits.high.toFixed(1)}` : ""].filter(Boolean).join(" or ");
  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-16 w-full" preserveAspectRatio="none" role="img" aria-label={`Distances from the habit, in spreads. Too far: ${said}.`}>
        {spread.map((n, i) => {
          const z = -5 + (i + 0.5) * (10 / spread.length);
          const h = (Math.sqrt(n) / most) * (H - 2);
          const out = z <= limits.low && watched.low ? colour("low") : z >= limits.high && watched.high ? colour("high") : "fill-ink-ghost";
          return n > 0 ? <rect key={i} x={i * width + 0.5} y={H - h} width={width - 1} height={h} className={out} /> : null;
        })}
        {watched.low ? <line x1={at(limits.low)} x2={at(limits.low)} y1={0} y2={H} className="stroke-ink-muted" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" /> : null}
        {watched.high ? <line x1={at(limits.high)} x2={at(limits.high)} y1={0} y2={H} className="stroke-ink-muted" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" /> : null}
      </svg>
      <figcaption className="mt-1 flex justify-between gap-2 text-[12px] tabular-nums text-ink-muted">
        <span>{watched.low ? `too low: z under ${limits.low.toFixed(1).replace("-", "−")}` : ""}</span>
        <span className="text-ink-faint">usual</span>
        <span>{watched.high ? `too high: z over +${limits.high.toFixed(1)}` : ""}</span>
      </figcaption>
    </figure>
  );
}
