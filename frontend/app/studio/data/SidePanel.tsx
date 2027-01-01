"use client";

/**
 * The left of the Studio, and its only menu: what one can do, every page, the
 * mappings with where each one stands, and the sources in their folders.
 *
 * A folder is a name its sources share, so it can hold a hospital, the weather
 * or a trial. One that was just made and holds nothing is remembered by this
 * browser only, until a source is put in it.
 */

import { Box, ChevronRight, Database, Folder, FolderPlus, LineChart, LogOut, Map as MapIcon, Pencil, Radio, Search, SendHorizontal, ShieldCheck, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type DragEvent, type MouseEvent, type ReactNode } from "react";

import { cn } from "@/lib/cn";

import { folderOf, type Dataset } from "../datasets-api";
import { sectionForPath, sectionsFor } from "../platform-nav";
import { since } from "./data-ui";
import { ProjectMenu } from "./ProjectMenu";
import { Dot } from "./results";

export type At = "new" | "live" | `m:${string}` | `s:${string}` | `i:${string}` | `p:${string}`;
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

const ICONS: Record<string, LucideIcon> = { Database, Box, LineChart, Map: MapIcon, ShieldCheck };
/** What is most used first. The workspace is the panel itself: what is left of Data are its tools. */
const ORDER = ["ontology", "twin", "models", "data", "govern"];

/** Every page a person may reach, by section. One section is unfolded at a time. */
export function Pages({ at, capabilities, hrefOf, onGo }: { at: At; capabilities: string[] | null; hrefOf: (page: string) => string; /** Said before the page shows. Not for a click that opens a window of its own. */ onGo?: (page: string) => void }) {
  const go = (id: string) => (e: MouseEvent) => { if (!e.ctrlKey && !e.metaKey && !e.shiftKey) onGo?.(id); };
  const page = at.startsWith("p:") ? at.slice(2) : null;
  const here = page ? (sectionForPath(page.split("?")[0]!)?.id ?? null) : null;
  const [open, setOpen] = useState<string | null>(here);
  useEffect(() => { if (here) setOpen(here); }, [here]);
  const sections = sectionsFor(capabilities)
    .map((s) => {
      const items = s.groups.flatMap((g) => g.items).filter((i) => i.href !== "/studio/data");
      // What is left of Data beside the sources goes by its own name.
      return { id: s.id, label: s.id === "data" && items[0] ? items[0].label : s.label, icon: ICONS[s.icon] ?? Box, items, first: s.href };
    })
    .filter((s) => s.items.length)
    .sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
  return (
    <section aria-label="Pages" className="flex flex-col gap-0.5">
      {sections.map((s) => {
        const one = s.items.length === 1;
        const unfolded = open === s.id && !one;
        // The section opens on its own first page, when the list has it.
        const first = s.items.find((i) => i.href === s.first)?.href ?? s.items[0]!.href;
        const lead = <><s.icon className="h-[18px] w-[18px] shrink-0 text-ink-faint" aria-hidden="true" />{s.label}</>;
        return (
          <div key={s.id} className="flex flex-col gap-0.5">
            <div className="relative">
              <Link href={hrefOf(first)} onClick={go(first)} aria-current={one && page === first ? "page" : undefined} className={cn(LINE, "pr-10", one && page === first ? lit(true) : !one && here === s.id ? "text-ink hover:bg-canvas-raised" : lit(false))}>{lead}</Link>
              {one ? null : (
                <button type="button" aria-expanded={unfolded} aria-label={`Pages of ${s.label}`} onClick={() => setOpen(unfolded ? null : s.id)} className="absolute right-1 top-[3px] flex h-8 w-8 items-center justify-center rounded-lg text-ink-faint hover:bg-surface-hover hover:text-ink">
                  <ChevronRight className={cn("h-3.5 w-3.5 transition-transform", unfolded && "rotate-90")} aria-hidden="true" />
                </button>
              )}
            </div>
            {unfolded ? s.items.map((i) => <Link key={i.href} href={hrefOf(i.href)} onClick={go(i.href)} aria-current={page === i.href ? "page" : undefined} className={cn(LINE, "pl-[38px]", lit(page === i.href))}>{i.label}</Link>) : null}
          </div>
        );
      })}
    </section>
  );
}

/** Who is signed in, whether the server answers, and the way out. */
export function Account({ email, role, health, onSignOut }: { email: string | null; role: string | null; health: "checking" | "ok" | "degraded" | "offline"; onSignOut: () => void }) {
  const said = { checking: "Checking the server", ok: "Connected", degraded: "The database has a problem", offline: "The server does not answer" }[health];
  return (
    <div className="mt-2 flex shrink-0 items-center gap-2.5 rounded-[10px] bg-canvas-raised py-1.5 pl-3 pr-1.5 text-[14px] text-ink-muted">
      <span title={said} className="flex shrink-0"><Dot is={health === "ok" ? "green" : health === "checking" ? "hollow" : "red"} /><span className="sr-only">{said}</span></span>
      <span className="min-w-0 leading-tight"><span className="block truncate" title={email ?? undefined}>{email || "Signed in"}</span>{role ? <span className="block truncate text-[13px] text-ink-faint">{role}</span> : null}</span>
      <button type="button" aria-label="Sign out" title="Sign out" onClick={onSignOut} className="ml-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-faint hover:bg-surface-hover hover:text-ink"><LogOut className="h-4 w-4" aria-hidden="true" /></button>
    </div>
  );
}

export interface SidePanelProps {
  at: At;
  /** The pages, between what one can do and what is connected. */
  pages: ReactNode;
  /** Whether this person's role opens the sources. */
  canData: boolean;
  onOpen: (at: At) => void;
  mappings: MappingLine[];
  datasets: Dataset[] | null;
  /** Whether a source feeds the ontology; null when that could not be read. */
  linked: ((id: string) => boolean) | null;
  /** What went wrong the last time a source was read or written; null when nothing did. */
  trouble: (id: string) => string | null;
  /** Whether a source fills by itself. */
  live: (d: Dataset) => boolean;
  now: number;
  made: string[];
  onMade: (names: string[]) => void;
  onMove: (ids: string[], folder: string | null) => void;
}

export function SidePanel({ at, pages, canData, onOpen, mappings, datasets, linked, trouble, live, now, made, onMade, onMove }: SidePanelProps) {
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

  const source = (d: Dataset, deep = false, by: string | null = null) => {
    const wrong = trouble(d.id);
    return <button key={d.id} type="button" title={wrong ? `${d.name}: ${wrong}` : d.name} draggable onDragStart={(e) => { e.dataTransfer.setData(TYPE, d.id); e.dataTransfer.effectAllowed = "move"; }} aria-current={at === `s:${d.id}` ? "page" : undefined} onClick={() => onOpen(`s:${d.id}`)} className={cn(LINE, lit(at === `s:${d.id}`), deep && "pl-7")}>
      {wrong ? <Dot is="red" /> : linked ? <Dot is={linked(d.id) ? "green" : "hollow"} /> : null}
      <span className="min-w-0 truncate">{d.name}{by ? <span className="block truncate text-[13px] text-ink-faint">{by}</span> : null}</span>
      {linked && !linked(d.id) ? <span className="sr-only">, not connected</span> : null}
      {wrong ? <span className="sr-only">, the last run failed</span> : null}
      {live(d) ? <span title="Last received" className="ml-auto shrink-0 text-[13px] tabular-nums text-ink-faint">{since(d.lastWrittenAt, now) ?? "empty"}</span> : null}
    </button>;
  };
  const entry = (to: At, label: string, icon: ReactNode) => <button type="button" aria-current={at === to ? "page" : undefined} onClick={() => onOpen(to)} className={cn(LINE, lit(at === to), "[&>svg]:h-[18px] [&>svg]:w-[18px] [&>svg]:text-ink-faint")}>{icon}{label}</button>;
  const head = "flex min-h-8 items-center pl-2.5 pt-4 text-[14px] font-normal text-ink-faint";

  return (
    <>
      <ProjectMenu />
      {canData ? entry("new", "New mapping", <SendHorizontal aria-hidden="true" />) : null}
      {canData ? entry("live", "Live sources", <Radio aria-hidden="true" />) : null}
      {pages}

      {canData && mappings.length ? (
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

      {canData ? <section aria-label="Sources" className={cn("flex flex-1 flex-col gap-0.5 rounded-xl", over === "" && "bg-canvas-raised")} {...drop(null)}>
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
      </section> : null}
    </>
  );
}
