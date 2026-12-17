"use client";

import { ChevronDown, Info } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";

/**
 * The sentences that explain a block, behind one small fold.
 *
 * A block of the Network page shows its drawing, its figures and short labels.
 * What the lines are, how a comparison was put together, where a figure comes
 * from: all of it true, and needed once. Those sentences are one click away,
 * closed on arrival, so that the figures are what is read first.
 *
 * What is never put here: a state (reading, failed, nothing to compare), a
 * refusal, a figure of a result, and a limit that changes what a person can do
 * or how a figure is to be read now. Those stay on screen. What a figure was
 * computed from may be here: the figure stays on screen, with its tag that
 * says whether something was assumed.
 *
 * It folds like a section of the inspector: a text button and a chevron that
 * turns. One per block. Opening it reads nothing and counts nothing: what it
 * shows was already there to say, and each drawing keeps its own label for a
 * screen reader whether the fold is open or not. What is said of no drawing
 * (where a figure comes from, what recording keeps) is read by opening it.
 */
export function HowToRead({
  about,
  label = "How to read",
  children,
  className,
}: {
  /** What the sentences explain, after "How to read: ": read by a screen reader, so that two folds on a page are told apart. Left out when the label already says it. */
  about?: string;
  /** What the button says. A page that opens on an explanation names it: "What a rule is". */
  label?: string;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div data-how-to-read="true" className={className}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)}
        className="group relative flex items-center gap-1 text-left text-[13px] font-normal normal-case tracking-normal text-ink-muted hover:text-ink"
      >
        <Info className="h-3 w-3 shrink-0" aria-hidden="true" />
        {label}
        {about ? <span className="sr-only">: {about}</span> : null}
        <ChevronDown className={cn("h-3 w-3 shrink-0 transition-transform", !open && "-rotate-90")} aria-hidden="true" />
      </button>
      {open ? (
        <div id={id} className="mt-1 max-w-prose space-y-1 text-[13px] font-normal normal-case leading-relaxed tracking-normal text-ink-muted [&_p]:m-0">
          {children}
        </div>
      ) : null}
    </div>
  );
}
