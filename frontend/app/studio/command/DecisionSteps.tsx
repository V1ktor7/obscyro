import { cn } from "@/lib/cn";

import type { DecisionStep, StepState } from "./forecast-decisions";

/** Filled: it happened. Ringed: yours to do now. Hollow: it has not come, or nothing here says whether it was done. */
const DOT: Record<StepState, string> = {
  done: "border-ok bg-ok",
  now: "border-warn bg-warn-soft ring-2 ring-warn-soft",
  ahead: "border-line bg-canvas",
  passed: "border-ink-faint bg-canvas",
};

/** The same, in words: read by a screen reader, and shown on hover. */
const SAID: Record<Exclude<StepState, "passed">, string> = { done: "Done", now: "To do now", ahead: "Not yet" };
/** A step whose hour passed says what that means for it: the peak came, there is nothing to compare, or nobody told the page. */
const saidOf = (s: DecisionStep): string =>
  s.state !== "passed" ? SAID[s.state] : s.key === "peak" ? "Its hour has come" : s.key === "measured" ? "Nothing to compare" : "Its hour passed: nothing here says whether it was done";

/**
 * What happens once a decision is recorded, as a line one reads from top to
 * bottom: decided, to start, in place, the peak, measured. The same drawing
 * serves the scenario that was just applied and the decisions a site's panel
 * lists, so that a person finds later what they were shown when they decided.
 */
export function DecisionSteps({ steps }: { steps: readonly DecisionStep[] }) {
  return (
    <ol className="m-0 flex list-none flex-col p-0" aria-label="What happens next">
      {steps.map((s, i) => (
        <li key={s.key} data-state={s.state} className="relative flex items-baseline gap-2 pb-1.5 text-[12px] leading-snug last:pb-0">
          {i < steps.length - 1 ? <span aria-hidden="true" className="absolute bottom-0 left-[4px] top-3 w-px bg-line" /> : null}
          <span role="img" aria-label={saidOf(s)} title={saidOf(s)} className={cn("relative top-[1px] h-[10px] w-[10px] shrink-0 rounded-full border", DOT[s.state])} />
          <span className={cn("min-w-0 flex-1", s.state === "now" ? "font-semibold text-ink" : "text-ink-body")}>{s.label}</span>
          <span className={cn("max-w-[60%] text-right tabular-nums", s.state === "done" ? "text-ink" : "text-ink-muted")}>{s.value}</span>
        </li>
      ))}
    </ol>
  );
}
