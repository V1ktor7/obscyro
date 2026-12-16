"use client";

import { ChevronDown, Info } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";

/**
 * A sentence that explains, one click away.
 *
 * Every page of the Studio explained itself at length, in small type, beside
 * each field. All of it is true and needed once; read every time, it hid what
 * the page is for. A `Hint` is a short name for the explanation ("What a rule
 * is") and the sentences behind it.
 *
 * What is never put here: a state, a refusal, a figure, and a limit that
 * changes what a person can do now. Those stay on screen.
 *
 * The sentences stay in the page while they are folded, hidden, so that the
 * browser's search and a test find them. `HowToRead` is the same gesture for a
 * drawing, whose sentences are built only when asked for.
 */
export function Hint({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div data-hint="true" className={className}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1 text-left text-[12px] font-normal normal-case tracking-normal text-ink-muted hover:text-ink"
      >
        <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {label}
        <ChevronDown className={cn("h-3 w-3 shrink-0 transition-transform", !open && "-rotate-90")} aria-hidden="true" />
      </button>
      <div id={id} hidden={!open} className="mt-1 max-w-prose text-[12px] font-normal normal-case leading-relaxed tracking-normal text-ink-muted">
        {children}
      </div>
    </div>
  );
}
