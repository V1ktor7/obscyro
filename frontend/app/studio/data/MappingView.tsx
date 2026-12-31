"use client";

/**
 * One conversation: how a source enters the ontology.
 *
 * What is found is shown where it is found, as data, so nothing has to be
 * looked for in another panel. The agent proposes, the server tries the
 * proposal on every row, and nothing enters before a person connects it.
 */

import { ArrowUp, ArrowUpRight, Plus, Square } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { getDataset, type Dataset } from "../datasets-api";
import type { Opening, Step } from "./data-agent-api";
import type { Models } from "./data-assistant-api";
import { RoundButton, since } from "./data-ui";
import { ModelPicker } from "./ModelPicker";
import { Changes, Checks, Dot, Mapping, num, Rings, Rows, Tile } from "./results";
import type { TalksApi } from "./use-talks";

/** The first rows of a source, read again when it was written again. */
export function useRows(dataset: Dataset, limit: number) {
  const [read, setRead] = useState<{ rows: Record<string, unknown>[] | null; readBy: string[]; error: string | null }>({ rows: null, readBy: [], error: null });
  useEffect(() => {
    let gone = false;
    setRead({ rows: null, readBy: [], error: null });
    getDataset(dataset.id, limit)
      .then((d) => { if (!gone) setRead({ rows: d.preview, readBy: d.references.downstream.filter((r) => r.type !== "object_type").map((r) => r.type.replace(/_/g, " ")), error: null }); })
      .catch((e: Error) => { if (!gone) setRead({ rows: null, readBy: [], error: e.message }); });
    return () => { gone = true; };
  }, [dataset.id, dataset.lastWrittenAt, limit]);
  const columns = useMemo(() => {
    const names = dataset.columnSchema.map((c) => c.name);
    return names.length ? names : Array.from(new Set((read.rows ?? []).flatMap((r) => Object.keys(r))));
  }, [dataset.columnSchema, read.rows]);
  return { ...read, columns };
}

export const sizeOf = (d: Dataset, now: number) => {
  const age = since(d.lastWrittenAt, now);
  return `${num(d.rowCount)} rows${age ? `, ${age} ago` : ""}`;
};

/** What the software did, a line each. What failed is open: it is what was corrected next. */
function Steps({ steps }: { steps: Step[] }) {
  return (
    <div className="flex flex-col gap-1.5 px-1">
      {steps.map((s, i) => (
        <details key={i} open={!s.ok}>
          <summary className="flex min-h-7 cursor-pointer list-none items-center gap-2.5 text-[15px] text-ink-muted hover:text-ink [&::-webkit-details-marker]:hidden"><Dot is={s.ok ? "green" : "red"} /><span className="min-w-0 break-words">{s.title}</span></summary>
          {s.detail.length ? <ul className="ml-[18px] mt-1 space-y-0.5 rounded-xl bg-canvas-raised px-3.5 py-2.5 font-mono text-[13px] text-ink-muted">{s.detail.map((d) => <li key={d} className="break-words">{d}</li>)}</ul> : null}
        </details>
      ))}
    </div>
  );
}

export interface MappingViewProps {
  dataset: Dataset;
  now: number;
  talks: TalksApi;
  models: Models | null;
  model: string | null;
  onModel: (id: string) => void;
  text: string;
  onText: (t: string) => void;
  onSource: () => void;
  onAdd: () => void;
  /** The name of a page the agent opened; undefined when this role does not have it. */
  pageOf: (what: Opening) => string | undefined;
  onOpen: (what: Opening) => void;
}

export function MappingView({ dataset, now, talks, models, model, onModel, text, onText, onSource, onAdd, pageOf, onOpen }: MappingViewProps) {
  const id = dataset.id;
  const talk = talks.of(id);
  const { plan, report } = talk;
  const { rows, columns, error } = useRows(dataset, 25);
  const feed = useRef<HTMLDivElement>(null);
  const idle = !talk.busy;
  const canEdit = idle && !talk.connected;

  // What was just said is what is read: the talk follows its own end.
  useEffect(() => { if (talk.log.length || talk.busy) feed.current?.scrollTo?.({ top: feed.current.scrollHeight, behavior: "smooth" }); }, [talk.log.length, talk.busy, id]);

  const last = talk.log.findLastIndex((e) => e.k === "plan");
  const groups: { at: number; steps: Step[] }[] = [];
  talk.log.forEach((e, i) => {
    if (e.k !== "step") return;
    const g = groups.at(-1);
    if (g && g.at + g.steps.length === i) g.steps.push(e.step);
    else groups.push({ at: i, steps: [e.step] });
  });

  return (
    <>
      <div ref={feed} role="log" aria-label="Conversation" className="min-h-0 flex-1 overflow-y-auto px-3 pb-6 pt-2 sm:px-5">
        <div className="mx-auto flex max-w-[820px] flex-col gap-4">
          <Tile name={dataset.name} note={<>{sizeOf(dataset, now)}<button type="button" onClick={onSource} className="ml-3 text-ink-muted underline-offset-2 hover:text-ink hover:underline">Open</button></>}>
            {error ? <p role="alert" className="text-[15px] text-danger-ink">{error}</p> : <Rows rows={rows?.slice(0, 4) ?? null} columns={columns} plan={plan} newest={report?.newest ?? null} />}
          </Tile>

          {talk.log.map((e, i) => {
            if (e.k === "me") return <p key={i} className="max-w-[86%] self-end whitespace-pre-wrap break-words rounded-2xl bg-surface-hover px-4 py-3 text-[17px] text-ink">{e.text}</p>;
            if (e.k === "say") return <p key={i} className="px-1 text-[17px] text-ink">{e.text}</p>;
            if (e.k === "step") { const g = groups.find((x) => x.at === i); return g ? <Steps key={i} steps={g.steps} /> : null; }
            if (e.k === "open") {
              const name = pageOf(e.open);
              return name ? (
                <button key={i} type="button" onClick={() => onOpen(e.open)} className="flex min-h-12 w-fit max-w-full items-center gap-3 rounded-2xl bg-canvas-raised px-4 text-left text-[16px] text-ink hover:bg-surface-hover">
                  <span className="min-w-0 truncate">{name}{e.open.object ? <span className="text-ink-muted"> · {e.open.object}</span> : null}</span>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
                </button>
              ) : <p key={i} className="px-1 text-[15px] text-ink-muted">Your role does not open this page.</p>;
            }
            if (i !== last || !plan || !report) return null;
            return (
              <div key={i} className="flex flex-col gap-4">
                <section aria-label="Columns" className="rounded-2xl bg-canvas-raised">
                  <Mapping plan={plan} columns={columns} sample={rows?.[0]} canEdit={canEdit} numeric={(c) => dataset.columnSchema.find((x) => x.name === c)?.type === "number"} onPlan={(p) => void talks.apply(id, p)} />
                </section>
                <Checks plan={plan} report={report} />
              </div>
            );
          })}

          {talk.busy ? <p role="status" className="flex items-center gap-2.5 px-1 text-[15px] text-ink-muted"><Rings />{talk.busy}</p> : null}
          {talk.connected || (last >= 0 && (idle || !talks.canStop(id))) ? <Changes talk={talk} idle={idle} onSee={(type) => onOpen({ page: "objects", object: type })} onPlan={(p) => void talks.apply(id, p)} onConnect={() => void talks.connect(id)} onTakeBack={() => void talks.takeBack(id)} onRestore={() => talks.undo(id)} /> : null}
          {!plan && talk.past.some((p) => p.plan) && idle && !talk.connected ? <button type="button" onClick={() => talks.undo(id)} className="min-h-10 w-fit rounded-full bg-surface-hover px-4 text-[15px] text-ink hover:bg-line-strong">Restore</button> : null}
          {!talk.log.length && idle && !talk.connected ? (
            model ? (
              <button type="button" onClick={() => void talks.ask(id, model, null)} className="min-h-12 w-fit rounded-2xl bg-surface-hover px-4 text-left text-[16px] text-ink hover:bg-line-strong">Find what this source is, and connect it</button>
            ) : (
              <p className="px-1 text-[15px] text-ink-muted">Choose a model to start. Without one, a source is connected by hand in Builder.</p>
            )
          ) : null}
        </div>
      </div>

      <div className="shrink-0 px-3 pb-3 sm:px-5">
        <form
          onSubmit={(e) => { e.preventDefault(); const t = text.trim(); if (t && model && idle) { onText(""); void talks.ask(id, model, t); } }}
          className="mx-auto flex max-w-[820px] items-end gap-1 rounded-[26px] bg-canvas-raised p-1.5 ring-1 ring-transparent focus-within:ring-line-strong"
        >
          <RoundButton label="Add data" onClick={onAdd} className="bg-surface-hover"><Plus /></RoundButton>
          <textarea value={text} onChange={(e) => onText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} maxLength={1000} rows={1} aria-label="Ask the agent" placeholder={plan ? "Correct it, or ask for more" : "Describe the data you want"} className="[field-sizing:content] block max-h-40 min-h-10 min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-[16px] leading-6 text-ink outline-none placeholder:text-ink-faint" />
          <ModelPicker models={models} chosen={model} onChoose={onModel} disabled={!idle} />
          {!idle && talks.canStop(id) ? (
            <button type="button" aria-label="Stop" onClick={() => talks.stop(id)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink text-inverse hover:bg-ink-muted"><Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" /></button>
          ) : (
            <button type="submit" aria-label="Ask" disabled={!text.trim() || !model || !idle} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink text-inverse hover:bg-ink-muted disabled:opacity-40"><ArrowUp className="h-[18px] w-[18px]" aria-hidden="true" /></button>
          )}
        </form>
        <p className="mx-auto mt-2 flex max-w-[820px] flex-wrap gap-x-4 px-4 text-[14px] text-ink-faint"><span className="min-w-0 truncate">@{dataset.name}</span><span className="ml-auto">People are hidden from the agent</span></p>
      </div>
    </>
  );
}
