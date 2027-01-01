"use client";

/**
 * What the agent and the software find, shown as data inside the conversation:
 * the rows of the source, what each column becomes, the tests on every row,
 * and the changes that connecting would make.
 *
 * White is to decide, green is connected or holds, red is out or does not hold.
 */

import { ChevronRight, Plus, X } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";

import { askText } from "../ask-text";
import { bringIn, changesOf, leaveOut, rename, without, type Kind, type Part, type Plan, type Report, type Step, type Talk } from "./data-agent-api";
import { Pill } from "./data-ui";

export const num = (n: number) => n.toLocaleString("en-CA");
const cell = (v: unknown) => (v === null || v === undefined || v === "" ? "–" : typeof v === "object" ? JSON.stringify(v) : String(v));

export const Dot = ({ is }: { is: "white" | "hollow" | "green" | "red" }) => (
  <i aria-hidden="true" className={cn("inline-block h-2 w-2 shrink-0 rounded-full border-[1.5px]", is === "green" ? "border-ok bg-ok" : is === "red" ? "border-danger bg-danger" : is === "white" ? "border-ink bg-ink" : "border-ink-faint")} />
);
export const Rings = () => (
  <svg viewBox="0 0 36 24" aria-hidden="true" className="h-5 w-8 shrink-0 overflow-visible" fill="none" stroke="currentColor" strokeWidth="2.4">
    <circle cx="13" cy="12" r="8.5" className="motion-safe:animate-ring-a" />
    <circle cx="23" cy="12" r="8.5" className="motion-safe:animate-ring-b" />
  </svg>
);

/** A result: its content, and one line that says what it is. */
export function Tile({ name, note, children }: { name: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={name} className="min-w-0 overflow-hidden rounded-2xl bg-canvas-raised">
      <div className="p-4">{children}</div>
      <p className="flex flex-wrap items-center gap-x-3 bg-surface-hover px-4 py-2.5 text-[15px] text-ink-muted">
        <span className="min-w-0 break-words">{name}</span>
        {note ? <span className="ml-auto text-[14px] text-ink-faint">{note}</span> : null}
      </p>
    </section>
  );
}

const Quiet = ({ children }: { children: ReactNode }) => <p className="text-[15px] text-ink-faint">{children}</p>;

/** The rows of a source as they are written. With a plan, what enters comes first and is named by what it becomes. */
export function Rows({ rows, columns, plan = null, newest = null, failed = false }: { rows: Record<string, unknown>[] | null; columns: string[]; plan?: Plan | null; newest?: string | null; failed?: boolean }) {
  if (!rows) return <Quiet>{failed ? "Not read" : "Reading…"}</Quiet>;
  if (!rows.length) return <Quiet>No rows yet</Quiet>;
  const enters = (c: string) => plan?.fields.find((f) => f.column === c)?.property ?? (plan?.links.some((l) => l.column === c) ? "link" : null);
  const shown = plan ? [...columns.filter(enters), ...columns.filter((c) => !enters(c))] : columns;
  const old = (r: Record<string, unknown>) => !!plan?.newest && newest !== null && String(r[plan.newest] ?? "") !== newest;
  return (
    <>
      <div className="overflow-x-auto" tabIndex={0} role="group" aria-label="Rows">
        <table className="whitespace-nowrap text-left font-mono text-[13px]">
          <thead>
            <tr>
              {shown.map((c) => (
                <th key={c} scope="col" className="pb-2 pr-5 align-bottom font-sans text-[14px] font-normal text-ink-faint">
                  {plan ? <span className="block min-h-5 text-ok-ink">{enters(c)}</span> : null}
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className={old(r) ? "text-ink-ghost line-through" : "text-ink-muted"}>
                {shown.map((c) => <td key={c} className="max-w-[260px] truncate py-1.5 pr-5">{cell(r[c])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.every(old) ? <p className="pt-2 text-[14px] text-ink-faint">All older: only {newest} enters.</p> : null}
    </>
  );
}

type Computed = NonNullable<Step["table"]>;
const SOME = 8;
/** A table that was computed. The first measure is also drawn, as a bar behind its figure. */
export function Result({ table, all: most = SOME }: { table: Computed; all?: number }) {
  const [all, setAll] = useState(false);
  const { columns, lines, total, hidden } = table;
  const at = columns.findIndex((_, i) => lines.length > 1 && lines.some((l) => typeof l[i] === "number") && lines.every((l) => typeof l[i] !== "string" || l[i] === ""));
  const top = Math.max(0, ...lines.map((l) => Number(l[at]) || 0));
  const shown = all ? lines.slice(0, 500) : lines.slice(0, most);
  return (
    <div>
      <div className="max-h-[60vh] overflow-auto" tabIndex={0} role="group" aria-label="Result">
        <table className="w-full text-left text-[15px]">
          <thead><tr>{columns.map((c, i) => <th key={i} scope="col" className="sticky top-0 bg-canvas-raised pb-1.5 pr-5 text-[14px] font-normal text-ink-faint">{c}</th>)}</tr></thead>
          <tbody className="tabular-nums text-ink">
            {shown.map((l, i) => (
              <tr key={i}>
                {l.map((v, k) => (
                  <td key={k} className={cn("py-1 pr-5", typeof v === "string" ? "break-words" : "whitespace-nowrap")}>
                    {k === at && top > 0 ? <span className="flex items-center gap-2.5"><span className="min-w-[3.5rem]">{typeof v === "number" ? num(v) : "–"}</span><i aria-hidden="true" className="h-1.5 rounded-full bg-ink-ghost" style={{ width: `${Math.max(0, (Number(v) || 0) / top) * 120}px` }} /></span> : typeof v === "number" ? num(v) : cell(v)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {lines.length > most || hidden || !lines.length ? (
        <p className="flex flex-wrap items-center gap-x-4 pt-2 text-[14px] text-ink-faint">
          {!lines.length ? <span>{hidden ? "Every group is under five people" : "No row matches"}</span> : null}
          {lines.length > most ? <button type="button" aria-expanded={all} onClick={() => setAll((x) => !x)} className="min-h-8 text-ink-muted hover:text-ink">{all ? "Show fewer" : `Show all ${num(total)}`}</button> : null}
          {hidden && lines.length ? <span>{num(hidden)} {hidden === 1 ? "group" : "groups"} under five, folded or hidden</span> : null}
        </p>
      ) : null}
    </div>
  );
}

/** A result of one line is read without opening anything. */
const oneLine = ({ table: t }: Step) => (t?.lines.length === 1 ? t.columns.map((c, i) => { const v = t.lines[0]![i]; return `${c} ${typeof v === "number" ? num(v) : cell(v)}`; }).join(", ") : null);

/** What was done, a line each: what the agent was checking, then what the software found. `open`: the last one stays unfolded, being what is read. */
export function Steps({ steps, open = false }: { steps: Step[]; open?: boolean }) {
  return (
    <div className="flex flex-col gap-2 px-1">
      {steps.map((s, i) => (
        <details key={`${i} ${open && i === steps.length - 1}`} open={!s.ok || (open && i === steps.length - 1)}>
          <summary className="flex min-h-7 cursor-pointer list-none items-baseline gap-2.5 text-[16px] text-ink-muted hover:text-ink [&::-webkit-details-marker]:hidden">
            <Dot is={s.ok ? "green" : "red"} />
            <span className="min-w-0 break-words">{s.why ?? s.title}{s.why || oneLine(s) ? <span className="block text-[14px] text-ink-faint">{oneLine(s) ?? s.title}</span> : null}</span>
          </summary>
          {s.detail.length ? <ul className="ml-[18px] mt-1 space-y-0.5 rounded-xl bg-canvas-raised px-3.5 py-2.5 font-mono text-[13px] text-ink-muted">{s.detail.map((d) => <li key={d} className="break-words">{d}</li>)}</ul> : null}
          {s.table ? <div className="ml-[18px] mt-1.5 rounded-2xl bg-canvas-raised px-4 py-3"><Result table={s.table} /></div> : null}
        </details>
      ))}
    </div>
  );
}

const NEXT: Record<Kind, Kind> = { text: "number", number: "date", date: "text" };
const FEW = 8;

/** What each column becomes. Every name and kind is corrected in place. */
export function Mapping({ plan, columns, sample, canEdit, numeric, onPlan }: { plan: Plan; columns: string[]; sample: Record<string, unknown> | undefined; canEdit: boolean; numeric: (c: string) => boolean; onPlan: (p: Plan) => void }) {
  const [all, setAll] = useState(false);
  const used = new Set([...plan.fields.map((f) => f.column), ...plan.links.map((l) => l.column)]);
  const out = columns.filter((c) => !used.has(c));
  const line = "grid min-h-11 grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_7rem] items-center gap-x-3";
  const code = "break-words font-mono text-[13px] text-ink-muted";
  const shown = all ? plan.fields : plan.fields.slice(0, FEW);
  return (
    <div className="px-4 pb-3 pt-3">
      <ul>
        {plan.links.map((l) => (
          <li key={l.link} className={line}>
            <code className={code}>{l.column}</code>
            <span className="min-w-0 break-words text-[15px] text-ink">link to {l.type}</span>
            <span className="truncate text-right text-[13px] text-ink-faint">{l.property}</span>
          </li>
        ))}
        {shown.map((f) => (
          <li key={f.property} className={line}>
            <span className="min-w-0"><code className={cn(code, "block")}>{f.column}</code><span className="block truncate text-[13px] text-ink-faint">{cell(sample?.[f.column])}</span></span>
            {canEdit ? <button type="button" title="Rename" onClick={async () => { const n = (await askText(`Name for ${f.column}`, f.property))?.trim(); if (n && n !== f.property) onPlan(rename(plan, f.property, n)); }} className="min-w-0 break-words text-left text-[15px] text-ink hover:underline">{f.property}</button> : <span className="min-w-0 break-words text-[15px] text-ink">{f.property}</span>}
            <span className="flex items-center justify-end">
              {canEdit ? <button type="button" aria-label={`${f.property} is ${f.kind}. Change`} onClick={() => onPlan({ ...plan, fields: plan.fields.map((x) => (x === f ? { ...x, kind: NEXT[x.kind] } : x)) })} className="min-h-9 rounded-lg px-2 text-[13px] text-ink-muted hover:bg-surface-hover hover:text-ink">{f.kind}</button> : <span className="px-2 text-[13px] text-ink-faint">{f.kind}</span>}
              {canEdit ? <button type="button" aria-label={`Leave out ${f.column}`} title="Leave out" onClick={() => onPlan(leaveOut(plan, f.property))} className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-faint hover:bg-surface-hover hover:text-ink"><X className="h-4 w-4" aria-hidden="true" /></button> : null}
            </span>
          </li>
        ))}
      </ul>
      {plan.fields.length > FEW ? <button type="button" aria-expanded={all} onClick={() => setAll((a) => !a)} className="mt-1 min-h-9 rounded-lg px-2 text-[14px] text-ink-muted hover:bg-surface-hover hover:text-ink">{all ? "Show fewer" : `Show all ${plan.fields.length}`}</button> : null}
      {out.length ? (
        <details className="mt-2">
          <summary className="flex w-fit cursor-pointer list-none items-center gap-2 rounded-lg py-1.5 pr-2 text-[14px] text-ink-faint hover:text-ink [&::-webkit-details-marker]:hidden"><Dot is="red" />{out.length} left out</summary>
          <ul className="mt-1.5 flex flex-wrap gap-1.5">
            {out.map((c) => (
              <li key={c} className="flex min-h-9 max-w-full items-center gap-1 rounded-lg bg-surface-hover pl-3 pr-1">
                <code className="min-w-0 truncate font-mono text-[13px] text-ink-muted">{c}</code>
                {canEdit ? <button type="button" aria-label={`Bring in ${c}`} title="Bring in" onClick={() => onPlan(bringIn(plan, c, numeric(c) ? "number" : "text"))} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-faint hover:bg-line-strong hover:text-ink"><Plus className="h-4 w-4" aria-hidden="true" /></button> : <span className="w-2" />}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

function Stat({ big, says, share, more }: { big: string; says: string; share?: number; more?: { label: string; items: string[] } }) {
  return (
    <div className="min-w-0">
      <p className="text-[36px] font-extralight leading-tight text-ink">{big}</p>
      <p className="text-[15px] text-ink-muted">{says}</p>
      {share !== undefined ? <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-hover"><div className={cn("h-full rounded-full", share === 0 ? "bg-danger" : "bg-ok")} style={{ width: `${Math.max(share, 0.01) * 100}%` }} /></div> : null}
      {more ? (
        <details className="mt-2 text-[14px]">
          <summary className="w-fit cursor-pointer list-none rounded-full bg-surface-hover px-3 py-1.5 text-ink [&::-webkit-details-marker]:hidden">{more.label}</summary>
          <ul className="mt-2 max-h-48 space-y-0.5 overflow-auto font-mono text-[13px] text-ink-muted">{more.items.map((x) => <li key={x} className="break-words">{x}</li>)}</ul>
        </details>
      ) : null}
    </div>
  );
}

/**
 * Sources that become one type, side by side: a line for each property, and
 * under each source the column it comes from. This is the merge itself.
 */
export function Merged({ parts, nameOf }: { parts: Part[]; nameOf: (datasetId: string) => string }) {
  const { type, key } = parts[0]!.plan;
  const properties = Array.from(new Set([...key, ...parts.flatMap((p) => p.plan.fields.map((f) => f.property))]));
  const links = Array.from(new Set(parts.flatMap((p) => p.plan.links.map((l) => l.type))));
  const both = parts.reduce((n, p) => n + p.report.shared, 0);
  const objects = parts.reduce((n, p) => n + p.report.objects, 0) - both;
  const from = (p: Part, property: string) => p.plan.fields.find((f) => f.property === property)?.column ?? (p.plan.origin === property ? "its folder" : undefined);
  const head = "pb-2 pr-5 text-left align-bottom text-[14px] font-normal text-ink-faint";
  const line = (name: string, of: (p: Part) => string | undefined, first = false) => (
    <tr key={name}>
      <th scope="row" className={cn("py-1.5 pr-5 text-left text-[15px] font-normal", first ? "text-ok-ink" : "text-ink")}>{name}</th>
      {parts.map((p) => { const c = of(p); return <td key={p.datasetId} className={cn("max-w-[260px] truncate py-1.5 pr-5 font-mono text-[13px]", c ? "text-ink-muted" : "text-ink-ghost")}>{c ?? <><span aria-hidden="true">–</span><span className="sr-only">nothing</span></>}</td>; })}
    </tr>
  );
  return (
    <Tile name={type} note={`${num(objects)} objects, ${both ? `${num(both)} in ${parts.length === 2 ? "both" : "more than one"}` : "none in common"}`}>
      <div className="overflow-x-auto" tabIndex={0} role="group" aria-label={`${type}, merged`}>
        <table className="whitespace-nowrap">
          <thead><tr><td />{parts.map((p) => <th key={p.datasetId} scope="col" className={cn(head, "max-w-[260px] truncate")}>{nameOf(p.datasetId)}</th>)}</tr></thead>
          <tbody>
            {properties.map((x) => line(x, (p) => from(p, x), key.includes(x)))}
            {links.map((t) => line(`link to ${t}`, (p) => p.plan.links.find((l) => l.type === t)?.column))}
          </tbody>
        </table>
      </div>
    </Tile>
  );
}

/** What was counted on every row. */
export function Checks({ plan, report }: { plan: Plan; report: Report }) {
  const odd = report.fields.filter((f) => f.unreadable || f.blank);
  return (
    <Tile name="Checks" note="Every row tested">
      {report.problems.map((p) => <p key={p} className="mb-3 flex items-baseline gap-2.5 rounded-xl bg-danger-soft px-4 py-3 text-[15px] text-danger-ink"><Dot is="red" />{p}</p>)}
      {report.duplicateExample.length ? (
        <div className="mb-4 grid gap-2 sm:grid-cols-2">
          {report.duplicateExample.map((r, i) => <ul key={i} className="rounded-xl bg-surface-hover p-3 font-mono text-[13px] text-ink-muted">{Object.entries(r).map(([k, v]) => <li key={k} className="flex justify-between gap-3"><span>{k}</span><span className={cn("min-w-0 truncate", cell(v) !== cell(report.duplicateExample[1 - i]?.[k]) && "text-danger-ink")}>{cell(v)}</span></li>)}</ul>)}
        </div>
      ) : null}
      <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
        <Stat big={num(report.kept)} says={report.kept === report.rows ? "rows, all of them" : `of ${num(report.rows)} rows, ${plan.newest} ${report.newest}`} />
        {report.shared ? <Stat big={num(report.shared)} says="also in another source" share={report.objects ? report.shared / report.objects : 0} /> : null}
        <Stat big={num(report.duplicates)} says={`duplicates by ${plan.key.join(" + ")}`} />
        {report.links.map((l) => (
          <Stat key={l.link} big={num(l.matched)} says={`of ${num(l.values)} found in ${l.type}`} share={l.values ? l.matched / l.values : 0} more={l.missing.length ? { label: l.values - l.matched > l.missing.length ? `${l.missing.length} of the others` : `See the ${num(l.values - l.matched)} other${l.values - l.matched === 1 ? "" : "s"}`, items: l.missing } : undefined} />
        ))}
        {odd.map((f) => (
          <Stat key={f.property} big={num(f.filled)} says={`${f.property.replace(/_/g, " ")} read`} share={report.kept ? f.filled / report.kept : 0} more={{ label: `${num(f.unreadable + f.blank)} empty`, items: [...(f.blank ? [`${num(f.blank)} blank${plan.key.includes(f.property) ? ", written “Not stated”" : ""}`] : []), ...(f.unreadable ? [`${num(f.unreadable)} written ${f.unreadableAs.map((v) => `“${v}”`).join(", ")}`] : [])] }} />
        ))}
      </div>
    </Tile>
  );
}

/** What a line of the changes holds, in full. */
function Detail({ id, plan, report, canEdit, onPlan }: { id: string; plan: Plan; report: Report; canEdit: boolean; onPlan: (p: Plan) => void }) {
  const row = (left: ReactNode, right: ReactNode, key: string, bad = false) => <li key={key} className={cn("flex justify-between gap-3 py-0.5", bad ? "text-danger-ink" : "text-ink-muted")}><span className="min-w-0 break-words">{left}</span><span className="shrink-0 text-ink-faint">{right}</span></li>;
  const box = "mb-2 ml-9 mr-2 rounded-xl bg-surface px-4 py-3 text-[15px]";
  if (id === "type") {
    return (
      <div className={box}>
        <ul>
          {row("identity", plan.key.join(" + "), "key")}
          {report.updates ? row("already there, updated", num(report.updates), "updates") : null}
        </ul>
        {canEdit && report.isNew ? <button type="button" onClick={async () => { const n = (await askText("Name of the type", plan.type))?.trim(); if (n && n !== plan.type) onPlan({ ...plan, type: n }); }} className="mt-1 min-h-9 rounded-lg bg-surface-hover px-3 text-[14px] text-ink hover:bg-line-strong">Rename</button> : null}
      </div>
    );
  }
  if (id === "newest") return <ul className={box}>{row(plan.newest, report.newest ?? "–", "newest")}{row("older rows, left out", num(report.rows - report.kept), "older", true)}</ul>;
  const link = plan.links.find((l) => `link ${l.link}` === id);
  if (link) {
    const r = report.links.find((x) => x.link === link.link);
    return <ul className={box}>{row(link.link.replace(/_/g, " "), `${plan.type} to ${link.type}`, "link")}{row(link.column, `${link.type} ${link.property}`, "by")}{r && r.values > r.matched ? row("not found, left without a link", num(r.values - r.matched), "missing", true) : null}</ul>;
  }
  return <ul className={box}>{plan.fields.map((f) => row(f.property, plan.key.includes(f.property) ? "key" : f.kind, f.property))}{plan.origin ? row(plan.origin, "its folder", "origin") : null}</ul>;
}

/**
 * The changes to the ontology, like the files an editor says were changed:
 * a line each, undone alone, and one button that makes them real. With several
 * sources, the lines of each are under its name and enter together.
 */
export function Changes({ talk, idle, nameOf, onPlan, onConnect, onTakeBack, onRestore, onSee }: { talk: Talk; idle: boolean; nameOf: (datasetId: string) => string; onPlan: (datasetId: string, p: Plan | null) => void; onConnect: () => void; onTakeBack: () => void; onRestore: () => void; onSee: (type: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const { parts, connected } = talk;
  const lists = parts.map((p) => ({ ...p, list: changesOf(p.plan, p.report) }));
  const count = lists.reduce((n, l) => n + l.list.length, 0);
  if (!connected && !count) return null;
  const canEdit = idle && !connected;
  const problem = parts.flatMap((p) => p.report.problems)[0];
  const others = connected?.with ?? [];
  return (
    <section aria-label="Ontology changes" className={cn("overflow-hidden rounded-2xl pb-2", connected ? "bg-ok-soft" : "bg-canvas-raised")}>
      <div className="flex flex-wrap items-center gap-2 px-2.5 pb-1 pl-4 pt-2.5">
        <h3 className="mr-auto flex min-h-10 min-w-0 items-center gap-2.5 text-[17px] font-normal text-ink">
          {connected ? <><Dot is="green" />{sure ? (others.length ? `Remove what it brought, with ${others.map(nameOf).join(", ")}?` : "Remove the type and its objects?") : "Connected to your ontology"}</> : `${count} ontology change${count === 1 ? "" : "s"}`}
        </h3>
        {connected ? (
          sure ? (
            <><Pill disabled={!idle} onClick={() => { setSure(false); onTakeBack(); }}>Remove</Pill><Pill main onClick={() => setSure(false)}>Keep</Pill></>
          ) : (
            <>
              {connected.type ? <Pill onClick={() => onSee(connected.type!)}>See the objects</Pill> : null}
              {connected.undoable ? <Pill disabled={!idle} onClick={() => setSure(true)}>Take back</Pill> : null}
            </>
          )
        ) : (
          <>
            {talk.past.length ? <button type="button" disabled={!idle} title="Back to before the last change" onClick={onRestore} className="min-h-10 rounded-full px-3 text-[15px] text-ink-muted hover:bg-surface-hover hover:text-ink disabled:opacity-50">Restore</button> : null}
            <Pill main disabled={!idle || !!problem} title={problem} onClick={onConnect}>Connect</Pill>
          </>
        )}
      </div>
      {lists.map(({ datasetId, plan, report, list }) => (
        <div key={datasetId} role={lists.length > 1 ? "group" : undefined} aria-label={lists.length > 1 ? nameOf(datasetId) : undefined}>
          {lists.length > 1 ? <p className="truncate px-4 pb-0.5 pt-2 text-[14px] text-ink-faint">{nameOf(datasetId)}</p> : null}
          <ul>
            {list.map((c) => {
              const id = `${datasetId} ${c.id}`;
              return (
                <li key={c.id}>
                  <div className="flex items-center gap-1 px-2">
                    <button type="button" aria-expanded={open === id} onClick={() => setOpen((o) => (o === id ? null : id))} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-xl px-2 text-left text-[15px] text-ink hover:bg-surface-hover">
                      <ChevronRight className={cn("h-3.5 w-3.5 shrink-0 text-ink-faint transition-transform", open === id && "rotate-90")} aria-hidden="true" />
                      <span className="min-w-0 truncate">{c.title}</span>
                      <span className="ml-auto shrink-0 text-ok-ink">{c.adds}</span>
                    </button>
                    {connected ? null : c.id === "fields" ? <span className="w-16 shrink-0" /> : <button type="button" disabled={!idle} aria-label={`Undo ${c.title}`} onClick={() => onPlan(datasetId, without(plan, c.id))} className="min-h-11 w-16 shrink-0 rounded-xl text-[15px] text-ink-faint hover:bg-surface-hover hover:text-ink disabled:opacity-50">Undo</button>}
                  </div>
                  {open === id ? <Detail id={c.id} plan={plan} report={report} canEdit={canEdit && lists.length === 1} onPlan={(p) => onPlan(datasetId, p)} /> : null}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
