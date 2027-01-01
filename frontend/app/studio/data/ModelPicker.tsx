"use client";

import { Check, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/cn";

import { labelOf, NO_MODEL, type Models } from "./data-assistant-api";

/**
 * Which model reads the columns, chosen where it is used.
 *
 * A provider with no key is listed with what is missing: a key is added on the
 * server by an administrator, never typed here.
 */
export function ModelPicker({ models, chosen, onChoose, disabled, side = "right", below }: { models: Models | null; chosen: string | null; onChoose: (id: string) => void; disabled?: boolean; side?: "left" | "right"; below?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  const pick = (id: string) => {
    onChoose(id);
    setOpen(false);
  };
  const line = "flex min-h-10 w-full items-center gap-2 rounded-lg px-3 text-left text-[15px] text-ink hover:bg-surface-hover";

  return (
    <div ref={box} className="relative shrink-0" onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); } }}>
      <button type="button" aria-label="Model" aria-expanded={open} disabled={disabled} onClick={() => setOpen((o) => !o)} className="flex min-h-10 items-center gap-1.5 rounded-full px-3 text-[14px] text-ink-muted hover:bg-surface-hover hover:text-ink disabled:opacity-50">
        <span className="max-w-[9rem] truncate">{labelOf(models, chosen) ?? "No AI"}</span>
        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      {open ? (
        <div className={cn(side === "left" ? "left-0" : "right-0", below ? "top-12" : "bottom-12", "absolute z-20 max-h-[60vh] w-72 overflow-auto rounded-xl border border-line-strong bg-canvas-raised p-1.5 shadow-2xl")}>
          {(models?.providers ?? []).map((p) => (
            <div key={p.id} role="group" aria-label={p.label} className="pb-1">
              <p className="px-3 pb-0.5 pt-2 text-[13px] text-ink-faint">{p.label}</p>
              {p.ready ? (
                p.models.map((m) => (
                  <button key={m.id} type="button" aria-pressed={m.id === chosen} onClick={() => pick(m.id)} className={line}>
                    <span className="min-w-0 truncate">{m.label}</span>
                    {m.id === chosen ? <Check className="ml-auto h-4 w-4" aria-hidden="true" /> : null}
                  </button>
                ))
              ) : (
                <p className="px-3 pb-1 text-[13px] leading-snug text-ink-muted">{p.why} An administrator adds it.</p>
              )}
            </div>
          ))}
          <button type="button" aria-pressed={chosen === null} onClick={() => pick(NO_MODEL)} className={cn(line, "mt-1")}>
            No AI, by hand
            {chosen === null ? <Check className="ml-auto h-4 w-4" aria-hidden="true" /> : null}
          </button>
        </div>
      ) : null}
    </div>
  );
}
