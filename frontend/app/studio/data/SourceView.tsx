"use client";

/**
 * One connected source, open the way a code editor opens a file: the sources
 * and the ontology on the left, the data and what it becomes in the middle,
 * the agent on the right.
 *
 * The agent proposes; the server tries the proposal on every row; a person
 * keeps or undoes each change, in words or by hand, and only then does
 * anything enter the ontology. White is to decide, green is kept, red is out
 * or does not hold.
 */

import { ArrowUp, ChevronLeft, ChevronRight, Plus, Square, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";

import { askText } from "../ask-text";
import { deleteDataset, getDataset, type Dataset, type ReferenceEdge } from "../datasets-api";
import { DeleteControl } from "../DeleteControl";
import type { Models } from "./data-assistant-api";
import {
  askAgent, bringIn, changesOf, connectPlan, disconnectPlan, heard, leaveOut, remember, rename, restore, testPlan, without,
  type Kind, type Plan, type Report, type Tab, type Talk,
} from "./data-agent-api";
import { Pill, RoundButton, since } from "./data-ui";
import { ModelPicker } from "./ModelPicker";

const PAGE = 25;
const num = (n: number) => n.toLocaleString("en-CA");
const cell = (v: unknown) => (v === null || v === undefined || v === "" ? "–" : typeof v === "object" ? JSON.stringify(v) : String(v));
const TABS: [Tab, string][] = [["data", "Data"], ["model", "Model"], ["mapping", "Mapping"], ["checks", "Checks"]];

const Dot = ({ is }: { is: "white" | "green" | "red" }) => (
  <i aria-hidden="true" className={cn("inline-block h-2 w-2 shrink-0 rounded-full border-[1.5px]", is === "green" ? "border-ok bg-ok" : is === "red" ? "border-danger bg-danger" : "border-ink-faint")} />
);
const Rings = () => (
  <svg viewBox="0 0 36 24" aria-hidden="true" className="h-5 w-8 shrink-0 overflow-visible" fill="none" stroke="currentColor" strokeWidth="2.4">
    <circle cx="13" cy="12" r="8.5" className="motion-safe:animate-ring-a" />
    <circle cx="23" cy="12" r="8.5" className="motion-safe:animate-ring-b" />
  </svg>
);
const PANE = "min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl bg-surface";
const FILE = "flex min-h-9 w-full items-center gap-2 rounded-lg px-2 text-left text-[14px]";

export interface SourceViewProps {
  env: string;
  dataset: Dataset;
  datasets: Dataset[];
  types: string[] | null;
  /** Whether a source feeds the ontology; null when that could not be read. */
  linked: ((id: string) => boolean) | null;
  feeds: string;
  now: number;
  models: Models | null;
  model: string | null;
  onModel: (id: string) => void;
  talk: Talk;
  onTalk: (fn: (t: Talk) => Talk) => void;
  onOpen: (id: string) => void;
  onBack: () => void;
  /** Something was connected or taken back: what feeds what has changed. */
  onChanged: () => void;
  onDeleted: () => void;
}

export function SourceView({ env, dataset, datasets, types, linked, feeds, now, models, model, onModel, talk, onTalk, onOpen, onBack, onChanged, onDeleted }: SourceViewProps) {
  const [rows, setRows] = useState<Record<string, unknown>[] | null>(null);
  const [reads, setReads] = useState<ReferenceEdge[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("data");
  const [at, setAt] = useState<string | null>(null);
  const [side, setSide] = useState<"agent" | "work">("agent");
  const [text, setText] = useState("");
  const [sure, setSure] = useState(false);
  const stop = useRef<AbortController | null>(null);
  const log = useRef<HTMLDivElement>(null);
  /** The last question or test. The answer to an older one is let go. */
  const turn = useRef(0);

  useEffect(() => {
    let gone = false;
    setRows(null);
    setError(null);
    getDataset(dataset.id, PAGE)
      .then((d) => { if (!gone) { setRows(d.preview); setReads(d.references.downstream); } })
      .catch((e: Error) => { if (!gone) setError(e.message); });
    return () => { gone = true; };
  }, [dataset.id, dataset.lastWrittenAt]);
  // Leaving stops what was running: nobody is there to read it, and a model costs.
  useEffect(() => () => stop.current?.abort(), []);
  useEffect(() => { log.current?.scrollTo?.({ top: log.current.scrollHeight }); }, [talk.log.length, talk.busy]);

  const { plan, report } = talk;
  const changes = useMemo(() => (plan && report ? changesOf(plan, report.isNew) : []), [plan, report]);
  const left = changes.filter((c) => !talk.kept.includes(c.mark));
  const current = left.find((c) => c.id === at) ?? left[0];
  const kept = (id: string) => { const c = changes.find((x) => x.id === id); return !!c && talk.kept.includes(c.mark); };
  const columns = useMemo(() => {
    const names = dataset.columnSchema.map((c) => c.name);
    return names.length ? names : Array.from(new Set((rows ?? []).flatMap((r) => Object.keys(r))));
  }, [dataset.columnSchema, rows]);
  const idle = !talk.busy;
  const canEdit = idle && !talk.connected;

  const go = (id: string) => {
    const c = changes.find((x) => x.id === id);
    if (!c) return;
    setAt(c.id);
    setTab(c.tab);
    setSide("work");
  };

  const ask = async (request: string | null) => {
    if (!model || !idle) return;
    const mine = ++turn.current;
    const control = new AbortController();
    stop.current = control;
    const before = talk.log.flatMap((e) => (e.k === "me" ? [e.text] : []));
    onTalk((t) => ({ ...remember(t), connected: null, busy: "Reading the source", log: request ? [...t.log, { k: "me", text: request }] : t.log }));
    let ended = false;
    try {
      await askAgent(env, { datasetId: dataset.id, model, request, before, plan: talk.connected ? null : plan }, (e) => {
        if (turn.current !== mine) return;
        if (e.type === "done" || e.type === "failed") ended = true;
        if (e.type === "plan") setTab("model");
        onTalk((t) => heard(t, e));
      }, control.signal);
      if (!ended && turn.current === mine) onTalk((t) => heard(t, { type: "failed", message: "The answer was cut before its end. Ask again." }));
    } catch (e) {
      if (turn.current !== mine) return;
      onTalk((t) => heard(t, { type: "failed", message: control.signal.aborted ? "Stopped." : (e as Error).message }));
    } finally {
      if (stop.current === control) stop.current = null;
    }
  };

  /** A change made by hand is tried on every row like the agent's own. */
  const apply = async (next: Plan | null) => {
    const mine = ++turn.current;
    if (!next) return onTalk((t) => ({ ...remember(t), plan: null, report: null, kept: [] }));
    if (!next.fields.length || !next.key.length) return onTalk((t) => ({ ...t, log: [...t.log, { k: "say", text: "A plan needs at least one column, and a key to tell the objects apart." }] }));
    onTalk((t) => ({ ...remember(t), busy: "Testing on every row" }));
    try {
      const r = await testPlan(env, dataset.id, next);
      if (turn.current === mine) onTalk((t) => ({ ...t, plan: next, report: r, busy: null }));
    } catch (e) {
      if (turn.current === mine) onTalk((t) => ({ ...t, busy: null, log: [...t.log, { k: "say", text: (e as Error).message }] }));
    }
  };

  const connect = async () => {
    if (!plan) return;
    onTalk((t) => ({ ...t, busy: "Connecting" }));
    try {
      const made = await connectPlan(env, dataset.id, plan);
      onTalk((t) => ({ ...t, busy: null, connected: made, past: [], log: [...t.log, { k: "say", text: `Connected. ${num(made.objects)} objects written${made.linked ? `, ${num(made.linked)} links` : ""}.` }] }));
      onChanged();
    } catch (e) {
      onTalk((t) => ({ ...t, busy: null, log: [...t.log, { k: "say", text: (e as Error).message }] }));
    }
  };
  const takeBack = async () => {
    const made = talk.connected;
    if (!made) return;
    setSure(false);
    onTalk((t) => ({ ...t, busy: "Taking it back" }));
    try {
      const r = await disconnectPlan(env, made.pipelineId);
      onTalk((t) => ({ ...t, busy: null, connected: null, log: [...t.log, { k: "say", text: `Taken back. ${num(r.objects)} objects removed, the source is untouched.` }] }));
      onChanged();
    } catch (e) {
      onTalk((t) => ({ ...t, busy: null, log: [...t.log, { k: "say", text: (e as Error).message }] }));
    }
  };

  const age = since(dataset.lastWrittenAt, now);
  const others = reads.filter((r) => r.type !== "object_type");
  const newIn = (t: Tab) => left.filter((c) => c.tab === t).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <RoundButton label="Back" onClick={onBack}><ChevronLeft /></RoundButton>
        <h1 className="min-w-0 truncate text-[18px] font-normal text-ink">{dataset.name}</h1>
        <span className="text-[14px] text-ink-faint">{num(dataset.rowCount)} rows{age ? `, ${age} ago` : ""}</span>
        <DeleteControl key={dataset.id} className="ml-auto" what="dataset" name={dataset.name} goes={`Its ${num(dataset.rowCount)} rows go with it.`} onDelete={() => deleteDataset(dataset.id)} onDeleted={onDeleted} />
      </div>
      {error ? <p role="alert" className="rounded-xl bg-surface px-4 py-3 text-[15px] text-danger-ink">{error}</p> : null}
      <div className="flex gap-1.5 lg:hidden">
        {([["agent", "Agent"], ["work", "Workspace"]] as const).map(([k, l]) => (
          <button key={k} type="button" aria-pressed={side === k} onClick={() => setSide(k)} className={cn("min-h-10 flex-1 rounded-xl text-[15px]", side === k ? "bg-surface-hover text-ink" : "bg-surface text-ink-faint")}>{l}</button>
        ))}
      </div>

      <div className="grid min-h-[26rem] flex-1 gap-2 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[14rem_minmax(0,1fr)_24rem]">
        <nav aria-label="Explorer" className={cn(PANE, "hidden overflow-y-auto p-2 xl:flex")}>
          <h2 className="px-2 pb-1 pt-1 text-[13px] font-normal text-ink-faint">Sources</h2>
          {datasets.map((d) => (
            <button key={d.id} type="button" title={d.name} aria-current={d.id === dataset.id ? "true" : undefined} onClick={() => onOpen(d.id)} className={cn(FILE, "shrink-0", d.id === dataset.id ? "bg-surface-hover text-ink" : "text-ink-muted hover:bg-surface-hover")}>
              {linked ? <Dot is={linked(d.id) ? "green" : "white"} /> : null}
              <span className="min-w-0 truncate">{d.name}</span>
              {linked && !linked(d.id) ? <span className="sr-only">, not linked</span> : null}
            </button>
          ))}
          <h2 className="px-2 pb-1 pt-4 text-[13px] font-normal text-ink-faint">Ontology</h2>
          {plan && report?.isNew && !types?.includes(plan.type) ? <p className={cn(FILE, "shrink-0 text-ok-ink")}><Dot is="green" /><span className="min-w-0 truncate">{plan.type}</span><span className="ml-auto text-[13px]">new</span></p> : null}
          {(types ?? []).map((t) => <p key={t} className={cn(FILE, "shrink-0 text-ink-muted")}><span className="min-w-0 truncate">{t}</span></p>)}
        </nav>

        <section aria-label="Workspace" className={cn(PANE, "relative", side === "work" ? "flex" : "hidden lg:flex")}>
          <div role="tablist" aria-label="Views" className="flex shrink-0 gap-1 overflow-x-auto p-2 pb-0">
            {TABS.map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn("min-h-9 whitespace-nowrap rounded-lg px-3 text-[15px]", tab === k ? "bg-surface-hover text-ink" : "text-ink-faint hover:text-ink")}>
                {l}
                {newIn(k) ? <span className="ml-1.5 text-[13px] text-ok-ink">+{newIn(k)}</span> : null}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-3 pb-20">
            {tab === "data" ? <DataTab rows={rows} columns={columns} plan={plan} newest={report?.newest ?? null} foot={[feeds, others.length ? `Also read by ${others.map((r) => r.type.replace(/_/g, " ")).join(", ")}` : null]} failed={!!error} /> : null}
            {tab === "model" ? <ModelTab plan={plan} report={report} kept={kept} canEdit={canEdit} onPlan={(p) => void apply(p)} /> : null}
            {tab === "mapping" ? <MappingTab plan={plan} report={report} columns={columns} sample={rows?.[0]} green={!kept("fields")} canEdit={canEdit} numeric={(c) => dataset.columnSchema.find((x) => x.name === c)?.type === "number"} onPlan={(p) => void apply(p)} /> : null}
            {tab === "checks" ? <ChecksTab plan={plan} report={report} /> : null}
          </div>
          {idle && plan && report && !talk.connected ? (
            <div role="group" aria-label="Review" className="absolute inset-x-2 bottom-3 mx-auto flex w-fit max-w-[calc(100%-1rem)] items-center gap-1 rounded-2xl bg-canvas-raised p-1.5 text-[15px] text-ink shadow-2xl ring-1 ring-line-strong">
              {current ? (
                <>
                  {left.length > 1 ? <RoundButton label="Previous change" onClick={() => go(left[(left.indexOf(current) - 1 + left.length) % left.length]!.id)}><ChevronLeft /></RoundButton> : null}
                  <span className="min-w-0 truncate px-1.5">{left.length > 1 ? <span className="text-ink-faint">{left.indexOf(current) + 1} of {left.length}, </span> : null}{current.title}</span>
                  {left.length > 1 ? <RoundButton label="Next change" onClick={() => go(left[(left.indexOf(current) + 1) % left.length]!.id)}><ChevronRight /></RoundButton> : null}
                  {current.id !== "fields" ? <Pill onClick={() => void apply(without(plan, current.id))}>Undo</Pill> : null}
                  <Pill main onClick={() => { onTalk((t) => ({ ...remember(t), kept: [...t.kept, current.mark] })); const next = left.find((c) => c !== current); if (next) { setAt(next.id); setTab(next.tab); } }}>Keep</Pill>
                  {left.length > 1 ? <button type="button" onClick={() => onTalk((t) => ({ ...remember(t), kept: changes.map((c) => c.mark) }))} className="hidden min-h-10 whitespace-nowrap px-2 text-ink-muted hover:text-ink sm:block">Keep all</button> : null}
                </>
              ) : report.problems.length ? (
                <button type="button" onClick={() => setTab("checks")} className="flex min-h-10 min-w-0 items-center gap-2 px-2.5"><Dot is="red" /><span className="min-w-0 truncate">{report.problems[0]}</span></button>
              ) : (
                <>
                  <span className="min-w-0 truncate px-2.5">{num(report.objects)} objects, everything reviewed</span>
                  <Pill main onClick={() => void connect()}>Connect</Pill>
                </>
              )}
            </div>
          ) : null}
          {idle && talk.connected ? (
            <div role="group" aria-label="Connection" className="absolute inset-x-2 bottom-3 mx-auto flex w-fit max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-2xl bg-canvas-raised p-1.5 text-[15px] text-ink shadow-2xl ring-1 ring-line-strong">
              {sure ? (
                <>
                  <span className="min-w-0 px-2.5">Remove the type and its objects?</span>
                  <Pill onClick={() => void takeBack()}>Remove</Pill>
                  <Pill main onClick={() => setSure(false)}>Keep</Pill>
                </>
              ) : (
                <>
                  <span className="flex min-h-10 min-w-0 items-center gap-2 px-2.5"><Dot is="green" />Connected</span>
                  {talk.connected.undoable ? <Pill onClick={() => setSure(true)}>Take back</Pill> : null}
                </>
              )}
            </div>
          ) : null}
        </section>

        <section aria-label="Agent" className={cn(PANE, side === "agent" ? "flex" : "hidden lg:flex")}>
          <div className="flex shrink-0 items-center px-3 pb-1 pt-2">
            <h2 className="mr-auto text-[15px] font-normal text-ink">Agent</h2>
            <button type="button" disabled={!talk.past.length || !idle || !!talk.connected} title="Back to before the last change" onClick={() => onTalk(restore)} className="min-h-9 rounded-lg px-2.5 text-[14px] text-ink-muted hover:bg-surface-hover hover:text-ink disabled:text-ink-ghost disabled:hover:bg-transparent">Restore</button>
          </div>
          <div ref={log} role="log" className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 pb-3">
            {talk.log.map((e, i) =>
              e.k === "me" ? <p key={i} className="whitespace-pre-wrap break-words rounded-xl bg-surface-hover px-3.5 py-2.5 text-[15px] text-ink">{e.text}</p>
              : e.k === "say" ? <p key={i} className="py-0.5 text-[16px] text-ink">{e.text}</p>
              : e.k === "plan" ? (
                // Only the last plan is the one on the table.
                talk.log.findLastIndex((x) => x.k === "plan") === i ? changes.map((c) => (
                  <button key={c.id} type="button" onClick={() => go(c.id)} className="flex min-h-10 items-center gap-2.5 rounded-xl bg-canvas-raised px-3 text-left text-[15px] text-ink hover:bg-surface-hover">
                    <Dot is={talk.kept.includes(c.mark) ? "green" : "white"} />
                    <span className="min-w-0 truncate">{c.title}</span>
                    <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-ink-faint" aria-hidden="true" />
                  </button>
                )) : null
              ) : (
                <details key={i} open={!e.step.ok}>
                  <summary className="flex cursor-pointer list-none items-center gap-2.5 text-[15px] text-ink-muted hover:text-ink [&::-webkit-details-marker]:hidden"><Dot is={e.step.ok ? "green" : "red"} /><span className="min-w-0 break-words">{e.step.title}</span></summary>
                  {e.step.detail.length ? <ul className="ml-[18px] mt-1 space-y-0.5 rounded-lg bg-canvas px-3 py-2 font-mono text-[13px] text-ink-muted">{e.step.detail.map((d) => <li key={d} className="break-words">{d}</li>)}</ul> : null}
                </details>
              ),
            )}
            {talk.busy ? <p role="status" className="flex items-center gap-2.5 text-[15px] text-ink-muted"><Rings />{talk.busy}</p> : null}
            {!talk.log.length && !talk.busy ? (
              model ? (
                <button type="button" onClick={() => void ask(null)} className="mt-auto rounded-xl bg-canvas-raised px-3.5 py-3 text-left text-[15px] text-ink hover:bg-surface-hover">Find what this source is, and connect it</button>
              ) : (
                <p className="mt-auto text-[15px] text-ink-muted">Choose a model to start. Without one, a source is connected by hand in Builder.</p>
              )
            ) : null}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); const t = text.trim(); if (t && model && idle) { setText(""); void ask(t); } }} className="m-2 mt-0 rounded-xl bg-canvas-raised p-2 ring-1 ring-transparent focus-within:ring-brand-edge">
            <span className="inline-block max-w-full truncate rounded-md bg-surface-hover px-2 py-0.5 align-top text-[13px] text-ink-muted">@ {dataset.name}</span>
            <textarea value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} maxLength={1000} rows={2} aria-label="Ask the agent" placeholder={plan ? "Change something" : "Describe the data you want"} className="block w-full resize-none bg-transparent px-1 py-1.5 text-[16px] text-ink outline-none placeholder:text-ink-faint" />
            <div className="flex items-center">
              <ModelPicker models={models} chosen={model} onChoose={onModel} disabled={!idle} side="left" />
              {idle ? (
                <button type="submit" aria-label="Ask" disabled={!text.trim() || !model} className="ml-auto flex h-9 w-9 items-center justify-center rounded-full bg-ink text-inverse hover:bg-ink-muted disabled:opacity-40"><ArrowUp className="h-4 w-4" aria-hidden="true" /></button>
              ) : stop.current ? (
                <button type="button" aria-label="Stop" onClick={() => stop.current?.abort()} className="ml-auto flex h-9 w-9 items-center justify-center rounded-full bg-ink text-inverse hover:bg-ink-muted"><Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" /></button>
              ) : null}
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}

const Nothing = ({ children }: { children: ReactNode }) => <p className="px-1 py-2 text-[15px] text-ink-faint">{children}</p>;

function DataTab({ rows, columns, plan, newest, foot, failed }: { rows: Record<string, unknown>[] | null; columns: string[]; plan: Plan | null; newest: string | null; foot: (string | null)[]; failed: boolean }) {
  if (!rows) return <Nothing>{failed ? "Not read" : "Reading…"}</Nothing>;
  if (!rows.length) return <Nothing>No rows yet</Nothing>;
  const enters = (c: string) => plan?.fields.find((f) => f.column === c)?.property ?? (plan?.links.some((l) => l.column === c) ? "link" : null);
  // What enters comes first: that is what is being read here.
  const shown = plan ? [...columns.filter(enters), ...columns.filter((c) => !enters(c))] : columns;
  const old = (r: Record<string, unknown>) => !!plan?.newest && newest !== null && String(r[plan.newest] ?? "") !== newest;
  return (
    <>
      <div className="overflow-x-auto">
        <table className="whitespace-nowrap text-left font-mono text-[13px]">
          <thead>
            <tr>
              {shown.map((c) => (
                <th key={c} scope="col" className="px-3 pb-2 align-bottom font-normal text-ink-faint">
                  {plan ? <span className="block min-h-5 font-sans text-[14px] text-ok-ink">{enters(c)}</span> : null}
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className={cn("hover:bg-surface-hover", old(r) ? "text-ink-ghost line-through" : "text-ink-muted")}>
                {shown.map((c) => <td key={c} className="max-w-[260px] truncate px-3 py-1.5">{cell(r[c])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-3 pt-3 text-[14px] text-ink-faint">First {rows.length} rows. {rows.every(old) ? `All older: only ${newest} enters` : foot.filter(Boolean).join(". ")}.</p>
    </>
  );
}

function ModelTab({ plan, report, kept, canEdit, onPlan }: { plan: Plan | null; report: Report | null; kept: (id: string) => boolean; canEdit: boolean; onPlan: (p: Plan) => void }) {
  if (!plan || !report) return <Nothing>Nothing proposed yet</Nothing>;
  const box = "rounded-2xl p-4";
  return (
    <div className="grid max-w-3xl gap-3 sm:grid-cols-2">
      <section aria-label={plan.type} className={cn(box, kept("type") ? "bg-canvas-raised" : "bg-ok-soft")}>
        <h3 className="text-[18px] font-normal text-ink">
          {canEdit && report.isNew ? (
            <button type="button" title="Rename" className="max-w-full truncate hover:underline" onClick={async () => { const n = (await askText("Name of the type", plan.type))?.trim(); if (n && n !== plan.type) onPlan({ ...plan, type: n }); }}>{plan.type}</button>
          ) : plan.type}
        </h3>
        <p className="text-[32px] font-light leading-tight text-ink">{num(report.objects)} <span className="text-[14px] font-normal text-ink-muted">objects{report.updates ? `, ${num(report.updates)} already there` : ""}</span></p>
        {plan.links.map((l) => <p key={l.link} className="mt-2 flex w-fit max-w-full items-center gap-2 rounded-full bg-surface-hover px-3 py-1 text-[14px] text-ink"><Dot is={kept(`link ${l.link}`) ? "green" : "white"} /><span className="truncate">{l.link.replace(/_/g, " ")}, {l.type}</span></p>)}
        <ul className="mt-3">
          {plan.fields.map((f) => <li key={f.property} className="flex justify-between gap-3 py-1 text-[15px] text-ink-muted"><span className="min-w-0 truncate">{f.property.replace(/_/g, " ")}</span><span className="shrink-0 text-[13px] text-ink-faint">{plan.key.includes(f.property) ? "key" : f.kind}</span></li>)}
        </ul>
      </section>
      {Array.from(new Set(plan.links.map((l) => l.type))).map((t) => {
        const l = report.links.find((x) => x.type === t);
        return (
          <section key={t} aria-label={t} className={cn(box, "h-fit bg-canvas-raised")}>
            <h3 className="truncate text-[18px] font-normal text-ink">{t}</h3>
            <p className="text-[32px] font-light leading-tight text-ink">{num(l?.matched ?? 0)} <span className="text-[14px] font-normal text-ink-muted">of {num(l?.values ?? 0)} found</span></p>
            <p className="mt-2 w-fit max-w-full truncate rounded-full bg-surface-hover px-3 py-1 text-[14px] text-ink">has many {plan.type}</p>
          </section>
        );
      })}
    </div>
  );
}

const NEXT: Record<Kind, Kind> = { text: "number", number: "date", date: "text" };

function MappingTab({ plan, report, columns, sample, green, canEdit, numeric, onPlan }: { plan: Plan | null; report: Report | null; columns: string[]; sample: Record<string, unknown> | undefined; green: boolean; canEdit: boolean; numeric: (c: string) => boolean; onPlan: (p: Plan) => void }) {
  if (!plan || !report) return <Nothing>Nothing mapped yet</Nothing>;
  const used = new Set([...plan.fields.map((f) => f.column), ...plan.links.map((l) => l.column)]);
  const out = columns.filter((c) => !used.has(c));
  const line = cn("grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_6.5rem] items-center gap-x-3 rounded-xl px-3.5 py-2", green ? "bg-ok-soft" : "bg-canvas-raised");
  return (
    <div className="max-w-3xl">
      <ul className="space-y-1">
        {plan.links.map((l) => (
          <li key={l.link} className={line}>
            <code className="break-words font-mono text-[13px] text-ink-muted">{l.column}</code>
            <span className="min-w-0 break-words text-[15px] text-ink">link to {l.type}</span>
            <span className="truncate text-right text-[13px] text-ink-faint">{l.property}</span>
          </li>
        ))}
        {plan.fields.map((f) => (
          <li key={f.property} className={line}>
            <span className="min-w-0"><code className="block break-words font-mono text-[13px] text-ink-muted">{f.column}</code><span className="block truncate text-[13px] text-ink-faint">{cell(sample?.[f.column])}</span></span>
            {canEdit ? <button type="button" title="Rename" onClick={async () => { const n = (await askText(`Name for ${f.column}`, f.property))?.trim(); if (n && n !== f.property) onPlan(rename(plan, f.property, n)); }} className="min-w-0 break-words text-left text-[15px] text-ink hover:underline">{f.property}</button> : <span className="min-w-0 break-words text-[15px] text-ink">{f.property}</span>}
            <span className="flex items-center justify-end gap-1">
              {canEdit ? <button type="button" aria-label={`${f.property} is ${f.kind}. Change`} onClick={() => onPlan({ ...plan, fields: plan.fields.map((x) => (x === f ? { ...x, kind: NEXT[x.kind] } : x)) })} className="min-h-8 rounded-lg px-2 text-[13px] text-ink-muted hover:bg-surface-hover hover:text-ink">{f.kind}</button> : <span className="px-2 text-[13px] text-ink-faint">{f.kind}</span>}
              {canEdit ? <button type="button" aria-label={`Leave out ${f.column}`} onClick={() => onPlan(leaveOut(plan, f.property))} className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-faint hover:bg-surface-hover hover:text-ink"><X className="h-4 w-4" aria-hidden="true" /></button> : null}
            </span>
          </li>
        ))}
      </ul>
      {out.length ? (
        <>
          <h3 className="px-1 pb-2 pt-5 text-[14px] font-normal text-ink-faint">Left out</h3>
          <ul className="flex flex-wrap gap-1.5">
            {out.map((c) => (
              <li key={c} className="flex min-h-9 max-w-full items-center gap-2 rounded-lg bg-canvas-raised pl-3 pr-1">
                <Dot is="red" />
                <code className="min-w-0 truncate font-mono text-[13px] text-ink-muted">{c}</code>
                {canEdit ? <button type="button" aria-label={`Bring in ${c}`} onClick={() => onPlan(bringIn(plan, c, numeric(c) ? "number" : "text"))} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-faint hover:bg-surface-hover hover:text-ink"><Plus className="h-4 w-4" aria-hidden="true" /></button> : <span className="w-2" />}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

function Check({ big, says, share, children }: { big: string; says: string; share?: number; children?: ReactNode }) {
  return (
    <section className="h-fit rounded-2xl bg-canvas-raised p-4">
      <p className="text-[36px] font-light leading-tight text-ink">{big}</p>
      <p className="text-[15px] text-ink-muted">{says}</p>
      {share !== undefined ? <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-hover"><div className={cn("h-full rounded-full", share === 0 ? "bg-danger" : "bg-ok")} style={{ width: `${Math.max(share, 0.01) * 100}%` }} /></div> : null}
      {children}
    </section>
  );
}
const More = ({ label, items }: { label: string; items: string[] }) => (
  <details className="mt-3 text-[14px]"><summary className="w-fit cursor-pointer list-none rounded-full bg-surface-hover px-3 py-1.5 text-ink [&::-webkit-details-marker]:hidden">{label}</summary><ul className="mt-2 space-y-0.5 font-mono text-[13px] text-ink-muted">{items.map((x) => <li key={x} className="break-words">{x}</li>)}</ul></details>
);

function ChecksTab({ plan, report }: { plan: Plan | null; report: Report | null }) {
  if (!plan || !report) return <Nothing>Nothing tested yet</Nothing>;
  const odd = report.fields.filter((f) => f.unreadable || f.blank);
  return (
    <div className="flex max-w-3xl flex-col gap-3">
      {report.problems.map((p) => <p key={p} className="flex items-baseline gap-2.5 rounded-xl bg-danger-soft px-4 py-3 text-[15px] text-danger-ink"><Dot is="red" />{p}</p>)}
      {report.duplicateExample.length ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {report.duplicateExample.map((r, i) => <ul key={i} className="rounded-xl bg-canvas-raised p-3 font-mono text-[13px] text-ink-muted">{Object.entries(r).map(([k, v]) => <li key={k} className="flex justify-between gap-3"><span>{k}</span><span className={cn("min-w-0 truncate", cell(v) !== cell(report.duplicateExample[1 - i]?.[k]) && "text-danger-ink")}>{cell(v)}</span></li>)}</ul>)}
        </div>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Check big={num(report.kept)} says={report.kept === report.rows ? "rows, all of them" : `of ${num(report.rows)} rows, ${plan.newest} ${report.newest}`} />
        <Check big={num(report.duplicates)} says={`duplicates by ${plan.key.join(" + ")}`} />
        {report.links.map((l) => (
          <Check key={l.link} big={num(l.matched)} says={`of ${num(l.values)} found in ${l.type}`} share={l.values ? l.matched / l.values : 0}>
            {l.missing.length ? <More label={l.values - l.matched > l.missing.length ? `${l.missing.length} of the others` : `See the ${num(l.values - l.matched)} other${l.values - l.matched === 1 ? "" : "s"}`} items={l.missing} /> : null}
          </Check>
        ))}
        {odd.map((f) => (
          <Check key={f.property} big={num(f.filled)} says={`${f.property.replace(/_/g, " ")} read`} share={report.kept ? f.filled / report.kept : 0}>
            <More label={`${num(f.unreadable + f.blank)} empty`} items={[...(f.blank ? [`${num(f.blank)} blank${plan.key.includes(f.property) ? ", written “Not stated”" : ""}`] : []), ...(f.unreadable ? [`${num(f.unreadable)} written ${f.unreadableAs.map((v) => `“${v}”`).join(", ")}`] : [])]} />
          </Check>
        ))}
      </div>
    </div>
  );
}
