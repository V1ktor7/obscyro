"use client";

/**
 * The Data page: sources and mappings on the left, and one thing at a time in
 * the middle, each in a tab that can be closed.
 *
 * A tab is a mapping (the conversation about a source), a source (its rows) or
 * a file being read before it enters. More kinds will come: the ontology, the
 * twin. A tab already open is shown again rather than opened twice.
 *
 * Imports live in this page's memory and nowhere else. They hold the rows of a
 * file that may be a patient record, so they are not kept in the browser's
 * storage and not sent: leaving the Data page lets go of them.
 */

import { Database, FileText, Link2, Maximize2, Menu, Minimize2, Plus, Radio, Table as TableIcon, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";

import { askText } from "../ask-text";
import { listDatasources } from "../connectivity-api";
import { parseCsvRows } from "../csv-parse";
import { createDataset, deleteDataset, folderOf, listDatasets, loadRows, moveDataset, type Dataset } from "../datasets-api";
import { DeleteControl } from "../DeleteControl";
import { listPipelines, type Pipeline } from "../pipelines-api";
import { useStudio } from "../StudioShell";
import { fetchModels, keepModel, keptModel, labelOf, modelToAsk, propose, type Models } from "./data-assistant-api";
import type { Connected } from "./data-agent-api";
import { Card, Cards, Pill, RoundButton, since } from "./data-ui";
import { describe as describeColumns, differ, freeName, isIn, newDraft, step, withChanges } from "./import-engine";
import { feedsOf, feedsText } from "./feeds";
import { ImportView, type Import } from "./ImportView";
import { MappingView, sizeOf, useRows } from "./MappingView";
import { ProjectMenu } from "./ProjectMenu";
import { Dot, num, Rows, Tile } from "./results";
import { isLive, SidePanel, type At, type MappingLine } from "./SidePanel";
import { useTalks } from "./use-talks";

/** What the API takes in one version. */
const MAX_ROWS = 50_000;

/** The connection the agent made for a source, if there is one: its pipeline says so by its name. */
function connectionOf(pipelines: readonly Pipeline[], datasetId: string): Connected | null {
  const p = pipelines.find((x) => x.slug.startsWith(`link-${datasetId.slice(0, 8)}-`) && x.lastStatus === "succeeded");
  if (!p) return null;
  return { pipelineId: p.id, objects: 0, linked: 0, undoable: p.nodes.some((n) => n.kind === "object_output" && n.config.madeType === true) };
}

/** What this browser remembers of a project: which tabs were open, and the folders that hold nothing yet. */
function recall<T>(store: () => Storage, key: string, or: T): T {
  try {
    return (JSON.parse(store().getItem(key) ?? "null") as T | null) ?? or;
  } catch {
    return or;
  }
}
function keep(store: () => Storage, key: string, value: unknown): void {
  try {
    store().setItem(key, JSON.stringify(value));
  } catch {
    /* A browser that keeps nothing still works. */
  }
}
const session = () => window.sessionStorage;
const local = () => window.localStorage;
const isKept = (a: unknown): a is At => typeof a === "string" && /^[ms]:/.test(a);

/** `source`: the dataset a link asked for. */
export default function DataView({ source = null }: { source?: string | null }) {
  const { hasKey, selectedEnv } = useStudio();
  if (!hasKey) return <p className="p-8 text-sm text-ink-faint">Sign in to see your data.</p>;
  if (!selectedEnv) return <div className="m-auto w-72"><ProjectMenu /></div>;
  // Another project is another page: nothing of a file crosses over.
  return <Data key={selectedEnv} env={selectedEnv} first={source} />;
}

function Data({ env, first }: { env: string; first: string | null }) {
  const router = useRouter();
  const { fullScreen, setFullScreen, bumpOntology } = useStudio();
  const [datasets, setDatasets] = useState<Dataset[] | null>(null);
  const [feeds, setFeeds] = useState<Map<string, string[]> | null>(null);
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [models, setModels] = useState<Models | null>(null);
  const [kept, setKept] = useState<string | null>(null);
  const [imports, setImports] = useState<Import[]>([]);
  const [removed, setRemoved] = useState<Import[]>([]);
  const [tabs, setTabs] = useState<At[]>(() => {
    const was = recall<unknown[]>(session, `obscyro.data.tabs.${env}`, []);
    const open = Array.isArray(was) ? was.filter(isKept) : [];
    return first && !open.includes(`s:${first}`) ? [...open, `s:${first}`] : open;
  });
  const [at, setAt] = useState<At>(() => (first ? `s:${first}` : recall<At>(session, `obscyro.data.at.${env}`, "new")));
  const [made, setMade] = useState<string[]>(() => recall<string[]>(local, `obscyro.data.folders.${env}`, []));
  /** What was typed and not sent, for each conversation. */
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  /** The left panel, called over the page where there is no room for it beside. */
  const [side, setSide] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const picker = useRef<HTMLInputElement>(null);
  const latest = useRef({ tabs, at });
  latest.current = { tabs, at };
  /** The question in flight for each import. An answer to an older one is let go. */
  const asked = useRef(new Map<string, number>());

  const load = useCallback(async () => {
    try {
      const [list, by] = await Promise.all([
        listDatasets(env),
        // Half an answer would say "not linked" of a source that is.
        Promise.all([listDatasources(env), listPipelines(env)]).then(([m, p]) => { setPipelines(p.pipelines); return feedsOf(m.datasources, p.pipelines); }).catch(() => null),
      ]);
      setFeeds(by);
      setDatasets(list.datasets);
      setNow(Date.now());
    } catch (e) {
      setDatasets((d) => d ?? []);
      setError((e as Error).message);
    }
  }, [env]);
  useEffect(() => {
    void load();
    setKept(keptModel());
    // Without the list there is no model to ask, and the page works by hand.
    fetchModels(env).then(setModels).catch(() => setModels(null));
  }, [env, load]);

  const known = useCallback((id: string) => connectionOf(pipelines, id), [pipelines]);
  const talks = useTalks(env, known, () => { void load(); bumpOntology(); });

  useEffect(() => { keep(session, `obscyro.data.tabs.${env}`, tabs.filter(isKept)); keep(session, `obscyro.data.at.${env}`, at.startsWith("i:") ? "new" : at); }, [env, tabs, at]);
  useEffect(() => keep(local, `obscyro.data.folders.${env}`, made), [env, made]);
  // On a narrow screen the row of tabs is longer than what shows: the one that is read stays in sight.
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => { row.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({ block: "nearest", inline: "nearest" }); }, [at, tabs, datasets]);
  // The other pages have no way out of the full screen: it is left with this one.
  useEffect(() => () => setFullScreen(false), [setFullScreen]);

  const show = useCallback((to: At) => {
    setAt(to);
    setSide(false);
    setError(null);
    if (to !== "new" && to !== "live") setTabs((l) => (l.includes(to) ? l : [...l, to]));
  }, []);
  /** Close a tab; what is read next is the one beside it, or `then`. */
  const close = (gone: At, then?: At) => {
    // Read as they are now: a file can finish entering long after it was sent.
    const open = latest.current.tabs;
    const i = open.indexOf(gone);
    const left = open.filter((t) => t !== gone);
    setTabs(then ? open.flatMap((t) => (t === gone ? (left.includes(then) ? [] : [then]) : [t])) : left);
    if (latest.current.at === gone) setAt(then ?? left[Math.min(i, left.length - 1)] ?? "new");
  };

  const model = modelToAsk(models, kept);
  const onModel = (id: string) => { keepModel(id); setKept(id); };
  const change = useCallback((id: string, fn: (i: Import) => Import) => setImports((l) => l.map((i) => (i.id === id ? fn(i) : i))), []);

  /** One question to the assistant: the first reading when `request` is null, else what the person asked for. */
  const question = async (imp: Import, request: string | null) => {
    if (!model) return;
    const turn = (asked.current.get(imp.id) ?? 0) + 1;
    asked.current.set(imp.id, turn);
    const live = () => asked.current.get(imp.id) === turn;
    change(imp.id, (i) => ({ ...i, busy: request ? "Working on your request" : "Finding what the columns mean", note: null, proposal: null }));
    try {
      const res = await propose(env, { model, columns: describeColumns(imp.draft), request });
      if (!live()) return;
      change(imp.id, (i) => {
        const fields = withChanges(i.draft, res.changes, request !== null);
        const moved = differ(i.draft.fields, fields);
        if (!request) return { ...i, busy: null, draft: moved.length ? step(i.draft, "As the AI read it", labelOf(models, model) ?? "AI", { fields }) : i.draft };
        if (!moved.length) return { ...i, busy: null, note: res.cannot ?? "Nothing to change." };
        const say = request.replace(/^About the column "[^"]*": /, "");
        return { ...i, busy: null, proposal: { fields, say: say.length > 90 ? `${say.slice(0, 89)}…` : say }, note: null };
      });
    } catch (e) {
      if (live()) change(imp.id, (i) => ({ ...i, busy: null, note: `${(e as Error).message}${request ? "" : " The software's own reading stands."}` }));
    }
  };

  const take = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      if (!/\.(csv|tsv|txt)$/i.test(file.name)) throw new Error("Only CSV files can be read for now.");
      const rows = parseCsvRows(await file.text());
      if (!rows.length) throw new Error("No rows found in that file.");
      if (Object.keys(rows[0]!).length > 150) throw new Error("This file has more than 150 columns.");
      const imp: Import = { id: `${Date.now()}`, draft: newDraft(file.name, rows), busy: null, proposal: null, note: null, fresh: true };
      setImports((l) => [imp, ...l]);
      show(`i:${imp.id}`);
      void question(imp, null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const discard = (imp: Import) => {
    asked.current.delete(imp.id);
    setImports((l) => l.filter((i) => i.id !== imp.id));
    setRemoved((l) => [{ ...imp, busy: null, proposal: null, fresh: false }, ...l]);
    close(`i:${imp.id}`, undefined);
    setAt("new");
  };

  const connect = async (imp: Import, rows: Record<string, string | number>[]) => {
    if (rows.length > MAX_ROWS) return change(imp.id, (i) => ({ ...i, note: `More than ${MAX_ROWS.toLocaleString("en-CA")} lines would enter. Split the file.` }));
    change(imp.id, (i) => ({ ...i, busy: "Connecting" }));
    let made: Dataset | null = null;
    try {
      // Read again just before: a colleague may have taken the name, and the server would write over their data.
      const { datasets: there } = await listDatasets(env);
      const people = imp.draft.people !== false;
      const name = freeName(imp.draft.file, there.map((d) => d.name));
      made = await createDataset(env, { name, kind: "table", description: people ? `Totals of ${imp.draft.rows.length.toLocaleString("en-CA")} rows. No person` : "From a file" });
      await loadRows(made.id, rows, people ? "Totals of a file" : "File");
      const id = made.id;
      await load();
      // The conversation about it takes the place of the file it came from.
      close(`i:${imp.id}`, `m:${id}`);
      setImports((l) => l.filter((i) => i.id !== imp.id));
    } catch (e) {
      // A dataset with nothing in it is not left behind.
      if (made) await deleteDataset(made.id).catch(() => undefined);
      change(imp.id, (i) => ({ ...i, busy: null, note: (e as Error).message }));
    }
  };

  const newStream = async () => {
    const name = await askText("Name of the live source");
    if (!name?.trim()) return;
    try {
      const ds = await createDataset(env, { name: freeName(name.trim(), (datasets ?? []).map((d) => d.name)), kind: "stream" });
      await load();
      show(`s:${ds.id}`);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  /** Shown moved at once, and put back where the server says when it refuses. */
  const move = async (ids: string[], folder: string | null) => {
    setError(null);
    setDatasets((l) => l && l.map((d) => (ids.includes(d.id) ? { ...d, path: folder ? `/${folder}` : "/" } : d)));
    try {
      for (const id of ids) await moveDataset(env, id, folder);
      if (folder) setMade((l) => l.filter((m) => m !== folder));
    } catch (e) {
      setError((e as Error).message);
      await load();
    }
  };

  const today = useMemo(() => new Date(now).toISOString().slice(0, 10), [now]);
  const linked = feeds ? (id: string) => feeds.has(id) : null;
  const of = (id: string) => datasets?.find((d) => d.id === id);
  const nameOf = (t: At) => (t === "new" ? "New mapping" : t === "live" ? "Live sources" : t.startsWith("i:") ? imports.find((i) => i.id === t.slice(2))?.draft.file : of(t.slice(2))?.name);

  const mappings: MappingLine[] = [
    ...imports.map((i) => ({ at: `i:${i.id}` as const, name: i.draft.file, state: i.busy ? ("working" as const) : ("waiting" as const) })),
    ...(datasets ?? []).flatMap((d) => {
      const t = talks.talks[d.id];
      const connected = t ? t.connected : known(d.id);
      return t?.busy || t?.log.length || connected ? [{ at: `m:${d.id}` as const, name: d.name, state: t?.busy ? ("working" as const) : connected ? ("connected" as const) : ("waiting" as const) }] : [];
    }),
  ];

  const imp = at.startsWith("i:") ? imports.find((i) => i.id === at.slice(2)) : undefined;
  const importId = imp?.id;
  const changeOpen = useCallback((fn: (i: Import) => Import) => { if (importId) change(importId, fn); }, [importId, change]);
  const dataset = at.startsWith("m:") || at.startsWith("s:") ? of(at.slice(2)) : undefined;
  const lost = datasets !== null && !imp && !dataset && at !== "new" && at !== "live";
  /** A tab whose source was deleted elsewhere has nothing to show. */
  const shown = tabs.filter((t) => datasets === null || nameOf(t));

  return (
    <div
      className={cn("relative grid min-h-0 flex-1 gap-2.5 bg-canvas p-2.5", fullScreen ? "grid-cols-1" : "pt-1 lg:grid-cols-[270px_minmax(0,1fr)]")}
      onDragOver={(e) => { if (!e.dataTransfer.types.includes("Files")) return; e.preventDefault(); setOver(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(e) => { if (!e.dataTransfer.types.includes("Files")) return; e.preventDefault(); setOver(false); void take(e.dataTransfer.files[0]); }}
    >
      <h1 className="sr-only">Data</h1>
      <input ref={picker} type="file" accept=".csv,.tsv,.txt" aria-label="Choose a file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void take(f); }} />
      {side ? <div aria-hidden="true" className="absolute inset-0 z-20 bg-canvas/70" onClick={() => setSide(false)} /> : null}
      <nav aria-label="Data" onKeyDown={(e) => { if (e.key === "Escape" && side) { e.stopPropagation(); setSide(false); } }} className={cn("min-h-0 flex-col gap-0.5 overflow-y-auto rounded-2xl bg-surface p-2.5", side ? "absolute inset-y-2.5 left-2.5 z-30 flex w-[290px] shadow-2xl" : fullScreen ? "hidden" : "hidden lg:flex")}>
        <SidePanel env={env} at={at} onOpen={show} mappings={mappings} datasets={datasets} linked={linked} made={made} onMade={setMade} onMove={(ids, f) => void move(ids, f)} />
      </nav>

      <section aria-label="Open tab" className={cn("flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl bg-surface", over && "ring-2 ring-ink")}>
        <div className="flex shrink-0 items-center gap-1.5 px-2.5 py-2">
          <RoundButton label="Menu" aria-expanded={side} onClick={() => setSide((v) => !v)} className={fullScreen ? "" : "lg:hidden"}><Menu /></RoundButton>
          <div ref={row} role="group" aria-label="Tabs" className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto [scrollbar-width:none]">
            {shown.map((t) => (
              <div key={t} className={cn("flex shrink-0 items-center rounded-[10px]", t === at ? "bg-surface-hover text-ink" : "text-ink-faint hover:text-ink")}>
                <button type="button" aria-current={t === at ? "page" : undefined} title={nameOf(t)} onClick={() => show(t)} className="flex min-h-[38px] max-w-[220px] items-center gap-2 pl-3.5 pr-1 text-[15px]">
                  {t.startsWith("s:") ? <TableIcon className="h-4 w-4 shrink-0" aria-hidden="true" /> : t.startsWith("m:") && talks.of(t.slice(2)).connected ? <Dot is="green" /> : <Dot is="white" />}
                  <span className="min-w-0 truncate">{nameOf(t) ?? "…"}</span>
                </button>
                <button type="button" aria-label={`Close ${nameOf(t) ?? "this tab"}`} onClick={() => close(t)} className="mr-0.5 flex h-[34px] w-[30px] items-center justify-center rounded-lg hover:bg-line-strong"><X className="h-3.5 w-3.5" aria-hidden="true" /></button>
              </div>
            ))}
            {at === "new" || at === "live" ? <span className="flex min-h-[38px] shrink-0 items-center rounded-[10px] bg-surface-hover px-3.5 text-[15px] text-ink">{nameOf(at)}</span> : <RoundButton label="New mapping" onClick={() => show("new")} className="h-9 w-9"><Plus /></RoundButton>}
          </div>
          <RoundButton label={fullScreen ? "Leave the full screen" : "Full screen"} aria-pressed={fullScreen} onClick={() => { setSide(false); setFullScreen(!fullScreen); }}>{fullScreen ? <Minimize2 /> : <Maximize2 />}</RoundButton>
        </div>
        {error ? <p role="alert" className="mx-3 mb-2 flex items-center gap-3 rounded-xl bg-danger-soft px-4 py-2 text-[15px] text-danger-ink"><span className="min-w-0">{error}</span><button type="button" aria-label="Dismiss" onClick={() => setError(null)} className="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-surface-hover"><X className="h-4 w-4" aria-hidden="true" /></button></p> : null}

        {imp ? (
          <ImportView key={imp.id} imp={imp} models={models} model={model} onModel={onModel} onChange={changeOpen} onAsk={(t) => void question(imp, t)} onStop={() => { asked.current.delete(imp.id); changeOpen((i) => ({ ...i, busy: null })); }} onBack={() => show("new")} onDiscard={() => discard(imp)} onConnect={(rows) => void connect(imp, rows)} today={today} />
        ) : dataset && at.startsWith("m:") ? (
          <MappingView key={dataset.id} dataset={dataset} now={now} talks={talks} models={models} model={model} onModel={onModel} text={drafts[dataset.id] ?? ""} onText={(t) => setDrafts((d) => ({ ...d, [dataset.id]: t }))} onSource={() => show(`s:${dataset.id}`)} onAdd={() => show("new")} />
        ) : dataset ? (
          <SourceTab key={dataset.id} dataset={dataset} now={now} feeds={feedsText(feeds, dataset.id)} linked={!!feeds?.has(dataset.id)} folders={Array.from(new Set([...(datasets ?? []).flatMap((d) => folderOf(d) ?? []), ...made])).sort()} onMove={(f) => void move([dataset.id], f)} onMap={() => { show(`m:${dataset.id}`); close(`s:${dataset.id}`, `m:${dataset.id}`); }} onDeleted={() => { talks.forget(dataset.id); setTabs((l) => l.filter((t) => t.slice(2) !== dataset.id)); setAt("new"); void load(); }} />
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-8 sm:px-5">
            {lost ? <p className="mx-auto max-w-[820px] text-[16px] text-ink-muted">This source is no longer there.</p>
            : at === "new" ? <Start sources={(datasets ?? []).filter((d) => linked && !linked(d.id))} now={now} removed={removed} onFile={() => picker.current?.click()} onLive={() => show("live")} onMap={(id) => show(`m:${id}`)} onPutBack={(i) => { setRemoved((l) => l.filter((x) => x.id !== i.id)); setImports((l) => [i, ...l]); show(`i:${i.id}`); }} onErase={(i) => setRemoved((l) => l.filter((x) => x.id !== i.id))} />
            : at === "live" ? <Live sources={datasets?.filter(isLive) ?? null} now={now} linked={linked} onOpen={(id) => show(`s:${id}`)} onNew={() => void newStream()} onAddress={() => router.push(`/studio/sources?view=sources&env=${encodeURIComponent(env)}`)} />
            : <p role="status" className="text-[15px] text-ink-faint">Reading…</p>}
          </div>
        )}
      </section>
    </div>
  );
}

const TILE = "flex min-h-[116px] flex-col items-start justify-between gap-3 rounded-2xl bg-canvas-raised p-[18px] text-left text-[17px] text-ink enabled:hover:bg-surface-hover disabled:text-ink-faint [&>svg]:h-6 [&>svg]:w-6 [&>svg]:text-ink-muted";

function Start({ sources, now, removed, onFile, onLive, onMap, onPutBack, onErase }: { sources: Dataset[]; now: number; removed: Import[]; onFile: () => void; onLive: () => void; onMap: (id: string) => void; onPutBack: (i: Import) => void; onErase: (i: Import) => void }) {
  const [all, setAll] = useState(false);
  const [sure, setSure] = useState<string | null>(null);
  const some = all ? sources : sources.slice(0, 6);
  return (
    <div className={cn("mx-auto flex max-w-[820px] flex-col gap-7 pt-6", !sources.length && !removed.length && "min-h-full justify-center pb-12 pt-0")}>
      <h2 className="text-center text-[28px] font-light text-ink sm:text-[32px]">What do you want to connect?</h2>
      <div>
        <div className="grid gap-3 sm:grid-cols-3">
          <button type="button" onClick={onFile} className={TILE}><FileText aria-hidden="true" />File</button>
          <button type="button" onClick={onLive} className={TILE}><Radio aria-hidden="true" />Live source</button>
          <button type="button" disabled className={TILE}><Database aria-hidden="true" /><span>Database<span className="block text-[14px]">not available yet</span></span></button>
        </div>
        <p className="px-1 pt-3 text-[15px] text-ink-faint">Or drop a CSV file anywhere.</p>
      </div>
      {sources.length ? (
        <section aria-label="Not connected yet">
          <h3 className="flex items-baseline gap-2 pb-2 text-[17px] font-normal text-ink">Not connected yet<span className="tabular-nums text-ink-faint">{num(sources.length)}</span></h3>
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {some.map((d) => (
              <li key={d.id}><button type="button" title={d.name} onClick={() => onMap(d.id)} className="flex min-h-[52px] w-full items-center gap-3 rounded-2xl bg-canvas-raised px-4 text-left text-[15px] text-ink hover:bg-surface-hover"><span className="min-w-0 truncate">{d.name}</span><span className="ml-auto shrink-0 text-[14px] text-ink-faint">{d.lastWrittenAt ? (isLive(d) ? `${since(d.lastWrittenAt, now)} ago` : `${num(d.rowCount)} rows`) : "empty"}</span></button></li>
            ))}
          </ul>
          {sources.length > 6 ? <button type="button" aria-expanded={all} onClick={() => setAll((a) => !a)} className="mt-2 min-h-10 rounded-full px-4 text-[15px] text-ink-muted hover:bg-surface-hover hover:text-ink">{all ? "Show fewer" : `Show all ${sources.length}`}</button> : null}
        </section>
      ) : null}
      {removed.length ? (
        <Cards title="Removed" count={removed.length}>
          {removed.map((i) => (
            <Card key={i.id} icon={<Trash2 />} title={i.draft.file} says={sure === i.id ? "Erase for good? There is no way back." : `${i.draft.columns.filter((c) => isIn(i.draft.fields[c.name]!)).length} columns, set aside`}>
              <span className="mt-auto flex gap-2 pt-1">
                {sure === i.id ? (
                  <><Pill main onClick={() => setSure(null)}>Keep</Pill><Pill onClick={() => { onErase(i); setSure(null); }}>Erase</Pill></>
                ) : (
                  <><Pill onClick={() => onPutBack(i)}>Put back</Pill><Pill onClick={() => setSure(i.id)}>Erase</Pill></>
                )}
              </span>
            </Card>
          ))}
        </Cards>
      ) : null}
    </div>
  );
}

function Live({ sources, now, linked, onOpen, onNew, onAddress }: { sources: Dataset[] | null; now: number; linked: ((id: string) => boolean) | null; onOpen: (id: string) => void; onNew: () => void; onAddress: () => void }) {
  return (
    <div className="mx-auto flex max-w-[820px] flex-col gap-1.5">
      <div className="flex flex-wrap gap-2 pb-3">
        <Pill onClick={onAddress} className="flex items-center gap-2"><Link2 className="h-4 w-4" aria-hidden="true" />Add an address or API</Pill>
        <Pill onClick={onNew} className="flex items-center gap-2"><Radio className="h-4 w-4" aria-hidden="true" />Receive a feed</Pill>
      </div>
      {sources === null ? <p role="status" className="text-[15px] text-ink-faint">Reading…</p> : !sources.length ? <p className="text-[16px] text-ink-muted">Nothing arrives by itself yet.</p> : null}
      {[...(sources ?? [])].sort((a, b) => (b.lastWrittenAt ?? "").localeCompare(a.lastWrittenAt ?? "")).map((d) => {
        const age = since(d.lastWrittenAt, now);
        return (
          <button key={d.id} type="button" onClick={() => onOpen(d.id)} className="flex min-h-14 items-center gap-3 rounded-2xl bg-canvas-raised px-[18px] text-left text-[16px] text-ink hover:bg-surface-hover">
            {linked ? <Dot is={linked(d.id) ? "green" : "hollow"} /> : null}
            <span className="min-w-0 truncate">{d.name}</span>
            {linked && !linked(d.id) ? <span className="sr-only">, not connected</span> : null}
            <span className="ml-auto shrink-0 text-[14px] text-ink-faint">{age ? `${age} ago` : "nothing received"}</span>
          </button>
        );
      })}
    </div>
  );
}

const NEW_FOLDER = "\u0000new";

function SourceTab({ dataset, now, feeds, linked, folders, onMove, onMap, onDeleted }: { dataset: Dataset; now: number; feeds: string; linked: boolean; folders: string[]; onMove: (folder: string | null) => void; onMap: () => void; onDeleted: () => void }) {
  const { rows, columns, readBy, error } = useRows(dataset, 50);
  const note: ReactNode = [sizeOf(dataset, now), readBy.length ? `also read by ${Array.from(new Set(readBy)).join(", ")}` : null].filter(Boolean).join(", ");
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-6 sm:px-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto flex min-w-0 items-center gap-2.5 text-[16px] text-ink-muted"><Dot is={linked ? "green" : "hollow"} />{feeds}</span>
        <select aria-label="Folder" value={folderOf(dataset) ?? ""} onChange={async (e) => { const v = e.target.value; if (v !== NEW_FOLDER) return onMove(v || null); const n = (await askText("Name of the folder"))?.trim(); if (n) onMove(n.replace(/[/\s]+/g, " ").slice(0, 80)); }} className="min-h-10 max-w-[200px] rounded-full bg-surface-hover px-3 text-[15px] text-ink">
          <option value="">No folder</option>
          {folders.map((f) => <option key={f} value={f}>{f}</option>)}
          <option value={NEW_FOLDER}>New folder…</option>
        </select>
        <DeleteControl what="dataset" name={dataset.name} goes={`Its ${num(dataset.rowCount)} rows go with it.`} onDelete={() => deleteDataset(dataset.id)} onDeleted={onDeleted} />
        <Pill main onClick={onMap}>Map it</Pill>
      </div>
      {error ? <p role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-[15px] text-danger-ink">{error}</p> : null}
      <Tile name={rows?.length ? `First ${rows.length} rows` : dataset.name} note={note}><Rows rows={rows} columns={columns} failed={!!error} /></Tile>
    </div>
  );
}
