"use client";

import { useState } from "react";

import { cn } from "@/lib/cn";

/**
 * A delete that asks first.
 *
 * One click only opens the question, with the name of the thing and what goes
 * with it; the second one deletes. What the server refuses is written as the
 * server says it: it names what still reads the thing, and that is what the
 * person needs to deal with first. Nothing here decides whether a delete is
 * safe: the server does.
 */
export function DeleteControl({
  what,
  name,
  goes,
  onDelete,
  onDeleted,
  className,
}: {
  /** The kind of thing, in a word: "scenario". */
  what: string;
  name: string;
  /** What goes with it, or stays, in a sentence. */
  goes?: string;
  onDelete: () => Promise<unknown>;
  onDeleted: () => void;
  className?: string;
}) {
  const [state, setState] = useState<"idle" | "asking" | "deleting">("idle");
  const [refused, setRefused] = useState<string | null>(null);

  if (state === "idle") {
    return (
      <button
        type="button"
        aria-label={`Delete ${what} ${name}`}
        onClick={() => {
          setRefused(null);
          setState("asking");
        }}
        className={cn("rounded px-2 py-1 text-[12px] text-ink-muted hover:bg-surface-hover hover:text-danger-ink", className)}
      >
        Delete
      </button>
    );
  }

  return (
    <span role="group" aria-label={`Delete ${what} ${name}?`} className={cn("inline-flex flex-wrap items-center gap-1.5 rounded border border-danger-line bg-danger-soft px-2 py-1 text-[11px] leading-snug text-danger-ink", className)}>
      <span>
        Delete “{name}”? {goes ? `${goes} ` : ""}It cannot be undone.
      </span>
      <button
        type="button"
        disabled={state === "deleting"}
        onClick={() => {
          setState("deleting");
          setRefused(null);
          onDelete()
            .then(() => onDeleted())
            .catch((err: unknown) => {
              setRefused(err instanceof Error && err.message ? err.message : `This ${what} could not be deleted.`);
              setState("asking");
            });
        }}
        className="rounded border border-danger-line px-1.5 py-0.5 font-medium disabled:opacity-60"
      >
        {state === "deleting" ? "Deleting…" : "Delete it"}
      </button>
      <button type="button" disabled={state === "deleting"} onClick={() => setState("idle")} className="rounded px-1.5 py-0.5 text-ink-body hover:bg-surface-hover">
        Cancel
      </button>
      {refused ? (
        <span role="alert" className="basis-full">
          {refused}
        </span>
      ) : null}
    </span>
  );
}
