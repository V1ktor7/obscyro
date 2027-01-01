"use client";

/**
 * A source, in one tab: how it arrives, what it becomes, and its rows.
 *
 * What four pages said apart (connections, syncs, pipelines, lineage) is said
 * here of the one source that is read. What runs is run from here; the steps
 * are changed in the editor, which opens in a tab of its own.
 */

import { Check, ChevronRight, Copy, History, Play } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";

import { askText } from "../ask-text";
import { listSyncRuns, type Source, type Sync } from "../connectivity-api";
import { deleteDataset, folderOf, type Dataset } from "../datasets-api";
import { DeleteControl } from "../DeleteControl";
import { listPipelineRuns, type Pipeline } from "../pipelines-api";
import { Pill, since } from "./data-ui";
import { sizeOf, useRows } from "./MappingView";
import { Dot, num, Rows, Tile } from "./results";
import { hostOf, howOften, outputsOf, pipelinesOf, stepsOf } from "./source-state";

const NEW_FOLDER = "\u0000new";

/** What is running, and what the last run asked from here answered. Kept by the frame: a tab is left while it runs. */
export interface Runs {
  busy: ReadonlySet<string>;
  said: Record<string, { ok: boolean; text: string }>;
  run: (what: "sync" | "pipeline", id: string) => void;
}

export interface SourceTabProps {
  dataset: Dataset;
  now: number;
  feeds: string;
  linked: boolean;
  trouble: string | null;
  folders: string[];
  /** Null when they could not be read. */
  syncs: Sync[] | null;
  sources: Source[];
  pipelines: Pipeline[];
  nameOf: (datasetId: string) => string | undefined;
  runs: Runs;
  /** Opens the editor on a pipeline; absent when the role does not open it. */
  onSteps?: (pipelineId: string) => void;
  /** Makes an empty pipeline that reads this source, and opens it. */
  onNewSteps?: () => void;
  onMove: (folder: string | null) => void;
  onMap: () => void;
  /** The line one writes to the agent in, and what stands over it. */
  write: ReactNode;
  onDeleted: () => void;
}

export function SourceTab({ dataset, now, feeds, linked, trouble, folders, syncs, sources, pipelines, nameOf, runs, onSteps, onNewSteps, onMove, onMap, write, onDeleted }: SourceTabProps) {
  const { rows, columns, readBy, error } = useRows(dataset, 50);
  const note: ReactNode = [sizeOf(dataset, now), readBy.length ? `also read by ${Array.from(new Set(readBy)).join(", ")}` : null].filter(Boolean).join(", ");
  const arrives = syncs?.filter((s) => s.datasetId === dataset.id) ?? [];
  const filledBy = pipelinesOf(pipelines, dataset.id, "dataset_output");
  const becomes = pipelinesOf(pipelines, dataset.id, "dataset_input");
  return (
    <div className="flex min-h-0 flex-1 flex-col">
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-6 sm:px-5 [&>*]:shrink-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto flex min-w-0 items-center gap-2.5 text-[16px] text-ink-muted"><Dot is={trouble ? "red" : linked ? "green" : "hollow"} />{feeds}</span>
        <select aria-label="Folder" value={folderOf(dataset) ?? ""} onChange={async (e) => { const v = e.target.value; if (v !== NEW_FOLDER) return onMove(v || null); const n = (await askText("Name of the folder"))?.trim(); if (n) onMove(n.replace(/[/\s]+/g, " ").slice(0, 80)); }} className="min-h-10 max-w-[200px] rounded-full bg-surface-hover px-3 text-[15px] text-ink">
          <option value="">No folder</option>
          {folders.map((f) => <option key={f} value={f}>{f}</option>)}
          <option value={NEW_FOLDER}>New folder…</option>
        </select>
        <DeleteControl what="dataset" name={dataset.name} goes={`Its ${num(dataset.rowCount)} rows go with it.`} onDelete={() => deleteDataset(dataset.id)} onDeleted={onDeleted} />
        <Pill main onClick={onMap}>Map it</Pill>
      </div>
      {error ? <p role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-[15px] text-danger-ink">{error}</p> : null}

      <Part title="How it arrives">
        {syncs === null ? <Plain>This could not be read.</Plain> : null}
        {arrives.map((s) => {
          const from = sources.find((x) => x.id === s.sourceId);
          return (
            <Line key={s.id} id={s.id} name={s.name} title={howOften(s)} says={[hostOf(from) ?? from?.name, s.lastRunAt ? `last read ${since(s.lastRunAt, now)} ago` : null].filter(Boolean).join(", ")} failed={s.consecutiveFailures > 0 ? (s.lastError ?? "The last read failed.") : null} runs={runs} onRun={s.mode === "stream" ? undefined : () => runs.run("sync", s.id)}
              history={async () => (await listSyncRuns(s.id, 10)).runs.map((r) => ({ id: r.id, at: r.startedAt, ok: r.status === "succeeded", text: r.error ?? `${num(r.rowsRead)} read, ${num(r.rowsWritten)} written` }))} now={now}>
              {from?.webhookUrl ? <Address url={from.webhookUrl} /> : null}
            </Line>
          );
        })}
        {filledBy.map((p) => <Plain key={p.id}>Written by {p.name}</Plain>)}
        {syncs && !arrives.length && !filledBy.length ? <Plain>{dataset.kind === "stream" ? "No address sends to it yet." : "From a file. It does not change by itself."}</Plain> : null}
      </Part>

      <Part title="What it becomes" action={onNewSteps ? <button type="button" onClick={onNewSteps} className="min-h-9 rounded-full px-3 text-[14px] text-ink-muted hover:bg-surface-hover hover:text-ink">Add steps by hand</button> : null}>
        {becomes.map((p) => (
          <Line key={p.id} id={p.id} name={p.name} title={outputsOf(p, nameOf).join(", ") || p.name} says={[p.status === "live" ? "Each time rows arrive" : p.status === "paused" ? "Paused" : "When you run it", p.lastRunAt ? `last run ${since(p.lastRunAt, now)} ago` : "never run"].join(", ")} failed={p.lastStatus === "failed" ? (p.lastError ?? "The last run failed.") : null} runs={runs} onRun={() => runs.run("pipeline", p.id)}
            history={async () => (await listPipelineRuns(p.id, 10)).runs.map((r) => ({ id: r.id, at: r.startedAt, ok: r.status === "succeeded", text: r.error ?? `${num(r.rowsIn)} in, ${num(r.rowsOut)} out` }))} now={now}
            more={onSteps ? <Pill onClick={() => onSteps(p.id)}>Edit steps</Pill> : null}>
            <ol aria-label={`Steps of ${p.name}`} className="flex flex-wrap items-center gap-1.5">
              {stepsOf(p).map((n, i) => (
                <li key={n.id} className="flex max-w-full items-center gap-1.5">
                  {i ? <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-faint" aria-hidden="true" /> : null}
                  <span className="min-w-0 truncate rounded-full bg-surface px-3 py-1.5 text-[14px] text-ink-muted">{n.name}</span>
                </li>
              ))}
            </ol>
          </Line>
        ))}
        {!becomes.length ? <Plain>{linked ? "Mapped straight onto its type." : "Nothing yet. Map it, and the agent proposes the steps."}</Plain> : null}
      </Part>

      <Tile name={rows?.length ? `First ${rows.length} rows` : dataset.name} note={note}><Rows rows={rows} columns={columns} failed={!!error} /></Tile>
    </div>
    <div className="shrink-0 px-3 pb-3 pt-2 sm:px-5">{write}</div>
    </div>
  );
}

function Part({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-1.5">
      <h2 className="flex min-h-9 items-center justify-between pl-1 text-[15px] font-normal text-ink-faint">{title}{action}</h2>
      {children}
    </section>
  );
}
const Plain = ({ children }: { children: ReactNode }) => <p className="rounded-2xl bg-canvas-raised px-4 py-3.5 text-[15px] text-ink-muted">{children}</p>;

interface Past {
  id: string;
  at: string;
  ok: boolean;
  text: string;
}

/** One thing that runs: when, how it went, and its past on demand. */
function Line({ id, name, title, says, failed, runs, onRun, history, more, now, children }: { id: string; name: string; title: string; says: string; failed: string | null; runs: Runs; onRun?: () => void; history: () => Promise<Past[]>; more?: ReactNode; now: number; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [past, setPast] = useState<Past[] | string | null>(null);
  const busy = runs.busy.has(id);
  const said = runs.said[id];
  useEffect(() => {
    // Read again once a run is over: it is the line one looks for.
    if (!open || busy) return;
    let live = true;
    history().then((p) => { if (live) setPast(p); }).catch((e: Error) => { if (live) setPast(e.message); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `history` is another function at each drawing, and reads the same thing.
  }, [open, busy, id]);
  return (
    <div role="group" aria-label={name} className="flex flex-col gap-3 rounded-2xl bg-canvas-raised p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto min-w-0">
          <span className="block truncate text-[17px] text-ink" title={name}>{title}</span>
          <span className="block text-[14px] text-ink-faint">{says}</span>
        </span>
        {more}
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={cn("flex min-h-10 items-center gap-2 rounded-full px-4 text-[15px] hover:bg-surface-hover hover:text-ink", open ? "bg-surface-hover text-ink" : "text-ink-muted")}><History className="h-4 w-4" aria-hidden="true" />History</button>
        {onRun ? <Pill disabled={busy} onClick={onRun} className="flex items-center gap-2"><Play className="h-4 w-4" aria-hidden="true" />{busy ? "Running…" : "Run now"}</Pill> : null}
      </div>
      {children}
      {said && !busy ? <p role="status" className={cn("text-[15px]", said.ok ? "text-ok-ink" : "text-danger-ink")}>{said.text}</p> : failed && !busy ? <p className="text-[15px] text-danger-ink">{failed}</p> : null}
      {open ? (
        past === null ? <p role="status" className="text-[15px] text-ink-faint">Reading…</p>
        : typeof past === "string" ? <p role="alert" className="text-[15px] text-danger-ink">{past}</p>
        : !past.length ? <p className="text-[15px] text-ink-faint">It has not run yet.</p>
        : (
          <ul aria-label="Runs" className="flex flex-col gap-1.5">
            {past.map((r) => (
              <li key={r.id} className="flex items-baseline gap-2.5 text-[14px]">
                <Dot is={r.ok ? "green" : "red"} /><span className="sr-only">{r.ok ? "Done" : "Failed"}</span>
                <span className="w-16 shrink-0 text-ink-faint" title={r.at}>{since(r.at, now)}</span>
                <span className={cn("min-w-0 break-words", r.ok ? "text-ink-muted" : "text-danger-ink")}>{r.text}</span>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </div>
  );
}

/** The address another system sends to. */
function Address({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <code className="min-w-0 flex-1 truncate rounded-full bg-surface px-4 py-2.5 text-[13px] text-ink-muted" title={url}>{url}</code>
      <Pill onClick={() => void navigator.clipboard.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => undefined)} className="flex items-center gap-2">{copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}{copied ? "Copied" : "Copy"}</Pill>
    </div>
  );
}
