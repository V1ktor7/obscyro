"use client";

/**
 * Ask the analyst a question about the network as it stands, read the answer,
 * and see exactly what was read to write it.
 *
 * Three things are always on screen with an answer, because an answer without
 * them is a claim: the steps it took (each tool call, with what it returned),
 * which of those steps each paragraph rests on, and whether every figure was
 * found in them. A figure that was not found is not shown; the place it stood
 * is, so nobody reads a sentence that quietly lost its number.
 *
 * It only reads, and it changes nothing in the twin. It is the whole of the
 * analyst wherever the Studio offers it: the Analyst panel of the network map,
 * the button of the other pages (`AnalystDock`) and the situation card.
 * `focus` says what the person has in front of them.
 */

import { AlertTriangle, Loader2, Send, ShieldCheck } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { ApiError } from "@/lib/auth";

import { Hint } from "../Hint";
import { PlanCards } from "./PlanCards";

import {
  askAnalyst,
  countedPlans,
  listedEvents,
  stepLabel,
  type AnalystEvent,
  type CountedPlans,
  type AnalystResult,
  type AnalystStep,
  type AskFocus,
} from "../analyst-api";
import { EvidenceBadge, LABEL, Text, Trace, WebChip } from "./analyst-parts";

/** How many published events a paragraph shows a link for before it says how many more its steps hold. */
const WEB_CHIPS = 6;

export function AskTab({
  env,
  onOff,
  focus = null,
  prepared = "",
  hints = ["What is open right now, and where?"],
  onOpenPlan,
}: {
  env: string;
  /** The server said the analyst is switched off. */
  onOff: () => void;
  /** What the person has in front of them, by id. */
  focus?: AskFocus | null;
  /** A question already written, put in the box for the person to send or change. */
  prepared?: string;
  /** Questions offered before the first one is asked. */
  hints?: string[];
  /** Opens the plans counted for the answer in Scenario mode. Absent where there is no map to open them on. */
  onOpenPlan?: (counted: CountedPlans, index: number) => void;
}) {
  const fieldId = useId();
  const [draft, setDraft] = useState(prepared);
  const [asked, setAsked] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [steps, setSteps] = useState<AnalystStep[]>([]);
  const [result, setResult] = useState<AnalystResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openStep, setOpenStep] = useState<string | null>(null);
  const [traceOpen, setTraceOpen] = useState(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);

  // A prepared question follows what it was written about, until the person has asked or typed their own.
  const lastPrepared = useRef(prepared);
  useEffect(() => {
    setDraft((d) => (d === lastPrepared.current ? prepared : d));
    lastPrepared.current = prepared;
  }, [prepared]);

  const asking = status !== null;

  async function ask(question: string) {
    const q = question.trim();
    if (q.length < 3 || asking) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setAsked(q);
    setDraft("");
    setSteps([]);
    setResult(null);
    setError(null);
    setOpenStep(null);
    setTraceOpen(true);
    setStatus("Sending the question");
    const onEvent = (e: AnalystEvent) => {
      if (e.type === "status") setStatus(e.message);
      else if (e.type === "step") setSteps((s) => [...s, e.step]);
      else if (e.type === "failed") setError(e.message);
      else if (e.type === "done") {
        setResult(e.result);
        setSteps(e.result.steps);
        setTraceOpen(e.result.status !== "answered");
      }
    };
    try {
      await askAnalyst(
        env,
        { question: q, scenarioId: null, looking: "reality", run: null, ...(focus ? { focus } : {}) },
        onEvent,
        controller.signal,
      );
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      if (err instanceof ApiError && err.code === "ANALYST_NOT_CONFIGURED") onOff();
      setError(err instanceof ApiError ? err.message : "The analyst could not be reached. Check the connection and ask again.");
    } finally {
      if (abort.current === controller) {
        abort.current = null;
        setStatus(null);
      }
    }
  }

  function stop() {
    abort.current?.abort();
    abort.current = null;
    setStatus(null);
    setError("Stopped. Nothing was answered.");
  }

  function cite(id: string) {
    setTraceOpen(true);
    setOpenStep(id);
  }

  const answer = result?.answer ?? null;
  const plans = countedPlans(steps);
  const removed = result ? result.struck.reduce((n, f) => n + f.figures.length, 0) : 0;
  const stepById = new Map(steps.map((s) => [s.id, s]));

  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-2 p-3">
        <form
          className="flex items-end gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void ask(draft);
          }}
        >
          <label htmlFor={fieldId} className="sr-only">Question for the analyst</label>
          <textarea
            id={fieldId}
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void ask(draft);
              }
            }}
            placeholder="Ask what is open now, or about a unit's live figures…"
            className="min-w-0 flex-1 resize-none rounded border border-line bg-surface px-2 py-1.5 text-[14px] text-ink focus:border-brand focus:outline-none"
          />
          {asking ? (
            <button type="button" onClick={stop} className="rounded border border-line px-2.5 py-1.5 text-[13px] text-ink-body hover:bg-surface-hover">
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={draft.trim().length < 3}
              className="flex items-center gap-1 rounded bg-brand px-2.5 py-1.5 text-[13px] font-semibold text-inverse disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" /> Ask
            </button>
          )}
        </form>

        {!asked ? (
          <div className="flex flex-wrap gap-1.5">
            {hints.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => void ask(s)}
                className="rounded-full border border-line bg-surface px-2.5 py-1 text-left text-[13px] text-ink-body hover:border-brand hover:bg-brand-soft"
              >
                {s}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {asked ? (
        <div className="flex flex-col gap-2 border-t border-line-soft p-3">
          <p className="text-[14px] font-semibold text-ink">{asked}</p>

          {asking ? (
            <p role="status" className="flex items-center gap-2 text-[13px] text-ink-muted">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> {status}…
            </p>
          ) : null}

          {error ? (
            <p role="alert" className="rounded bg-danger-soft px-2 py-1.5 text-[13px] text-danger-ink">{error}</p>
          ) : null}

          {result && !answer ? (
            <p role="alert" className="rounded bg-warn-soft px-2 py-1.5 text-[13px] text-warn-ink">
              {result.message ?? "No answer was given."}
            </p>
          ) : null}

          {answer ? (
            <>
              {result!.verified ? (
                <p className="flex items-start gap-1.5 rounded bg-ok-soft px-2 py-1.5 text-[13px] text-ok-ink">
                  <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Every figure below was found in the steps its paragraph cites.
                </p>
              ) : (
                <p role="alert" className="flex items-start gap-1.5 rounded bg-warn-soft px-2 py-1.5 text-[13px] text-warn-ink">
                  <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {removed} figure{removed === 1 ? " was" : "s were"} removed from this answer: the steps it cites did not
                  hold {removed === 1 ? "it" : "them"}, or held {removed === 1 ? "it" : "them"} for another site.</p>
              )}

              {plans ? <PlanCards counted={plans} onOpen={onOpenPlan} /> : null}

              {answer.paragraphs.map((p, i) => {
                // What the paragraph took from the web: the validated events of the steps it cites.
                const published = p.sources
                  .flatMap((id) => listedEvents(stepById.get(id)))
                  .filter((e, at, all) => all.findIndex((x) => x.id === e.id) === at);
                return (
                <div key={i} className="flex flex-col gap-1">
                  <p className="text-[14px] leading-relaxed text-ink">
                    <Text text={p.text} />
                  </p>
                  {p.sources.length ? (
                    <div className="flex flex-wrap gap-1">
                      {p.sources.map((id) => {
                        const s = stepById.get(id);
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => cite(id)}
                            title={s ? stepLabel(s) : id}
                            className="flex max-w-full items-center gap-1 rounded border border-line-soft bg-canvas-raised px-1.5 py-0.5 text-[12px] text-ink-body hover:border-brand"
                          >
                            <span className="font-mono font-bold text-brand-deep">{id}</span>
                            <span className="truncate">{s ? s.tool.replace(/_/g, " ") : ""}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <span className="text-[12px] text-ink-faint">Cites no step: nothing in it was read from the twin.</span>
                  )}
                  {published.length ? (
                    <div className="flex flex-wrap items-center gap-1" aria-label="Published sources this paragraph rests on">
                      <EvidenceBadge evidence="published" />
                      {published.slice(0, WEB_CHIPS).map((e) => (
                        <WebChip key={e.id} url={e.url} title={`${e.title} — “${e.passage}”`} />
                      ))}
                      {published.length > WEB_CHIPS ? (
                        <span className="text-[12px] text-ink-faint">and {published.length - WEB_CHIPS} more in the steps cited</span>
                      ) : null}
                      <span className="text-[12px] text-ink-faint">From official sources, validated by a person. Not measured by the twin.</span>
                    </div>
                  ) : null}
                </div>
                );
              })}

              {answer.assumptions.length ? (
                <div className="flex flex-col gap-1">
                  <span className={LABEL}>Assumed, not recorded</span>
                  <ul className="flex list-disc flex-col gap-0.5 pl-4 text-[13px] text-ink-body">
                    {answer.assumptions.map((a, i) => (
                      <li key={i}><Text text={a} /></li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {answer.limits.length ? (
                <div className="flex flex-col gap-1">
                  <span className={LABEL}>What this cannot say</span>
                  <ul className="flex list-disc flex-col gap-0.5 pl-4 text-[13px] text-ink-body">
                    {answer.limits.map((a, i) => (
                      <li key={i}><Text text={a} /></li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {answer.followUps.length ? (
                <div className="flex flex-col gap-1">
                  <span className={LABEL}>Ask next</span>
                  <div className="flex flex-wrap gap-1.5">
                    {answer.followUps.map((f) => (
                      <button
                        key={f}
                        type="button"
                        disabled={asking}
                        onClick={() => void ask(f)}
                        className="rounded-full border border-line bg-surface px-2.5 py-1 text-left text-[13px] text-ink-body hover:border-brand hover:bg-brand-soft disabled:opacity-50"
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}

      {asked ? (
        <Trace steps={steps} open={traceOpen} onToggle={() => setTraceOpen((o) => !o)} openStep={openStep} onOpenStep={setOpenStep} done={!asking && result !== null} />
      ) : null}

      <p className="border-t border-line-soft px-3 py-2 text-[12px] text-ink-faint">{result ? `${result.model} · ${result.steps.length} step${result.steps.length === 1 ? "" : "s"} · ${(result.usage.inputTokens + result.usage.outputTokens).toLocaleString("en-CA")} tokens · ` : ""}It reads and explains; it changes nothing.</p>
      <Hint label="Where what it reads goes" className="px-3 pb-2">What its tools read is sent to the Claude API to write the answer. A person decides.</Hint>
    </div>
  );
}
