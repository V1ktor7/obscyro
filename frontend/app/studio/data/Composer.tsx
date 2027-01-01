"use client";

/** The line one writes in: free words, the sources that @ names, and the model that reads them. */

import { ArrowUp, AtSign, Plus, Square } from "lucide-react";
import { useId, useRef, useState } from "react";

import { folderOf, type Dataset } from "../datasets-api";
import type { Models } from "./data-assistant-api";
import { RoundButton } from "./data-ui";
import { choicesOf, isWritten, matching, MAX_SOURCES, MentionList, named, Tags, typedAt, type Choice } from "./mention";
import { ModelPicker } from "./ModelPicker";

export interface ComposerProps {
  /** Those that @ can bring in. */
  sources: readonly Dataset[];
  /** The ids already in, one's own included. */
  held: readonly string[];
  added: readonly Dataset[];
  text: string;
  onText: (t: string) => void;
  idle: boolean;
  placeholder: string;
  models: Models | null;
  model: string | null;
  onModel: (id: string) => void;
  onTag: (ids: string[]) => void;
  onRemove: (d: Dataset) => void;
  onAdd: () => void;
  /** Absent when what runs cannot be stopped. */
  onStop?: () => void;
  /** `adding`: the sources written out in the sentence and not chosen in the list. */
  onSend: (text: string, adding: string[]) => void;
  /** Whether the lists open under the line rather than over it. */
  below?: boolean;
}

export function Composer({ sources, held, added, text, onText, idle, placeholder, models, model, onModel, onTag, onRemove, onAdd, onStop, onSend, below }: ComposerProps) {
  // The @ being typed, and the list it opens.
  const input = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  const [caret, setCaret] = useState(0);
  const [point, setPoint] = useState(0);
  const [shut, setShut] = useState(false);
  const choices = choicesOf(sources, held);
  const at = typedAt(text, caret);
  const written = added.flatMap((d) => [d.name, folderOf(d) ?? []].flat());
  const offered = at && !shut && idle && !isWritten(at.query, written) ? matching(choices, at.query) : [];
  const pointed = Math.min(point, offered.length - 1);
  const write = (t: string, to: number) => { onText(t); setCaret(to); setPoint(0); setShut(false); };
  const put = (t: string, to: number) => {
    write(t, to);
    requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(to, to); });
  };
  const pick = (c: Choice) => {
    if (!at || c.full) return;
    onTag(c.adds);
    const said = `${text.slice(0, at.from)}@${c.name} `;
    put(said + text.slice(caret).replace(/^ /, ""), said.length);
  };
  const send = () => {
    const t = text.trim();
    if (!t || !model || !idle) return;
    setCaret(0);
    // A name written out counts as chosen, as far as there is room.
    onSend(t, Array.from(new Set(named(choices, t).flatMap((c) => c.adds))).slice(0, MAX_SOURCES - held.length));
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); send(); }} className="relative mx-auto w-full max-w-[820px] rounded-[26px] bg-canvas-raised p-1.5 ring-1 ring-transparent focus-within:ring-line-strong">
      {offered.length ? <MentionList id={listId} below={below} choices={offered} at={pointed} onPick={pick} onPoint={setPoint} /> : null}
      <Tags sources={added} disabled={!idle} onRemove={onRemove} />
      <div className="flex flex-wrap items-end gap-1 sm:flex-nowrap">
        <RoundButton label="Add data" onClick={onAdd} className="bg-surface-hover"><Plus /></RoundButton>
        <RoundButton label="Add a source to this conversation" disabled={!idle || !choices.length} onClick={() => { const pre = text.slice(0, caret); const t = `${pre}${pre && !/\s$/.test(pre) ? " " : ""}@`; put(t + text.slice(caret), t.length); }}><AtSign /></RoundButton>
        <textarea
          ref={input} value={text} maxLength={1000} rows={1} aria-label="Ask the agent" placeholder={placeholder}
          role="combobox" aria-autocomplete="list" aria-expanded={offered.length > 0} aria-controls={offered.length ? listId : undefined} aria-activedescendant={offered.length ? `${listId}-${pointed}` : undefined}
          onChange={(e) => write(e.target.value, e.target.selectionStart ?? e.target.value.length)}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onBlur={() => setShut(true)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (offered.length) {
              const by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
              if (by) { e.preventDefault(); return setPoint((pointed + by + offered.length) % offered.length); }
              if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return setShut(true); }
              if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") { e.preventDefault(); return pick(offered[pointed]!); }
            }
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); }
          }}
          className="[field-sizing:content] order-first block max-h-40 min-h-10 min-w-0 basis-full resize-none sm:order-none sm:flex-1 sm:basis-0 bg-transparent px-2 py-2 text-[16px] leading-6 text-ink outline-none placeholder:text-ink-faint"
        />
        <span className="ml-auto sm:hidden" />
        <ModelPicker below={below} models={models} chosen={model} onChoose={onModel} disabled={!idle} />
        {!idle && onStop ? (
          <button type="button" aria-label="Stop" onClick={onStop} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink text-inverse hover:bg-ink-muted"><Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" /></button>
        ) : (
          <button type="submit" aria-label="Ask" disabled={!text.trim() || !model || !idle} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink text-inverse hover:bg-ink-muted disabled:opacity-40"><ArrowUp className="h-[18px] w-[18px]" aria-hidden="true" /></button>
        )}
      </div>
    </form>
  );
}
