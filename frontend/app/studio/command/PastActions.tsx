"use client";

/**
 * What was done at a site, and what it changed.
 *
 * A person notes an action the establishment really took: which one, when it
 * started, when it ended if they know. The server then estimates its effect on
 * the measure the map paints: it asks the model again from the hour before the
 * action, and leaves out what moved similar hospitals over the same hours.
 *
 * On screen: the effect with its range, a drawing of what was measured against
 * what was expected without the action, and one line that says whether similar
 * hospitals moved as much while doing nothing. How it is worked out is behind
 * the fold. A person types times and a note, never an effect.
 */

import { Loader2, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { ApiError } from "@/lib/auth";
import { cn } from "@/lib/cn";

import { fetchActionTypes } from "../analyst-api";
import { DeleteControl } from "../DeleteControl";
import { estimatePastAction, fetchPastActions, notePastAction, removePastAction, type PastAction, type PastEstimate, type PastUses } from "../past-actions-api";
import { formatMetricValue } from "../twin-ui";
import { HowToRead } from "./HowToRead";
import { EFFECT, changeSaid, effectChart, estimateRows, localField, rangeSaid, spanSaid, usesDetail, usesSaid, verdictSaid } from "./past-actions";
import { whenText } from "./site-forecast";

const FIELD = "w-full rounded border border-line bg-canvas px-2 py-1.5 text-[13px] text-ink focus:border-brand focus:outline-none [color-scheme:dark]";
const BUTTON = "rounded border border-line px-2 py-1 text-[13px] text-ink hover:border-brand disabled:opacity-50";
const whyOf = (e: unknown): string => (e instanceof ApiError ? e.message : "Check the connection and try again.");

/** A form opened with what is already known: the action and the hour of a recorded decision. */
export interface NoteDraft {
  action: string;
  startedAt: string;
}

/** The past actions of one unit, read when it is selected. Null while they are not read. */
export function usePastActions(env: string | null, unitId: string | null) {
  const [held, setHeld] = useState<{ unitId: string; list: PastAction[] } | null>(null);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    if (!env || !unitId) return;
    let cancelled = false;
    fetchPastActions(env, unitId).then(
      (list) => !cancelled && setHeld({ unitId, list }),
      // A read that fails keeps what was last read for this unit, and lists nothing for another.
      () => !cancelled && setHeld((h) => (h && h.unitId === unitId ? h : null)),
    );
    return () => {
      cancelled = true;
    };
  }, [env, unitId, asked]);
  return { list: held && held.unitId === unitId ? held.list : null, reload: () => setAsked((n) => n + 1) };
}

export function PastActions({
  env,
  unit,
  metric,
  list,
  onChanged,
  draft = null,
  onDraftTaken,
}: {
  env: string;
  unit: { id: string; name: string };
  /** The measure the map paints: the effect is estimated on it. */
  metric: { key: string; label: string };
  list: PastAction[] | null;
  /** Something was noted, estimated or removed: the list is to be read again. */
  onChanged: () => void;
  /** Opens the form with an action and an hour: a recorded decision that was carried out. */
  draft?: NoteDraft | null;
  onDraftTaken?: () => void;
}) {
  const [form, setForm] = useState<NoteDraft | null>(null);
  /** What is being estimated, and what the server said of each it could not estimate. */
  const [estimating, setEstimating] = useState<string | null>(null);
  const [said, setSaid] = useState<Record<string, string>>({});
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!draft) return;
    setForm(draft);
    onDraftTaken?.();
    box.current?.scrollIntoView?.({ block: "nearest" });
  }, [draft, onDraftTaken]);

  const estimate = async (id: string) => {
    setEstimating(id);
    setSaid((s) => ({ ...s, [id]: "" }));
    try {
      const out = await estimatePastAction(env, id, metric.key);
      if (out.estimate === null) setSaid((s) => ({ ...s, [id]: out.ready ? `${out.why} Ask again after ${whenText(out.ready)}.` : out.why }));
      else onChanged();
    } catch (e) {
      setSaid((s) => ({ ...s, [id]: `It could not be estimated. ${whyOf(e)}` }));
    } finally {
      setEstimating(null);
    }
  };

  return (
    <section ref={box} aria-label="Past actions" className="border-t border-line-soft py-2">
      <div className="flex items-center gap-2">
        <span className="text-[12px] font-medium uppercase tracking-[0.12em] text-ink-faint">Past actions{list && list.length > 0 ? ` · ${list.length}` : ""}</span>
        {form === null ? (
          <button type="button" onClick={() => setForm({ action: "", startedAt: "" })} className={cn(BUTTON, "ml-auto flex items-center gap-1")}>
            <Plus className="h-3 w-3" aria-hidden="true" />
            Note one
          </button>
        ) : null}
      </div>

      {form ? (
        <NoteForm
          key={`${form.action}|${form.startedAt}`}
          env={env}
          unitId={unit.id}
          draft={form}
          onCancel={() => setForm(null)}
          onNoted={(noted) => {
            setForm(null);
            onChanged();
            void estimate(noted.id);
          }}
        />
      ) : null}

      {list && list.length === 0 && !form ? <p className="m-0 mt-1 text-[13px] leading-snug text-ink-muted">None noted here. Note what was done and when: its effect is estimated.</p> : null}

      {list && list.length > 0 ? (
        <ul className="m-0 mt-1 list-none p-0">
          {list.map((a) => (
            <Past key={a.id} action={a} estimate={a.estimates[metric.key] ?? null} metric={metric} busy={estimating === a.id} blocked={estimating !== null} said={said[a.id] || null} onEstimate={() => void estimate(a.id)} onRemove={() => removePastAction(env, a.id)} onRemoved={onChanged} />
          ))}
        </ul>
      ) : null}

      {list && list.some((a) => a.estimates[metric.key]) ? (
        <HowToRead about="the effect of a past action">
          <p>The model is asked again from the hour before the action, with what was measured until then and nothing after. That is what was coming.</p>
          <p>The hospitals that looked most like this one, and noted no action, met the same hours. What moved them is taken out. What is left is taken as the effect.</p>
          <p>The range is what eight in ten of those hospitals strayed by while doing nothing. One use is an estimate, not a proof: it gets better as uses add up.</p>
        </HowToRead>
      ) : null}
    </section>
  );
}

function NoteForm({ env, unitId, draft, onCancel, onNoted }: { env: string; unitId: string; draft: NoteDraft; onCancel: () => void; onNoted: (a: PastAction) => void }) {
  const [types, setTypes] = useState<{ key: string; name: string }[] | null>(null);
  const [action, setAction] = useState(draft.action);
  const [start, setStart] = useState(draft.startedAt ? localField(draft.startedAt) : "");
  const [end, setEnd] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchActionTypes(env).then(
      (l) => {
        if (cancelled) return;
        // What the project declared. With nothing declared, the built-in types stand.
        const declared = l.types.filter((t) => t.declared);
        setTypes(declared.length > 0 ? declared : l.types);
      },
      (e: unknown) => !cancelled && setProblem(`The action types could not be read. ${whyOf(e)}`),
    );
    return () => {
      cancelled = true;
    };
  }, [env]);

  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      onNoted(await notePastAction(env, { unit: unitId, action, startedAt: new Date(start).toISOString(), endedAt: end ? new Date(end).toISOString() : null, note: note.trim() || null }));
    } catch (e) {
      setProblem(whyOf(e));
      setBusy(false);
    }
  };

  const latest = localField(Date.now());
  return (
    <form
      aria-label="Note a past action"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="mt-1.5 flex flex-col gap-2 rounded border border-line bg-surface p-2"
    >
      <label className="flex flex-col gap-1 text-[13px] text-ink-muted">
        What was done
        <select value={action} onChange={(e) => setAction(e.target.value)} required disabled={!types} className={FIELD}>
          <option value="">{types ? "Pick an action" : problem ? "Not read" : "Reading the actions…"}</option>
          {(types ?? []).map((t) => (
            <option key={t.key} value={t.key}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-[13px] text-ink-muted">
        Started
        <input type="datetime-local" value={start} max={latest} onChange={(e) => setStart(e.target.value)} required className={FIELD} />
      </label>
      <label className="flex flex-col gap-1 text-[13px] text-ink-muted">
        Ended, if known
        <input type="datetime-local" value={end} min={start || undefined} max={latest} onChange={(e) => setEnd(e.target.value)} className={FIELD} />
      </label>
      <label className="flex flex-col gap-1 text-[13px] text-ink-muted">
        Note, optional
        <input type="text" value={note} maxLength={1000} placeholder="Who reported it" onChange={(e) => setNote(e.target.value)} className={FIELD} />
      </label>
      {problem ? (
        <p role="alert" className="m-0 text-[13px] leading-snug text-danger-ink">
          {problem}
        </p>
      ) : null}
      <div className="flex gap-1.5">
        <button type="submit" disabled={busy || !action || !start} className="rounded bg-brand px-2.5 py-1 text-[13px] font-medium text-inverse hover:bg-brand-deep disabled:opacity-50">
          {busy ? "Noting…" : "Note it"}
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className={BUTTON}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function Past({
  action: a,
  estimate: e,
  metric,
  busy,
  blocked,
  said,
  onEstimate,
  onRemove,
  onRemoved,
}: {
  action: PastAction;
  estimate: PastEstimate | null;
  metric: { key: string; label: string };
  busy: boolean;
  blocked: boolean;
  said: string | null;
  onEstimate: () => void;
  onRemove: () => Promise<unknown>;
  onRemoved: () => void;
}) {
  return (
    <li className="border-b border-line-faint py-2 last:border-0">
      <p className="m-0 text-[14px] font-semibold leading-snug text-ink">{a.action.name}</p>
      <p className="m-0 text-[13px] text-ink-muted">{spanSaid(a)}</p>
      {a.note ? <p className="m-0 text-[13px] leading-snug text-ink-muted">Note: {a.note}</p> : null}
      {e ? (
        <>
          <p className="m-0 mt-1 flex items-baseline gap-2">
            <span className="text-[22px] font-light leading-none tabular-nums text-ink">{changeSaid(e.effect, e.unit)}</span>
            <span className="text-[13px] tabular-nums text-ink-muted">{rangeSaid(e, e.unit)}</span>
          </p>
          <p className="m-0 text-[13px] text-ink-muted">Estimated effect on {metric.label}</p>
          <span className={cn("mt-1 inline-block rounded-sm border px-1.5 py-px text-[13px] leading-snug", e.beyond ? "border-ok-line bg-ok-soft text-ok-ink" : "border-line bg-canvas text-ink-body")}>{verdictSaid(e)}</span>
          <EffectDrawing estimate={e} startedAt={a.startedAt} label={metric.label} />
          {estimateRows(e).map((r) => (
            <div key={r.label} className="flex items-baseline justify-between gap-2 text-[13px]">
              <span className="min-w-0 text-ink-muted">{r.label}</span>
              <span className="shrink-0 tabular-nums text-ink">{r.value}</span>
            </div>
          ))}
        </>
      ) : null}
      {a.alongside.length > 0 ? (
        <p className="m-0 mt-1 text-[13px] leading-snug text-warn-ink">At the same time: {a.alongside.join(", ")}. The effect is theirs together, and counts for neither.</p>
      ) : null}
      {busy ? (
        <p role="status" className="m-0 mt-1 flex items-center gap-1.5 text-[13px] text-ink-muted">
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
          Estimating its effect. It can take a minute.
        </p>
      ) : null}
      {said ? <p className="m-0 mt-1 text-[13px] leading-snug text-ink-body">{said}</p> : null}
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <button type="button" disabled={blocked} onClick={onEstimate} className={BUTTON}>
          {e ? "Estimate again" : "Estimate its effect"}
        </button>
        <DeleteControl what="past action" name={a.action.name} goes="Its estimated effect goes with it." onDelete={onRemove} onDeleted={onRemoved} />
      </div>
    </li>
  );
}

/** What was measured, and what was expected without the action from the hour it started. */
function EffectDrawing({ estimate: e, startedAt, label }: { estimate: PastEstimate; startedAt: string; label: string }) {
  const c = effectChart(e.line, startedAt);
  if (!c) return null;
  const f = (v: number) => formatMetricValue(v, e.unit ?? "number");
  return (
    <>
      <svg
        viewBox={`0 0 ${EFFECT.width} ${EFFECT.height}`}
        role="img"
        aria-label={`${label} from the day before: measured ${f(e.measured)} on average after the action, ${f(e.forecast + e.moved)} expected without it.`}
        className="mt-1.5 block h-auto w-full border border-line bg-canvas"
      >
        {c.between.map((p) => (
          <polygon key={p} points={p} className="fill-scenario" opacity="0.25" />
        ))}
        <line x1={c.startX} x2={c.startX} y1={4} y2={EFFECT.height - EFFECT.bottom + 3} className="stroke-ink-muted" strokeWidth="1" strokeDasharray="2 2" />
        {c.expected.map((p, i) => (
          <polyline key={i} points={p} fill="none" className="stroke-scenario" strokeWidth="1.4" strokeDasharray="5 3" />
        ))}
        {c.measured.map((p, i) => (
          <polyline key={i} points={p} fill="none" className="stroke-ink-body" strokeWidth="1.5" />
        ))}
        <text x={EFFECT.left + 2} y={11} fontSize="11" className="fill-ink-muted">
          {f(c.high)}
        </text>
        <text x={EFFECT.left + 2} y={EFFECT.height - 4} fontSize="11" className="fill-ink-muted">
          {f(c.low)}
        </text>
        <text x={c.startX} y={EFFECT.height - 4} textAnchor="middle" fontSize="11" className="fill-ink-muted">
          started
        </text>
      </svg>
      <ul aria-label="Key of the drawing" className="m-0 mb-1 mt-0.5 flex list-none flex-wrap gap-x-3 p-0 text-[13px] text-ink-muted">
        <li className="flex items-center gap-1">
          <span aria-hidden="true" className="h-0.5 w-3 bg-ink-body" />
          Measured
        </li>
        <li className="flex items-center gap-1">
          <span aria-hidden="true" className="h-0 w-3 border-t-2 border-dashed border-scenario" />
          Expected without it
        </li>
      </ul>
    </>
  );
}

/**
 * Beside the size an action type declares, what its past uses gave: estimated,
 * not assumed. Nothing is drawn until a use is estimated.
 */
export function PastUsesChip({ uses, className }: { uses: PastUses | null | undefined; className?: string }) {
  const text = usesSaid(uses);
  if (!uses || !text) return null;
  return (
    <span title={usesDetail(uses)} className={cn("inline-block self-start rounded-sm border px-1.5 py-px text-[13px] leading-snug", uses.beyond ? "border-ok-line bg-ok-soft text-ok-ink" : "border-line bg-canvas text-ink-body", className)}>
      {text}
      <span className="sr-only">. {usesDetail(uses)}</span>
    </span>
  );
}
