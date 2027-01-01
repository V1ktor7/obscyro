"use client";

/**
 * What exists in the ontology, on one page: the types, and for the one that is
 * opened, what it carries, what it is linked to and what rests on it.
 *
 * Five pages said this apart (Discover, Link types, Properties, the graph of
 * the schema, Configuration). A property or a link is found by searching for
 * it: the types that have it are listed.
 */

import { ArrowLeft, ArrowRight, GitFork, List, Plus, Search, Star } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { importEnvironment, type EnvLinkType, type EnvObjectType, type OntologySummary } from "@/lib/platform-api";

import { Pill } from "../data/data-ui";
import { DeleteControl } from "../DeleteControl";
import { Hint } from "../Hint";
import LinkBehaviourDialog from "./LinkBehaviourDialog";
import { TypeCarries } from "./TypeCarries";
import { typeVisual } from "./type-visual";

const num = (n: number) => n.toLocaleString("en-CA");
const flat = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export interface FoundType {
  type: EnvObjectType;
  objects: number | null;
  /** What the line says under the name. */
  says: string;
}
/** The types a search finds, by their name, their description, a property or a link; the starred ones first. */
export function findTypes(types: readonly EnvObjectType[], linkTypes: readonly EnvLinkType[], summary: OntologySummary | null, favorites: readonly string[], search: string): FoundType[] {
  const words = flat(search).split(/\s+/).filter(Boolean);
  const has = (s: string | null | undefined) => words.every((w) => flat(s ?? "").includes(w));
  return types
    .flatMap((type): FoundType[] => {
      const links = linkTypes.filter((l) => l.fromType === type.name || l.toType === type.name);
      const objects = summary?.types.find((s) => s.id === type.id)?.instanceCount ?? null;
      const line = (says: string) => [{ type, objects, says }];
      if (words.length && !has(type.name) && !has(type.description)) {
        const props = type.propertySchema.filter((p) => has(p.key) || has(p.label)).map((p) => p.label ?? p.key);
        const hit = [...props, ...links.filter((l) => has(l.name)).map((l) => l.name)];
        return hit.length ? line(hit.slice(0, 4).join(", ") + (hit.length > 4 ? ` and ${hit.length - 4} more` : "")) : [];
      }
      const others = Array.from(new Set(links.map((l) => (l.fromType === type.name ? l.toType : l.fromType)).filter((n) => n !== type.name)));
      const n = type.propertySchema.length;
      return line([`${n} propert${n === 1 ? "y" : "ies"}`, others.length ? `linked to ${others.join(", ")}` : "not linked"].join(", "));
    })
    .sort((a, b) => Number(favorites.includes(b.type.name)) - Number(favorites.includes(a.type.name)) || a.type.name.localeCompare(b.type.name));
}

export interface ObjectTypesProps {
  env: string | null;
  types: EnvObjectType[];
  linkTypes: EnvLinkType[];
  summary: OntologySummary | null;
  /** Whether the types were read at least once. */
  read: boolean;
  favorites: string[];
  onToggleFavorite: (name: string) => void;
  /** The type whose own page is open. */
  opened: EnvObjectType | null;
  onOpen: (name: string | null) => void;
  /** The graph, when it is what is shown. */
  graph: ReactNode | null;
  onGraph: (on: boolean) => void;
  onObjects: (type: string) => void;
  onEdit: () => void;
  onNewType: () => void;
  onNewLink: (from?: string) => void;
  onImport: () => void;
  onDeleteLink: (name: string) => Promise<unknown>;
  onLinkChanged: (updated: EnvLinkType) => void;
}

export function ObjectTypes(props: ObjectTypesProps) {
  const { env, types, opened, graph, onGraph, onNewType, onNewLink, onImport } = props;
  const [search, setSearch] = useState("");
  const [menu, setMenu] = useState(false);
  if (!env) return <p className="m-auto p-8 text-[16px] text-ink-muted">Choose a project to see its ontology.</p>;
  if (opened && !graph) return <OneType key={opened.id} {...props} env={env} type={opened} />;
  const found = findTypes(types, props.linkTypes, props.summary, props.favorites, search);
  const entry = "block min-h-10 w-full rounded-lg px-3 text-left text-[15px] text-ink hover:bg-surface-hover disabled:text-ink-ghost disabled:hover:bg-transparent";
  const does = (act: () => void) => () => { setMenu(false); act(); };
  return (
    <section aria-label="Object types" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 px-3 pb-3 sm:px-5">
        {graph ? (
          <span className="mr-auto hidden text-[14px] text-ink-faint md:inline">Drag a box to move it, or from its right edge to link it. Double-click to add a type.</span>
        ) : (
          <label className="mr-auto flex min-h-10 w-full max-w-[420px] items-center gap-2.5 rounded-full bg-surface px-4 focus-within:ring-1 focus-within:ring-line-strong">
            <Search className="h-4 w-4 shrink-0 text-ink-faint" aria-hidden="true" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search the types" placeholder="A type, a property or a link" className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-faint" />
          </label>
        )}
        <div role="group" aria-label="Show as" className="flex rounded-full bg-surface p-1">
          {([["List", List, false], ["Graph", GitFork, true]] as const).map(([label, Icon, on]) => (
            <button key={label} type="button" aria-pressed={!!graph === on} onClick={() => onGraph(on)} className={cn("flex min-h-8 items-center gap-2 rounded-full px-3.5 text-[15px]", !!graph === on ? "bg-surface-hover text-ink" : "text-ink-muted hover:text-ink")}><Icon className="h-4 w-4" aria-hidden="true" />{label}</button>
          ))}
        </div>
        <div className="relative" onKeyDown={(e) => { if (e.key === "Escape" && menu) { e.stopPropagation(); setMenu(false); } }}>
          <Pill main aria-expanded={menu} onClick={() => setMenu((m) => !m)} className="flex items-center gap-2"><Plus className="h-4 w-4" aria-hidden="true" />New</Pill>
          {menu ? (
            <>
              <div className="fixed inset-0 z-10" aria-hidden="true" onClick={() => setMenu(false)} />
              <div className="absolute right-0 top-12 z-20 w-60 rounded-xl border border-line-strong bg-canvas-raised p-1.5 shadow-2xl">
                <button type="button" onClick={does(onNewType)} className={entry}>Object type</button>
                <button type="button" disabled={!types.length} onClick={does(() => onNewLink())} className={entry}>Link type</button>
                <button type="button" onClick={does(onImport)} className={entry}>From another project…</button>
              </div>
            </>
          ) : null}
        </div>
      </div>
      {graph ?? (
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-6 sm:px-5">
          {!props.read ? <p role="status" className="text-[15px] text-ink-faint">Reading…</p> : !types.length ? (
            <p className="rounded-2xl bg-surface px-4 py-3.5 text-[15px] text-ink-muted">No type yet. Connect a source and the agent proposes one, or make it by hand with New.</p>
          ) : !found.length ? <p className="text-[15px] text-ink-muted">Nothing matches “{search.trim()}”.</p> : (
            <ul aria-label="Types" className="flex flex-col gap-1.5">
              {found.map(({ type, objects, says }) => {
                const { Icon, tint } = typeVisual(type.name);
                const star = props.favorites.includes(type.name);
                return (
                  <li key={type.id} className="flex items-center gap-1 rounded-2xl bg-surface pr-2 hover:bg-surface-hover">
                    <button type="button" aria-label={type.name} onClick={() => props.onOpen(type.name)} className="flex min-h-[68px] min-w-0 flex-1 items-center gap-3.5 rounded-2xl pl-4 text-left">
                      <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full", tint.bg, tint.text)}><Icon className="h-4 w-4" aria-hidden="true" /></span>
                      <span className="min-w-0">
                        <span className="block truncate text-[17px] text-ink">{type.name}</span>
                        <span className="block truncate text-[14px] text-ink-faint">{says}</span>
                      </span>
                    </button>
                    {objects === null ? null : <button type="button" aria-label={`${num(objects)} object${objects === 1 ? "" : "s"}`} onClick={() => props.onObjects(type.name)} className="min-h-10 shrink-0 rounded-full px-3 text-[15px] tabular-nums text-ink-muted hover:bg-line-strong hover:text-ink">{num(objects)}<span className="max-sm:hidden">{objects === 1 ? " object" : " objects"}</span></button>}
                    <button type="button" aria-label={star ? `Unstar ${type.name}` : `Star ${type.name}`} aria-pressed={star} onClick={() => props.onToggleFavorite(type.name)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-line-strong"><Star className={cn("h-4 w-4", star ? "fill-ink text-ink" : "text-ink-ghost")} aria-hidden="true" /></button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

/** What a link does to the figures, in a few words. Most do nothing, and it says so. */
function does(l: EnvLinkType): string {
  if (!l.aggregates) return "carries no figure";
  return `figures go to ${l.aggregateToward === "source" ? l.fromType : l.toType}${l.transitive ? ", and on" : ""}`;
}

function OneType({ env, type, linkTypes, summary, onOpen, onObjects, onEdit, onNewLink, onDeleteLink, onLinkChanged }: ObjectTypesProps & { env: string; type: EnvObjectType }) {
  const [behaviour, setBehaviour] = useState<EnvLinkType | null>(null);
  const links = linkTypes.filter((l) => l.fromType === type.name || l.toType === type.name);
  const objects = summary?.types.find((s) => s.id === type.id)?.instanceCount;
  return (
    <section aria-label={type.name} className="min-h-0 min-w-0 flex-1 overflow-y-auto px-3 pb-6 sm:px-5">
      <button type="button" onClick={() => onOpen(null)} className="-ml-2 flex min-h-10 items-center gap-2 rounded-full px-3 text-[15px] text-ink-muted hover:bg-surface-hover hover:text-ink"><ArrowLeft className="h-4 w-4" aria-hidden="true" />All types</button>
      <div className="flex flex-wrap items-center gap-2 pb-4 pt-1">
        <div className="mr-auto min-w-0">
          <h2 className="break-words text-[30px] font-light leading-tight text-ink">{type.name}</h2>
          {type.description ? <p className="max-w-[72ch] pt-1 text-[15px] text-ink-muted">{type.description}</p> : null}
        </div>
        <Pill onClick={() => onObjects(type.name)}>{objects === undefined ? "See its objects" : `${num(objects)} object${objects === 1 ? "" : "s"}`}</Pill>
        <Pill main onClick={onEdit}>Edit</Pill>
      </div>
      <TypeCarries env={env} type={type}>
        <section aria-label="Links">
          <h3 className="flex min-h-9 items-center justify-between pl-1 text-[15px] font-normal text-ink-faint">Links<button type="button" onClick={() => onNewLink(type.name)} className="min-h-9 rounded-full px-3 text-[14px] text-ink-muted hover:bg-surface-hover hover:text-ink">Add a link</button></h3>
          {links.length ? (
            <ul className="flex flex-col gap-1.5">
              {links.map((l) => {
                // Read from one end to the other, whichever end is the type shown here; the other end opens.
                const end = (name: string) => name === type.name ? <span className="text-ink-faint">{name}</span> : <button type="button" onClick={() => onOpen(name)} className="min-h-9 rounded-full text-ink underline-offset-2 hover:underline">{name}</button>;
                return (
                  <li key={l.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl bg-surface px-4 py-2 text-[15px]">
                    {end(l.fromType)}
                    <span className="text-ink-muted">{l.name}</span>
                    <ArrowRight className="h-4 w-4 text-ink-faint" aria-hidden="true" />
                    {end(l.toType)}
                    <span className="ml-auto flex flex-wrap items-center justify-end gap-1">
                      <button type="button" aria-label={`What ${l.name} does`} onClick={() => setBehaviour(l)} className="min-h-9 rounded-full px-3 text-[14px] text-ink-faint hover:bg-surface-hover hover:text-ink">{l.cardinality.replace(/_/g, " ")}, {does(l)}</button>
                      <DeleteControl what="link type" name={l.name} goes="Every link of this kind goes with it, in every project of the organisation." onDelete={() => onDeleteLink(l.name)} onDeleted={() => undefined} />
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : <p className="rounded-2xl bg-surface px-4 py-3.5 text-[15px] text-ink-muted">Linked to nothing.</p>}
        </section>
      </TypeCarries>
      {behaviour ? <LinkBehaviourDialog env={env} linkType={behaviour} onSaved={onLinkChanged} onClose={() => setBehaviour(null)} /> : null}
    </section>
  );
}

/** Copies another project's types, objects and links into this one. */
export function ImportForm({ env, projects, onImported }: { env: string; projects: { slug: string; name: string; organizationName: string }[]; onImported: () => void }) {
  const [from, setFrom] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async () => {
    setBusy(true);
    setSaid(null);
    try {
      const r = await importEnvironment(env, from);
      setSaid({ ok: true, text: `Imported ${num(r.types)} types, ${num(r.instances)} objects, ${num(r.linkTypes)} link types, ${num(r.links)} links.` });
      onImported();
    } catch (e) {
      setSaid({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-3 p-4">
      <select aria-label="Project to copy from" value={from} disabled={busy} onChange={(e) => { setFrom(e.target.value); setSaid(null); }} className="min-h-10 w-full rounded-full bg-surface-hover px-3 text-[15px] text-ink">
        <option value="">Choose a project…</option>
        {projects.filter((p) => p.slug !== env).map((p) => <option key={p.slug} value={p.slug}>{p.name} ({p.organizationName})</option>)}
      </select>
      <Hint label="What is copied">Its types, its objects and its links are added to this project. The other project is left as it is.</Hint>
      <Pill main disabled={!from || busy} onClick={() => void run()}>{busy ? "Importing…" : "Import"}</Pill>
      {said ? <p role={said.ok ? "status" : "alert"} className={cn("text-[15px]", said.ok ? "text-ok-ink" : "text-danger-ink")}>{said.text}</p> : null}
    </div>
  );
}
