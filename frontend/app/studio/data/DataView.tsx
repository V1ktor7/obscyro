"use client";

/**
 * The Data page: one box to search what is connected or drop a file, and a
 * card per source. A file opens on `ImportView`, a source on `SourceView`.
 *
 * Imports live in this page's memory and nowhere else. They hold the rows of a
 * file that may be a patient record, so they are not kept in the browser's
 * storage and not sent: leaving the Data page lets go of them.
 */

import { askText } from "../ask-text";
import { ArrowUp, Building2, Database, FileText, Link2, MonitorDot, Plus, Radio, Table as TableIcon, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";

import { listDatasources } from "../connectivity-api";
import { parseCsvRows } from "../csv-parse";
import { createDataset, deleteDataset, listDatasets, loadRows, type Dataset } from "../datasets-api";
import { listEnvTypes } from "@/lib/platform-api";
import { listPipelines, type Pipeline } from "../pipelines-api";
import { useStudio } from "../StudioShell";
import { fetchModels, keepModel, keptModel, labelOf, modelToAsk, propose, type Models } from "./data-assistant-api";
import { NEW_TALK, type Connected, type Talk } from "./data-agent-api";
import { Card, Cards, Pill, RoundButton, since } from "./data-ui";
import { describe as describeColumns, differ, freeName, isIn, newDraft, step, withChanges } from "./import-engine";
import { feedsOf, feedsText } from "./feeds";
import { ImportView, type Import } from "./ImportView";
import { SourceView } from "./SourceView";

/** What the API takes in one version. */
const MAX_ROWS = 50_000;
const flat = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** The connection the agent made for a source, if there is one: its pipeline says so by its name. */
function connectionOf(pipelines: readonly Pipeline[], datasetId: string): Connected | null {
  const p = pipelines.find((x) => x.slug.startsWith(`link-${datasetId.slice(0, 8)}-`) && x.lastStatus === "succeeded");
  if (!p) return null;
  return { pipelineId: p.id, objects: 0, linked: 0, undoable: p.nodes.some((n) => n.kind === "object_output" && n.config.madeType === true) };
}

/** `source`: the dataset a search or a link asked for. */
export default function DataView({ source = null }: { source?: string | null }) {
  const { hasKey, selectedEnv } = useStudio();
  if (!hasKey) return <p className="p-8 text-sm text-ink-faint">Sign in to see your data.</p>;
  if (!selectedEnv) return <p className="p-8 text-sm text-ink-faint">Select an environment first.</p>;
  // Another project is another page: nothing of a file crosses over.
  return <Data key={selectedEnv} env={selectedEnv} first={source} />;
}

function Data({ env, first }: { env: string; first: string | null }) {
  const router = useRouter();
  const [datasets, setDatasets] = useState<Dataset[] | null>(null);
  const [feeds, setFeeds] = useState<Map<string, string[]> | null>(null);
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [types, setTypes] = useState<string[] | null>(null);
  /** What was said and proposed about each source, for as long as the page is open. */
  const [talks, setTalks] = useState<Record<string, Talk>>({});
  const [models, setModels] = useState<Models | null>(null);
  const [kept, setKept] = useState<string | null>(null);
  const [imports, setImports] = useState<Import[]>([]);
  const [removed, setRemoved] = useState<Import[]>([]);
  const [sure, setSure] = useState<string | null>(null);
  const [open, setOpen] = useState<{ k: "import" | "source"; id: string } | null>(first ? { k: "source", id: first } : null);
  const [q, setQ] = useState("");
  const [menu, setMenu] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const picker = useRef<HTMLInputElement>(null);
  const menuBox = useRef<HTMLDivElement>(null);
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
      listEnvTypes(env).then((r) => setTypes(r.types.map((t) => t.name))).catch(() => setTypes(null));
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
  useEffect(() => {
    if (!menu) return;
    const away = (e: MouseEvent) => { if (!menuBox.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [menu]);

  const model = modelToAsk(models, kept);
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
    setMenu(false);
    try {
      if (!/\.(csv|tsv|txt)$/i.test(file.name)) throw new Error("Only CSV files can be read for now.");
      const rows = parseCsvRows(await file.text());
      if (!rows.length) throw new Error("No rows found in that file.");
      if (Object.keys(rows[0]!).length > 150) throw new Error("This file has more than 150 columns.");
      const imp: Import = { id: `${Date.now()}`, draft: newDraft(file.name, rows), busy: null, proposal: null, note: null, fresh: true };
      setImports((l) => [imp, ...l]);
      setOpen({ k: "import", id: imp.id });
      setQ("");
      void question(imp, null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const discard = (imp: Import) => {
    asked.current.delete(imp.id);
    setImports((l) => l.filter((i) => i.id !== imp.id));
    setRemoved((l) => [{ ...imp, busy: null, proposal: null, fresh: false }, ...l]);
    setOpen(null);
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
      setImports((l) => l.filter((i) => i.id !== imp.id));
      await load();
      setOpen({ k: "source", id: made.id });
    } catch (e) {
      // A dataset with nothing in it is not left behind.
      if (made) await deleteDataset(made.id).catch(() => undefined);
      change(imp.id, (i) => ({ ...i, busy: null, note: (e as Error).message }));
    }
  };

  const newStream = async () => {
    setMenu(false);
    const name = await askText("Name of the live feed");
    if (!name?.trim()) return;
    try {
      const ds = await createDataset(env, { name: freeName(name.trim(), (datasets ?? []).map((d) => d.name)), kind: "stream" });
      await load();
      setOpen({ k: "source", id: ds.id });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const today = useMemo(() => new Date(now).toISOString().slice(0, 10), [now]);
  const imp = open?.k === "import" ? imports.find((i) => i.id === open.id) : undefined;
  const importId = imp?.id;
  const changeOpen = useCallback((fn: (i: Import) => Import) => { if (importId) change(importId, fn); }, [importId, change]);
  if (imp) {
    return (
      <ImportView
        key={imp.id}
        imp={imp}
        models={models}
        model={model}
        onModel={(id) => { keepModel(id); setKept(id); }}
        onChange={changeOpen}
        onAsk={(t) => void question(imp, t)}
        onStop={() => { asked.current.delete(imp.id); changeOpen((i) => ({ ...i, busy: null })); }}
        onBack={() => setOpen(null)}
        onDiscard={() => discard(imp)}
        onConnect={(rows) => void connect(imp, rows)}
        today={today}
      />
    );
  }

  const source = open?.k === "source" ? datasets?.find((d) => d.id === open.id) : undefined;
  const words = flat(q.trim());
  if (source && !words) {
    const fresh = { ...NEW_TALK, connected: connectionOf(pipelines, source.id) };
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-auto bg-canvas px-3 pb-3 pt-2">
        <SourceView
          key={source.id}
          env={env}
          dataset={source}
          datasets={datasets ?? []}
          types={types}
          linked={feeds ? (id) => feeds.has(id) : null}
          feeds={feedsText(feeds, source.id)}
          now={now}
          models={models}
          model={model}
          onModel={(id) => { keepModel(id); setKept(id); }}
          talk={talks[source.id] ?? fresh}
          onTalk={(fn) => setTalks((t) => ({ ...t, [source.id]: fn(t[source.id] ?? fresh) }))}
          onOpen={(id) => setOpen({ k: "source", id })}
          onBack={() => setOpen(null)}
          onChanged={() => void load()}
          onDeleted={() => { setOpen(null); void load(); }}
        />
      </div>
    );
  }
  const hits = words ? (datasets ?? []).filter((d) => flat(d.name).includes(words)) : (datasets ?? []);
  const fields = words ? (datasets ?? []).flatMap((d) => d.columnSchema.filter((c) => flat(c.name).includes(words)).map((c) => ({ d, c: c.name }))).slice(0, 12) : [];
  const show = (id: string) => { setOpen({ k: "source", id }); setQ(""); };
  const card = (d: Dataset) => {
    const age = since(d.lastWrittenAt, now);
    return <Card key={d.id} icon={d.kind === "stream" ? <Radio /> : <TableIcon />} title={d.name} big={age ?? "Empty"} unit={age ? "since last read" : ""} says={feedsText(feeds, d.id)} faint={!feeds?.has(d.id)} onOpen={() => show(d.id)} />;
  };
  const item = (label: string, icon: ReactNode, act: (() => void) | null) => (
    <button key={label} type="button" disabled={!act} onClick={act ?? undefined} className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-[16px] text-ink enabled:hover:bg-surface-hover disabled:text-ink-faint [&>svg]:h-[18px] [&>svg]:w-[18px]">
      {icon}
      {label}
      {act ? null : <span className="ml-auto text-[13px]">not available yet</span>}
    </button>
  );

  return (
    <div
      className="min-h-0 flex-1 overflow-auto bg-canvas px-4 pb-8 pt-3"
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files[0]); }}
    >
      <div className="mx-auto flex max-w-[1200px] flex-col gap-5">
        <h1 className="sr-only">Data</h1>
        <div ref={menuBox} className="relative" onKeyDown={(e) => { if (e.key === "Escape") setMenu(false); }}>
          <form
            onSubmit={(e) => { e.preventDefault(); if (words && hits[0]) show(hits[0].id); else if (words && fields[0]) show(fields[0].d.id); }}
            className={cn("flex items-center gap-1.5 rounded-xl bg-surface p-2 ring-1 ring-transparent focus-within:ring-brand-edge", over && "bg-surface-hover ring-ink")}
          >
            <RoundButton label="Add data" aria-expanded={menu} onClick={() => setMenu((m) => !m)}><Plus /></RoundButton>
            <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(null); }} aria-label="Search your data" placeholder={over ? "Drop it" : "Search or drop data"} className="min-h-11 min-w-0 flex-1 bg-transparent px-1 text-[17px] text-ink outline-none placeholder:text-ink-faint" />
            <button type="submit" aria-label="Open the first result" disabled={!words} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ink text-inverse hover:bg-ink-muted disabled:opacity-40"><ArrowUp className="h-[18px] w-[18px]" aria-hidden="true" /></button>
          </form>
          {menu ? (
            <div className="absolute left-2 top-14 z-20 w-80 max-w-[calc(100vw-3rem)] rounded-xl border border-line-strong bg-canvas-raised p-1.5 shadow-2xl">
              {item("File", <FileText />, () => picker.current?.click())}
              {item("Address or API", <Link2 />, () => router.push(`/studio/sources?view=sources&env=${encodeURIComponent(env)}`))}
              {item("Live feed", <Radio />, () => void newStream())}
              {item("Institution", <Building2 />, null)}
              {item("Database", <Database />, null)}
              {item("Hospital system", <MonitorDot />, null)}
            </div>
          ) : null}
          <input ref={picker} type="file" accept=".csv,.tsv,.txt" aria-label="Choose a file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void take(f); }} />
        </div>
        {error ? <p role="alert" className="rounded-xl bg-surface px-4 py-3 text-[15px] text-danger-ink">{error}</p> : null}

        <>
            {imports.length && !words ? (
              <Cards title="To review" count={imports.length}>
                {imports.map((i) => {
                  const n = i.draft.columns.filter((c) => ["ask", "passed"].includes(i.draft.fields[c.name]!.state)).length + (i.draft.people === null ? 1 : 0);
                  return <Card key={i.id} icon={<FileText />} title={i.draft.file} big={i.busy ? "Reading" : n ? String(n) : "Ready"} unit={i.busy || !n ? "" : "to decide"} says="Kept until you leave Data" onOpen={() => setOpen({ k: "import", id: i.id })} />;
                })}
              </Cards>
            ) : null}
            {fields.length ? <Cards title="In your data" count={fields.length}>{fields.map(({ d, c }) => <Card key={`${d.id} ${c}`} icon={<TableIcon />} title={c} says={`From ${d.name}`} onOpen={() => show(d.id)} />)}</Cards> : null}
            {datasets === null ? (
              <p role="status" className="text-[15px] text-ink-faint">Reading what is connected…</p>
            ) : hits.length ? (
              <Cards title={words ? "Sources" : "Connected"} count={hits.length}>{hits.map(card)}</Cards>
            ) : !fields.length ? (
              <Cards title={words ? "Nothing in your data matches" : "Nothing connected yet"}><Card icon={<Plus />} title="Add a file" onOpen={() => picker.current?.click()} /></Cards>
            ) : null}
            {removed.length && !words ? (
              <Cards title="Removed" count={removed.length}>
                {removed.map((i) => (
                  <Card key={i.id} icon={<Trash2 />} title={i.draft.file} says={sure === i.id ? "Erase for good? There is no way back." : `${i.draft.columns.filter((c) => isIn(i.draft.fields[c.name]!)).length} columns, set aside`}>
                    <span className="mt-auto flex gap-2 pt-1">
                      {sure === i.id ? (
                        <>
                          <Pill main onClick={() => setSure(null)}>Keep</Pill>
                          <Pill onClick={() => { setRemoved((l) => l.filter((x) => x.id !== i.id)); setSure(null); }}>Erase</Pill>
                        </>
                      ) : (
                        <>
                          <Pill onClick={() => { setRemoved((l) => l.filter((x) => x.id !== i.id)); setImports((l) => [i, ...l]); }}>Put back</Pill>
                          <Pill onClick={() => setSure(i.id)}>Erase</Pill>
                        </>
                      )}
                    </span>
                  </Card>
                ))}
              </Cards>
            ) : null}
        </>
      </div>
    </div>
  );
}
