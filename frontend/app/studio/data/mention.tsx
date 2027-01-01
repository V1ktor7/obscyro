"use client";

/**
 * Bringing other sources into a conversation, by name.
 *
 * Typing @ lists the sources and the folders of the project; a folder stands
 * for every source in it. What is chosen stays in the sentence and becomes a tag:
 * the agent reads the sources that have one, and no other.
 */

import { Folder, X } from "lucide-react";

import { cn } from "@/lib/cn";

import { folderOf, type Dataset } from "../datasets-api";

/** Sources one conversation can hold, its own included. The server refuses more. */
export const MAX_SOURCES = 6;

export interface Choice {
  id: string;
  name: string;
  /** The sources it adds. */
  adds: string[];
  /** Beside the name: the folder of a source, or how many a folder holds. */
  says: string;
  folder: boolean;
  /** Why it cannot be chosen, when it cannot. */
  full: boolean;
}

const flat = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** What can still be added to a conversation that holds these sources. */
export function choicesOf(sources: readonly Dataset[], held: readonly string[]): Choice[] {
  const room = MAX_SOURCES - held.length;
  const free = sources.filter((d) => !held.includes(d.id));
  const folders = Array.from(new Set(free.flatMap((d) => folderOf(d) ?? []))).sort();
  return [
    ...folders.map((name): Choice => {
      const adds = free.filter((d) => folderOf(d) === name).map((d) => d.id);
      return { id: `f:${name}`, name, adds, says: adds.length > room ? `${adds.length} sources, ${MAX_SOURCES} at most` : `${adds.length} source${adds.length === 1 ? "" : "s"}`, folder: true, full: adds.length > room };
    }),
    ...[...free].sort((a, b) => a.name.localeCompare(b.name)).map((d): Choice => ({ id: d.id, name: d.name, adds: [d.id], says: room < 1 ? `${MAX_SOURCES} at most` : (folderOf(d) ?? ""), folder: false, full: room < 1 })),
  ];
}

/** The @ being typed just before the cursor, and what follows it. */
export function typedAt(text: string, caret: number): { from: number; query: string } | null {
  const m = /(?:^|\s)@([^@\n]{0,60})$/.exec(text.slice(0, caret));
  return m ? { from: caret - m[1]!.length - 1, query: m[1]! } : null;
}
export function matching(choices: readonly Choice[], query: string): Choice[] {
  const words = flat(query).split(/\s+/).filter(Boolean);
  return choices.filter((c) => { const name = flat(c.folder ? c.name : `${c.name} ${c.says}`); return words.every((w) => name.includes(w)); });
}
/** Whether the name after the @ is already chosen, and what is typed now is the rest of the sentence. */
export const isWritten = (query: string, names: readonly string[]) => names.some((n) => flat(query).startsWith(`${flat(n)} `));
/** Names written out in full after an @, without choosing them in the list. */
export function named(choices: readonly Choice[], text: string): Choice[] {
  const said = flat(text);
  const hit = choices.filter((c) => !c.full && said.includes(`@${flat(c.name)}`));
  // "@Beds 2026" names that source, not also the one called "Beds".
  return hit.filter((c) => !hit.some((o) => o !== c && o.name.length > c.name.length && flat(o.name).startsWith(flat(c.name))));
}

export function MentionList({ id, below, choices, at, onPick, onPoint }: { id: string; below?: boolean; choices: Choice[]; at: number; onPick: (c: Choice) => void; onPoint: (i: number) => void }) {
  return (
    <ul id={id} role="listbox" aria-label="Sources and folders" className={cn(below ? "top-full mt-2" : "bottom-full mb-2", "absolute left-0 right-0 z-20 max-h-[min(44vh,320px)] overflow-y-auto rounded-2xl border border-line-strong bg-canvas-raised p-1.5 shadow-2xl")}>
      {choices.map((c, i) => (
        // The text keeps the focus: a list that took it would close the keyboard of a phone.
        <li
          key={c.id} id={`${id}-${i}`} role="option" aria-selected={i === at} aria-disabled={c.full || undefined}
          ref={(el) => { if (i === at) el?.scrollIntoView?.({ block: "nearest" }); }}
          onMouseDown={(e) => e.preventDefault()} onMouseMove={() => { if (i !== at) onPoint(i); }} onClick={() => { if (!c.full) onPick(c); }}
          className={cn("flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl px-3 text-[15px]", i === at && "bg-surface-hover", c.full ? "cursor-default text-ink-ghost" : "text-ink")}
        >
          {c.folder ? <Folder className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" /> : <span aria-hidden="true" className="w-4 shrink-0 text-center text-ink-faint">@</span>}
          <span className="min-w-0 truncate">{c.name}</span>
          <span className="ml-auto shrink-0 pl-2 text-[14px] text-ink-faint">{c.says}</span>
        </li>
      ))}
    </ul>
  );
}

/** The sources the agent will read besides the one of the conversation. */
export function Tags({ sources, disabled, onRemove }: { sources: readonly Dataset[]; disabled: boolean; onRemove: (d: Dataset) => void }) {
  if (!sources.length) return null;
  return (
    <ul aria-label="Sources added" className="flex flex-wrap gap-1.5 px-1.5 pb-1.5 pt-1">
      {sources.map((d) => (
        <li key={d.id} className="flex min-h-9 max-w-full items-center rounded-full bg-surface-hover pl-3 pr-0.5 text-[15px] text-ink">
          <span className="min-w-0 truncate">@{d.name}</span>
          <button type="button" aria-label={`Remove ${d.name}`} disabled={disabled} onClick={() => onRemove(d)} className="ml-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-line-strong hover:text-ink disabled:opacity-40"><X className="h-3.5 w-3.5" aria-hidden="true" /></button>
        </li>
      ))}
    </ul>
  );
}
