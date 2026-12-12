"use client";

import { useCallback, useEffect, useState } from "react";

import { deleteIngestSource, listUnattachedSources, type UnattachedSource } from "@/lib/platform-api";

import { DeleteControl } from "../DeleteControl";

/**
 * The sources that belong to no project, at the head of the Sources page.
 *
 * A source made before projects existed, or by a test, is listed by no
 * project: without this it could be neither seen nor deleted. Folded, and
 * absent when there is none.
 */
export default function UnattachedSources() {
  const [sources, setSources] = useState<UnattachedSource[]>([]);
  const [open, setOpen] = useState(false);

  const load = useCallback(() => {
    listUnattachedSources()
      .then((r) => setSources(r.sources))
      // A list that cannot be read hides nothing a project uses: the page stays as it was.
      .catch(() => setSources([]));
  }, []);
  useEffect(load, [load]);

  if (sources.length === 0) return null;
  return (
    <section aria-label="Sources in no project" className="mb-3 rounded-md border border-warn-line bg-warn-soft px-3 py-2 text-[11.5px] text-warn-ink">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 text-left">
        <span className="font-medium">
          {sources.length} source{sources.length === 1 ? "" : "s"} in no project
        </span>
        <span className="text-ink-muted">created by you, listed by no project</span>
        <span className="ml-auto text-ink-muted">{open ? "Hide" : "Show"}</span>
      </button>
      {open ? (
        <ul className="mt-2 flex flex-col gap-1">
          {sources.map((s) => (
            <li key={s.id} aria-label={s.name} className="flex flex-wrap items-center gap-2 rounded border border-line bg-surface px-2 py-1 text-ink">
              <span className="font-medium">{s.name}</span>
              <span className="rounded bg-canvas px-1.5 py-0.5 text-[10px] text-ink-muted">{s.type}</span>
              <span className="text-[10.5px] text-ink-faint">created {s.createdAt.slice(0, 10)}</span>
              <DeleteControl className="ml-auto" what="source" name={s.name} goes="The events it received are kept." onDelete={() => deleteIngestSource(s.id)} onDeleted={load} />
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
