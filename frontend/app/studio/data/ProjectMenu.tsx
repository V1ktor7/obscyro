"use client";

/**
 * Which project one is in, and the way to another: chosen, made or deleted from
 * the head of the Data page. What a project holds is asked before it is deleted.
 */

import { Check, ChevronDown, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { apiFetch } from "@/lib/auth";

import { askText } from "../ask-text";
import { useStudio } from "../StudioShell";
import { DeleteProjectDialog, type Contents } from "./DeleteProjectDialog";

interface Project {
  id: string;
  slug: string;
  name: string;
}

export function ProjectMenu() {
  const { environments, selectedEnv, setSelectedEnv, refreshEnvironments } = useStudio();
  const [open, setOpen] = useState(false);
  /** Null until the menu was opened once: only then is it known which projects are one's own. */
  const [mine, setMine] = useState<Project[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState<{ project: Project; contents: Contents | null; countsError: string | null } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const current = environments.find((e) => e.slug === selectedEnv);

  useEffect(() => {
    if (!open) return;
    let gone = false;
    apiFetch<{ projects: Project[] }>("/v1/home").then((r) => { if (!gone) setMine(r.projects); }).catch(() => undefined);
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away);
    return () => { gone = true; document.removeEventListener("mousedown", away); };
  }, [open]);

  const create = async () => {
    setOpen(false);
    const name = (await askText("Name of the project"))?.trim();
    if (!name) return;
    setError(null);
    try {
      const made = await apiFetch<{ slug: string }>("/v1/ontology/environments", { method: "POST", body: { name: name.slice(0, 80), type: "sandbox" } });
      await refreshEnvironments();
      setSelectedEnv(made.slug);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  /** What it holds is asked first: a sentence naming four thousand objects is read, "are you sure?" is not. */
  const askLeave = async (project: Project) => {
    setOpen(false);
    setError(null);
    try {
      setLeaving({ project, contents: await apiFetch<Contents>(`/v1/ontology/environments/${encodeURIComponent(project.slug)}/contents`), countsError: null });
    } catch (e) {
      setLeaving({ project, contents: null, countsError: `Could not count what this project holds (${(e as Error).message}).` });
    }
  };
  const leave = async () => {
    if (!leaving) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/ontology/environments/${encodeURIComponent(leaving.project.slug)}`, { method: "DELETE" });
      // The shell must not keep pointing at a project that is gone.
      setSelectedEnv(null);
      await refreshEnvironments();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLeaving(null);
      setBusy(false);
    }
  };

  const own = mine?.find((p) => p.slug === selectedEnv);
  const line = "flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-left text-[15px] text-ink hover:bg-surface-hover [&>svg]:h-4 [&>svg]:w-4 [&>svg]:shrink-0";
  return (
    <div ref={box} className="relative" onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); } }}>
      <button type="button" aria-label={`Project: ${current?.name ?? "none"}`} aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex min-h-11 w-full items-center gap-2 rounded-xl px-2.5 text-left text-[17px] text-ink hover:bg-surface-hover">
        <span className="min-w-0 truncate">{current?.name ?? "Choose a project"}</span>
        <ChevronDown className="ml-auto h-4 w-4 shrink-0 text-ink-faint" aria-hidden="true" />
      </button>
      {error ? <p role="alert" className="px-2.5 py-1 text-[14px] text-danger-ink">{error}</p> : null}
      {open ? (
        <div className="absolute inset-x-0 top-12 z-30 max-h-[60vh] overflow-auto rounded-xl border border-line-strong bg-canvas-raised p-1.5 shadow-2xl">
          {environments.map((e) => (
            <button key={e.slug} type="button" aria-current={e.slug === selectedEnv ? "true" : undefined} onClick={() => { setOpen(false); if (e.slug !== selectedEnv) setSelectedEnv(e.slug); }} className={line}>
              <span className="min-w-0 truncate">{e.name}</span>
              {e.slug === selectedEnv ? <Check className="ml-auto" aria-hidden="true" /> : null}
            </button>
          ))}
          <button type="button" onClick={() => void create()} className={`${line} mt-1`}><Plus aria-hidden="true" />New project</button>
          {own ? <button type="button" onClick={() => void askLeave(own)} className={`${line} !text-ink-muted`}><Trash2 aria-hidden="true" />Delete this project</button> : null}
        </div>
      ) : null}
      {leaving ? <DeleteProjectDialog project={leaving.project} contents={leaving.contents} countsError={leaving.countsError} busy={busy} onCancel={() => setLeaving(null)} onConfirm={() => void leave()} /> : null}
    </div>
  );
}
