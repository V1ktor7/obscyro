"use client";

/**
 * The first page of the Studio: a block per project one can reach, and a last
 * one with a plus, to make another. A block opens on its sources.
 *
 * It took the place of Home. A block is a project: the network's open data
 * today, an institution with everything it sends tomorrow.
 */

import { ArrowUp, Folder, Plus, Table as TableIcon, Trash2, UsersRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { apiFetch } from "@/lib/auth";

import { listDatasets, type Dataset } from "../datasets-api";
import { useStudio } from "../StudioShell";
import { Card, Cards, Pill, RoundButton } from "./data-ui";
import { DeleteBlockDialog, type Contents } from "./DeleteBlockDialog";

interface Block {
  id: string;
  slug: string;
  name: string;
  instanceCount: number;
  datasetCount: number;
}
interface Found {
  block: Block;
  dataset: Dataset;
}

const flat = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const num = (n: number) => n.toLocaleString("en-CA");
const plural = (n: number, one: string) => `${num(n)} ${one}${n === 1 ? "" : "s"}`;

export default function BlocksView() {
  const { hasKey, selectedEnv, setSelectedEnv, refreshEnvironments } = useStudio();
  const router = useRouter();
  const [mine, setMine] = useState<Block[] | null>(null);
  const [shared, setShared] = useState<Block[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  /** Every source of every block, read the first time something is searched. */
  const [all, setAll] = useState<Found[] | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState<{ block: Block; contents: Contents | null; countsError: string | null } | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await apiFetch<{ projects: Block[]; sharedProjects: Block[] }>("/v1/home");
      setMine(r.projects);
      setShared(r.sharedProjects);
      setAll(null);
    } catch (e) {
      setMine((m) => m ?? []);
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    if (hasKey) void load();
  }, [hasKey, load]);

  const words = flat(q.trim());
  const searching = words !== "";
  useEffect(() => {
    if (!searching || all || !mine) return;
    let gone = false;
    // A block this person may not read the sources of has none to find.
    void Promise.all([...mine, ...shared].map((block) => listDatasets(block.slug).then((r) => r.datasets.map((dataset) => ({ block, dataset })), () => []))).then((l) => { if (!gone) setAll(l.flat()); });
    return () => { gone = true; };
  }, [searching, all, mine, shared]);

  if (!hasKey) return <p className="p-8 text-sm text-ink-faint">Sign in to see your data.</p>;

  /** Entering a block scopes every other page to it. */
  const open = (b: Block, source?: string) => {
    setSelectedEnv(b.slug);
    router.push(`/studio/data?view=datasets&env=${encodeURIComponent(b.slug)}${source ? `&source=${encodeURIComponent(source)}` : ""}`);
  };

  const create = async () => {
    const wanted = name?.trim();
    if (!wanted || busy) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/v1/ontology/environments", { method: "POST", body: { name: wanted, type: "sandbox" } });
      setName(null);
      await refreshEnvironments();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /** What the block holds is asked first: a sentence naming four thousand objects is read, "are you sure?" is not. */
  const askLeave = async (block: Block) => {
    setError(null);
    try {
      setLeaving({ block, contents: await apiFetch<Contents>(`/v1/ontology/environments/${encodeURIComponent(block.slug)}/contents`), countsError: null });
    } catch (e) {
      setLeaving({ block, contents: null, countsError: `Could not count what this block holds (${(e as Error).message}).` });
    }
  };

  const leave = async () => {
    if (!leaving) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/v1/ontology/environments/${encodeURIComponent(leaving.block.slug)}`, { method: "DELETE" });
      // The shell must not keep pointing at a block that is gone.
      if (selectedEnv === leaving.block.slug) setSelectedEnv(null);
      setLeaving(null);
      await refreshEnvironments();
      await load();
    } catch (e) {
      setLeaving(null);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const named = [...(mine ?? []), ...shared].filter((b) => flat(b.name).includes(words));
  const found = searching ? (all ?? []).filter((f) => flat(f.dataset.name).includes(words)) : [];
  const says = (b: Block) => (b.instanceCount ? plural(b.instanceCount, "object") : "Nothing in the ontology yet");
  const card = (b: Block, own: boolean) => (
    <div key={b.id} className="relative [&>li]:h-full [&>li]:list-none">
      <Card icon={own ? <Folder /> : <UsersRound />} title={<span className={own ? "pr-9" : ""}>{b.name}</span>} big={num(b.datasetCount)} unit={b.datasetCount === 1 ? "source" : "sources"} says={own ? says(b) : "Shared with you"} faint={!b.instanceCount} onOpen={() => open(b)} />
      {own ? <RoundButton label={`Delete ${b.name}`} onClick={() => void askLeave(b)} className="absolute right-2 top-3 text-ink-faint"><Trash2 /></RoundButton> : null}
    </div>
  );

  return (
    <div className="min-h-0 flex-1 overflow-auto bg-canvas px-4 pb-8 pt-3">
      <div className="mx-auto flex max-w-[1200px] flex-col gap-5">
        <h1 className="sr-only">Data</h1>
        <form onSubmit={(e) => { e.preventDefault(); if (found[0]) open(found[0].block, found[0].dataset.id); else if (searching && named[0]) open(named[0]); }} className="flex items-center gap-1.5 rounded-xl bg-surface p-2 pl-4">
          <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search all your data" placeholder="Search all your data" className="min-h-11 min-w-0 flex-1 bg-transparent px-1 text-[17px] text-ink outline-none placeholder:text-ink-faint" />
          <button type="submit" aria-label="Open the first result" disabled={!searching} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ink text-inverse hover:bg-ink-muted disabled:opacity-40"><ArrowUp className="h-[18px] w-[18px]" aria-hidden="true" /></button>
        </form>
        {error ? <p role="alert" className="rounded-xl bg-surface px-4 py-3 text-[15px] text-danger-ink">{error}</p> : null}

        {mine === null ? (
          <p role="status" className="text-[15px] text-ink-faint">Reading your blocks…</p>
        ) : searching ? (
          <>
            {named.length ? <Cards title="Blocks" count={named.length}>{named.map((b) => <Card key={b.id} icon={<Folder />} title={b.name} says={plural(b.datasetCount, "source")} onOpen={() => open(b)} />)}</Cards> : null}
            {found.length ? <Cards title="Sources" count={found.length}>{found.map((f) => <Card key={f.dataset.id} icon={<TableIcon />} title={f.dataset.name} says={`In ${f.block.name}`} onOpen={() => open(f.block, f.dataset.id)} />)}</Cards> : null}
            {all === null ? <p role="status" className="text-[15px] text-ink-faint">Searching…</p> : !named.length && !found.length ? <p className="text-[15px] text-ink-faint">Nothing in your data matches.</p> : null}
          </>
        ) : (
          <section>
            <h2 className="flex items-baseline gap-2 pb-2 text-[19px] font-normal text-ink">Your blocks<span className="text-[17px] tabular-nums text-ink-faint">{mine.length + shared.length}</span></h2>
            <div className="grid auto-rows-fr gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {mine.map((b) => card(b, true))}
              {shared.map((b) => card(b, false))}
              {name === null ? (
                <button type="button" aria-label="New block" title="New block" onClick={() => setName("")} className="flex min-h-[136px] items-center justify-center rounded-xl bg-surface/40 text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink">
                  <Plus className="h-8 w-8" strokeWidth={1.25} aria-hidden="true" />
                </button>
              ) : (
                <form onSubmit={(e) => { e.preventDefault(); void create(); }} onKeyDown={(e) => { if (e.key === "Escape") setName(null); }} className="flex min-h-[136px] flex-col justify-between gap-3 rounded-xl bg-surface-hover p-4">
                  <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={80} aria-label="Name of the block" placeholder="Name of the block" className="min-h-11 w-full bg-transparent text-[17px] text-ink outline-none placeholder:text-ink-faint" />
                  <span className="flex gap-2">
                    <Pill main type="submit" disabled={busy || !name.trim()}>{busy ? "Creating" : "Create"}</Pill>
                    <Pill onClick={() => setName(null)}>Cancel</Pill>
                  </span>
                </form>
              )}
            </div>
          </section>
        )}
      </div>
      {leaving ? <DeleteBlockDialog project={leaving.block} contents={leaving.contents} countsError={leaving.countsError} busy={busy} onCancel={() => setLeaving(null)} onConfirm={() => void leave()} /> : null}
    </div>
  );
}
