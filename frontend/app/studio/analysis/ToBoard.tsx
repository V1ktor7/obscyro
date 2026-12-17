"use client";

/** Keeps a view on a board: one that exists, or a new one. What is kept is the question, asked again each time. */

import Link from "next/link";
import { LayoutGrid } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { addCard, createDashboard, listDashboards, type Dashboard } from "../dashboards-api";
import type { Question, View } from "./analysis";

const NEW = "new";

export function ToBoard({ env, series, view, q, title }: { env: string; series: string; view: View; q: Question; title: string }) {
  const [open, setOpen] = useState(false);
  const [boards, setBoards] = useState<Dashboard[] | null>(null);
  const [board, setBoard] = useState(NEW);
  const [name, setName] = useState("");
  const [called, setCalled] = useState(title);
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", away);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", away);
    };
  }, [open]);
  const start = () => {
    setOpen((o) => !o);
    setState("idle");
    setError(null);
    setCalled(title);
    listDashboards(env).then(
      (r) => {
        setBoards(r.dashboards);
        setBoard(r.dashboards[0]?.id ?? NEW);
      },
      (e: unknown) => setError(e instanceof Error ? e.message : "The boards could not be read."),
    );
  };
  const keep = async () => {
    setState("busy");
    setError(null);
    try {
      const id = board === NEW ? (await createDashboard(env, { name: name.trim() })).id : board;
      await addCard(id, { title: called.trim() || title, kind: "analysis", sourceKind: "series", sourceId: series, config: { analysis: { ...q, view } } });
      setState("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "It could not be kept.");
      setState("idle");
    }
  };
  const field = "w-full rounded-md border border-line bg-canvas/60 px-2.5 py-2 text-[14px] text-ink focus:border-brand focus:outline-none";
  return (
    <div ref={box} className="relative shrink-0">
      <button type="button" aria-expanded={open} onClick={start} className="flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] text-ink-muted hover:bg-surface-hover hover:text-ink">
        <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
        To a board
      </button>
      {open ? (
        <div role="dialog" aria-label="Keep this view on a board" className="absolute right-0 top-9 z-20 flex w-72 flex-col gap-2.5 rounded-xl border border-line bg-surface p-4 shadow-xl shadow-black/50">
          {state === "done" ? (
            <>
              <p className="m-0 text-[14px] text-ink">Kept on the board.</p>
              <Link href="/studio/dashboards" className="text-[14px] text-ink underline decoration-line-strong underline-offset-2 hover:text-brand">
                Open the boards
              </Link>
            </>
          ) : (
            <>
              <label className="flex flex-col gap-1 text-[13px] text-ink-muted">
                Board
                <select value={board} onChange={(e) => setBoard(e.target.value)} disabled={boards === null} className={field}>
                  {(boards ?? []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                  <option value={NEW}>A new board</option>
                </select>
              </label>
              {board === NEW ? (
                <label className="flex flex-col gap-1 text-[13px] text-ink-muted">
                  Its name
                  <input value={name} onChange={(e) => setName(e.target.value)} className={field} />
                </label>
              ) : null}
              <label className="flex flex-col gap-1 text-[13px] text-ink-muted">
                Title of the card
                <input value={called} onChange={(e) => setCalled(e.target.value)} className={field} />
              </label>
              {error ? (
                <p role="alert" className="m-0 text-[13px] text-danger-ink">
                  {error}
                </p>
              ) : null}
              <button type="button" onClick={() => void keep()} disabled={state === "busy" || (board === NEW && !name.trim())} className="h-9 rounded-full bg-brand px-4 text-[14px] text-inverse hover:bg-brand-deep disabled:bg-ink-ghost">
                {state === "busy" ? "Keeping…" : "Keep it"}
              </button>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
