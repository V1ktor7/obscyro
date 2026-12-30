"use client";

/** One connected source: a row of it, when it was last written, what it feeds, and what a person can do with it. */

import { ChevronLeft, ChevronRight, Clock, FileText, Workflow } from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "@/lib/cn";

import { deleteDataset, getDataset, type Dataset, type ReferenceEdge } from "../datasets-api";
import { DeleteControl } from "../DeleteControl";
import { Card, Disc, RoundButton, since } from "./data-ui";

const PAGE = 25;

export function SourceDetail({ dataset, feeds, now, onBack, onDeleted }: { dataset: Dataset; feeds: string[]; now: number; onBack: () => void; onDeleted: () => void }) {
  const [detail, setDetail] = useState<{ preview: Record<string, unknown>[]; downstream: ReferenceEdge[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let gone = false;
    setDetail(null);
    setError(null);
    getDataset(dataset.id, PAGE)
      .then((d) => { if (!gone) setDetail({ preview: d.preview, downstream: d.references.downstream }); })
      .catch((e: Error) => { if (!gone) setError(e.message); });
    return () => { gone = true; };
  }, [dataset.id, dataset.lastWrittenAt]);

  const cell = (v: unknown) => (v === null || v === undefined || v === "" ? "–" : typeof v === "object" ? JSON.stringify(v) : String(v));
  const first = detail?.preview[0];
  const heads = Array.from(new Set(detail?.preview.flatMap((r) => Object.keys(r)) ?? []));
  const age = since(dataset.lastWrittenAt, now);
  const others = (detail?.downstream ?? []).filter((r) => r.type !== "object_type");

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <RoundButton label="Back" onClick={onBack}><ChevronLeft /></RoundButton>
        <h1 className="min-w-0 truncate text-[19px] font-normal text-ink">{dataset.name}</h1>
        <DeleteControl key={dataset.id} className="ml-auto" what="dataset" name={dataset.name} goes={`Its ${dataset.rowCount.toLocaleString("en-CA")} rows go with it.`} onDelete={() => deleteDataset(dataset.id)} onDeleted={onDeleted} />
      </div>
      {error ? <p role="alert" className="rounded-xl bg-surface px-4 py-3 text-[15px] text-danger-ink">{error}</p> : null}
      <div className="grid items-start gap-2 md:grid-cols-[1.4fr_1fr]">
        <section aria-label="One row" className="min-w-0 rounded-xl bg-surface/85 px-1.5 pb-2 pt-3">
          <div className="flex items-center gap-3 px-2.5 pb-1.5 text-[17px] text-ink">
            <Disc><FileText /></Disc>
            <h2 className="font-normal">One row</h2>
            <span className="ml-auto text-[14px] text-ink-faint">of {dataset.rowCount.toLocaleString("en-CA")}</span>
          </div>
          {first ? (
            <ul className="max-h-[60vh] overflow-auto">
              {heads.map((k) => (
                <li key={k} className="flex flex-wrap items-baseline justify-between gap-x-4 px-2.5 py-1.5">
                  <code className="min-w-0 break-all font-mono text-[13px] text-ink-muted">{k}</code>
                  <span className="ml-auto min-w-0 break-words text-right text-[16px] text-ink">{cell(first[k])}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-2.5 py-2 text-[15px] text-ink-muted">{detail ? "No rows yet" : error ? "Not read" : "Reading…"}</p>
          )}
        </section>
        <ul className="flex min-w-0 flex-col gap-2">
          <Card icon={<Clock />} title="Last written" big={age ?? "Never"} unit={age ? "ago" : ""} says={dataset.kind === "stream" ? `Live feed, kept ${dataset.retentionDays} days` : (dataset.description ?? undefined)} />
          <Card icon={<Workflow />} title={feeds.length ? `Feeds ${feeds.join(", ")}` : "Not linked to the ontology"} says={others.length ? `Also read by ${others.map((r) => r.type.replace(/_/g, " ")).join(", ")}` : undefined} />
        </ul>
      </div>
      {detail && detail.preview.length > 1 ? (
        <section className="rounded-xl bg-surface/85 p-2">
          <button type="button" aria-expanded={all} onClick={() => setAll((a) => !a)} className="flex min-h-10 w-full items-center gap-2 px-2 text-left text-[16px] text-ink">
            <ChevronRight className={cn("h-4 w-4 transition-transform", all && "rotate-90")} aria-hidden="true" />
            {detail.preview.length} rows
          </button>
          {all ? (
            <div className="overflow-x-auto">
              <table className="w-full whitespace-nowrap text-left font-mono text-[13px]">
                <thead><tr>{heads.map((k) => <th key={k} className="px-2 py-1 font-normal text-ink">{k}</th>)}</tr></thead>
                <tbody>{detail.preview.map((r, i) => <tr key={i}>{heads.map((k) => <td key={k} className="max-w-[260px] truncate px-2 py-1 text-ink-muted">{cell(r[k])}</td>)}</tr>)}</tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
