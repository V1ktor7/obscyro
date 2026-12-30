"use client";

/**
 * A file being connected.
 *
 * The first rows stay on screen. What the software and the assistant
 * understood is data, not a text: boxes that fill, with the original value
 * under each. One question at a time sits at the bottom, above the box where
 * a person asks for a change in words. Everything can be undone.
 *
 * Three states, three colours: white is to decide, green is confirmed, red
 * stays outside.
 */

import { ArrowUp, Box, Building2, CalendarDays, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, History, Lock, Redo2, Trash2, Undo2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";

import type { Models } from "./data-assistant-api";
import { Disc, Pill, RoundButton } from "./data-ui";
import {
  answerPeople, asSeen, correct, differ, edit, entry, goTo, GROUPS, isIn, next, putBack, ROLE_LABEL, rolesOf, step, stuck,
  type Column, type Draft, type Field, type Fields, type Role,
} from "./import-engine";
import { ModelPicker } from "./ModelPicker";

export interface Import {
  id: string;
  draft: Draft;
  /** What is being done, in a few words; null when a person can act. */
  busy: string | null;
  /** The assistant's changes, waiting for a person. */
  proposal: { fields: Fields; say: string } | null;
  /** The last refusal or failure. */
  note: string | null;
  /** Shown once, column by column. */
  fresh: boolean;
}

const DOT: Record<Field["state"], string> = {
  passed: "border-ink",
  ask: "border-ink",
  ok: "border-ok bg-ok",
  out: "border-ink-ghost",
  locked: "border-danger bg-danger",
};
const Dot = ({ state, className }: { state: Field["state"]; className?: string }) => <i aria-hidden="true" className={cn("inline-block h-2 w-2 shrink-0 rounded-full border-[1.5px]", DOT[state], className)} />;
const SAID: Record<Field["state"], string> = { passed: "to confirm", ask: "to decide", ok: "confirmed", out: "left out", locked: "never enters" };

const Rings = ({ live }: { live: boolean }) => (
  <svg viewBox="0 0 36 24" aria-hidden="true" className="h-6 w-9 shrink-0 overflow-visible" fill="none" stroke="currentColor" strokeWidth="2.4">
    <circle cx="13" cy="12" r="8.5" className={live ? "motion-safe:animate-ring-a" : ""} />
    <circle cx="23" cy="12" r="8.5" className={live ? "motion-safe:animate-ring-b" : ""} />
  </svg>
);

/** What a column gives, in a few characters: a meaning, a group, or how its values are kept. */
function gives(c: Column, f: Field, people: boolean | null): string {
  if (!isIn(f)) return SAID[f.state];
  const said = c.codes.filter((x) => f.means[x.code]);
  if (said.length) return c.codes.length === 1 ? f.means[said[0]!.code]! : `${said.length} of ${c.codes.length} codes named`;
  if (people === false) return "as written";
  if (f.role === "when" || f.role === "age") return GROUPS[f.role].find((g) => g.id === f.group)?.label ?? "";
  if (f.role === "number") return "Average";
  if (f.role === "hospital") return `${c.distinct} ${c.distinct === 1 ? "site" : "sites"}`;
  return `${c.distinct} ${c.distinct === 1 ? "group" : "groups"}`;
}

export function ImportView({ imp, models, model, onModel, onChange, onAsk, onStop, onBack, onDiscard, onConnect, today }: {
  imp: Import;
  models: Models | null;
  model: string | null;
  onModel: (id: string) => void;
  onChange: (fn: (i: Import) => Import) => void;
  onAsk: (request: string) => void;
  onStop: () => void;
  onBack: () => void;
  onDiscard: () => void;
  onConnect: (rows: Record<string, string | number>[]) => void;
  today: string;
}) {
  const { draft: d, proposal } = imp;
  const [shown, setShown] = useState(imp.fresh ? 0 : d.columns.length);
  const [focus, setFocus] = useState<string | null>(null);
  const [fixing, setFixing] = useState(false);
  const [one, setOne] = useState(false);
  const [ai, setAi] = useState(false);
  const [table, setTable] = useState(true);
  const [hist, setHist] = useState(false);
  const [text, setText] = useState("");

  // The columns appear one after the other, once.
  useEffect(() => {
    if (!imp.fresh) return;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const every = Math.min(140, 2500 / d.columns.length);
    const t = window.setInterval(() => setShown((n) => (still ? d.columns.length : n + 1)), every);
    return () => window.clearInterval(t);
  }, [imp.fresh, d.columns.length]);
  useEffect(() => {
    if (imp.fresh && shown >= d.columns.length) onChange((i) => ({ ...i, fresh: false }));
  }, [imp.fresh, shown, d.columns.length, onChange]);

  const reading = shown < d.columns.length;
  const busy = reading || imp.busy !== null;
  const cols = d.columns.slice(0, reading ? shown : undefined);
  const col = (n: string) => d.columns.find((c) => c.name === n)!;
  const ask = next(d, one);
  const changed = proposal ? differ(d.fields, proposal.fields) : [];
  const current = busy || proposal ? null : (focus ?? (ask.k === "one" ? ask.name : null));
  const lit = reading ? d.columns[shown]?.name : (changed[0] ?? current);
  const atEnd = !busy && !proposal && !focus && ask.k === "end";
  const enters = useMemo(() => (atEnd ? entry(d, today) : null), [atEnd, d, today]);

  const apply = (draft: Draft) => {
    setFocus(null);
    setFixing(false);
    onChange((i) => ({ ...i, draft, note: null, proposal: null }));
  };
  const go = (at: number) => apply(goTo(d, at));

  // Ctrl+Z and Ctrl+Y, except where a person is typing: there they belong to the text.
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e) => {
    if (e.key === "Escape" && hist) return setHist(false);
    const typing = e.target instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && (e.target as HTMLInputElement).value !== "";
    if (busy || typing || !(e.ctrlKey || e.metaKey) || !/^[zy]$/i.test(e.key)) return;
    e.preventDefault();
    go(d.at + (e.key.toLowerCase() === "y" || e.shiftKey ? 1 : -1));
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
  const litRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (lit && !reading) litRef.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [lit, reading]);

  const boxes = (() => {
    const of = (test: (f: Field) => boolean) => cols.filter((c) => test(d.fields[c.name]!));
    const role = (r: Role) => (f: Field) => d.people !== false && isIn(f) && f.role === r;
    return [
      { side: 0, title: d.people === false ? "Columns" : "What is counted", icon: <Box />, list: of((f) => isIn(f) && (d.people === false || (f.role !== "hospital" && f.role !== "when"))) },
      { side: 1, title: "Hospital", icon: <Building2 />, list: of(role("hospital")) },
      { side: 1, title: "Date", icon: <CalendarDays />, list: of(role("when")) },
      { side: 1, title: "Kept out", icon: <Lock className="text-danger" />, list: of((f) => !isIn(f)) },
    ].filter((b) => b.list.length);
  })();
  const sides = [0, 1].map((s) => boxes.filter((b) => b.side === s)).filter((s) => s.length);

  const property = (c: Column) => {
    const f = d.fields[c.name]!;
    const to = proposal && changed.includes(c.name) ? proposal.fields[c.name]! : null;
    const was = gives(c, f, d.people);
    const will = to ? gives(c, to, d.people) : was;
    const sample = d.rows.find((r) => r[c.name])?.[c.name] ?? "";
    const raw = <code className="font-mono text-[13px] text-ink-faint">{c.name}</code>;
    return (
      <li key={c.name}>
        <button
          type="button"
          ref={lit === c.name ? litRef : undefined}
          data-column={c.name}
          disabled={busy || proposal !== null}
          onClick={() => {
            setFixing(false);
            setFocus((n) => (n === c.name ? null : c.name));
          }}
          className={cn("grid w-full grid-cols-[8px_minmax(0,auto)_minmax(0,1fr)] items-center gap-x-3 rounded-xl px-2.5 py-1.5 text-left motion-safe:animate-fade-in enabled:hover:bg-surface-hover", (to || current === c.name) && "bg-surface-hover")}
        >
          <Dot state={f.state} />
          <span className="truncate text-[15px] text-ink-muted">
            {!isIn(f) ? raw : to && to.label !== f.label ? <><s className="mr-2 text-ink-faint">{f.label}</s>{to.label}</> : f.label}
          </span>
          <span className="break-words text-right text-[16px] text-ink">
            {will !== was ? <s className="mr-2 text-ink-faint">{was}</s> : null}
            {will}
          </span>
          <span className="col-span-2 col-start-2 flex flex-wrap gap-x-3">
            {isIn(f) ? raw : null}
            <code className="break-all font-mono text-[13px] text-ink-muted">{(ai ? asSeen(c, sample) : sample).slice(0, 60)}</code>
          </span>
          <span className="sr-only">{SAID[f.state]}</span>
        </button>
      </li>
    );
  };

  const dock = (() => {
    const say = (title: ReactNode, note: string | null, buttons: ReactNode, below?: ReactNode, good = false) => (
      <div aria-live="polite" className="px-3 pb-2 pt-2">
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
          <div className="min-w-0 flex-[1_1_18rem]">
            <p className="text-[18px] text-ink">{title}</p>
            {note ? (
              <p className="mt-0.5 flex items-center gap-1.5 text-[14px] text-ink-faint">
                {good ? <CircleCheck className="h-4 w-4 shrink-0 text-ok" aria-hidden="true" /> : <CircleAlert className="h-4 w-4 shrink-0 text-ink" aria-hidden="true" />}
                {note}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">{buttons}</div>
        </div>
        {below}
      </div>
    );
    if (imp.busy !== null && !reading) return say(imp.busy, null, <Pill onClick={onStop}>Stop</Pill>);
    if (reading) return null;
    if (imp.note) return say(imp.note, null, <Pill main onClick={() => onChange((i) => ({ ...i, note: null }))}>OK</Pill>);
    if (proposal)
      return say(proposal.say, `${changed.length} ${changed.length === 1 ? "column changes" : "columns change"}, once you confirm`, (
        <>
          <Pill main onClick={() => apply(step(d, proposal.say, "AI, you confirmed", { fields: proposal.fields }))}>Confirm</Pill>
          <Pill onClick={() => onChange((i) => ({ ...i, proposal: null }))}>Deny</Pill>
        </>
      ));
    if (current) {
      const c = col(current);
      const f = d.fields[current]!;
      const close = <Pill onClick={() => (fixing ? setFixing(false) : setFocus(null))}>{fixing ? "Cancel" : "Close"}</Pill>;
      if (!isIn(f)) {
        const no = stuck(d, current);
        return say(<><code className="font-mono text-[16px]">{current}</code> stays outside</>, no && no !== f.note ? `${f.note}. ${no}` : f.note, (
          <>
            {no ? null : <Pill main onClick={() => apply(step(d, `${f.label} put back`, "You", { fields: putBack(d, current) }))}>Put back</Pill>}
            {close}
          </>
        ));
      }
      if (fixing) return <Correct key={current} column={c} field={f} people={d.people} onCancel={() => setFixing(false)} onSave={(to) => apply(step(d, `${to.label || f.label} corrected`, "You", { fields: correct(d, d.fields, current, to, "ok", "You said so") }))} />;
      const codes = f.state === "ask" ? c.codes.map((x) => (f.means[x.code] ? `${x.code}: ${f.means[x.code]}` : x.code)).slice(0, 8).join(", ") : "";
      return say(
        f.state === "ask" ? <>What does <code className="font-mono text-[16px]">{current}</code> mean?</> : <><code className="font-mono text-[16px]">{current}</code> is {f.label.toLowerCase()}</>,
        [f.note, codes].filter(Boolean).join(". "),
        <>
          <Pill main onClick={() => apply(step(d, `${f.label} confirmed`, "You", { fields: edit(d.fields, [current], () => ({ state: "ok" })) }))}>{f.state === "ask" && !Object.keys(f.means).length ? "Keep as it is" : "Confirm"}</Pill>
          <Pill onClick={() => apply(step(d, `${f.label} left out`, "You", { fields: edit(d.fields, [current], () => ({ state: "out", note: "You left it out" })) }))}>{f.state === "ask" ? "Leave out" : "Deny"}</Pill>
          <Pill onClick={() => { setFocus(current); setFixing(true); }}>Correct</Pill>
        </>,
        undefined,
        f.state !== "ask",
      );
    }
    if (ask.k === "people")
      return say("Is each row one person?", "People enter as totals only, five or more at a time", (
        <>
          <Pill main onClick={() => apply(answerPeople(d, true))}>Yes</Pill>
          <Pill onClick={() => apply(answerPeople(d, false))}>No</Pill>
        </>
      ));
    if (ask.k === "all")
      return say(`${ask.names.length} columns passed every check`, "Checked on every row by the software, not by the AI", (
        <>
          <Pill main onClick={() => apply(step(d, `${ask.names.length} columns confirmed`, "You", { fields: edit(d.fields, ask.names, () => ({ state: "ok" })) }))}>Confirm all</Pill>
          <Pill onClick={() => setOne(true)}>One by one</Pill>
        </>
      ), undefined, true);
    if (!enters) return null;
    const heads = Object.keys(enters.rows[0] ?? {});
    const totals = d.people !== false;
    return say(
      enters.rows.length ? "Only this enters" : "Nothing would enter",
      enters.rows.length ? `${enters.rows.length.toLocaleString("en-CA")} lines${totals ? " of totals, never a person. The file stays on this computer" : ""}${enters.hidden ? `. ${enters.hidden} groups under five hidden` : ""}` : totals ? "No group holds five people" : "Every column is out",
      <>
        {enters.rows.length ? <Pill main onClick={() => onConnect(enters.rows)}>Connect</Pill> : null}
        <Pill onClick={onDiscard}>Discard</Pill>
      </>,
      enters.rows.length ? (
        <div className="mt-2 max-h-52 overflow-auto">
          <table className="w-full whitespace-nowrap text-left text-[14px]">
            <thead className="sticky top-0 bg-canvas-raised text-ink-faint"><tr>{heads.map((h) => <th key={h} className="py-1 pr-5 font-normal">{h}</th>)}</tr></thead>
            <tbody className="tabular-nums text-ink">
              {enters.rows.slice(0, 50).map((r, i) => <tr key={i}>{heads.map((h) => <td key={h} className="py-1 pr-5">{r[h]}</td>)}</tr>)}
            </tbody>
          </table>
        </div>
      ) : undefined,
      true,
    );
  })();

  const understood = d.columns.filter((c) => isIn(d.fields[c.name]!)).length;
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-canvas">
      <div className="min-h-0 flex-1 overflow-auto px-4 pb-6 pt-3">
        <div className="mx-auto flex max-w-[1000px] flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <RoundButton label="Back" onClick={onBack}><ChevronLeft /></RoundButton>
            <button type="button" aria-expanded={table} onClick={() => setTable((t) => !t)} className="flex min-h-10 min-w-0 items-center gap-2 rounded-full bg-surface-hover px-4 text-[15px] text-ink">
              <span className="truncate">{d.file}</span>
              <ChevronRight className={cn("h-3.5 w-3.5 shrink-0 transition-transform", table && "rotate-90")} aria-hidden="true" />
            </button>
            <div role="group" aria-label="View" className="ml-auto flex rounded-full bg-surface p-1 text-[14px]">
              {[false, true].map((v) => (
                <button key={String(v)} type="button" aria-pressed={ai === v} onClick={() => setAi(v)} className={cn("min-h-8 rounded-full px-3", ai === v ? "bg-ink text-inverse" : "text-ink-muted hover:text-ink")}>
                  {v ? "The AI sees" : "You see"}
                </button>
              ))}
            </div>
          </div>

          <div className="flex min-h-11 items-center gap-3 text-[18px] text-ink">
            <Rings live={busy} />
            <span className={cn("min-w-0", busy && "motion-safe:animate-pulse")} role="status">
              {reading ? "Reading the columns" : (imp.busy ?? `${d.columns.length} columns read, ${understood} understood`)}
            </span>
            <span className="relative ml-auto flex">
              <RoundButton label="Undo" disabled={busy || d.at === 0} onClick={() => go(d.at - 1)}><Undo2 /></RoundButton>
              <RoundButton label="Redo" disabled={busy || d.at >= d.steps.length - 1} onClick={() => go(d.at + 1)}><Redo2 /></RoundButton>
              <RoundButton label="History" aria-expanded={hist} disabled={busy} onClick={() => setHist((h) => !h)}><History /></RoundButton>
              <RoundButton label="Discard this import" onClick={onDiscard}><Trash2 /></RoundButton>
              {hist && !busy ? (
                <span className="absolute right-0 top-11 z-20 flex max-h-80 w-80 max-w-[calc(100vw-2rem)] flex-col overflow-auto rounded-xl border border-line-strong bg-canvas-raised p-1.5 shadow-2xl">
                  {d.steps.map((s, i) => (
                    <button key={i} type="button" aria-current={i === d.at ? "step" : undefined} onClick={() => go(i)} className={cn("flex min-h-10 items-center gap-3 rounded-lg px-3 py-1 text-left text-[15px] hover:bg-surface-hover", i === d.at && "bg-surface-hover", i > d.at ? "text-ink-faint" : "text-ink")}>
                      <span className="min-w-0 break-words">{s.t}</span>
                      <span className="ml-auto shrink-0 text-[13px] text-ink-faint">{s.by}</span>
                    </button>
                  )).reverse()}
                </span>
              ) : null}
            </span>
          </div>

          {table ? (
            <div tabIndex={0} role="region" aria-label="First rows of the file" className="overflow-x-auto rounded-xl bg-surface/85 px-2 py-2.5">
              <table className="w-full border-separate border-spacing-0 whitespace-nowrap text-left font-mono text-[13px]">
                <thead>
                  <tr>
                    {d.columns.map((c, i) => (
                      <th key={c.name} scope="col" className={cn("rounded-t-lg px-2 pb-1 pt-1.5 font-normal text-ink", lit === c.name && "bg-surface-hover")}>
                        <Dot state={d.fields[c.name]!.state} className={cn("mr-1.5", reading && i >= shown && "invisible")} />
                        {c.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {d.rows.slice(0, 3).map((r, i) => (
                    <tr key={i}>
                      {d.columns.map((c) => (
                        <td key={c.name} className={cn("max-w-[240px] truncate px-2 py-1", i === Math.min(3, d.rows.length) - 1 && "rounded-b-lg", lit === c.name ? "bg-surface-hover text-ink" : "text-ink-faint")}>
                          {ai ? asSeen(c, r[c.name] ?? "") : r[c.name]}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          <div className={cn("grid items-start gap-2", sides.length > 1 && "md:grid-cols-2")}>
            {sides.map((side, i) => (
              <div key={i} className="flex min-w-0 flex-col gap-2">
                {side.map((b) => {
                  const live = b.list.filter((c) => isIn(d.fields[c.name]!)).map((c) => c.name);
                  return (
                    <section key={b.title} aria-label={b.title} className="rounded-xl bg-surface/85 px-1.5 pb-2 pt-3">
                      <div className="flex items-center gap-3 px-2.5 pb-1.5 text-[17px] text-ink">
                        <Disc>{b.icon}</Disc>
                        <h3 className="font-normal">{b.title}</h3>
                        {live.length && !busy && !proposal ? (
                          <RoundButton label={`Leave out ${b.title}`} className="ml-auto h-9 w-9" onClick={() => apply(step(d, `${b.title} left out`, "You", { fields: edit(d.fields, live, () => ({ state: "out", note: "You left it out" })) }))}><Trash2 /></RoundButton>
                        ) : null}
                      </div>
                      <ul>{b.list.map(property)}</ul>
                    </section>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="shrink-0 px-4 pb-3">
        <div className="mx-auto max-w-[1000px] rounded-xl bg-canvas-raised p-1.5">
          {dock}
          <form
            className="flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              const t = text.trim();
              if (!t || busy || !model) return;
              setText("");
              setFocus(null);
              setFixing(false);
              onAsk(focus ? `About the column "${focus}": ${t}` : t);
            }}
          >
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} disabled={!model} aria-label="Ask for a change" placeholder={model ? "Ask for any change" : "Choose a model to ask in words"} className="min-h-11 min-w-0 flex-1 bg-transparent px-3 text-[17px] text-ink outline-none placeholder:text-ink-faint" />
            <ModelPicker models={models} chosen={model} onChoose={onModel} disabled={imp.busy !== null} />
            <button type="submit" aria-label="Ask" disabled={!text.trim() || busy || !model} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ink text-inverse hover:bg-ink-muted disabled:opacity-40">
              <ArrowUp className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

/** By hand: the name, what the column is used as, how it is grouped, what its codes mean. The file is not touched. */
function Correct({ column: c, field: f, people, onSave, onCancel }: { column: Column; field: Field; people: boolean | null; onSave: (to: { label: string; role: Role | null; group: string | null; means: Record<string, string> }) => void; onCancel: () => void }) {
  const [label, setLabel] = useState(f.label);
  const [role, setRole] = useState<Role | null>(f.role);
  const [group, setGroup] = useState(f.group);
  const [means, setMeans] = useState<Record<string, string>>(f.means);
  const groups = people !== false && (role === "when" || role === "age") ? GROUPS[role] : null;
  const roles = rolesOf(c);
  const codes = role === "category" || role === "hospital" || people === false ? c.codes : [];
  const field = "min-h-11 w-full rounded-lg bg-canvas px-3 text-[15px] text-ink outline-none focus:ring-1 focus:ring-brand-edge";
  const name = "flex min-w-0 flex-[1_1_10rem] flex-col gap-1 text-[13px] text-ink-faint";
  return (
    <form
      className="px-3 pb-2 pt-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (label.trim()) onSave({ label, role, group, means });
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[18px] text-ink">Correct <code className="font-mono text-[16px]">{c.name}</code></p>
        <div className="flex gap-2">
          <Pill main type="submit" disabled={!label.trim()}>Save</Pill>
          <Pill onClick={onCancel}>Cancel</Pill>
        </div>
      </div>
      <div className="mt-2 flex max-h-[38vh] flex-wrap gap-2 overflow-auto">
        <label className={name}>Name<input autoFocus maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} className={field} /></label>
        {people !== false && roles.length > 1 ? (
          <label className={name}>Used as<select value={role ?? ""} onChange={(e) => setRole(e.target.value as Role)} className={field}>{roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></label>
        ) : null}
        {groups ? (
          <label className={name}>Grouped<select value={groups.some((g) => g.id === group) ? group! : groups[0]!.id} onChange={(e) => setGroup(e.target.value)} className={field}>{groups.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}</select></label>
        ) : null}
        {codes.slice(0, 50).map((x) => (
          <label key={x.code} className={name}>“{x.code}” means<input maxLength={60} value={means[x.code] ?? ""} placeholder={x.code} onChange={(e) => setMeans((m) => ({ ...m, [x.code]: e.target.value }))} className={field} /></label>
        ))}
      </div>
    </form>
  );
}
