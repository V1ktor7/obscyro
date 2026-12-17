"use client";

/**
 * Staff and supplies at a site: what the forecast will ask for, held against
 * what the hospital has.
 *
 * The need is a formula of the project that follows the forecast; what there
 * is comes from the twin when it reads it, and otherwise from what a person
 * typed here. The server counts: which shift is short and by how many, when a
 * stock runs out, the last moment to order.
 *
 * On screen: what will be missing first, a drawing, and where the figure
 * comes from. An example is always marked as one. Nothing is said to be
 * enough, nor missing, when nobody said what there is.
 */

import Link from "next/link";
import { useEffect, useState } from "react";

import { ApiError } from "@/lib/auth";
import { cn } from "@/lib/cn";

import { fetchSupplies, setLevel, type LevelDraft, type ShiftKey, type SupplyFill, type SupplyRead } from "../supplies-api";
import { HowToRead } from "./HowToRead";
import { localField } from "./past-actions";
import { whenText } from "./site-forecast";
import { SHIFT_HOURS, SUPPLY, basisSaid, detailOf, headlineOf, fillChange, fillSaid, lackAt, mayLack, orderSaid, staffBars, stockLine, suppliesCompared } from "./supply-words";

const FIELD = "w-full rounded border border-line bg-canvas px-2 py-1.5 text-[13px] text-ink focus:border-brand focus:outline-none [color-scheme:dark]";
const BUTTON = "rounded border border-line px-2 py-1 text-[13px] text-ink hover:border-brand disabled:opacity-50";
const SHIFT_KEYS: readonly ShiftKey[] = ["night", "day", "evening"];

export type SuppliesHeld = { state: "reading" } | { state: "failed" } | { state: "read"; list: SupplyRead[] };

/** The supplies of a unit on the forecast of a measure. Read again when the model forecasts again (`stamp`), and when something is typed. */
export function useSupplies(env: string | null, unitId: string | null, metric: string, stamp: string | null) {
  const [held, setHeld] = useState<{ key: string; list: SupplyRead[] | null } | null>(null);
  const [asked, setAsked] = useState(0);
  const key = `${env}|${unitId}|${metric}`;
  useEffect(() => {
    if (!env || !unitId || !stamp) return;
    let cancelled = false;
    fetchSupplies(env, unitId, metric).then(
      (list) => !cancelled && setHeld({ key, list }),
      () => !cancelled && setHeld((h) => (h && h.key === key ? h : { key, list: null })),
    );
    return () => {
      cancelled = true;
    };
  }, [env, unitId, metric, stamp, asked, key]);
  const here = held && held.key === key ? held : null;
  const read: SuppliesHeld = !here ? { state: "reading" } : here.list ? { state: "read", list: here.list } : { state: "failed" };
  return { held: read, reload: () => setAsked((n) => n + 1) };
}

/** Records the decision to take an action for the hour something is short. Rejects with the server's refusal. */
export type DecideFill = (d: { action: string; at: string }) => Promise<unknown>;

export function Supplies({
  env,
  unitId,
  held,
  now,
  onChanged,
  onDecide,
  decidedAt,
}: {
  env: string;
  unitId: string;
  held: SuppliesHeld;
  now: number;
  onChanged: () => void;
  /** Left out, the actions are listed and none can be decided here. */
  onDecide?: DecideFill;
  /** When an action was last decided for an hour still ahead, by its key. Null: it was not. */
  decidedAt?: (action: string) => string | null;
}) {
  const list = held.state === "read" ? held.list : [];
  const short = list.filter((s) => headlineOf(s).short).length;
  return (
    <section aria-label="Staff and supplies" className="border-t border-line-soft py-2">
      <div className="flex items-baseline gap-2">
        <span className="text-[12px] font-medium uppercase tracking-[0.12em] text-ink-faint">Staff and supplies</span>
        {short > 0 ? <span className="ml-auto text-[13px] font-semibold text-ink">{short} will be short</span> : null}
      </div>
      {held.state === "reading" ? <p className="m-0 mt-1 text-[13px] text-ink-muted">Counting what will be missing…</p> : null}
      {held.state === "failed" ? <p className="m-0 mt-1 text-[13px] text-ink-muted">It could not be read. Nothing stands in for it.</p> : null}
      {held.state === "read" && list.length === 0 ? (
        <p className="m-0 mt-1 text-[13px] leading-snug text-ink-muted">
          No formula is held against what a hospital has. Open one under{" "}
          <Link href="/studio/manager?view=functions" className="text-brand hover:underline">
            Ontology, Functions
          </Link>{" "}
          and say whether it counts staff or a stock.
        </p>
      ) : null}
      {list.length > 0 ? (
        <>
          <ul className="m-0 list-none p-0">
            {list.map((s) => (
              <Supply key={s.key} supply={s} env={env} unitId={unitId} now={now} onChanged={onChanged} onDecide={onDecide} decidedAt={decidedAt} />
            ))}
          </ul>
          <HowToRead about="staff and supplies">
            <p>What is needed is a formula of the project, run at every hour of the forecast. It is not forecast by a model, and it assumes what is marked.</p>
            <p>A shift needs the most its hours need. A stock loses, every hour, its share of what the formula gives; what was used since the count is computed on what was measured.</p>
            <p>People an action adds work a whole shift that starts once they are ready: the one furthest short, or each when the action says so. A delivery counts from the hour it arrives. Each action is counted alone here; several are counted together in Scenario mode.</p>
            <p>The range comes from the forecast. Past its last hour only a pace is given. These are numbers of people, never who they are.</p>
          </HowToRead>
        </>
      ) : null}
    </section>
  );
}

function Supply({ supply: s, env, unitId, now, onChanged, onDecide, decidedAt }: { supply: SupplyRead; env: string; unitId: string; now: number; onChanged: () => void; onDecide?: DecideFill; decidedAt?: (action: string) => string | null }) {
  const [editing, setEditing] = useState(false);
  const head = headlineOf(s);
  const detail = detailOf(s, now);
  const order = orderSaid(s, now);
  const from = s.has ? basisSaid(s.has) : null;
  return (
    <li className="border-b border-line-faint py-2 last:border-0">
      <p className="m-0 text-[13px] text-ink-muted">{s.label}</p>
      <p className={cn("m-0 leading-snug", head.short ? "text-[15px] font-semibold text-ink" : "text-[14px] text-ink-body")}>{head.text}</p>
      {detail ? <p className="m-0 text-[13px] leading-snug text-ink-muted">{detail}</p> : null}
      {order ? <p className={cn("m-0 text-[13px] leading-snug", order.late ? "font-medium text-warn-ink" : "text-ink-body")}>{order.text}</p> : null}
      {s.kind === "staff" && s.shifts.length > 0 ? <StaffDrawing supply={s} /> : null}
      {s.stock && s.stock.points.length > 0 ? <StockDrawing supply={s} now={now} /> : null}
      {s.stock && s.stock.gaps > 0 ? (
        <p className="m-0 mt-0.5 text-[13px] leading-snug text-ink-muted">
          {s.stock.gaps} hour{s.stock.gaps === 1 ? "" : "s"} since the count had no reading: what they used is not taken off.
        </p>
      ) : null}
      {mayLack(s) && s.fills ? <Fills supply={s} now={now} onDecide={onDecide} decidedAt={decidedAt} /> : null}
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        {from ? (
          <span className={cn("rounded-sm border px-1.5 py-px text-[13px] leading-snug", from.example ? "border-warn-line bg-warn-soft text-warn-ink" : "border-line bg-canvas text-ink-body")}>{from.text}</span>
        ) : null}
        {s.assumed.map((a) => (
          <span key={a} className="rounded-sm border border-warn-line bg-warn-soft px-1.5 py-px text-[13px] leading-snug text-warn-ink">
            Assumed: {a}
          </span>
        ))}
      </div>
      {s.has?.note ? <p className="m-0 mt-1 text-[13px] leading-snug text-ink-muted">Note: {s.has.note}</p> : null}
      {s.has?.basis === "measured" ? null : editing ? (
        <LevelForm
          supply={s}
          onCancel={() => setEditing(false)}
          onSave={async (draft) => {
            await setLevel(env, { unit: unitId, function: s.key, ...draft });
            setEditing(false);
            onChanged();
          }}
        />
      ) : (
        <button type="button" onClick={() => setEditing(true)} className={cn(BUTTON, "mt-1.5")}>
          {s.has ? "Change what there is" : "Say what there is"}
          <span className="sr-only">: {s.label}</span>
        </button>
      )}
    </li>
  );
}

/** What can be done about it: the declared actions that add to it, each with what would still be missing. In the order of the project's list, not ranked. */
function Fills({ supply: s, now, onDecide, decidedAt }: { supply: SupplyRead; now: number; onDecide?: DecideFill; decidedAt?: (action: string) => string | null }) {
  const fills = s.fills ?? [];
  return (
    <div role="group" aria-label={`What can add to it: ${s.label}`} className="mt-1.5 rounded border border-line bg-canvas px-2 py-1.5">
      <p className="m-0 text-[13px] font-medium text-ink">What can be done</p>
      {fills.length === 0 ? (
        <p className="m-0 text-[13px] leading-snug text-ink-muted">
          No action adds to it. One is declared under{" "}
          <Link href="/studio/manager?view=actionTypes" className="text-brand hover:underline">
            Ontology, Action types
          </Link>
          , with the effect “Staff or supplies”.
        </p>
      ) : (
        <ul className="m-0 list-none p-0">
          {fills.map((f) => (
            <Fill key={f.key} fill={f} supply={s} now={now} onDecide={onDecide} decided={decidedAt?.(f.key) ?? null} />
          ))}
        </ul>
      )}
    </div>
  );
}

function Fill({ fill: f, supply: s, now, onDecide, decided }: { fill: SupplyFill; supply: SupplyRead; now: number; onDecide?: DecideFill; decided: string | null }) {
  const [state, setState] = useState<"idle" | "asking" | "recording">("idle");
  const [refused, setRefused] = useState<string | null>(null);
  const at = lackAt(s, now);
  const after = f.with ? headlineOf(f.with) : null;
  const change = fillChange(s, f);
  const record = () => {
    if (!onDecide || !at) return;
    setState("recording");
    setRefused(null);
    onDecide({ action: f.key, at })
      .catch((e: unknown) => setRefused(e instanceof ApiError ? e.message : "It was not recorded. Check the connection and try again."))
      .finally(() => setState("idle"));
  };
  return (
    <li className="border-t border-line-faint py-1.5 first:border-0">
      <p className="m-0 text-[13px] leading-snug text-ink">{f.name}</p>
      <p className="m-0 text-[13px] leading-snug text-ink-muted">{fillSaid(f, s.kind)}</p>
      {after ? (
        <p className="m-0 text-[13px] leading-snug">
          {change ? <span className="block font-medium tabular-nums text-ink">{change}</span> : null}
          <span className="text-ink-muted">{change ? "Then, overall: " : "With it: "}</span>
          <span className={after.short ? "text-ink-body" : "font-semibold text-ink"}>{after.text}</span>
        </p>
      ) : (
        <p className="m-0 text-[13px] leading-snug text-ink-muted">{f.problem}</p>
      )}
      {f.assumed.length > 0 ? <p className="m-0 text-[13px] leading-snug text-warn-ink">Assumed: {f.assumed.join("; ")}</p> : null}
      {f.approver ? <p className="m-0 text-[13px] text-ink-muted">Can be approved by {f.approver}.</p> : null}
      {decided ? (
        // Nothing here knows whether people came: what there is stays as it was typed until a person changes it.
        <p className="m-0 text-[13px] leading-snug text-scenario">Decided {whenText(decided)}. Once it is arranged, change what there is.</p>
      ) : after && at && onDecide ? (
        state === "idle" ? (
          <button type="button" onClick={() => setState("asking")} className={cn(BUTTON, "mt-1")}>
            Decide
            <span className="sr-only">: {f.name}</span>
          </button>
        ) : (
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <button type="button" disabled={state === "recording"} onClick={record} className="rounded bg-brand px-2.5 py-1 text-[13px] font-medium text-inverse hover:bg-brand-deep disabled:opacity-50">
              {state === "recording" ? "Recording…" : "Record the decision"}
            </button>
            <button type="button" disabled={state === "recording"} onClick={() => setState("idle")} className={BUTTON}>
              Cancel
            </button>
            <span className="w-full text-[13px] leading-snug text-ink-muted">Kept and followed here. Nothing is sent to the hospital.</span>
          </div>
        )
      ) : null}
      {refused ? (
        <p role="alert" className="m-0 mt-1 text-[13px] leading-snug text-ink">
          <span className="font-medium">Not recorded.</span> {refused}
        </p>
      ) : null}
    </li>
  );
}

/** One bar a shift. The mark across it is what is planned; what stands over the mark is short. */
function StaffDrawing({ supply: s }: { supply: SupplyRead }) {
  const bars = staffBars(s.shifts);
  const base = SUPPLY.height - SUPPLY.bottom;
  return (
    <>
      <svg viewBox={`0 0 ${SUPPLY.width} ${SUPPLY.height}`} role="img" aria-label={`${s.label}, shift by shift. ${bars.map((b) => b.title).join(". ")}.`} className="mt-1 block h-auto w-full">
        {bars.map((b) => (
          <g key={b.x}>
            <title>{b.title}</title>
            <rect x={b.x} y={b.coveredY} width={b.width} height={b.coveredHeight} className="fill-scenario" opacity="0.3" />
            {b.shortHeight > 0 ? <rect x={b.x} y={b.shortY} width={b.width} height={b.shortHeight} className="fill-scenario" /> : null}
            {b.haveY !== null ? <line x1={b.x - 2} x2={b.x + b.width + 2} y1={b.haveY} y2={b.haveY} className="stroke-ink" strokeWidth="1.6" /> : null}
            <text x={b.x + b.width / 2} y={b.topY} textAnchor="middle" fontSize="11" fontWeight={b.isShort ? 700 : 400} className={b.isShort ? "fill-ink" : "fill-ink-muted"}>
              {b.top}
            </text>
            <text x={b.x + b.width / 2} y={base + 11} textAnchor="middle" fontSize="11" className="fill-ink-muted">
              {b.letter}
            </text>
            {b.day ? (
              <text x={b.x} y={base + 23} fontSize="11" className="fill-ink-body">
                {b.day}
              </text>
            ) : null}
          </g>
        ))}
        <line x1={SUPPLY.left} x2={SUPPLY.width - SUPPLY.right} y1={base} y2={base} className="stroke-line" strokeWidth="1" />
      </svg>
      <ul aria-label="Key of the drawing" className="m-0 flex list-none flex-wrap gap-x-3 p-0 text-[13px] text-ink-muted">
        <li className="flex items-center gap-1">
          <span aria-hidden="true" className="h-2.5 w-2.5 bg-current text-scenario opacity-30" />
          Needed
        </li>
        {s.has ? (
          <>
            <li className="flex items-center gap-1">
              <span aria-hidden="true" className="h-0.5 w-3 bg-ink" />
              Planned
            </li>
            <li className="flex items-center gap-1">
              <span aria-hidden="true" className="h-2.5 w-2.5 bg-current text-scenario" />
              Short
            </li>
          </>
        ) : null}
      </ul>
    </>
  );
}

function StockDrawing({ supply: s, now }: { supply: SupplyRead; now: number }) {
  const c = stockLine(s.stock!, now);
  if (!c) return null;
  const base = SUPPLY.height - SUPPLY.bottom;
  const near = (x: number) => (x > SUPPLY.width - 40 ? "end" : "middle");
  return (
    <svg viewBox={`0 0 ${SUPPLY.width} ${SUPPLY.height}`} role="img" aria-label={`${s.label}: what is left over the hours of the forecast. ${headlineOf(s).text}.`} className="mt-1 block h-auto w-full">
      <polygon points={c.range} className="fill-scenario" opacity="0.22" />
      <polyline points={c.left} fill="none" className="stroke-scenario" strokeWidth="1.6" />
      <line x1={SUPPLY.left} x2={SUPPLY.width - SUPPLY.right} y1={base} y2={base} className="stroke-ink-muted" strokeWidth="1" />
      <text x={SUPPLY.left} y={11} fontSize="11" className="fill-ink-muted">
        {c.top.toLocaleString("en-CA", { maximumFractionDigits: 0 })}
      </text>
      <text x={SUPPLY.left} y={base + 12} fontSize="11" className="fill-ink-muted">
        now
      </text>
      {c.orderX !== null ? (
        <g>
          <line x1={c.orderX} x2={c.orderX} y1={SUPPLY.top} y2={base} className="stroke-ink" strokeWidth="1" strokeDasharray="3 3" />
          <text x={c.orderX} y={11} textAnchor={near(c.orderX)} fontSize="11" className="fill-ink">
            order
          </text>
        </g>
      ) : null}
      {c.outX !== null ? (
        <g>
          <circle cx={c.outX} cy={base} r="3.5" className="fill-ink" />
          <text x={c.outX} y={base + 14} textAnchor={near(c.outX)} fontSize="11" fontWeight="700" className="fill-ink">
            out
          </text>
        </g>
      ) : null}
    </svg>
  );
}

/** What will be missing with a scenario or a plan, beside what it was as forecast. Nothing is drawn when nobody said what there is. */
export function SuppliesCompared({ before, after, timeZone }: { before: readonly SupplyRead[] | undefined; after: readonly SupplyRead[] | undefined; timeZone?: string }) {
  const rows = suppliesCompared(before, after, timeZone);
  if (rows.length === 0) return null;
  return (
    <ul aria-label="Staff and supplies" className="m-0 flex list-none flex-col gap-1 p-0">
      {rows.map((r) => (
        <li key={r.key} className="text-[13px] leading-snug">
          <span className="flex items-baseline justify-between gap-2">
            <span className="min-w-0 text-ink-body">{r.label}</span>
            {r.example ? <span className="shrink-0 rounded-sm border border-warn-line bg-warn-soft px-1 text-[12px] text-warn-ink">Example</span> : null}
          </span>
          <span className={cn(r.short ? "font-semibold text-ink" : "text-ink-body")}>
            {r.was !== r.is ? <span className="font-normal text-ink-muted">{r.was} → </span> : null}
            {r.is}
          </span>
        </li>
      ))}
    </ul>
  );
}

type Typed = Pick<LevelDraft, "level" | "basis" | "countedAt" | "note">;

/** What a person says there is. Whether the figure is real or an example has to be picked: neither is the default. */
function LevelForm({ supply: s, onCancel, onSave }: { supply: SupplyRead; onCancel: () => void; onSave: (draft: Typed) => Promise<void> }) {
  const was = s.has;
  const [staff, setStaff] = useState<Record<ShiftKey, string>>(() => ({ night: was?.staff?.night?.toString() ?? "", day: was?.staff?.day?.toString() ?? "", evening: was?.staff?.evening?.toString() ?? "" }));
  const [quantity, setQuantity] = useState(was?.quantity?.toString() ?? "");
  const [counted, setCounted] = useState(() => localField(Date.now()));
  const [basis, setBasis] = useState<"reported" | "example" | "">(was && was.basis !== "measured" ? was.basis : "");
  const [note, setNote] = useState(was?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const filled = s.kind === "staff" ? SHIFT_KEYS.some((k) => staff[k].trim() !== "") : quantity.trim() !== "";
  const send = async (level: LevelDraft["level"], how: "reported" | "example") => {
    setBusy(true);
    setProblem(null);
    try {
      await onSave({ level, basis: how, countedAt: s.kind === "stock" && level ? new Date(counted).toISOString() : null, note: note.trim() || null });
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : "It was not saved. Check the connection and try again.");
      setBusy(false);
    }
  };
  const n = (v: string): number | null => (v.trim() === "" ? null : Number(v));

  return (
    <form
      aria-label={`What there is: ${s.label}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (basis) void send(s.kind === "staff" ? { night: n(staff.night), day: n(staff.day), evening: n(staff.evening) } : { quantity: Number(quantity) }, basis);
      }}
      className="mt-1.5 flex flex-col gap-2 rounded border border-line bg-surface p-2"
    >
      {s.kind === "staff" ? (
        <fieldset className="m-0 border-0 p-0">
          <legend className="mb-1 p-0 text-[13px] text-ink-muted">People planned on each shift</legend>
          <div className="grid grid-cols-3 gap-1.5">
            {SHIFT_KEYS.map((k) => (
              <label key={k} className="flex flex-col gap-0.5 text-[13px] capitalize text-ink-body">
                {k}
                <input type="number" min={0} step={1} value={staff[k]} onChange={(e) => setStaff((v) => ({ ...v, [k]: e.target.value }))} className={FIELD} />
                <span className="text-[12px] lowercase text-ink-muted">{SHIFT_HOURS[k]}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : (
        <>
          <label className="flex flex-col gap-1 text-[13px] text-ink-muted">
            Quantity counted
            <input type="number" min={0} step="any" required value={quantity} onChange={(e) => setQuantity(e.target.value)} className={FIELD} />
          </label>
          <label className="flex flex-col gap-1 text-[13px] text-ink-muted">
            Counted at
            <input type="datetime-local" required value={counted} max={localField(Date.now())} onChange={(e) => setCounted(e.target.value)} className={FIELD} />
          </label>
        </>
      )}
      <fieldset className="m-0 flex flex-wrap gap-x-3 gap-y-1 border-0 p-0 text-[13px] text-ink-body">
        <legend className="mb-1 p-0 text-[13px] text-ink-muted">This figure is</legend>
        <label className="flex items-center gap-1">
          <input type="radio" name={`basis-${s.key}`} checked={basis === "reported"} onChange={() => setBasis("reported")} className="accent-brand" />
          Real
        </label>
        <label className="flex items-center gap-1">
          <input type="radio" name={`basis-${s.key}`} checked={basis === "example"} onChange={() => setBasis("example")} className="accent-brand" />
          An example
        </label>
      </fieldset>
      <label className="flex flex-col gap-1 text-[13px] text-ink-muted">
        Note, optional
        <input type="text" maxLength={500} value={note} placeholder="Where it comes from" onChange={(e) => setNote(e.target.value)} className={FIELD} />
      </label>
      {problem ? (
        <p role="alert" className="m-0 text-[13px] leading-snug text-danger-ink">
          {problem}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-1.5">
        <button type="submit" disabled={busy || !filled || !basis} className="rounded bg-brand px-2.5 py-1 text-[13px] font-medium text-inverse hover:bg-brand-deep disabled:opacity-50">
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" disabled={busy} onClick={onCancel} className={BUTTON}>
          Cancel
        </button>
        {was ? (
          <button type="button" disabled={busy} onClick={() => void send(null, was.basis === "example" ? "example" : "reported")} className={cn(BUTTON, "ml-auto")}>
            Not known any more
          </button>
        ) : null}
      </div>
    </form>
  );
}
