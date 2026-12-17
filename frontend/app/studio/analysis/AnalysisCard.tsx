"use client";

/** An analysis on a board: the question it was kept with, asked again now. */

import Link from "next/link";

import type { Card } from "../dashboards-api";
import { TINTS, hrefOf, periodSaid, readQuestion, readView } from "./analysis";
import { AnalysisPlot, linesOf } from "./AnalysisPlot";
import { useAnalysis, useRule } from "./use-analysis";

export function AnalysisCard({ card, env }: { card: Card; env: string | null }) {
  const q = readQuestion(card.config.analysis);
  const view = readView(card.config.analysis?.view);
  const { answer, before, failed } = useAnalysis(env, card.sourceId, q, { before: view === "before", ...(view === "ranking" ? {} : { sites: q.sites.map((s) => s.id) }) });
  const rule = useRule(env, card.sourceId);
  return (
    <div className="flex flex-col gap-2 px-4 py-3">
      {failed ? (
        <p role="alert" className="m-0 py-10 text-center text-[14px] text-danger-ink">
          {failed}
        </p>
      ) : !answer ? (
        <p className="m-0 py-10 text-center text-[14px] text-ink-muted">Reading the series…</p>
      ) : (
        <>
          {view !== "ranking" && q.sites.length > 1 && view !== "before" ? (
            <p className="m-0 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-ink-body">
              {linesOf(answer, q).map((l) => (
                <span key={l.id} className="flex items-center gap-1.5">
                  <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ background: l.tint ?? TINTS[0] }} />
                  {l.label}
                </span>
              ))}
            </p>
          ) : null}
          <AnalysisPlot view={view} answer={answer} before={before} q={q} rule={rule} height={200} rows={8} />
          <p className="m-0 flex flex-wrap items-baseline justify-between gap-2 text-[13px] text-ink-muted">
            <span>Measured, {periodSaid({ from: Date.parse(answer.from), to: Date.parse(answer.to) }, answer.step)}</span>
            <Link href={hrefOf(card.sourceId, q)} className="text-ink underline decoration-line-strong underline-offset-2 hover:text-brand">
              Open in Analysis
            </Link>
          </p>
        </>
      )}
    </div>
  );
}
