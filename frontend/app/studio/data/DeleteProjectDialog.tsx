"use client";

import { useState } from "react";

/** What a project holds, asked for before offering to destroy it. */
export interface Contents {
  objectTypes: number;
  instances: number;
  links: number;
  datasets: number;
  scenarios: number;
  events: number;
}

/**
 * The confirmation for destroying a project.
 *
 * It names what goes rather than asking "are you sure?", which is answered yes
 * by reflex. And it asks for the project's name to be typed: this is the one
 * action in the product with no undo and no export behind it, and a
 * misplaced click on a card is otherwise all it takes.
 */
export function DeleteProjectDialog({
  project,
  contents,
  countsError = null,
  busy,
  onCancel,
  onConfirm,
}: {
  project: { name: string };
  /** Null when the count could not be read. The delete is still offered. */
  contents: Contents | null;
  countsError?: string | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const [typed, setTyped] = useState("");
  const rows: Array<[number, string]> = contents
    ? [
        [contents.objectTypes, "object type"],
        [contents.instances, "instance"],
        [contents.links, "link"],
        [contents.datasets, "dataset"],
        [contents.scenarios, "scenario"],
        [contents.events, "saved event"],
      ]
    : [];
  const holds = rows.filter(([n]) => n > 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Delete ${project.name}`}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl border border-line bg-surface p-4 shadow-lg"
      >
        <h2 className="text-sm font-medium text-ink">Delete “{project.name}”?</h2>

        {!contents ? (
          <p className="mt-2 rounded border border-warn-line bg-warn-soft px-2 py-1.5 text-xs leading-relaxed text-warn-ink">
            {countsError ?? "Could not read what this project holds."} The delete below still
            works — it just cannot tell you in advance what goes.
          </p>
        ) : holds.length === 0 ? (
          <p className="mt-2 text-xs leading-relaxed text-ink-muted">
            This project is empty. Nothing is lost.
          </p>
        ) : (
          <>
            <p className="mt-2 text-xs leading-relaxed text-ink-muted">
              This deletes the project and everything filed under it:
            </p>
            <ul className="mt-2 flex flex-col gap-0.5">
              {holds.map(([n, noun]) => (
                <li key={noun} className="text-xs text-ink">
                  <strong className="font-medium tabular-nums">{n.toLocaleString()}</strong>{" "}
                  {noun}
                  {n === 1 ? "" : "s"}
                </li>
              ))}
            </ul>
          </>
        )}

        <p className="mt-3 text-xs leading-relaxed text-danger-ink">
          There is no undo, and nothing is exported first.
        </p>

        <label className="mt-3 project text-[13px] text-ink-muted">
          Type <strong className="font-medium text-ink">{project.name}</strong> to confirm
          <input
            autoFocus
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onCancel();
              if (e.key === "Enter" && typed.trim() === project.name) onConfirm();
            }}
            aria-label="Type the project name to confirm"
            className="mt-1 w-full rounded border border-line px-2 py-1.5 text-xs focus:border-danger focus:outline-none"
          />
        </label>

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded px-3 py-1.5 text-xs text-ink-muted hover:text-ink"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy || typed.trim() !== project.name}
            className="rounded bg-danger px-3 py-1.5 text-xs text-inverse hover:bg-danger disabled:bg-line"
          >
            {busy ? "Deleting…" : "Delete permanently"}
          </button>
        </div>
      </div>
    </div>
  );
}
