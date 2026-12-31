"use client";

/**
 * The left of the Data page: what one can do, the mappings with where each one
 * stands, and the sources in their folders.
 *
 * A folder is a name its sources share, so it can hold a hospital, the weather
 * or a trial. One that was just made and holds nothing is remembered by this
 * browser only, until a source is put in it.
 */

import { Box, ChevronRight, Folder, FolderPlus, Pencil, Radio, Search, SendHorizontal, X } from "lucide-react";
import Link from "next/link";
import { useState, type DragEvent, type ReactNode } from "react";

import { cn } from "@/lib/cn";

import { folderOf, type Dataset } from "../datasets-api";
import { ProjectMenu } from "./ProjectMenu";
import { Dot } from "./results";

export type At = "new" | "live" | `m:${string}` | `s:${string}` | `i:${string}`;
export interface MappingLine {
  at: At;
  name: string;
  state: "working" | "waiting" | "connected";
}

const flat = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const isLive = (d: Dataset) => d.kind === "stream" || !!d.sourceId;
const byName = (a: string, b: string) => a.localeCompare(b, "fr", { sensitivity: "base", numeric: true });

/** Folders in order of name, with their sources; then the sources that are in none. */
export function shelve(datasets: readonly Dataset[], made: readonly string[]) {
  const names = Array.from(new Set([...datasets.flatMap((d) => folderOf(d) ?? []), ...made])).sort(byName);
  const sorted = [...datasets].sort((a, b) => byName(a.name, b.name));
  return { folders: names.map((name) => ({ name, sources: sorted.filter((d) => folderOf(d) === name) })), loose: sorted.filter((d) => !folderOf(d)) };
}

const LINE = "flex min-h-[38px] w-full shrink-0 items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[15px]";
const lit = (on: boolean) => (on ? "bg-surface-hover text-ink" : "text-ink-muted hover:bg-canvas-raised hover:text-ink");
const TYPE = "application/x-obscyro-source";

export interface SidePanelProps {
  env: string;
  at: At;
  onOpen: (at: At) => void;
  mappings: MappingLine[];
  datasets: Dataset[] | null;
  /** Whether a source feeds the ontology; null when that could not be read. */
  linked: ((id: string) => boolean) | null;
  made: string[];
  onMade: (names: string[]) => void;
  onMove: (ids: string[], folder: string | null) => void;
}

export function SidePanel({ env, at, onOpen, mappings, datasets, linked, made, onMade, onMove }: SidePanelProps) {
  const [q, setQ] = useState("");
  const [shut, setShut] = useState<string[]>([]);
  /** The folder being named: a new one when `was` is null. */
  const [naming, setNaming] = useState<{ was: string | null; to: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const { folders, loose } = shelve(datasets ?? [], made);
  const words = flat(q.trim());
  const hits = words ? (datasets ?? []).flatMap((d): { d: Dataset; by: string | null }[] => {
    const column = d.columnSchema.find((c) => flat(c.name).includes(words))?.name;
    return flat(d.name).includes(words) ? [{ d, by: null }] : column ? [{ d, by: column }] : [];
  }) : [];

  const named = () => {
    if (!naming) return;
    const to = naming.to.replace(/[/\s]+/g, " ").trim().slice(0, 80);
    const { was } = naming;
    setNaming(null);
    if (!to || to === was) return;
    if (was === null) return onMade([...made.filter((m) => m !== to), to]);
    onMade(made.map((m) => (m === was ? to : m)));
    const ids = (datasets ?? []).filter((d) => folderOf(d) === was).map((d) => d.id);
    if (ids.length) onMove(ids, to);
  };
  const field = (
    <input
      autoFocus
      aria-label="Folder name"
      placeholder="Folder name"
      maxLength={80}
      value={naming?.to ?? ""}
      onChange={(e) => setNaming((n) => n && { ...n, to: e.target.value })}
      onBlur={named}
      onKeyDown={(e) => { if (e.key === "Enter") named(); if (e.key === "Escape") { e.stopPropagation(); setNaming(null); } }}
      className={cn(LINE, "bg-surface-hover text-ink outline-none placeholder:text-ink-faint")}
    />
  );
  /** A source dropped on a folder goes in it, dropped on the list goes out of its own. */
  const drop = (folder: string | null) => ({
    onDragOver: (e: DragEvent) => { if (!e.dataTransfer.types.includes(TYPE)) return; e.preventDefault(); e.stopPropagation(); setOver(folder ?? ""); },
    onDragLeave: () => setOver(null),
    onDrop: (e: DragEvent) => { const id = e.dataTransfer.getData(TYPE); if (!id) return; e.preventDefault(); e.stopPropagation(); setOver(null); onMove([id], folder); },
  });

  const source = (d: Dataset, deep = false, by: string | null = null) => (
    <button key={d.id} type="button" title={d.name} draggable onDragStart={(e) => { e.dataTransfer.setData(TYPE, d.id); e.dataTransfer.effectAllowed = "move"; }} aria-current={at === `s:${d.id}` ? "page" : undefined} onClick={() => onOpen(`s:${d.id}`)} className={cn(LINE, lit(at === `s:${d.id}`), deep && "pl-7")}>
      {linked ? <Dot is={linked(d.id) ? "green" : "hollow"} /> : null}
      <span className="min-w-0 truncate">{d.name}{by ? <span className="block truncate text-[13px] text-ink-faint">{by}</span> : null}</span>
      {linked && !linked(d.id) ? <span className="sr-only">, not connected</span> : null}
      {isLive(d) ? <span className="ml-auto shrink-0 text-[13px] text-ink-faint">live</span> : null}
    </button>
  );
  const entry = (to: At, label: string, icon: ReactNode) => <button type="button" aria-current={at === to ? "page" : undefined} onClick={() => onOpen(to)} className={cn(LINE, lit(at === to), "[&>svg]:h-[18px] [&>svg]:w-[18px] [&>svg]:text-ink-faint")}>{icon}{label}</button>;
  const head = "flex min-h-8 items-center pl-2.5 pt-4 text-[14px] font-normal text-ink-faint";

  return (
    <>
      <ProjectMenu />
      {entry("new", "New mapping", <SendHorizontal aria-hidden="true" />)}
      {entry("live", "Live sources", <Radio aria-hidden="true" />)}
      <Link href={`/studio/manager?view=discover&env=${encodeURIComponent(env)}`} className={cn(LINE, lit(false), "[&>svg]:h-[18px] [&>svg]:w-[18px] [&>svg]:text-ink-faint")}><Box aria-hidden="true" />Ontology</Link>

      {mappings.length ? (
        <section aria-label="Mappings" className="flex flex-col gap-0.5">
          <h2 className={head}>Mappings</h2>
          {mappings.map((m) => (
            <button key={m.at} type="button" title={m.name} aria-current={at === m.at ? "page" : undefined} onClick={() => onOpen(m.at)} className={cn(LINE, lit(at === m.at))}>
              {m.state === "working" ? <i aria-hidden="true" className="-mx-[3px] h-3.5 w-3.5 shrink-0 rounded-full border-2 border-line-strong border-t-ink motion-safe:animate-spin" /> : <Dot is={m.state === "connected" ? "green" : "white"} />}
              <span className="min-w-0 truncate">{m.name}</span>
              <span className="sr-only">, {m.state === "working" ? "working" : m.state === "connected" ? "connected" : "waiting for you"}</span>
            </button>
          ))}
        </section>
      ) : null}

      <section aria-label="Sources" className={cn("flex flex-1 flex-col gap-0.5 rounded-xl", over === "" && "bg-canvas-raised")} {...drop(null)}>
        <h2 className={head}>
          Sources
          <button type="button" aria-label="New folder" title="New folder" onClick={() => setNaming({ was: null, to: "" })} className="ml-auto flex h-8 w-8 items-center justify-center rounded-lg hover:bg-surface-hover hover:text-ink"><FolderPlus className="h-4 w-4" aria-hidden="true" /></button>
        </h2>
        {(datasets?.length ?? 0) > 8 || words ? (
          <label className={cn(LINE, "text-ink-faint focus-within:bg-canvas-raised")}>
            <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
            <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search your sources" placeholder="Search" className="min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-faint" />
            {q ? <button type="button" aria-label="Clear the search" onClick={() => setQ("")} className="flex h-7 w-7 items-center justify-center rounded-md hover:text-ink"><X className="h-3.5 w-3.5" aria-hidden="true" /></button> : null}
          </label>
        ) : null}
        {datasets === null ? <p role="status" className="px-2.5 py-2 text-[15px] text-ink-faint">Reading…</p> : words ? (
          hits.length ? hits.map(({ d, by }) => source(d, false, by)) : <p className="px-2.5 py-2 text-[15px] text-ink-faint">Nothing matches.</p>
        ) : (
          <>
            {naming && naming.was === null ? field : null}
            {folders.map((f) => {
              const isShut = shut.includes(f.name);
              if (naming?.was === f.name) return <div key={f.name}>{field}</div>;
              return (
                <div key={f.name} className={cn("group flex flex-col gap-0.5 rounded-xl", over === f.name && "bg-surface-hover")} {...drop(f.name)}>
                  <div className="relative">
                    <button type="button" aria-expanded={!isShut} onClick={() => setShut((l) => (isShut ? l.filter((x) => x !== f.name) : [...l, f.name]))} className={cn(LINE, "pr-10 text-ink hover:bg-canvas-raised")}>
                      <Folder className="h-[18px] w-[18px] shrink-0 text-ink-faint" aria-hidden="true" />
                      <span className="min-w-0 truncate">{f.name}</span>
                      <ChevronRight className={cn("h-3 w-3 shrink-0 text-ink-faint transition-transform", !isShut && "rotate-90")} aria-hidden="true" />
                    </button>
                    <button type="button" aria-label={`Rename ${f.name}`} title="Rename" onClick={() => setNaming({ was: f.name, to: f.name })} className="absolute right-1 top-[3px] flex h-8 w-8 items-center justify-center rounded-lg text-ink-faint opacity-0 hover:bg-surface-hover hover:text-ink focus-visible:opacity-100 group-hover:opacity-100"><Pencil className="h-3.5 w-3.5" aria-hidden="true" /></button>
                  </div>
                  {isShut ? null : f.sources.length ? f.sources.map((d) => source(d, true)) : (
                    <p className="flex items-center pl-7 text-[14px] text-ink-faint">Drop a source here<button type="button" aria-label={`Remove ${f.name}`} title="Remove" onClick={() => onMade(made.filter((m) => m !== f.name))} className="ml-auto mr-1 flex h-8 w-8 items-center justify-center rounded-lg hover:bg-surface-hover hover:text-ink"><X className="h-3.5 w-3.5" aria-hidden="true" /></button></p>
                  )}
                </div>
              );
            })}
            {loose.map((d) => source(d))}
            {!datasets.length && !folders.length ? <p className="px-2.5 py-2 text-[15px] text-ink-faint">Nothing yet.</p> : null}
          </>
        )}
      </section>
    </>
  );
}
