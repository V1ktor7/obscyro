"use client";

/**
 * One conversation: how a source enters the ontology, alone or with others that
 * @ brings in.
 *
 * What is found is shown where it is found, as data, so nothing has to be
 * looked for in another panel. The agent proposes, the server tries the
 * proposal on every row, and nothing enters before a person connects it.
 */

import { ArrowUpRight, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { folderOf, getDataset, type Dataset } from "../datasets-api";
import { isNew, tagsOf, type Opening, type Part, type Step } from "./data-agent-api";
import type { Models } from "./data-assistant-api";
import { Composer } from "./Composer";
import { since } from "./data-ui";
import { Changes, Checks, Dot, Mapping, Merged, num, Rings, Rows, Tile } from "./results";
import type { TalksApi } from "./use-talks";

interface Read {
  rows: Record<string, unknown>[] | null;
  columns: string[];
  readBy: string[];
  error: string | null;
}
/** The first rows of several sources. One is read again when it was written again, and only that one. */
function useRowsOf(datasets: readonly Dataset[], limit: number): (d: Dataset) => Read {
  const [reads, setReads] = useState<Record<string, Omit<Read, "columns">>>({});
  const asked = useRef(new Set<string>());
  const keyOf = (d: Dataset) => `${d.id} ${d.lastWrittenAt ?? ""} ${limit}`;
  const wanted = datasets.map(keyOf).join("|");
  useEffect(() => {
    for (const d of datasets) {
      const key = keyOf(d);
      if (asked.current.has(key)) continue;
      asked.current.add(key);
      getDataset(d.id, limit)
        .then((r) => setReads((l) => ({ ...l, [key]: { rows: r.preview, readBy: r.references.downstream.filter((x) => x.type !== "object_type").map((x) => x.type.replace(/_/g, " ")), error: null } })))
        .catch((e: Error) => { asked.current.delete(key); setReads((l) => ({ ...l, [key]: { rows: null, readBy: [], error: e.message } })); });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `wanted` says which sources, and when they were written.
  }, [wanted]);
  return (d) => {
    const read = reads[keyOf(d)] ?? { rows: null, readBy: [], error: null };
    const names = d.columnSchema.map((c) => c.name);
    return { ...read, columns: names.length ? names : Array.from(new Set((read.rows ?? []).flatMap((r) => Object.keys(r)))) };
  };
}
export const useRows = (dataset: Dataset, limit: number): Read => useRowsOf([dataset], limit)(dataset);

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
  /** Every source of the project: those that @ can bring in. */
  sources: readonly Dataset[];
  now: number;
  talks: TalksApi;
  models: Models | null;
  model: string | null;
  onModel: (id: string) => void;
  text: string;
  onText: (t: string) => void;
  onSource: (id: string) => void;
  onAdd: () => void;
  /** The name of a page the agent opened; undefined when this role does not have it. */
  pageOf: (what: Opening) => string | undefined;
  onOpen: (what: Opening) => void;
}

export function MappingView({ dataset, sources, now, talks, models, model, onModel, text, onText, onSource, onAdd, pageOf, onOpen }: MappingViewProps) {
  const id = dataset.id;
  const talk = talks.of(id);
  const { parts } = talk;
  const find = (x: string) => (x === id ? dataset : sources.find((d) => d.id === x));
  const nameOf = (x: string) => find(x)?.name ?? "A source that is gone";
  // One deleted meanwhile is not asked about.
  const added = tagsOf(talk).flatMap((x) => find(x) ?? []);
  const held = [id, ...tagsOf(talk)];
  const readOf = useRowsOf([dataset, ...added], 25);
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

  const tileOf = (d: Dataset) => {
    const { rows, columns, error } = readOf(d);
    const part = parts.find((p) => p.datasetId === d.id);
    return (
      <Tile name={d.name} note={<>{sizeOf(d, now)}<button type="button" aria-label={`Open ${d.name}`} onClick={() => onSource(d.id)} className="ml-3 text-ink-muted underline-offset-2 hover:text-ink hover:underline">Open</button></>}>
        {error ? <p role="alert" className="text-[15px] text-danger-ink">{error}</p> : <Rows rows={rows?.slice(0, 4) ?? null} columns={columns} plan={part?.plan} newest={part?.report.newest ?? null} />}
      </Tile>
    );
  };
  const resultOf = (p: Part) => {
    const d = find(p.datasetId);
    if (!d) return null;
    const { rows, columns } = readOf(d);
    return (
      <div className="flex flex-col gap-4">
        <section aria-label="Columns" className="rounded-2xl bg-canvas-raised">
          <Mapping plan={p.plan} columns={columns} sample={rows?.[0]} canEdit={canEdit} numeric={(c) => d.columnSchema.find((x) => x.name === c)?.type === "number"} onPlan={(plan) => void talks.apply(id, p.datasetId, plan)} />
        </section>
        <Checks plan={p.plan} report={p.report} />
      </div>
    );
  };
  const types = Array.from(new Set(parts.map((p) => p.plan.type)));

  /** Its name in the sentence is then a word like another: sent with its @, it would bring the source back. */
  const remove = (d: Dataset) => {
    onText([d.name, folderOf(d) ?? ""].reduce((t, name) => (name ? t.split(`@${name}`).join(name) : t), text));
    talks.untag(id, d.id);
  };

  return (
    <>
      <div ref={feed} role="log" aria-label="Conversation" className="min-h-0 flex-1 overflow-y-auto px-3 pb-6 pt-2 sm:px-5">
        <div className="mx-auto flex max-w-[820px] flex-col gap-4">
          {tileOf(dataset)}

          {talk.log.map((e, i) => {
            if (e.k === "source") { const d = find(e.id); return d ? <div key={i} className="contents">{tileOf(d)}</div> : null; }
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
            if (i !== last || !parts.length) return null;
            if (parts.length === 1) return <div key={i}>{resultOf(parts[0]!)}</div>;
            return (
              <div key={i} className="flex flex-col gap-4">
                {types.map((t) => { const of = parts.filter((p) => p.plan.type === t); return of.length > 1 ? <Merged key={t} parts={of} nameOf={nameOf} /> : null; })}
                {parts.map((p) => (
                  // What holds is folded: the changes below say what it adds.
                  <details key={`${p.datasetId} ${p.report.problems.length > 0}`} open={p.report.problems.length > 0} className="group">
                    <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2.5 rounded-2xl bg-canvas-raised px-4 text-[16px] text-ink hover:bg-surface-hover [&::-webkit-details-marker]:hidden">
                      <Dot is={p.report.problems.length ? "red" : "green"} />
                      <span className="min-w-0 truncate">{nameOf(p.datasetId)}</span>
                      <span className="ml-auto shrink-0 text-[14px] text-ink-muted">{p.plan.type}</span>
                      <ChevronDown className="h-4 w-4 shrink-0 text-ink-faint transition-transform group-open:rotate-180" aria-hidden="true" />
                    </summary>
                    <div className="pt-3">{resultOf(p)}</div>
                  </details>
                ))}
              </div>
            );
          })}

          {talk.busy ? <p role="status" className="flex items-center gap-2.5 px-1 text-[15px] text-ink-muted"><Rings />{talk.busy}</p> : null}
          {talk.connected || (last >= 0 && (idle || !talks.canStop(id))) ? <Changes talk={talk} idle={idle} nameOf={nameOf} onSee={(type) => onOpen({ page: "objects", object: type })} onPlan={(of, p) => void talks.apply(id, of, p)} onConnect={() => void talks.connect(id)} onTakeBack={() => void talks.takeBack(id)} onRestore={() => talks.undo(id)} /> : null}
          {!parts.length && talk.past.some((p) => p.parts.length) && idle && !talk.connected ? <button type="button" onClick={() => talks.undo(id)} className="min-h-10 w-fit rounded-full bg-surface-hover px-4 text-[15px] text-ink hover:bg-line-strong">Restore</button> : null}
          {isNew(talk) && idle && (!talk.connected || added.length) ? (
            model ? (
              <button type="button" onClick={() => void talks.ask(id, model, null)} className="min-h-12 w-fit rounded-2xl bg-surface-hover px-4 text-left text-[16px] text-ink hover:bg-line-strong">{added.length ? `Find how these ${added.length + 1} sources fit together` : "Find what this source is, and connect it"}</button>
            ) : (
              <p className="px-1 text-[15px] text-ink-muted">Choose a model to start. Without one, a source is connected by hand in Builder.</p>
            )
          ) : null}
        </div>
      </div>

      <div className="shrink-0 px-3 pb-3 sm:px-5">
        <Composer
          sources={sources.filter((d) => d.id !== id)} held={held} added={added} text={text} onText={onText} idle={idle} placeholder={parts.length ? "Correct it, or ask for more" : "Describe the data you want"}
          models={models} model={model} onModel={onModel} onTag={(ids) => talks.tag(id, ids)} onRemove={remove} onAdd={onAdd} onStop={talks.canStop(id) ? () => talks.stop(id) : undefined}
          onSend={(t, adding) => { onText(""); void talks.ask(id, model!, t, adding); }}
        />
        <p className="mx-auto mt-2 flex max-w-[820px] flex-wrap gap-x-4 px-4 text-[14px] text-ink-faint"><span className="min-w-0 truncate">@{dataset.name}</span><span className="ml-auto">People are hidden from the agent</span></p>
      </div>
    </>
  );
}
