"use client";

/** The views kept in this project: the ones that are there, and the one on screen to keep. What is kept is the question, asked again each time. */

import { Bookmark } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { DeleteControl } from "../DeleteControl";
import { readQuestion, type Question } from "./analysis";
import { deleteView, keepView, listViews, type KeptView } from "./views-api";

const BUTTON = "flex h-9 items-center gap-1.5 rounded-full px-3 text-[14px] text-ink-muted hover:bg-surface-hover hover:text-ink aria-expanded:bg-surface-hover aria-expanded:text-ink disabled:text-ink-ghost";

export function SavedViews({ env, series, q, title, onOpen }: { env: string; series: string | null; q: Question; /** What the view on screen is called when nobody names it. Null while there is none. */ title: string | null; onOpen: (series: string, q: Question) => void }) {
  const [open, setOpen] = useState<"list" | "keep" | null>(null);
  const [views, setViews] = useState<KeptView[]>([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  // A list that cannot be read costs the list, not the page: keeping a view still says what went wrong.
  const read = useCallback(() => listViews(env).then((r) => r.views, () => null), [env]);
  useEffect(() => {
    let gone = false;
    setViews([]);
    setOpen(null);
    void read().then((v) => !gone && v && setViews(v));
    return () => {
      gone = true;
    };
  }, [read]);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(null);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", away);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", away);
    };
  }, [open]);

  const keep = async (e: FormEvent) => {
    e.preventDefault();
    if (!series || !name.trim()) return;
    setBusy(true);
    setRefused(null);
    try {
      const kept = await keepView(env, { name: name.trim(), series, question: q });
      setViews((v) => [kept, ...v]);
      setOpen("list");
    } catch (err) {
      setRefused(err instanceof Error && err.message ? err.message : "The view could not be kept.");
    } finally {
      setBusy(false);
    }
  };
  const panel = (label: string, children: ReactNode) => (
    <div role="dialog" aria-label={label} className="absolute right-0 top-11 z-20 w-80 max-w-[90vw] rounded-xl border border-line bg-surface p-3 shadow-xl shadow-black/50">
      {children}
    </div>
  );

  return (
    <div ref={box} className="relative ml-auto flex shrink-0 items-center">
      {views.length > 0 ? (
        <button type="button" aria-expanded={open === "list"} onClick={() => setOpen((o) => (o === "list" ? null : "list"))} className={BUTTON}>
          Saved views · {views.length}
        </button>
      ) : null}
      <button
        type="button"
        disabled={title === null}
        aria-expanded={open === "keep"}
        onClick={() => {
          setOpen((o) => (o === "keep" ? null : "keep"));
          setName(title ?? "");
          setRefused(null);
        }}
        className={BUTTON}
      >
        <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
        Save this view
      </button>
      {open === "keep"
        ? panel(
            "Save this view",
            <form onSubmit={(e) => void keep(e)} className="flex flex-col gap-2.5">
              <label className="flex flex-col gap-1 text-[13px] text-ink-muted">
                Name
                <input autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} className="w-full rounded-md border border-line bg-canvas/60 px-2.5 py-2 text-[14px] text-ink focus:border-brand focus:outline-none" />
              </label>
              {refused ? (
                <p role="alert" className="m-0 text-[13px] text-danger-ink">
                  {refused}
                </p>
              ) : null}
              <button type="submit" disabled={busy || !name.trim()} className="h-9 rounded-full bg-brand px-4 text-[14px] text-inverse hover:bg-brand-deep disabled:bg-ink-ghost">
                {busy ? "Saving…" : "Save"}
              </button>
            </form>,
          )
        : null}
      {open === "list" && views.length > 0
        ? panel(
            "Saved views",
            <ul className="m-0 flex max-h-[50vh] list-none flex-col gap-0.5 overflow-y-auto p-0">
              {views.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      onOpen(v.series, readQuestion(v.question));
                      setOpen(null);
                    }}
                    className="min-w-0 flex-1 rounded-md px-2 py-2 text-left text-[14px] text-ink [overflow-wrap:anywhere] hover:bg-surface-hover"
                  >
                    {v.name}
                  </button>
                  <DeleteControl what="view" name={v.name} onDelete={() => deleteView(env, v.id)} onDeleted={() => setViews((all) => all.filter((x) => x.id !== v.id))} />
                </li>
              ))}
            </ul>,
          )
        : null}
    </div>
  );
}
